import type { AppState, Deadline } from '../types';
import { type Outcome, ok, fail, same } from './resultado';
import { nextId, getMember, can } from './base';
import { actorOf, audited } from './trilha';

// ---------- prazos (RI-4) ----------

export function addInternalDeadline(state: AppState, input: { caseId: string; title: string; dueDate: string; byId: string; at: string }): Outcome<Deadline> {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não cria prazos.'));
  if (!input.title.trim() || !input.dueDate) return same(state, fail('invalid', 'Informe título e data.'));
  const idr = nextId(state, 'dl');
  const d: Deadline = { id: idr.id, caseId: input.caseId, kind: 'internal', status: 'confirmed', title: input.title.trim(), dueDate: input.dueDate, source: 'Criado pela equipe' };
  const s = audited({ ...idr.state, deadlines: [...state.deadlines, d] }, input.byId, input.at, 'deadline.internal_created', 'deadline', d.id, `Prazo interno "${d.title}"`);
  return { state: s, result: ok(d) };
}

/** Prazo processual só vira confirmado por pessoa. Candidato vindo de fonte automática nunca se autoconfirma. */
export function decideDeadline(state: AppState, input: { deadlineId: string; decision: 'confirm' | 'discard'; byId: string; at: string }): Outcome {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'work_case')) return same(state, fail('ai_actor', 'Prazo processual é confirmado por uma pessoa.'));
  const d = state.deadlines.find((x) => x.id === input.deadlineId);
  if (!d) return same(state, fail('not_found', 'Prazo não encontrado.'));
  if (d.status !== 'candidate') return same(state, fail('conflict', 'Só candidato pode ser confirmado ou descartado.'));
  const status = input.decision === 'confirm' ? ('confirmed' as const) : ('discarded' as const);
  const s = audited({ ...state, deadlines: state.deadlines.map((x) => (x.id === d.id ? { ...x, status } : x)) }, input.byId, input.at, input.decision === 'confirm' ? 'deadline.confirmed' : 'deadline.discarded', 'deadline', d.id, `Prazo "${d.title}" ${input.decision === 'confirm' ? 'confirmado' : 'descartado'}`);
  return { state: s, result: ok(undefined) };
}
/** Ajusta a data de um prazo CANDIDATO antes de confirmar (TLA-ADV-011). Continua candidato: confirmar é outro ato (RI-4). */
export function adjustCandidateDeadline(state: AppState, input: { deadlineId: string; dueDate: string; byId: string; at: string }): Outcome {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'work_case')) return same(state, fail('ai_actor', 'Só uma pessoa ajusta o prazo.'));
  const d = state.deadlines.find((x) => x.id === input.deadlineId);
  if (!d) return same(state, fail('not_found', 'Prazo não encontrado.'));
  if (d.status !== 'candidate') return same(state, fail('conflict', 'Só candidato pode ter a data ajustada.'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return same(state, fail('invalid', 'Informe uma data válida.'));
  const s = audited({ ...state, deadlines: state.deadlines.map((x) => (x.id === d.id ? { ...x, dueDate: input.dueDate } : x)) }, input.byId, input.at, 'deadline.adjusted', 'deadline', d.id, `Data do candidato "${d.title}" ajustada para ${input.dueDate}`);
  return { state: s, result: ok(undefined) };
}
