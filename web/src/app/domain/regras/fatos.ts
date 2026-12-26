import type { AppState, Evidence, Fact, Member } from '../types';
import { type Result, type Outcome, ok, fail, same } from './resultado';
import { getMember, can } from './base';
import { audited } from './trilha';
import { verifyEvidence } from './evidencia';

// ---------- fatos (conferência humana) ----------

function humanFactEdit(
  state: AppState,
  input: { factId: string; byId: string; at: string },
): { fact: Fact; by: Member } | Result<never> {
  const by = getMember(state, input.byId);
  if (!can(by, 'validate_docs') || !by) return fail('forbidden', 'Seu perfil não confere dados extraídos.');
  const fact = state.facts.find((f) => f.id === input.factId);
  if (!fact) return fail('not_found', 'Campo não encontrado.');
  return { fact, by };
}

const isFail = (x: unknown): x is Result<never> => typeof x === 'object' && x !== null && 'ok' in x;

function replaceFact(state: AppState, fact: Fact): AppState {
  return { ...state, facts: state.facts.map((f) => (f.id === fact.id ? fact : f)) };
}

export function confirmFact(state: AppState, input: { factId: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  if (!verifyEvidence(doc, r.fact.evidence)) {
    return same(state, fail('no_evidence', 'Sem documento e página verificados não é fato: corrija o campo ou rejeite-o.'));
  }
  const fact: Fact = { ...r.fact, status: 'confirmed', history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'confirm', previousValue: r.fact.value }] };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.confirmed', 'fact', fact.id, `Campo "${fact.field}" conferido`);
  return { state: s, result: ok(undefined) };
}

export function correctFact(state: AppState, input: { factId: string; value: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  if (!input.value.trim()) return same(state, fail('invalid', 'Informe o valor corrigido.'));
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  if (!verifyEvidence(doc, r.fact.evidence)) {
    return same(state, fail('no_evidence', 'Corrija apontando a página do documento onde o dado aparece.'));
  }
  const fact: Fact = {
    ...r.fact,
    value: input.value.trim(),
    status: 'corrected',
    origin: 'human',
    history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'correct', previousValue: r.fact.value }],
  };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.corrected', 'fact', fact.id, `Campo "${fact.field}" corrigido (valor anterior guardado)`);
  return { state: s, result: ok(undefined) };
}

export function rejectFact(state: AppState, input: { factId: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const fact: Fact = { ...r.fact, status: 'rejected', history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'reject', previousValue: r.fact.value }] };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.rejected', 'fact', fact.id, `Campo "${fact.field}" rejeitado`);
  return { state: s, result: ok(undefined) };
}
// ---------- ciclo de vida do caso, correções e administração (fecha lacunas das telas) ----------

/** Correção de campo SEM fonte: a pessoa aponta página e linha onde o dado aparece; a evidência é verificada em código (RI-2). */
export function correctFactWithSource(
  state: AppState,
  input: { factId: string; value: string; page: number; lineIndex: number; byId: string; at: string },
): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const value = input.value.trim();
  if (!value) return same(state, fail('invalid', 'Informe o valor corrigido.'));
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  const line = doc?.pages.find((p) => p.number === input.page)?.lines[input.lineIndex];
  if (!doc || !line) return same(state, fail('no_evidence', 'Página ou linha inexistente no documento.'));
  if (!line.toLowerCase().includes(value.toLowerCase())) {
    return same(state, fail('no_evidence', 'O valor informado não aparece na linha apontada. Confira a página e a linha.'));
  }
  const evidence: Evidence = { documentId: doc.id, page: input.page, quote: line.trim(), lineIndex: input.lineIndex };
  if (!verifyEvidence(doc, evidence)) return same(state, fail('no_evidence', 'Não foi possível verificar o trecho citado.'));
  const fact: Fact = {
    ...r.fact,
    value,
    evidence,
    status: 'corrected',
    origin: 'human',
    confidence: 'high',
    history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'correct', previousValue: r.fact.value }],
  };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.corrected', 'fact', fact.id, `Campo "${fact.field}" corrigido com fonte apontada (p. ${input.page})`);
  return { state: s, result: ok(undefined) };
}
