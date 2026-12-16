import { readiness } from '../../domain/rules';
import type { ActorType, AppState, AuditEvent, ChecklistTemplateItem, Member } from '../../domain/types';

/**
 * Lógica PURA das telas do administrador (sem React, sem CSS): filtros da auditoria, CSV, indicadores e onboarding.
 * Testada em web/tests/admin-*.test.ts. Nada aqui grava estado: gravar é sempre por regra de domain/rules.ts.
 */

// ---------- auditoria (TLA-ADM-009) ----------

export interface AuditFilters {
  /** Id do ator ('' = todos). Inclui 'ai' e 'system'. */
  actorId: string;
  /** Tipo de ator ('' = todos). */
  actorType: ActorType | '';
  objectType: string;
  action: string;
  /** Datas inclusivas no formato AAAA-MM-DD, no fuso de São Luís. '' = sem limite. */
  from: string;
  to: string;
}

export const EMPTY_AUDIT_FILTERS: AuditFilters = { actorId: '', actorType: '', objectType: '', action: '', from: '', to: '' };

export const ACTOR_TYPE_LABEL: Record<ActorType, string> = { human: 'Pessoa', ai: 'IA', system: 'Sistema' };

/** Data (AAAA-MM-DD) do instante no fuso de São Luís, para o filtro de período bater com o que a tela exibe. */
export function dateKey(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });
}

export function filterAudit(events: AuditEvent[], f: AuditFilters): AuditEvent[] {
  return events.filter((e) => {
    if (f.actorId && e.actorId !== f.actorId) return false;
    if (f.actorType && e.actorType !== f.actorType) return false;
    if (f.objectType && e.objectType !== f.objectType) return false;
    if (f.action && e.action !== f.action) return false;
    if (f.from || f.to) {
      const d = dateKey(e.at);
      if (f.from && d < f.from) return false;
      if (f.to && d > f.to) return false;
    }
    return true;
  });
}

export function distinct(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Nome exibível do ator: pessoa pelo cadastro; "ai" e "system" têm rótulo próprio. */
export function actorName(members: Member[], e: Pick<AuditEvent, 'actorId' | 'actorType'>): string {
  if (e.actorType === 'ai') return 'IA (assistente)';
  if (e.actorType === 'system') return 'Sistema';
  return members.find((m) => m.id === e.actorId)?.name ?? e.actorId;
}

/** Escapa um campo CSV (RFC 4180) e neutraliza fórmula de planilha (campo que começa com = + - @ vira texto). */
export function csvEscape(value: string | number): string {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const AUDIT_CSV_HEADER = ['seq', 'data_hora_utc', 'ator', 'tipo_ator', 'acao', 'tipo_objeto', 'id_objeto', 'resumo', 'hash_anterior', 'hash'] as const;

export function auditToCsv(events: AuditEvent[], members: Member[]): string {
  const rows = events.map((e) => [e.seq, e.at, actorName(members, e), ACTOR_TYPE_LABEL[e.actorType], e.action, e.objectType, e.objectId, e.summary, e.prevHash, e.hash]);
  return [AUDIT_CSV_HEADER.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n') + '\r\n';
}

// ---------- indicadores (TLA-ADM-008) ----------

export interface LawyerIndicator {
  memberId: string;
  name: string;
  totalCases: number;
  openCases: number;
  /** Média de dias sem movimento dos casos abertos (null se não há caso aberto). */
  avgIdleDays: number | null;
  /** Média do Índice de Preparação dos casos abertos (null se não há caso aberto). */
  avgReadiness: number | null;
}

export interface TeamIndicator {
  totalCases: number;
  openCases: number;
  avgIdleDays: number | null;
  avgReadiness: number | null;
}

const avg = (xs: number[]): number | null => (xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10);

export function teamIndicator(state: AppState): TeamIndicator {
  const open = state.cases.filter((c) => c.stage !== 'closed');
  return {
    totalCases: state.cases.length,
    openCases: open.length,
    avgIdleDays: avg(open.map((c) => c.idleDays)),
    avgReadiness: avg(open.map((c) => readiness(state, c.id).score)),
  };
}

/** Uma linha por pessoa que tem casos. Ordem ALFABÉTICA de propósito: sem ranking (REQ-UX-023). */
export function indicatorsByLawyer(state: AppState): LawyerIndicator[] {
  const ids = [...new Set(state.cases.map((c) => c.responsibleId))];
  return ids
    .map((id) => {
      const mine = state.cases.filter((c) => c.responsibleId === id);
      const open = mine.filter((c) => c.stage !== 'closed');
      return {
        memberId: id,
        name: state.members.find((m) => m.id === id)?.name ?? id,
        totalCases: mine.length,
        openCases: open.length,
        avgIdleDays: avg(open.map((c) => c.idleDays)),
        avgReadiness: avg(open.map((c) => readiness(state, c.id).score)),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

// ---------- onboarding (TLA-ADM-016) ----------

export interface OnboardingStep {
  id: string;
  label: string;
  done: boolean;
  detail: string;
  to: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function onboardingSteps(state: AppState): OnboardingStep[] {
  const enabled = state.templates.filter((t) => state.tenant.enabledTemplateIds.includes(t.id));
  const team = state.members.filter((m) => m.role !== 'ops' && m.active);
  const approvers = team.filter((m) => m.canApprove && m.role !== 'apo');
  const ready = enabled.filter((t) => t.checklist.some((i) => i.isRequired) && t.steps.some((s) => s.requiresApproval));
  return [
    { id: 'identidade', label: 'Identidade do escritório', done: state.tenant.name.trim().length > 0, detail: state.tenant.name.trim() || 'Nome ainda não informado.', to: '/admin/escritorio' },
    { id: 'tipos', label: 'Tipos de caso habilitados', done: enabled.length > 0, detail: enabled.length > 0 ? plural(enabled.length, 'tipo habilitado pela plataforma.', 'tipos habilitados pela plataforma.') : 'Nenhum tipo habilitado. Solicite a habilitação ao suporte.', to: '/admin/especialidades' },
    { id: 'usuarios', label: 'Usuários do escritório', done: team.length >= 2, detail: plural(team.length, 'pessoa ativa.', 'pessoas ativas.'), to: '/admin/usuarios' },
    { id: 'permissoes', label: 'Permissões de aprovação', done: approvers.length > 0, detail: approvers.length > 0 ? plural(approvers.length, 'pessoa pode aprovar minuta.', 'pessoas podem aprovar minuta.') : 'Ninguém pode aprovar minuta ainda.', to: '/admin/usuarios' },
    { id: 'modelos', label: 'Fluxos e checklists dos modelos', done: enabled.length > 0 && ready.length === enabled.length, detail: `${ready.length} de ${enabled.length} com checklist obrigatório e etapa de aprovação formal.`, to: '/admin/especialidades' },
    { id: 'cliente', label: 'Primeiro cliente', done: state.clients.length > 0, detail: plural(state.clients.length, 'cliente cadastrado.', 'clientes cadastrados.'), to: '/casos' },
    { id: 'piloto', label: 'Caso piloto', done: state.cases.length > 0, detail: plural(state.cases.length, 'caso criado.', 'casos criados.'), to: '/casos' },
  ];
}

// ---------- checklist (TLA-ADM-010) ----------

/** "Nome, CPF\nData" vira ["Nome","CPF","Data"]: separa por vírgula ou linha, tira vazios e repetidos. */
export function parseFields(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const v = raw.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function newChecklistItem(existing: ChecklistTemplateItem[]): ChecklistTemplateItem {
  let n = existing.length + 1;
  while (existing.some((i) => i.id === `ck${n}`)) n++;
  return { id: `ck${n}`, docType: 'outro', name: '', isRequired: true, instructions: '', expectedFields: [] };
}
