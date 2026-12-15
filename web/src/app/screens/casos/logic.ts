import type { AppState, AuditEvent, Case, CaseStage, Client, Deadline, DeadlineKind as DomainDeadlineKind, Member, RequestItemStatus, RequestStatus, WorkflowTemplate } from '../../domain/types';
import { readiness } from '../../domain/rules';
import type { DeadlineKind, DeadlineUrgency, StatusTone } from '../../../components';

/** Lógica PURA da área "casos" (sem React, sem CSS): testável em node. Nada aqui decide regra de negócio do domínio. */

export const STAGE_LABEL: Record<CaseStage, string> = {
  intake: 'Recebido',
  awaiting_documents: 'Aguardando documentos',
  document_analysis: 'Análise documental',
  legal_analysis: 'Análise jurídica',
  drafting: 'Elaboração do dossiê',
  professional_review: 'Revisão do advogado',
  ready_to_file: 'Pronto para protocolo',
  closed: 'Encerrado',
};

export const STAGE_TONE: Record<CaseStage, StatusTone> = {
  intake: 'neutral',
  awaiting_documents: 'warning',
  document_analysis: 'info',
  legal_analysis: 'info',
  drafting: 'info',
  professional_review: 'info',
  ready_to_file: 'success',
  closed: 'neutral',
};

export const ITEM_STATUS_LABEL: Record<RequestItemStatus, string> = {
  pending: 'Pendente',
  received: 'Recebido',
  under_review: 'Em conferência',
  approved: 'Aprovado',
  rejected: 'Reenvio solicitado',
  waived: 'Dispensado',
};

export const ITEM_STATUS_TONE: Record<RequestItemStatus, StatusTone> = {
  pending: 'warning',
  received: 'info',
  under_review: 'info',
  approved: 'success',
  rejected: 'danger',
  waived: 'neutral',
};

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  draft: 'Rascunho: ainda não enviada ao cliente',
  sent: 'Enviada ao cliente',
  partial: 'Atendida em parte',
  complete: 'Completa',
  overdue: 'Atrasada',
  canceled: 'Cancelada',
};

export const REQUEST_STATUS_TONE: Record<RequestStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'info',
  partial: 'warning',
  complete: 'success',
  overdue: 'danger',
  canceled: 'neutral',
};

export const isActive = (c: Case): boolean => c.stage !== 'closed';

export interface CaseRow {
  kase: Case;
  client: Client | undefined;
  responsible: Member | undefined;
  template: WorkflowTemplate | undefined;
  specialtyId: string | undefined;
  specialtyName: string;
  /** Itens OBRIGATÓRIOS ainda pendentes ou com reenvio solicitado. */
  missing: number;
  /** Itens com reenvio solicitado (subconjunto dos faltantes). */
  rejected: number;
  /** Itens recebidos aguardando conferência de pessoa. */
  inReview: number;
  /** Prazos processuais candidatos esperando confirmação humana (RI-4). */
  candidates: number;
  /** Índice de Preparação (RI-6): vem de readiness(), nunca recalculado aqui. */
  readiness: number;
}

export function buildRows(state: AppState): CaseRow[] {
  return state.cases.map((kase) => {
    const template = state.templates.find((t) => t.id === kase.templateId);
    const specialtyId = template?.specialtyId;
    const items = state.requests.filter((r) => r.caseId === kase.id && r.status !== 'canceled').flatMap((r) => r.items);
    const required = items.filter((i) => i.isRequired);
    return {
      kase,
      client: state.clients.find((c) => c.id === kase.clientId),
      responsible: state.members.find((m) => m.id === kase.responsibleId),
      template,
      specialtyId,
      specialtyName: state.specialties.find((s) => s.id === specialtyId)?.name ?? 'Sem especialidade',
      missing: required.filter((i) => i.status === 'pending' || i.status === 'rejected').length,
      rejected: items.filter((i) => i.status === 'rejected').length,
      inReview: items.filter((i) => i.status === 'received' || i.status === 'under_review').length,
      candidates: state.deadlines.filter((d) => d.caseId === kase.id && d.kind === 'procedural' && d.status === 'candidate').length,
      readiness: readiness(state, kase.id).score,
    };
  });
}

/**
 * Ordem da carteira: casos ativos antes dos encerrados; depois mais itens faltantes, mais dias parado,
 * e por fim o código (estável). A prioridade é por PENDÊNCIA operacional, nunca por mérito.
 */
export function sortByPriority(rows: CaseRow[]): CaseRow[] {
  return [...rows].sort((a, b) => {
    const closed = Number(!isActive(a.kase)) - Number(!isActive(b.kase));
    if (closed !== 0) return closed;
    if (b.missing !== a.missing) return b.missing - a.missing;
    if (b.kase.idleDays !== a.kase.idleDays) return b.kase.idleDays - a.kase.idleDays;
    return a.kase.code.localeCompare(b.kase.code);
  });
}

export type StatusFilter = 'active' | 'all' | CaseStage;

export interface CaseFilters {
  status: StatusFilter;
  responsibleId: string;
  specialtyId: string;
  clientId: string;
}

export const ALL = 'all';
export const NO_FILTERS: CaseFilters = { status: 'active', responsibleId: ALL, specialtyId: ALL, clientId: ALL };

export function filterRows(rows: CaseRow[], f: CaseFilters): CaseRow[] {
  return rows.filter((r) => {
    if (f.status === 'active' && !isActive(r.kase)) return false;
    if (f.status !== 'active' && f.status !== 'all' && r.kase.stage !== f.status) return false;
    if (f.responsibleId !== ALL && r.kase.responsibleId !== f.responsibleId) return false;
    if (f.specialtyId !== ALL && r.specialtyId !== f.specialtyId) return false;
    if (f.clientId !== ALL && r.kase.clientId !== f.clientId) return false;
    return true;
  });
}

/** Regra do tipo de caso (decisão da fundadora): os tipos vêm do que a PLATAFORMA habilitou; sem classificação por IA. */
export type TemplateChoice =
  | { mode: 'none' }
  | { mode: 'fixed'; template: WorkflowTemplate }
  | { mode: 'choose'; options: WorkflowTemplate[] };

export function resolveTemplateChoice(state: Pick<AppState, 'tenant' | 'templates'>): TemplateChoice {
  const options = state.tenant.enabledTemplateIds.map((id) => state.templates.find((t) => t.id === id)).filter((t): t is WorkflowTemplate => t !== undefined);
  const [only] = options;
  if (options.length === 0 || !only) return { mode: 'none' };
  if (options.length === 1) return { mode: 'fixed', template: only };
  return { mode: 'choose', options };
}

/** Advogados ativos que podem ser responsáveis por um caso. */
export const responsibleCandidates = (state: AppState): Member[] => state.members.filter((m) => m.active && m.role === 'adv');

export function suggestTitle(template: WorkflowTemplate | undefined, client: Client | undefined): string {
  if (!template || !client) return '';
  return `${template.name}: ${client.name}`;
}

/** Eventos da trilha que pertencem ao caso (o próprio caso, solicitações, documentos, fatos, minutas e prazos dele). */
export function caseAuditEvents(state: AppState, caseId: string): AuditEvent[] {
  const ids = new Set<string>([caseId]);
  for (const r of state.requests) if (r.caseId === caseId) ids.add(r.id);
  for (const d of state.documents) if (d.caseId === caseId) ids.add(d.id);
  for (const f of state.facts) if (f.caseId === caseId) ids.add(f.id);
  for (const d of state.drafts) if (d.caseId === caseId) ids.add(d.id);
  for (const d of state.deadlines) if (d.caseId === caseId) ids.add(d.id);
  return state.audit.filter((e) => ids.has(e.objectId)).sort((a, b) => b.seq - a.seq);
}

export function deadlineKind(d: Pick<Deadline, 'kind' | 'status'>): DeadlineKind {
  if (d.kind === 'internal') return 'internal';
  return d.status === 'candidate' ? 'procedural-candidate' : 'procedural-confirmed';
}

const DAY = 86_400_000;
const utcDay = (iso: string): number => {
  const d = new Date(iso);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

export function urgencyOf(dueDate: string, now: Date): DeadlineUrgency {
  const days = Math.round((utcDay(dueDate) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days <= 7) return 'soon';
  return 'normal';
}

export const longDate = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Prazos que a tela mostra: só confirmados e candidatos (descartados ficam fora), por data. */
export function visibleDeadlines(state: AppState, caseId: string, kind: DomainDeadlineKind): Deadline[] {
  return state.deadlines
    .filter((d) => d.caseId === caseId && d.kind === kind && d.status !== 'discarded')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export const memberName = (state: AppState, id: string): string => {
  if (id === 'ai') return 'IA (sugestão)';
  if (id === 'system') return 'Sistema';
  return state.members.find((m) => m.id === id)?.name ?? 'Pessoa removida';
};
