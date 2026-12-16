import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { appStore } from '../src/app/domain/store';
import { verifyAuditChain } from '../src/app/domain/rules';
import type { AppState, Draft, DraftBlock, Fact } from '../src/app/domain/types';
import { INFERENCE_HEADING as DOSSIE_INFERENCE, sourceRoute as dossieSourceRoute } from '../src/app/screens/dossie/logic';
import { FakeLlmGateway, SEMANTIC_LABEL } from '../src/app/screens/revisor/gateway';
import { INFERENCE_HEADING, extractDates, reviewDraft, sourceRoute, type CheckId, type Finding } from '../src/app/screens/revisor/logic';
import { emptyReviewerState, isStale, latestReview, pendingFindings, requestReview, revisorStore, runReview, setDisposition } from '../src/app/screens/revisor/store';

const AT = '2026-12-14T12:00:00.000Z';
const seed = (): AppState => buildSeed();
const draftOf = (s: AppState, status: Draft['status']): Draft => s.drafts.find((d) => d.status === status)!;
const withDraft = (s: AppState, d: Draft): AppState => ({ ...s, drafts: s.drafts.map((x) => (x.id === d.id ? d : x)) });
const withBlocks = (s: AppState, d: Draft, blocks: DraftBlock[]): { s: AppState; d: Draft } => {
  const nd = { ...d, blocks };
  return { s: withDraft(s, nd), d: nd };
};
const blk = (id: string, text: string, factIds: string[], heading = `Seção ${id}`): DraftBlock => ({ id, heading, text, factIds, origin: 'ai' });
const by = (fs: Finding[] | undefined, check: CheckId): Finding[] => (fs ?? []).filter((f) => f.check === check);
const factsOf = (s: AppState, caseId: string): Fact[] => s.facts.filter((f) => f.caseId === caseId);

test('seed limpa: minuta conferida não gera achado alto/evidência; sai só aviso de campo opcional', () => {
  const s = seed();
  const d = draftOf(s, 'in_review');
  const fs = reviewDraft(s, d.id)!;
  assert.equal(fs.filter((f) => f.severity === 'high').length, 0);
  assert.equal(by(fs, 'evidence').length, 0);
  assert.ok(fs.every((f) => f.severity === 'low' || f.severity === 'medium'));
});

test('(1) fato inexistente, trecho adulterado e fato só sugerido', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const [f1, f2] = factsOf(s0, d0.caseId);
  // trecho que não existe na página
  const bad: Fact = { ...f1!, evidence: { ...f1!.evidence!, quote: 'texto que não está no documento' } };
  const sug: Fact = { ...f2!, status: 'suggested' };
  let s: AppState = { ...s0, facts: s0.facts.map((f) => (f.id === bad.id ? bad : f.id === sug.id ? sug : f)) };
  const r = withBlocks(s, d0, [blk('x1', `${bad.field}: ${bad.value}\n${sug.field}: ${sug.value}`, [bad.id, sug.id, 'fato_fantasma'])]);
  s = r.s;
  const ev = by(reviewDraft(s, r.d.id), 'evidence');
  assert.ok(ev.some((f) => f.severity === 'high' && /fato_fantasma/.test(f.reason)));
  assert.ok(ev.some((f) => f.severity === 'high' && f.key.endsWith(`${bad.id}|unverified`)));
  assert.ok(ev.some((f) => f.severity === 'medium' && f.key.endsWith(`${sug.id}|suggested`)));
  assert.ok(ev.find((f) => f.key.endsWith(`${bad.id}|unverified`))!.source, 'achado liga à fonte');
});

test('(1) linha do texto sem fato e valor de fato ausente do texto', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const f = factsOf(s0, d0.caseId)[0]!;
  const { s, d } = withBlocks(s0, d0, [blk('x1', `${f.field}: ${f.value}\nO segurado tem direito adquirido garantido.`, [f.id]), blk('x2', 'texto antigo sem o valor', [f.id])]);
  const ev = by(reviewDraft(s, d.id), 'evidence');
  assert.ok(ev.some((x) => x.blockId === 'x1' && /Afirmação sem fato/.test(x.reason) && /direito adquirido/.test(x.reason)));
  assert.ok(ev.some((x) => x.blockId === 'x2' && x.key.endsWith('|stale')));
  assert.ok(!ev.some((x) => x.blockId === 'x1' && x.key.endsWith('|stale')));
});

test('(2) bloco sem fatos: sem marca = alto; com marca = baixo', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const { s, d } = withBlocks(s0, d0, [blk('a', 'O cliente é hipossuficiente.', []), blk('b', 'Possível tempo especial.', [], INFERENCE_HEADING)]);
  const inf = by(reviewDraft(s, d.id), 'inference');
  assert.equal(inf.find((f) => f.blockId === 'a')!.severity, 'high');
  assert.equal(inf.find((f) => f.blockId === 'b')!.severity, 'low');
});

test('(3) divergência entre documentos: alta se os dois valores estão citados, baixa se nenhum', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const base = factsOf(s0, d0.caseId).find((f) => f.field === 'CPF')!;
  const other: Fact = { ...base, id: 'f_div', documentId: s0.documents.find((x) => x.caseId === d0.caseId && x.id !== base.documentId)!.id, value: '000.000.999-99', status: 'suggested' };
  const s1: AppState = { ...s0, facts: [...s0.facts, other] };
  const low = by(reviewDraft(s1, d0.id), 'divergence');
  assert.equal(low.length, 1);
  assert.match(low[0]!.reason, /000\.000\.999-99/);
  const cited = withBlocks(s1, d0, [...d0.blocks, blk('dv', other.value, [other.id])]);
  const high = by(reviewDraft(cited.s, d0.id), 'divergence');
  assert.equal(high[0]!.severity, 'high');
  // mesmo valor com pontuação diferente não diverge
  const same: AppState = { ...s0, facts: [...s0.facts, { ...other, value: base.value.replace(/[.-]/g, '') }] };
  assert.equal(by(reviewDraft(same, d0.id), 'divergence').length, 0);
});

test('(4) prazos: candidato, desconhecido, confirmado, data inválida, prazo em dias; data de nascimento não é prazo', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const cid = d0.caseId;
  const s1: AppState = {
    ...s0,
    deadlines: [
      ...s0.deadlines,
      { id: 'dl_c', caseId: cid, kind: 'procedural', status: 'candidate', title: 'Cand', dueDate: '2026-12-22', source: 's' },
      { id: 'dl_ok', caseId: cid, kind: 'procedural', status: 'confirmed', title: 'Ok', dueDate: '2027-01-14', source: 's' },
    ],
  };
  const text = ['Prazo para manifestação: 22/12/2026', 'Audiência em 14/01/2027', 'Vence em 30/03/2027', 'Data de nascimento: 12/03/1961', 'Protocolar até 31/02/2027', 'Prazo de 15 dias para recurso'].join('\n');
  const { s, d } = withBlocks(s1, d0, [blk('p', text, [])]);
  const dl = by(reviewDraft(s, d.id), 'deadline');
  assert.ok(dl.some((f) => f.severity === 'high' && /22\/12\/2026/.test(f.reason) && /CANDIDATO/.test(f.reason)));
  assert.ok(dl.some((f) => f.severity === 'high' && /30\/03\/2027/.test(f.reason)));
  assert.ok(dl.some((f) => f.severity === 'medium' && /31\/02\/2027/.test(f.reason) && /não existe/.test(f.reason)));
  assert.ok(dl.some((f) => f.severity === 'medium' && /15 dias/.test(f.reason)));
  assert.ok(!dl.some((f) => /14\/01\/2027/.test(f.reason)), 'prazo confirmado não gera achado');
  assert.ok(!dl.some((f) => /12\/03\/1961/.test(f.reason)), 'data comum não é prazo');
});

test('extractDates lê dd/mm/aaaa e ISO e marca inválidas', () => {
  const r = extractDates('de 01/02/2026 a 2026-03-04 e 29/02/2027');
  assert.deepEqual(r.map((x) => [x.iso, x.valid]), [['2026-02-01', true], ['2027-02-29', false], ['2026-03-04', true]]);
});

test('(5) campos esperados: obrigatório ausente = médio, opcional = baixo, conferido não citado = baixo', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const dropped = factsOf(s0, d0.caseId).find((f) => f.field === 'NIT')!;
  const s1: AppState = { ...s0, facts: s0.facts.filter((f) => f.id !== dropped.id) };
  const { s, d } = withBlocks(s1, d0, d0.blocks.map((b) => ({ ...b, factIds: b.factIds.filter((i) => i !== dropped.id) })));
  const fl = by(reviewDraft(s, d.id), 'fields');
  assert.equal(fl.find((f) => f.key === 'fields||NIT|missing')!.severity, 'medium');
  assert.equal(fl.find((f) => f.key === 'fields||Último empregador|missing')!.severity, 'low');
  const only = factsOf(s0, d0.caseId).find((f) => f.field === 'CPF')!;
  const r2 = withBlocks(s0, d0, d0.blocks.map((b) => ({ ...b, factIds: b.factIds.filter((i) => i !== only.id) })));
  assert.ok(by(reviewDraft(r2.s, r2.d.id), 'fields').some((f) => f.key === 'fields||CPF|uncited'));
});

test('(6) documento com texto oculto ou recusado sustentando bloco = alto; não conferido = médio; excluído = baixo', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const f = factsOf(s0, d0.caseId)[0]!;
  const setDoc = (patch: object): AppState => ({ ...s0, documents: s0.documents.map((x) => (x.id === f.documentId ? { ...x, ...patch } : x)) });
  assert.ok(by(reviewDraft(setDoc({ flaggedHiddenText: true }), d0.id), 'source_doc').some((x) => x.severity === 'high' && /oculto/.test(x.reason)));
  assert.ok(by(reviewDraft(setDoc({ validation: 'rejected' }), d0.id), 'source_doc').some((x) => x.severity === 'high'));
  assert.ok(by(reviewDraft(setDoc({ validation: 'pending' }), d0.id), 'source_doc').some((x) => x.severity === 'medium'));
  const gone = s0.documents.find((x) => x.caseId === d0.caseId && x.id !== f.documentId)!;
  const goneFacts = new Set(factsOf(s0, d0.caseId).filter((x) => x.documentId === gone.id).map((x) => x.id));
  const ex = withBlocks(
    { ...s0, documents: s0.documents.map((x) => (x.id === gone.id ? { ...x, flaggedHiddenText: true } : x)) },
    d0,
    d0.blocks.map((blk0) => ({ ...blk0, factIds: blk0.factIds.filter((i) => !goneFacts.has(i)) })),
  );
  assert.ok(by(reviewDraft(ex.s, d0.id), 'source_doc').some((x) => x.severity === 'low' && x.key.endsWith('|excluded')));
});

test('determinístico e ordenado: mesma entrada, mesma lista; altos primeiro', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const { s, d } = withBlocks(s0, d0, [blk('a', 'solto', []), ...d0.blocks]);
  const a = reviewDraft(s, d.id)!;
  assert.deepEqual(a, reviewDraft(s, d.id));
  assert.equal(a[0]!.severity, 'high');
  const ranks = a.map((f) => ['high', 'medium', 'low'].indexOf(f.severity));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y));
  assert.equal(reviewDraft(s, 'nao_existe'), undefined);
});

test('RI-1: executar o revisor não altera minuta, fatos nem aprovação; só o slice muda; ator da trilha é a IA', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const before = JSON.stringify({ drafts: s0.drafts, facts: s0.facts, exports: s0.exports });
  const o = runReview(emptyReviewerState(), s0, { draftId: d0.id, byId: 'm_adv1', at: AT });
  assert.equal(o.result.ok, true);
  assert.equal(JSON.stringify({ drafts: s0.drafts, facts: s0.facts, exports: s0.exports }), before);
  assert.equal(o.slice.reviews.length, 1);
  assert.equal(draftOf(s0, 'in_review').status, 'in_review');
});

test('permissão: operador não pede revisão nem trata achado; minuta inexistente falha', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const r = runReview(emptyReviewerState(), s0, { draftId: d0.id, byId: 'm_ops', at: AT });
  assert.equal(r.result.ok, false);
  assert.equal(runReview(emptyReviewerState(), s0, { draftId: 'x', byId: 'm_adv1', at: AT }).result.ok, false);
});

test('disposição: justificar exige nota, achado desconhecido falha, pendentes diminuem, revisão fica desatualizada ao mudar a minuta', () => {
  const s0 = seed();
  const d0 = draftOf(s0, 'in_review');
  const f = factsOf(s0, d0.caseId)[0]!;
  const { s, d } = withBlocks(s0, d0, [blk('a', 'solto', []), blk('b', `${f.field}: ${f.value}`, [f.id])]);
  const run = runReview(emptyReviewerState(), s, { draftId: d.id, byId: 'm_adv1', at: AT });
  const sl = run.slice;
  const key = latestReview(sl, d.id)!.findings.find((x) => x.check === 'inference')!.key;
  const before = pendingFindings(sl, d.id).length;
  const noNote = setDisposition(sl, s, { draftId: d.id, findingKey: key, status: 'justified', note: '  ', byId: 'm_adv1', at: AT });
  assert.equal(noNote.result.ok, false);
  assert.equal(setDisposition(sl, s, { draftId: d.id, findingKey: 'zzz', status: 'treated', note: '', byId: 'm_adv1', at: AT }).result.ok, false);
  assert.equal(setDisposition(sl, s, { draftId: d.id, findingKey: key, status: 'treated', note: '', byId: 'm_ops', at: AT }).result.ok, false);
  const okd = setDisposition(sl, s, { draftId: d.id, findingKey: key, status: 'dismissed', note: 'confirmado com o cliente', byId: 'm_adv1', at: AT });
  assert.equal(okd.result.ok, true);
  assert.equal(pendingFindings(okd.slice, d.id).length, before - 1);
  const changed = withDraft(s, { ...d, blocks: [...d.blocks, blk('c', 'novo', [])] });
  assert.equal(isStale(latestReview(sl, d.id)!, s), false);
  assert.equal(isStale(latestReview(sl, d.id)!, changed), true);
});

test('gateway fake: sem rede, rotulado, desabilitado e sem método de efeito', async () => {
  const g = new FakeLlmGateway();
  assert.equal(g.enabled, false);
  const r = await g.propose({ draftId: 'd', blocks: [] });
  assert.deepEqual(r, { status: 'not_enabled', suggestions: [] });
  assert.match(SEMANTIC_LABEL, /não habilitado nesta demonstração/);
  const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(g)).filter((m) => m !== 'constructor');
  assert.deepEqual(methods, ['propose']);
});

test('constantes espelhadas do dossiê continuam iguais', () => {
  assert.equal(INFERENCE_HEADING, DOSSIE_INFERENCE);
  assert.equal(sourceRoute('c1', 'd1', 2, 3), dossieSourceRoute('c1', 'd1', 2, 3));
});

test('invariante de montagem: a área não importa regra que aprove/edite/exporte nem usa rede', () => {
  const dir = join(process.cwd(), 'src/app/screens/revisor');
  const files = [...readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => join(dir, f)), join(process.cwd(), 'src/app/screens/revisor.routes.tsx')];
  assert.ok(files.length >= 5);
  const forbidden = /\b(approveDraft|editDraftBlock|submitForReview|exportDraft|rejectDraft|confirmFact|correctFact|rejectFact|decideDeadline|appStore\.act|fetch\(|XMLHttpRequest|WebSocket|localStorage)\b/;
  for (const f of files) {
    const code = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    assert.ok(!forbidden.test(code), `${f} usa algo proibido`);
  }
});

test('a trilha continua íntegra depois de auditar com ator ai', () => {
  const d = appStore.getState().drafts.find((x) => x.status === 'in_review')!;
  const n = appStore.getState().audit.length;
  const r = requestReview(d.id, revisorStore);
  assert.equal(r.ok, true);
  const ev = appStore.getState().audit.slice(n);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0]!.actorId, ev[0]!.actorType, ev[0]!.action], ['ai', 'ai', 'review.assistive_run']);
  assert.equal(verifyAuditChain(appStore.getState().audit), null);
});
