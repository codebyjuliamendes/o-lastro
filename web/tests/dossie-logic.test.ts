import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { approveDraft, editDraftBlock, generateDraft, submitForReview } from '../src/app/domain/rules';
import type { Draft, Member } from '../src/app/domain/types';
import { approvalSummary, approveExplanation, cycleSteps, diffDrafts, pct, divergences, exportInfo, reviewQueue, showApproveButton, splitBlocks } from '../src/app/screens/dossie/logic';

const AT = '2026-12-14T12:00:00.000Z';
const member = (id: string): Member => buildSeed().members.find((m) => m.id === id)!;

const mk = (id: string, versionNo: number, texts: Record<string, string>, status: Draft['status'] = 'draft'): Draft => ({
  id,
  caseId: 'c',
  versionNo,
  status,
  createdAt: AT,
  createdById: 'm_adv1',
  blocks: Object.entries(texts).map(([k, text]) => ({ id: k, heading: `Seção ${k}`, text, factIds: ['f'], origin: 'ai' as const })),
});

test('diferença por bloco: igual, alterado, incluído e removido', () => {
  const a = mk('a', 1, { b1: 'x', b2: 'y', b3: 'z' });
  const b = mk('b', 2, { b1: 'x', b2: 'y2', b4: 'novo' });
  const d = diffDrafts(a, b);
  assert.equal(d.find((x) => x.heading === 'Seção b1')?.kind, 'equal');
  const ch = d.find((x) => x.heading === 'Seção b2');
  assert.deepEqual([ch?.kind, ch?.before, ch?.after], ['changed', 'y', 'y2']);
  assert.equal(d.find((x) => x.heading === 'Seção b4')?.kind, 'added');
  assert.equal(d.find((x) => x.heading === 'Seção b3')?.kind, 'removed');
});

test('diferença casa por título quando os ids mudam (versão gerada do zero)', () => {
  const a: Draft = { ...mk('a', 1, { x1: 'um' }), blocks: [{ id: 'x1', heading: 'Partes', text: 'um', factIds: ['f'], origin: 'ai' }] };
  const b: Draft = { ...mk('b', 2, { y1: 'dois' }), blocks: [{ id: 'y1', heading: 'Partes', text: 'dois', factIds: ['f'], origin: 'ai' }] };
  assert.equal(diffDrafts(a, b)[0]?.kind, 'changed');
});

test('só quem pode aprovar vê o botão; os demais recebem explicação (REQ-UX-006)', () => {
  assert.equal(showApproveButton(member('m_adv1')), true);
  assert.equal(showApproveButton(member('m_apo')), false);
  assert.equal(showApproveButton(member('m_ops')), false);
  assert.equal(showApproveButton(member('m_adm')), false);
  assert.equal(showApproveButton(undefined), false);
  const txt = approveExplanation(buildSeed().members);
  assert.match(txt, /Dr\. Rafael Exemplo/);
  assert.doesNotMatch(txt, /Bruno Exemplo/);
});

test('rótulo da versão exportável e aviso de versão mais nova não aprovada (REQ-UX-024)', () => {
  const s = buildSeed();
  const approved = s.drafts.find((d) => d.status === 'approved')!;
  const base = exportInfo(s, approved.caseId);
  assert.equal(base.label, `Versão aprovada v${approved.versionNo}`);
  const edited = editDraftBlock(s, { draftId: approved.id, blockId: approved.blocks[0]!.id, text: 'alterado', byId: 'm_adv2', at: AT });
  const info = exportInfo(edited.state, approved.caseId);
  assert.equal(info.label, `Versão aprovada v${approved.versionNo}`);
  assert.ok(info.newer && info.newer.versionNo > approved.versionNo);
  assert.match(info.warning ?? '', /mais recente e ainda não aprovada/);
});

test('sem versão aprovada não há rótulo nem aviso', () => {
  const s = buildSeed();
  const caseWithout = s.cases.find((c) => !s.drafts.some((d) => d.caseId === c.id && d.status === 'approved'))!;
  const info = exportInfo(s, caseWithout.id);
  assert.equal(info.approved, undefined);
  assert.equal(info.label, '');
  assert.equal(info.warning, undefined);
});

test('fila de aprovações em revisão, da mais antiga à mais recente', () => {
  const s = buildSeed();
  const q = reviewQueue(s);
  assert.ok(q.every((d) => d.status === 'in_review'));
  for (let i = 1; i < q.length; i++) assert.ok(q[i - 1]!.createdAt <= q[i]!.createdAt);
});

test('blocos sem fato vão para a seção de inferência', () => {
  const d = mk('a', 1, { b1: 'x' });
  d.blocks.push({ id: 'inf', heading: 'Inferência da IA, não verificada', text: 't', factIds: [], origin: 'ai' });
  const { supported, inferences } = splitBlocks(d.blocks);
  assert.equal(supported.length, 1);
  assert.equal(inferences[0]?.id, 'inf');
});

test('divergência: mesmo campo, valores diferentes em documentos diferentes', () => {
  const s = buildSeed();
  const f = s.facts.find((x) => x.status === 'confirmed' || x.status === 'corrected');
  if (!f?.evidence) return;
  const twin = { ...f, id: 'f_twin', documentId: 'outro_doc', value: `${f.value} diferente`, evidence: { ...f.evidence, documentId: 'outro_doc' } };
  const out = divergences([f, twin], f.caseId);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.items.length, 2);
  assert.equal(divergences([f], f.caseId).length, 0);
});

test('fluxo: IA gera rascunho, não aprova; humano com permissão aprova (RI-1)', () => {
  let s = buildSeed();
  const caseId = s.cases.find((c) => s.facts.some((f) => f.caseId === c.id && (f.status === 'confirmed' || f.status === 'corrected')) && !s.drafts.some((d) => d.caseId === c.id))?.id;
  if (!caseId) return;
  const g = generateDraft(s, { caseId, byId: 'ai', at: AT });
  assert.equal(g.result.ok, true);
  s = g.state;
  const draft = s.drafts.find((d) => d.caseId === caseId)!;
  assert.equal(draft.status, 'draft');
  s = submitForReview(s, { draftId: draft.id, byId: 'm_adv1', at: AT }).state;
  assert.equal(approveDraft(s, { draftId: draft.id, byId: 'ai', at: AT }).result.ok, false);
  assert.equal(approveDraft(s, { draftId: draft.id, byId: 'm_adv1', at: AT }).result.ok, true);
});

test('cycleSteps: caso desconhecido começa na Solicitação; concluir é cumulativo', () => {
  const s = buildSeed();
  const vazio = cycleSteps(s, 'nao-existe');
  assert.equal(vazio.length, 7);
  assert.equal(vazio[0]!.state, 'current');
  assert.ok(vazio.slice(1).every((x) => x.state === 'todo'));
  const comAprovada = s.drafts.find((d) => d.status === 'approved');
  if (comAprovada) {
    const st = cycleSteps(s, comAprovada.caseId);
    assert.equal(st.find((x) => x.key === 'aprovacao')!.state, 'done');
    assert.equal(st.filter((x) => x.state === 'current').length <= 1, true);
  }
});

test('approvalSummary separa blocos com fonte e inferências', () => {
  const d = buildSeed().drafts[0]!;
  const r = approvalSummary(d);
  assert.equal(r.blocks, r.withSource + r.inferences);
  assert.equal(pct(1, 4), 25);
  assert.equal(pct(0, 0), 0);
});
