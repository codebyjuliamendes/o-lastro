import type { AppState, Deadline, Draft, Member } from '../../domain/types';
import { buildRows, isActive, urgencyOf, type CaseRow } from '../casos/logic';

/** Lógica pura do dashboard (sem React): testável em node. */

export type AlertTone = 'danger' | 'warning' | 'info';
export interface DashAlert {
  id: string;
  tone: AlertTone;
  text: string;
  caseId: string;
  tab: string;
}

export interface DeadlineEntry {
  deadline: Deadline;
  row: CaseRow;
  urgency: ReturnType<typeof urgencyOf>;
}

export interface DraftEntry {
  draft: Draft;
  row: CaseRow;
}

export interface CarteiraSummary {
  member: Member;
  active: number;
  missing: number;
  avgReadiness: number;
}

export interface DashboardData {
  scope: 'office' | 'mine';
  rows: CaseRow[];
  alerts: DashAlert[];
  awaitingDocs: CaseRow[];
  draftsInReview: DraftEntry[];
  deadlines: DeadlineEntry[];
  carteiras: CarteiraSummary[];
  counts: { active: number; awaitingDocs: number; draftsInReview: number; deadlinesSoon: number };
}

const TONE_ORDER: Record<AlertTone, number> = { danger: 0, warning: 1, info: 2 };
export const IDLE_ALERT_DAYS = 5;

/** Administração e apoio veem o escritório; advogado vê os casos pelos quais responde. */
export function scopeFor(me: Pick<Member, 'role'>): 'office' | 'mine' {
  return me.role === 'adv' ? 'mine' : 'office';
}

export function buildDashboard(state: AppState, me: Pick<Member, 'id' | 'role'>, now: Date): DashboardData {
  const scope = scopeFor(me);
  const all = buildRows(state).filter((r) => isActive(r.kase));
  const rows = scope === 'mine' ? all.filter((r) => r.kase.responsibleId === me.id) : all;
  const byId = new Map(rows.map((r) => [r.kase.id, r]));

  const deadlines: DeadlineEntry[] = state.deadlines
    .filter((d) => d.status !== 'discarded' && byId.has(d.caseId))
    .map((deadline) => ({ deadline, row: byId.get(deadline.caseId)!, urgency: urgencyOf(deadline.dueDate, now) }))
    .sort((a, b) => a.deadline.dueDate.localeCompare(b.deadline.dueDate));

  const alerts: DashAlert[] = [];
  for (const e of deadlines) {
    const d = e.deadline;
    if (d.status === 'candidate') {
      alerts.push({ id: `cand_${d.id}`, tone: 'warning', text: `Candidato a prazo processual aguardando confirmação: "${d.title}" (caso ${e.row.kase.code}).`, caseId: d.caseId, tab: 'prazos' });
    } else if (e.urgency === 'overdue') {
      alerts.push({ id: `late_${d.id}`, tone: 'danger', text: `Prazo ${d.kind === 'internal' ? 'interno' : 'processual'} vencido: "${d.title}" (caso ${e.row.kase.code}).`, caseId: d.caseId, tab: 'prazos' });
    } else if (e.urgency === 'today') {
      alerts.push({ id: `today_${d.id}`, tone: 'danger', text: `Prazo ${d.kind === 'internal' ? 'interno' : 'processual'} vence hoje: "${d.title}" (caso ${e.row.kase.code}).`, caseId: d.caseId, tab: 'prazos' });
    }
  }
  for (const r of rows) {
    if (r.rejected > 0) alerts.push({ id: `rej_${r.kase.id}`, tone: 'warning', text: `${r.rejected} ${r.rejected === 1 ? 'documento aguarda' : 'documentos aguardam'} reenvio do cliente (caso ${r.kase.code}).`, caseId: r.kase.id, tab: 'solicitacoes' });
    const flagged = state.documents.filter((d) => d.caseId === r.kase.id && d.flaggedHiddenText).length;
    if (flagged > 0) alerts.push({ id: `hid_${r.kase.id}`, tone: 'warning', text: `Documento com texto oculto suspeito, fora da IA, aguarda revisão (caso ${r.kase.code}).`, caseId: r.kase.id, tab: 'documentos' });
    if (r.kase.idleDays >= IDLE_ALERT_DAYS) alerts.push({ id: `idle_${r.kase.id}`, tone: 'info', text: `Caso ${r.kase.code} parado há ${r.kase.idleDays} dias.`, caseId: r.kase.id, tab: 'visao' });
  }
  alerts.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.id.localeCompare(b.id));

  const awaitingDocs = rows.filter((r) => r.missing > 0).sort((a, b) => b.missing - a.missing || b.kase.idleDays - a.kase.idleDays);
  const draftsInReview: DraftEntry[] = state.drafts
    .filter((d) => d.status === 'in_review' && byId.has(d.caseId))
    .map((draft) => ({ draft, row: byId.get(draft.caseId)! }));

  const lawyers = state.members.filter((m) => m.role === 'adv' && m.active);
  const carteiras: CarteiraSummary[] = lawyers.map((member) => {
    const mine = all.filter((r) => r.kase.responsibleId === member.id);
    return {
      member,
      active: mine.length,
      missing: mine.reduce((a, r) => a + r.missing, 0),
      avgReadiness: mine.length === 0 ? 0 : Math.round(mine.reduce((a, r) => a + r.readiness, 0) / mine.length),
    };
  });

  return {
    scope,
    rows,
    alerts,
    awaitingDocs,
    draftsInReview,
    deadlines,
    carteiras,
    counts: {
      active: rows.length,
      awaitingDocs: awaitingDocs.length,
      draftsInReview: draftsInReview.length,
      deadlinesSoon: deadlines.filter((e) => e.deadline.status === 'confirmed' && (e.urgency === 'soon' || e.urgency === 'today' || e.urgency === 'overdue')).length,
    },
  };
}
