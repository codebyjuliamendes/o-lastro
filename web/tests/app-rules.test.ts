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

import { adjustCandidateDeadline, closeCase, correctFactWithSource, reassignCase, receiveDocument, reopenCase, rejectDraft, requestEmergencyAccess, sendRequest, updateTemplateSteps } from '../src/app/domain/rules';

test('corrigir campo sem fonte exige apontar página e linha onde o valor aparece (RI-2)', () => {
  const s = buildSeed();
  const fact = s.facts.find((f) => f.status === 'suggested')!;
  const doc = s.documents.find((d) => d.id === fact.documentId)!;
  const line = doc.pages[0]!.lines.findIndex((l) => l.includes(fact.value));
  const semFonte = { ...s, facts: s.facts.map((f) => (f.id === fact.id ? { ...f, evidence: undefined } : f)) };
  assert.equal(confirmFact(semFonte, { factId: fact.id, byId: 'm_adv1', at: AT }).result.ok, false);
  const errado = correctFactWithSource(semFonte, { factId: fact.id, value: 'valor que não está lá', page: 1, lineIndex: line, byId: 'm_adv1', at: AT }).result;
  assert.equal(errado.ok, false);
  const certo = correctFactWithSource(semFonte, { factId: fact.id, value: fact.value, page: 1, lineIndex: line, byId: 'm_adv1', at: AT });
  assert.equal(certo.result.ok, true);
  const nova = certo.state.facts.find((f) => f.id === fact.id)!;
  assert.equal(nova.status, 'corrected');
  assert.equal(verifyEvidence(doc, nova.evidence), true);
});

test('rejeitar minuta exige quem pode aprovar e motivo; volta a rascunho', () => {
  const s = buildSeed();
  const d = s.drafts.find((x) => x.status === 'in_review')!;
  assert.equal(rejectDraft(s, { draftId: d.id, reason: 'x', byId: 'm_apo', at: AT }).result.ok, false);
  assert.equal(rejectDraft(s, { draftId: d.id, reason: '  ', byId: 'm_adv1', at: AT }).result.ok, false);
  const r = rejectDraft(s, { draftId: d.id, reason: 'Falta conferir o endereço.', byId: 'm_adv1', at: AT });
  assert.equal(r.result.ok, true);
  const nd = r.state.drafts.find((x) => x.id === d.id)!;
  assert.equal(nd.status, 'draft');
  assert.equal(nd.rejection?.reason, 'Falta conferir o endereço.');
});

test('encerrar, reabrir e trocar responsável respeitam papel e estado', () => {
  const s = buildSeed();
  const c = s.cases[0]!;
  assert.equal(closeCase(s, { caseId: c.id, byId: 'm_ops', at: AT }).result.ok, false);
  const closed = closeCase(s, { caseId: c.id, byId: 'm_adv1', at: AT });
  assert.equal(closed.result.ok, true);
  assert.equal(closeCase(closed.state, { caseId: c.id, byId: 'm_adv1', at: AT }).result.ok, false);
  assert.equal(reopenCase(closed.state, { caseId: c.id, byId: 'm_adv1', at: AT }).result.ok, true);
  assert.equal(reassignCase(s, { caseId: c.id, responsibleId: 'm_apo', byId: 'm_adm', at: AT }).result.ok, false);
  const outro = c.responsibleId === 'm_adv1' ? 'm_adv2' : 'm_adv1';
  assert.equal(reassignCase(s, { caseId: c.id, responsibleId: outro, byId: 'm_apo', at: AT }).result.ok, false);
  assert.equal(reassignCase(s, { caseId: c.id, responsibleId: c.responsibleId, byId: 'm_adm', at: AT }).result.ok, false);
  assert.equal(reassignCase(s, { caseId: c.id, responsibleId: outro, byId: 'm_adm', at: AT }).result.ok, true);
});

test('ajustar candidato não o confirma (RI-4); IA não ajusta', () => {
  const s = buildSeed();
  const dl = s.deadlines.find((d) => d.status === 'candidate')!;
  assert.equal(adjustCandidateDeadline(s, { deadlineId: dl.id, dueDate: '2026-12-30', byId: 'ai', at: AT }).result.ok, false);
  const r = adjustCandidateDeadline(s, { deadlineId: dl.id, dueDate: '2026-12-30', byId: 'm_adv1', at: AT });
  assert.equal(r.result.ok, true);
  assert.equal(r.state.deadlines.find((d) => d.id === dl.id)!.status, 'candidate');
});

test('acesso emergencial entra na trilha e avisa o escritório; só a plataforma pede', () => {
  const s = buildSeed();
  const just = 'Falha de integridade na fila do escritório; preciso inspecionar o job.';
  assert.equal(requestEmergencyAccess(s, { justification: just, hours: 1, byId: 'm_adm', at: AT }).result.ok, false);
  assert.equal(requestEmergencyAccess(s, { justification: 'curta', hours: 1, byId: 'm_ops', at: AT }).result.ok, false);
  const r = requestEmergencyAccess(s, { justification: just, hours: 4, byId: 'm_ops', at: AT });
  assert.equal(r.result.ok, true);
  assert.equal(r.state.notices.length, 1);
  assert.equal(r.state.audit[r.state.audit.length - 1]!.action, 'ops.emergency_requested');
  assert.equal(verifyAuditChain(r.state.audit), null);
});

test('documento só entra em solicitação já enviada; receber tudo avança a etapa', () => {
  let s = buildSeed();
  const created = createCase(s, { title: 'Teste', clientId: 'cl1', templateId: 'tpl_trab_rec', responsibleId: 'm_adv1', at: AT, byId: 'm_adv1' });
  s = created.state;
  const req = s.requests.find((r) => r.caseId === (created.result.ok ? created.result.value.id : ''))!;
  const pages = [{ number: 1, lines: ['x'] }];
  assert.equal(receiveDocument(s, { caseId: req.caseId, requestItemId: req.items[0]!.id, name: 'a.pdf', pages, at: AT }).result.ok, false);
  s = sendRequest(s, { requestId: req.id, byId: 'm_adv1', at: AT }).state;
  for (const it of req.items) s = receiveDocument(s, { caseId: req.caseId, requestItemId: it.id, name: `${it.id}.pdf`, pages, at: AT }).state;
  assert.equal(s.cases.find((c) => c.id === req.caseId)!.stage, 'document_analysis');
});

test('editar etapas do fluxo: só administrador, só modelo habilitado, com nome', () => {
  const s = buildSeed();
  const steps = [{ id: 'a', name: 'Coleta', requiresApproval: false }, { id: 'b', name: 'Aprovação', requiresApproval: true }];
  assert.equal(updateTemplateSteps(s, { templateId: 'tpl_prev_idade', steps, byId: 'm_adv1', at: AT }).result.ok, false);
  assert.equal(updateTemplateSteps(s, { templateId: 'tpl_fam_div', steps, byId: 'm_adm', at: AT }).result.ok, false);
  assert.equal(updateTemplateSteps(s, { templateId: 'tpl_prev_idade', steps: [{ id: 'a', name: ' ', requiresApproval: false }], byId: 'm_adm', at: AT }).result.ok, false);
  assert.equal(updateTemplateSteps(s, { templateId: 'tpl_prev_idade', steps, byId: 'm_adm', at: AT }).result.ok, true);
});
