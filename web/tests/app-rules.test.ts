import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { approveDraft, confirmFact, createCase, exportDraft, decideDeadline, editDraftBlock, generateDraft, lastApproved, runExtraction, verifyAuditChain, verifyEvidence } from '../src/app/domain/rules';

const AT = '2026-12-14T12:00:00.000Z';

test('seed nasce com trilha encadeada íntegra (RI-5)', () => {
  const s = buildSeed();
  assert.ok(s.audit.length > 20);
  assert.equal(verifyAuditChain(s.audit), null);
});

test('adulterar um evento da trilha quebra a cadeia (RI-5)', () => {
  const s = buildSeed();
  const audit = s.audit.map((e, i) => (i === 3 ? { ...e, summary: 'alterado' } : e));
  assert.equal(verifyAuditChain(audit), s.audit[3]!.seq);
});

test('IA e sistema não aprovam minuta (RI-1)', () => {
  const s = buildSeed();
  const draft = s.drafts.find((d) => d.status === 'in_review')!;
  for (const actor of ['ai', 'system']) {
    const r = approveDraft(s, { draftId: draft.id, byId: actor, at: AT }).result;
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'ai_actor');
  }
});

test('apoio sem permissão não aprova; advogado com permissão aprova e sela (RI-1/RI-3)', () => {
  const s = buildSeed();
  const draft = s.drafts.find((d) => d.status === 'in_review')!;
  assert.equal(approveDraft(s, { draftId: draft.id, byId: 'm_apo', at: AT }).result.ok, false);
  const ok = approveDraft(s, { draftId: draft.id, byId: 'm_adv1', at: AT });
  assert.equal(ok.result.ok, true);
  assert.ok(lastApproved(ok.state, draft.caseId)?.sealedHash);
});

test('campo sem evidência verificada não vira fato (RI-2)', () => {
  const s = buildSeed();
  const fact = s.facts.find((f) => f.status === 'suggested')!;
  const forged = { ...s, facts: s.facts.map((f) => (f.id === fact.id ? { ...f, evidence: { ...f.evidence!, quote: 'trecho que não existe na página' } } : f)) };
  const r = confirmFact(forged, { factId: fact.id, byId: 'm_adv1', at: AT }).result;
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, 'no_evidence');
  const doc = s.documents.find((d) => d.id === fact.documentId);
  assert.equal(verifyEvidence(doc, fact.evidence), true);
});

test('edição após aprovação cria nova versão e a aprovada segue selada (RI-3)', () => {
  const s = buildSeed();
  const approved = s.drafts.find((d) => d.status === 'approved')!;
  const r = editDraftBlock(s, { draftId: approved.id, blockId: approved.blocks[0]!.id, text: 'texto novo', byId: 'm_adv2', at: AT });
  assert.equal(r.result.ok, true);
  assert.equal(lastApproved(r.state, approved.caseId)?.id, approved.id);
  assert.equal(exportDraft(r.state, { caseId: approved.caseId, format: 'pdf', byId: 'm_adv2', at: AT }).result.ok, true);
});

test('sem versão aprovada não há exportação (RI-3)', () => {
  const s = buildSeed();
  const c = s.cases.find((x) => !s.drafts.some((d) => d.caseId === x.id && d.status === 'approved'))!;
  const r = exportDraft(s, { caseId: c.id, format: 'docx', byId: 'm_adv1', at: AT }).result;
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, 'not_approved');
});

test('prazo processual candidato só é confirmado por pessoa (RI-4)', () => {
  const s = buildSeed();
  const dl = s.deadlines.find((d) => d.kind === 'procedural' && d.status === 'candidate')!;
  assert.equal(decideDeadline(s, { deadlineId: dl.id, decision: 'confirm', byId: 'ai', at: AT }).result.ok, false);
  assert.equal(decideDeadline(s, { deadlineId: dl.id, decision: 'confirm', byId: 'm_adv1', at: AT }).result.ok, true);
});

test('tipo de caso só se o escritório tem o modelo habilitado', () => {
  const s = buildSeed();
  const r = createCase(s, { title: 'x', clientId: 'cl1', templateId: 'tpl_fam_div', responsibleId: 'm_adv1', at: AT, byId: 'm_adv1' }).result;
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, 'forbidden');
});

test('documento com texto oculto não vai à IA', () => {
  const s = buildSeed();
  const doc = s.documents.find((d) => d.flaggedHiddenText)!;
  assert.equal(runExtraction(s, { documentId: doc.id, at: AT }).result.ok, false);
});

test('dossiê só nasce de campos conferidos e põe o resto em "inferência não verificada"', () => {
  const s = buildSeed();
  const c = s.cases.find((x) => s.facts.some((f) => f.caseId === x.id && f.status === 'suggested') && !s.facts.some((f) => f.caseId === x.id && f.status === 'confirmed'))!;
  assert.equal(generateDraft(s, { caseId: c.id, byId: 'ai', at: AT }).result.ok, false);
});
