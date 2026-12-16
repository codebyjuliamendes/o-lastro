import type { DeadlineKind as BadgeKind, DeadlineUrgency } from '../../../components';
import type { AppState, Deadline } from '../../domain/types';

/**
 * Lógica pura de agenda e prazos (TLA-ADV-008/011, TLA-ADM-007). RI-4: prazo processual só existe como CANDIDATO ou
 * CONFIRMADO POR PESSOA; interno e processual vivem em listas separadas.
 */

const dayOf = (iso: string): string => iso.slice(0, 10);
const addDay = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function urgencyOf(dueDate: string, nowIso: string): DeadlineUrgency {
  const due = dayOf(dueDate);
  const today = dayOf(nowIso);
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due <= addDay(today, 3)) return 'soon';
  return 'normal';
}

export function badgeKind(d: Pick<Deadline, 'kind' | 'status'>): BadgeKind {
  if (d.kind === 'internal') return 'internal';
  return d.status === 'candidate' ? 'procedural-candidate' : 'procedural-confirmed';
}

/** Data por extenso em PT-BR (ex.: "quinta-feira, 14 de janeiro de 2027"), no fuso UTC da data de vencimento. */
export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

const byDate = (a: Deadline, b: Deadline): number => (a.dueDate === b.dueDate ? a.title.localeCompare(b.title, 'pt-BR') : a.dueDate < b.dueDate ? -1 : 1);

export interface Scope {
  /** Só prazos de casos sob a responsabilidade desta pessoa. */
  onlyResponsibleId?: string;
}

function inScope(state: AppState, d: Deadline, scope: Scope): boolean {
  if (!scope.onlyResponsibleId) return true;
  return state.cases.find((c) => c.id === d.caseId)?.responsibleId === scope.onlyResponsibleId;
}

/** Agenda: só CONFIRMADOS (internos e processuais), em ordem de data. Candidato nunca entra na agenda. */
export function agendaItems(state: AppState, scope: Scope = {}): Deadline[] {
  return state.deadlines.filter((d) => d.status === 'confirmed' && inScope(state, d, scope)).sort(byDate);
}

export function groupByDate(items: Deadline[]): { date: string; items: Deadline[] }[] {
  const out: { date: string; items: Deadline[] }[] = [];
  for (const d of items) {
    const last = out[out.length - 1];
    if (last && last.date === d.dueDate) last.items.push(d);
    else out.push({ date: d.dueDate, items: [d] });
  }
  return out;
}

/** Caixa de candidatos: qualquer fonte, ainda sem decisão humana. */
export function candidateItems(state: AppState, scope: Scope = {}): Deadline[] {
  return state.deadlines.filter((d) => d.status === 'candidate' && inScope(state, d, scope)).sort(byDate);
}

/** Lista INTERNA: prazos internos confirmados. */
export function internalList(state: AppState, scope: Scope = {}): Deadline[] {
  return state.deadlines.filter((d) => d.kind === 'internal' && d.status !== 'discarded' && inScope(state, d, scope)).sort(byDate);
}

/** Lista PROCESSUAL: somente confirmados e candidatos (descartados saem). */
export function proceduralList(state: AppState, scope: Scope = {}): Deadline[] {
  return state.deadlines.filter((d) => d.kind === 'procedural' && d.status !== 'discarded' && inScope(state, d, scope)).sort(byDate);
}
