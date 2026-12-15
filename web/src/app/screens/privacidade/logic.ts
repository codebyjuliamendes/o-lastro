import { fail, ok, type Result } from '../../domain/rules';
import type { Member, Role } from '../../domain/types';

/**
 * Privacidade e direitos do titular (mock). Regras PURAS `(estado, entrada) => { state, result, audit? }`.
 * Referências: SEC-LGPD-012/018..020/022..027, SEC-RET-001/002/007 (doc 07), REQ-WA-023, TLA-ADM-018.
 * Todo texto jurídico aqui é MINUTA sujeita a parecer jurídico (P-LGPD): prazos e padrões são sugestões a validar.
 * RI-1: atendimento de titular só por pessoa. RI-5: eliminação nunca apaga a trilha de auditoria (ela não guarda dado
 * pessoal: usa só protocolo/id) e o hash do pedido é mantido. CPF: só mascarado, o número completo nunca é guardado.
 */

export const MINUTA = 'Minuta sujeita a parecer jurídico (P-LGPD). Prazos, bases legais e períodos são sugestões a validar pelo escritório com assessoria especializada.';
export const DSR_DAYS = 15;
const DAY_MS = 86_400_000;

// ---------- tipos ----------

export type RequestType = 'acesso' | 'correcao' | 'eliminacao' | 'portabilidade' | 'revogacao';
export type RequestStatus = 'recebido' | 'em_analise' | 'aguardando_titular' | 'atendido' | 'recusado';
export type Channel = 'portal' | 'email' | 'whatsapp' | 'presencial';

export interface TrailEntry {
  at: string;
  byId: string;
  action: string;
  note: string;
  /** Hash do evento correspondente na trilha de auditoria encadeada (RI-5). Mantido após a anonimização. */
  hash?: string;
}

export interface DsrRequest {
  id: string;
  protocol: string;
  type: RequestType;
  status: RequestStatus;
  titularId: string;
  /** Nome do titular ou 'anonimizado'. */
  titularName: string;
  /** Sempre mascarado; o número completo nunca é guardado. */
  cpfMasked: string;
  anonymized: boolean;
  anonymizedAt?: string;
  channel: Channel;
  receivedAt: string;
  dueAt: string;
  closedAt?: string;
  responsibleId: string | null;
  identityVerified: boolean;
  justification?: string;
  trail: TrailEntry[];
}

export type RetentionAction = 'eliminar' | 'anonimizar' | 'revisar' | 'preservar';
export interface RetentionRule {
  id: string;
  label: string;
  months: number | null;
  /** Mínimo permitido (ex.: obrigação de guarda; VERIFICAR). */
  minMonths: number;
  action: RetentionAction;
  enabled: boolean;
  /** Trava: política não editável (trilha de auditoria, RI-5). */
  locked: boolean;
  note: string;
  /** true = padrão sugerido pelo produto, ainda não validado pelo escritório. */
  suggested: boolean;
  validatedById?: string;
  validatedAt?: string;
}

export type LegalBasis = 'execucao_contrato' | 'exercicio_regular_direitos' | 'obrigacao_legal' | 'legitimo_interesse' | 'consentimento';
export interface Treatment {
  id: string;
  name: string;
  purpose: string;
  basis: LegalBasis;
  categories: string;
  subjects: string;
  sharing: string;
  retentionId: string;
  role: 'controlador' | 'operador';
  reviewed: boolean;
}

export type ConsentPurpose = 'whatsapp' | 'tratamento_dados' | 'ciencia_ia';
export interface Consent {
  id: string;
  titularId: string;
  titularName: string;
  cpfMasked: string;
  anonymized: boolean;
  purpose: ConsentPurpose;
  grantedAt: string;
  revokedAt?: string;
}

export type Severity = 'baixo' | 'medio' | 'alto' | 'critico';
export type IncidentStatus = 'rascunho' | 'avaliado' | 'comunicado' | 'encerrado';
export interface Incident {
  id: string;
  protocol: string;
  title: string;
  description: string;
  severity: Severity;
  detectedAt: string;
  nature: string;
  dataCategories: string;
  affectedEstimate: number | null;
  measures: string;
  risks: string;
  status: IncidentStatus;
  /** Referência de mercado: 3 dias úteis (VERIFICAR Res. CD/ANPD 15/2024). Rascunho de prazo, não afirmação legal. */
  anpdDueAt: string;
  /** Meta interna proposta (SEC-LGPD-023): aviso ao controlador em 24 h. */
  tenantNoticeDueAt: string;
  communicatedAt?: string;
  closedNote?: string;
  trail: TrailEntry[];
}

export interface PrivState {
  seq: number;
  requests: DsrRequest[];
  retention: RetentionRule[];
  legalHold: { active: boolean; reason: string; byId?: string; at?: string };
  ropa: Treatment[];
  consents: Consent[];
  incidents: Incident[];
}

export interface Actor {
  id: string;
  role: Role;
}
export interface AuditDesc {
  action: string;
  objectType: string;
  objectId: string;
  summary: string;
  ref?: { kind: 'request' | 'incident'; id: string };
}
export interface PrivOutcome<T = void> {
  state: PrivState;
  result: Result<T>;
  audit?: AuditDesc;
}

// ---------- rótulos ----------

export const TYPE_LABEL: Record<RequestType, string> = { acesso: 'Acesso', correcao: 'Correção', eliminacao: 'Eliminação', portabilidade: 'Portabilidade', revogacao: 'Revogação de consentimento' };
export const STATUS_LABEL: Record<RequestStatus, string> = { recebido: 'Recebido', em_analise: 'Em análise', aguardando_titular: 'Aguardando titular', atendido: 'Atendido', recusado: 'Recusado (com justificativa)' };
export const CHANNEL_LABEL: Record<Channel, string> = { portal: 'Portal', email: 'E-mail', whatsapp: 'WhatsApp', presencial: 'Presencial' };
export const ACTION_LABEL: Record<RetentionAction, string> = { eliminar: 'Eliminar', anonimizar: 'Anonimizar', revisar: 'Revisar manualmente', preservar: 'Preservar' };
export const BASIS_LABEL: Record<LegalBasis, string> = {
  execucao_contrato: 'Execução de contrato (a validar)',
  exercicio_regular_direitos: 'Exercício regular de direitos (a validar)',
  obrigacao_legal: 'Obrigação legal (a validar)',
  legitimo_interesse: 'Legítimo interesse (a validar)',
  consentimento: 'Consentimento',
};
export const PURPOSE_LABEL: Record<ConsentPurpose, string> = { whatsapp: 'Mensagens por WhatsApp', tratamento_dados: 'Tratamento de dados', ciencia_ia: 'Ciência sobre uso de IA' };
export const SEVERITY_LABEL: Record<Severity, string> = { baixo: 'Baixa', medio: 'Média', alto: 'Alta', critico: 'Crítica' };
export const INCIDENT_LABEL: Record<IncidentStatus, string> = { rascunho: 'Rascunho', avaliado: 'Avaliado', comunicado: 'Comunicado (registrado)', encerrado: 'Encerrado' };
export const ANON = 'anonimizado';
export const CPF_ANON = '***.***.***-**';

// ---------- utilitários ----------

export function addDays(iso: string, n: number): string {
  return new Date(new Date(iso).getTime() + n * DAY_MS).toISOString();
}

/** Soma dias úteis (sáb/dom pulados, UTC). Feriados não considerados: VERIFICAR (P-LGPD). */
export function addBusinessDays(iso: string, n: number): string {
  const d = new Date(iso);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d.toISOString();
}

export function maskCpf(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  if (d.length !== 11) return null;
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const CPF_RE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;
/** Texto livre não pode carregar CPF (logs/trilha sem dado pessoal em claro; OBS-003). */
export const hasCpf = (text: string): boolean => CPF_RE.test(text);
const FREE_TEXT_ERR = 'Não escreva CPF em campos de texto livre. Use apenas o campo próprio, que guarda o número mascarado.';

export type DeadlineState = 'ok' | 'atencao' | 'vencido' | 'encerrado_no_prazo' | 'encerrado_fora_do_prazo';
export interface Deadline {
  daysLeft: number;
  state: DeadlineState;
  label: string;
}

/** Prazo contado e exibido: dias restantes até o vencimento (arredonda para cima). Vencido quando passou do instante final. */
export function requestDeadline(r: Pick<DsrRequest, 'status' | 'dueAt' | 'closedAt'>, nowIso: string): Deadline {
  if (r.status === 'atendido' || r.status === 'recusado') {
    const onTime = !!r.closedAt && r.closedAt <= r.dueAt;
    return { daysLeft: 0, state: onTime ? 'encerrado_no_prazo' : 'encerrado_fora_do_prazo', label: onTime ? 'Encerrado no prazo' : 'Encerrado fora do prazo' };
  }
  const ms = new Date(r.dueAt).getTime() - new Date(nowIso).getTime();
  const days = Math.ceil(ms / DAY_MS);
  if (ms < 0) return { daysLeft: days, state: 'vencido', label: `Vencido há ${Math.abs(Math.floor(ms / DAY_MS))} dia(s)` };
  if (days <= 3) return { daysLeft: days, state: 'atencao', label: days === 0 ? 'Vence hoje' : `Faltam ${days} dia(s)` };
  return { daysLeft: days, state: 'ok', label: `Faltam ${days} dia(s)` };
}

export function incidentDeadline(i: Pick<Incident, 'status' | 'anpdDueAt'>, nowIso: string): { late: boolean; hoursLeft: number } {
  const ms = new Date(i.anpdDueAt).getTime() - new Date(nowIso).getTime();
  return { late: ms < 0 && (i.status === 'rascunho' || i.status === 'avaliado'), hoursLeft: Math.ceil(ms / 3_600_000) };
}

type FailCode = 'forbidden' | 'ai_actor' | 'invalid' | 'not_found' | 'conflict';
const bad = <T = void>(state: PrivState, code: FailCode, message: string): PrivOutcome<T> => ({ state, result: fail<T>(code, message) });

/** RI-1: IA e sistema nunca atendem titular. Papéis: só os listados. */
function guard(actor: Actor, roles: Role[]): { code: FailCode; message: string } | null {
  if (actor.id === 'ai' || actor.id === 'system') return { code: 'ai_actor', message: 'O atendimento de titulares é feito somente por pessoa (RI-1). IA e sistema não atendem pedidos.' };
  if (!roles.includes(actor.role)) return { code: 'forbidden', message: 'Seu papel não permite esta ação.' };
  return null;
}

const HANDLERS: Role[] = ['adm', 'adv'];

function nextProtocol(s: PrivState, prefix: string, at: string): { seq: number; protocol: string } {
  const seq = s.seq + 1;
  return { seq, protocol: `${prefix}-${at.slice(0, 4)}-${String(seq).padStart(4, '0')}` };
}

// ---------- pedidos de titulares ----------

export interface OpenRequestInput {
  type: RequestType;
  titularName: string;
  cpf: string;
  channel: Channel;
  actor: Actor;
  at: string;
}

export function openRequest(s: PrivState, i: OpenRequestInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const name = i.titularName.trim();
  if (name.length < 3) return bad(s, 'invalid', 'Informe o nome do titular.');
  if (hasCpf(name)) return bad(s, 'invalid', FREE_TEXT_ERR);
  const masked = maskCpf(i.cpf);
  if (!masked) return bad(s, 'invalid', 'Informe o CPF com 11 dígitos. Ele será guardado só mascarado.');
  const known = [...s.requests, ...s.consents].find((x) => !x.anonymized && x.titularName === name && x.cpfMasked === masked);
  const titularId = known?.titularId ?? `t_${s.seq + 1}`;
  const { seq, protocol } = nextProtocol(s, 'DSR', i.at);
  const r: DsrRequest = {
    id: `dsr_${seq}`,
    protocol,
    type: i.type,
    status: 'recebido',
    titularId,
    titularName: name,
    cpfMasked: masked,
    anonymized: false,
    channel: i.channel,
    receivedAt: i.at,
    dueAt: addDays(i.at, DSR_DAYS),
    responsibleId: null,
    identityVerified: false,
    trail: [{ at: i.at, byId: i.actor.id, action: 'recebido', note: `Pedido registrado pelo canal ${CHANNEL_LABEL[i.channel]}.` }],
  };
  return {
    state: { ...s, seq, requests: [r, ...s.requests] },
    result: ok({ id: r.id }),
    audit: { action: 'privacidade.pedido_aberto', objectType: 'pedido_titular', objectId: r.protocol, summary: `Pedido ${protocol} (${TYPE_LABEL[i.type]}) registrado; prazo ${DSR_DAYS} dias.`, ref: { kind: 'request', id: r.id } },
  };
}

function mapReq(s: PrivState, id: string, fn: (r: DsrRequest) => DsrRequest): PrivState {
  return { ...s, requests: s.requests.map((r) => (r.id === id ? fn(r) : r)) };
}
const isOpen = (r: DsrRequest) => r.status !== 'atendido' && r.status !== 'recusado';

export function assignResponsible(s: PrivState, i: { id: string; responsibleId: string; members: Member[]; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!isOpen(r)) return bad(s, 'conflict', 'Pedido já encerrado.');
  const m = i.members.find((x) => x.id === i.responsibleId);
  if (!m || !m.active || !HANDLERS.includes(m.role)) return bad(s, 'invalid', 'O responsável precisa ser uma pessoa ativa, administradora ou advogada.');
  return {
    state: mapReq(s, i.id, (x) => ({ ...x, responsibleId: m.id, trail: [...x.trail, { at: i.at, byId: i.actor.id, action: 'responsavel', note: `Responsável: ${m.name}.` }] })),
    result: ok(undefined),
    audit: { action: 'privacidade.pedido_responsavel', objectType: 'pedido_titular', objectId: r.protocol, summary: `Responsável do pedido ${r.protocol} definido (${m.id}).`, ref: { kind: 'request', id: r.id } },
  };
}

export function verifyIdentity(s: PrivState, i: { id: string; actor: Actor; at: string; note?: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!isOpen(r)) return bad(s, 'conflict', 'Pedido já encerrado.');
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  return {
    state: mapReq(s, i.id, (x) => ({ ...x, identityVerified: true, trail: [...x.trail, { at: i.at, byId: i.actor.id, action: 'identidade_verificada', note: note || 'Identidade do titular conferida.' }] })),
    result: ok(undefined),
    audit: { action: 'privacidade.pedido_identidade', objectType: 'pedido_titular', objectId: r.protocol, summary: `Identidade do titular conferida no pedido ${r.protocol}.`, ref: { kind: 'request', id: r.id } },
  };
}

const NEXT: Record<RequestStatus, RequestStatus[]> = {
  recebido: ['em_analise'],
  em_analise: ['aguardando_titular', 'atendido', 'recusado'],
  aguardando_titular: ['em_analise', 'recusado'],
  atendido: [],
  recusado: [],
};
export const nextStatuses = (st: RequestStatus): RequestStatus[] => NEXT[st];

export interface AdvanceInput {
  id: string;
  to: RequestStatus;
  actor: Actor;
  at: string;
  note?: string;
  /** Para atender eliminação: confirma que não há impedimento (obrigação legal, litígio). */
  confirmNoImpediment?: boolean;
}

export function advanceRequest(s: PrivState, i: AdvanceInput): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!NEXT[r.status].includes(i.to)) return bad(s, 'conflict', `Não é possível ir de "${STATUS_LABEL[r.status]}" para "${STATUS_LABEL[i.to]}".`);
  if (!r.responsibleId) return bad(s, 'invalid', 'Defina o responsável antes de avançar o pedido.');
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.to === 'recusado' && note.length < 10) return bad(s, 'invalid', 'Recusa exige justificativa (base legal ou impedimento), com ao menos 10 caracteres.');
  if (i.to === 'atendido') {
    if (!r.identityVerified) return bad(s, 'invalid', 'Confira a identidade do titular antes de atender o pedido.');
    if (r.type === 'eliminacao') {
      if (s.legalHold.active) return bad(s, 'conflict', 'Há bloqueio legal (legal hold) ativo. Não elimine; recuse com justificativa ou aguarde o desbloqueio.');
      if (!i.confirmNoImpediment) return bad(s, 'invalid', 'Confirme que não há impedimento de guarda (obrigação legal, litígio) antes de eliminar.');
    }
  }
  const closing = i.to === 'atendido' || i.to === 'recusado';
  const entry: TrailEntry = { at: i.at, byId: i.actor.id, action: i.to, note: note || `Estado: ${STATUS_LABEL[i.to]}.` };
  let next = mapReq(s, r.id, (x) => ({ ...x, status: i.to, closedAt: closing ? i.at : x.closedAt, justification: i.to === 'recusado' ? note : x.justification, trail: [...x.trail, entry] }));
  let summary = `Pedido ${r.protocol}: ${STATUS_LABEL[i.to]}.`;
  if (i.to === 'atendido' && r.type === 'eliminacao') {
    next = anonymizeTitular(next, r.titularId, i.at);
    summary += ' Dados do titular anonimizados; trilha de auditoria preservada.';
  }
  if (i.to === 'atendido' && r.type === 'revogacao') {
    next = { ...next, consents: next.consents.map((c) => (c.titularId === r.titularId && !c.revokedAt ? { ...c, revokedAt: i.at } : c)) };
    summary += ' Consentimentos do titular revogados.';
  }
  return { state: next, result: ok(undefined), audit: { action: `privacidade.pedido_${i.to}`, objectType: 'pedido_titular', objectId: r.protocol, summary, ref: { kind: 'request', id: r.id } } };
}

/** Eliminação: troca o identificável por 'anonimizado'. NUNCA toca a trilha de auditoria; hashes dos pedidos ficam. */
export function anonymizeTitular(s: PrivState, titularId: string, at: string): PrivState {
  return {
    ...s,
    requests: s.requests.map((r) =>
      r.titularId === titularId
        ? { ...r, titularName: ANON, cpfMasked: CPF_ANON, anonymized: true, anonymizedAt: at, trail: r.trail.map((t) => (t.note ? { ...t, note: 'conteúdo removido na anonimização' } : t)) }
        : r,
    ),
    consents: s.consents.map((c) => (c.titularId === titularId ? { ...c, titularName: ANON, cpfMasked: CPF_ANON, anonymized: true } : c)),
  };
}

/** Hashes de auditoria ligados ao pedido (para mostrar ao lado de 'anonimizado'). */
export const requestHashes = (r: DsrRequest): string[] => r.trail.flatMap((t) => (t.hash ? [t.hash] : []));

/** Liga o hash do evento de auditoria recém-gravado à última entrada de trilha do pedido/incidente. */
export function attachHash(s: PrivState, ref: { kind: 'request' | 'incident'; id: string }, hash: string): PrivState {
  const tag = (trail: TrailEntry[]): TrailEntry[] => (trail.length ? [...trail.slice(0, -1), { ...trail[trail.length - 1]!, hash }] : trail);
  return ref.kind === 'request'
    ? { ...s, requests: s.requests.map((r) => (r.id === ref.id ? { ...r, trail: tag(r.trail) } : r)) }
    : { ...s, incidents: s.incidents.map((x) => (x.id === ref.id ? { ...x, trail: tag(x.trail) } : x)) };
}

// ---------- retenção ----------

export interface RetentionPatch {
  id: string;
  months?: number;
  action?: RetentionAction;
  enabled?: boolean;
  actor: Actor;
  at: string;
}

export function updateRetention(s: PrivState, i: RetentionPatch): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const rule = s.retention.find((x) => x.id === i.id);
  if (!rule) return bad(s, 'not_found', 'Classe de dado não encontrada.');
  if (rule.locked) return bad(s, 'forbidden', 'A trilha de auditoria não é editável aqui: ela acompanha a retenção do caso e não é eliminada por pedido de titular (RI-5).');
  if (i.months !== undefined) {
    if (!Number.isInteger(i.months) || i.months < 1 || i.months > 600) return bad(s, 'invalid', 'Período inválido: use meses inteiros de 1 a 600.');
    if (i.months < rule.minMonths) return bad(s, 'invalid', `Período abaixo do mínimo sugerido (${rule.minMonths} meses) para esta classe. Valide com assessoria jurídica (P-LGPD).`);
  }
  if (i.action === 'preservar') return bad(s, 'invalid', 'Ação "preservar" é reservada à trilha de auditoria.');
  const patched: RetentionRule = {
    ...rule,
    months: i.months ?? rule.months,
    action: i.action ?? rule.action,
    enabled: i.enabled ?? rule.enabled,
    suggested: false,
    validatedById: i.actor.id,
    validatedAt: i.at,
  };
  return {
    state: { ...s, retention: s.retention.map((x) => (x.id === rule.id ? patched : x)) },
    result: ok(undefined),
    audit: { action: 'privacidade.retencao_alterada', objectType: 'politica_retencao', objectId: rule.id, summary: `Retenção de "${rule.label}": ${patched.months} meses, ${ACTION_LABEL[patched.action]}, ${patched.enabled ? 'ativa' : 'inativa'}.` },
  };
}

export function setLegalHold(s: PrivState, i: { active: boolean; reason: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const reason = i.reason.trim();
  if (i.active && reason.length < 10) return bad(s, 'invalid', 'Informe o motivo do bloqueio (ao menos 10 caracteres), sem dados pessoais.');
  if (hasCpf(reason)) return bad(s, 'invalid', FREE_TEXT_ERR);
  return {
    state: { ...s, legalHold: { active: i.active, reason: i.active ? reason : '', byId: i.actor.id, at: i.at } },
    result: ok(undefined),
    audit: { action: i.active ? 'privacidade.legal_hold_ativado' : 'privacidade.legal_hold_removido', objectType: 'politica_retencao', objectId: 'legal_hold', summary: i.active ? 'Bloqueio legal de eliminação ativado.' : 'Bloqueio legal de eliminação removido.' },
  };
}

// ---------- RoPA ----------

export interface TreatmentInput {
  name: string;
  purpose: string;
  basis: LegalBasis;
  categories: string;
  subjects: string;
  sharing: string;
  retentionId: string;
  role: 'controlador' | 'operador';
  actor: Actor;
  at: string;
}

export function addTreatment(s: PrivState, i: TreatmentInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  if (!i.name.trim() || !i.purpose.trim() || !i.categories.trim() || !i.subjects.trim()) return bad(s, 'invalid', 'Preencha nome, finalidade, categorias de dados e titulares.');
  if (!s.retention.some((r) => r.id === i.retentionId)) return bad(s, 'invalid', 'Escolha uma classe de retenção existente.');
  if ([i.name, i.purpose, i.categories, i.subjects, i.sharing].some(hasCpf)) return bad(s, 'invalid', FREE_TEXT_ERR);
  const seq = s.seq + 1;
  const t: Treatment = { id: `rp_${seq}`, name: i.name.trim(), purpose: i.purpose.trim(), basis: i.basis, categories: i.categories.trim(), subjects: i.subjects.trim(), sharing: i.sharing.trim() || 'Sem compartilhamento informado', retentionId: i.retentionId, role: i.role, reviewed: false };
  return { state: { ...s, seq, ropa: [...s.ropa, t] }, result: ok({ id: t.id }), audit: { action: 'privacidade.ropa_adicionado', objectType: 'registro_tratamento', objectId: t.id, summary: `Tratamento "${t.name}" adicionado ao registro (rascunho).` } };
}

export function markTreatmentReviewed(s: PrivState, i: { id: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const t = s.ropa.find((x) => x.id === i.id);
  if (!t) return bad(s, 'not_found', 'Tratamento não encontrado.');
  return { state: { ...s, ropa: s.ropa.map((x) => (x.id === i.id ? { ...x, reviewed: true } : x)) }, result: ok(undefined), audit: { action: 'privacidade.ropa_revisado', objectType: 'registro_tratamento', objectId: t.id, summary: `Tratamento "${t.name}" marcado como revisado pelo escritório (não é parecer jurídico).` } };
}

// ---------- consentimentos ----------

export function revokeConsent(s: PrivState, i: { id: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const c = s.consents.find((x) => x.id === i.id);
  if (!c) return bad(s, 'not_found', 'Consentimento não encontrado.');
  if (c.revokedAt) return bad(s, 'conflict', 'Consentimento já revogado.');
  return { state: { ...s, consents: s.consents.map((x) => (x.id === i.id ? { ...x, revokedAt: i.at } : x)) }, result: ok(undefined), audit: { action: 'privacidade.consentimento_revogado', objectType: 'consentimento', objectId: c.id, summary: `Consentimento (${PURPOSE_LABEL[c.purpose]}) revogado.` } };
}

// ---------- incidentes (rascunho) ----------

export interface IncidentInput {
  title: string;
  description: string;
  severity: Severity;
  detectedAt: string;
  actor: Actor;
  at: string;
}

export function draftIncident(s: PrivState, i: IncidentInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  if (i.title.trim().length < 5 || i.description.trim().length < 10) return bad(s, 'invalid', 'Informe título e descrição do que aconteceu (sem dados pessoais).');
  if (hasCpf(i.title) || hasCpf(i.description)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (Number.isNaN(new Date(i.detectedAt).getTime())) return bad(s, 'invalid', 'Informe quando o incidente foi percebido.');
  if (i.detectedAt > i.at) return bad(s, 'invalid', 'A data de ciência não pode estar no futuro.');
  const { seq, protocol } = nextProtocol(s, 'INC', i.at);
  const inc: Incident = {
    id: `inc_${seq}`,
    protocol,
    title: i.title.trim(),
    description: i.description.trim(),
    severity: i.severity,
    detectedAt: i.detectedAt,
    nature: '',
    dataCategories: '',
    affectedEstimate: null,
    measures: '',
    risks: '',
    status: 'rascunho',
    anpdDueAt: addBusinessDays(i.detectedAt, 3),
    tenantNoticeDueAt: addDays(i.detectedAt, 1),
    trail: [{ at: i.at, byId: i.actor.id, action: 'rascunho', note: 'Rascunho de relatório criado.' }],
  };
  return { state: { ...s, seq, incidents: [inc, ...s.incidents] }, result: ok({ id: inc.id }), audit: { action: 'privacidade.incidente_rascunho', objectType: 'incidente', objectId: protocol, summary: `Rascunho de incidente ${protocol} (gravidade ${SEVERITY_LABEL[i.severity]}).`, ref: { kind: 'incident', id: inc.id } } };
}

export interface IncidentPatch {
  id: string;
  nature?: string;
  dataCategories?: string;
  affectedEstimate?: number | null;
  measures?: string;
  risks?: string;
  actor: Actor;
  at: string;
}

export function updateIncident(s: PrivState, i: IncidentPatch): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const inc = s.incidents.find((x) => x.id === i.id);
  if (!inc) return bad(s, 'not_found', 'Incidente não encontrado.');
  if (inc.status === 'comunicado' || inc.status === 'encerrado') return bad(s, 'conflict', 'Relatório já comunicado ou encerrado: não é editável (correção vira novo registro).');
  if ([i.nature, i.dataCategories, i.measures, i.risks].some((t) => t !== undefined && hasCpf(t))) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.affectedEstimate !== undefined && i.affectedEstimate !== null && (!Number.isInteger(i.affectedEstimate) || i.affectedEstimate < 0)) return bad(s, 'invalid', 'Quantidade de titulares afetados inválida.');
  const next: Incident = {
    ...inc,
    nature: i.nature ?? inc.nature,
    dataCategories: i.dataCategories ?? inc.dataCategories,
    affectedEstimate: i.affectedEstimate === undefined ? inc.affectedEstimate : i.affectedEstimate,
    measures: i.measures ?? inc.measures,
    risks: i.risks ?? inc.risks,
    trail: [...inc.trail, { at: i.at, byId: i.actor.id, action: 'editado', note: 'Campos do relatório atualizados.' }],
  };
  return { state: { ...s, incidents: s.incidents.map((x) => (x.id === inc.id ? next : x)) }, result: ok(undefined), audit: { action: 'privacidade.incidente_editado', objectType: 'incidente', objectId: inc.protocol, summary: `Relatório ${inc.protocol} atualizado.`, ref: { kind: 'incident', id: inc.id } } };
}

export function advanceIncident(s: PrivState, i: { id: string; to: IncidentStatus; actor: Actor; at: string; note?: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const inc = s.incidents.find((x) => x.id === i.id);
  if (!inc) return bad(s, 'not_found', 'Incidente não encontrado.');
  const allowed: Record<IncidentStatus, IncidentStatus[]> = { rascunho: ['avaliado'], avaliado: ['comunicado', 'encerrado'], comunicado: ['encerrado'], encerrado: [] };
  if (!allowed[inc.status].includes(i.to)) return bad(s, 'conflict', `Não é possível ir de "${INCIDENT_LABEL[inc.status]}" para "${INCIDENT_LABEL[i.to]}".`);
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.to === 'avaliado' && (!inc.nature.trim() || !inc.dataCategories.trim())) return bad(s, 'invalid', 'Para avaliar, preencha a natureza do incidente e as categorias de dados envolvidas.');
  if (i.to === 'comunicado' && (!inc.measures.trim() || !inc.risks.trim())) return bad(s, 'invalid', 'Para registrar a comunicação, preencha medidas adotadas e riscos aos titulares.');
  if (i.to === 'encerrado' && inc.status === 'avaliado' && note.length < 10) return bad(s, 'invalid', 'Encerrar sem comunicar exige justificativa registrada (ex.: avaliação de que não há risco relevante), com ao menos 10 caracteres.');
  const next: Incident = {
    ...inc,
    status: i.to,
    communicatedAt: i.to === 'comunicado' ? i.at : inc.communicatedAt,
    closedNote: i.to === 'encerrado' ? note : inc.closedNote,
    trail: [...inc.trail, { at: i.at, byId: i.actor.id, action: i.to, note: note || `Estado: ${INCIDENT_LABEL[i.to]}.` }],
  };
  return {
    state: { ...s, incidents: s.incidents.map((x) => (x.id === inc.id ? next : x)) },
    result: ok(undefined),
    audit: { action: `privacidade.incidente_${i.to}`, objectType: 'incidente', objectId: inc.protocol, summary: `Incidente ${inc.protocol}: ${INCIDENT_LABEL[i.to]}. O sistema não envia a comunicação; é registro feito por pessoa.`, ref: { kind: 'incident', id: inc.id } },
  };
}

// ---------- resumo ----------

export function summarize(s: PrivState, nowIso: string) {
  const open = s.requests.filter(isOpen);
  return {
    openRequests: open.length,
    overdueRequests: open.filter((r) => requestDeadline(r, nowIso).state === 'vencido').length,
    unassigned: open.filter((r) => !r.responsibleId).length,
    openIncidents: s.incidents.filter((x) => x.status !== 'encerrado').length,
    lateIncidents: s.incidents.filter((x) => incidentDeadline(x, nowIso).late).length,
    activeConsents: s.consents.filter((c) => !c.revokedAt).length,
  };
}

// ---------- seed sintética ----------

export function buildPrivSeed(): PrivState {
  const base = { enabled: true, locked: false, suggested: true } as const;
  const retention: RetentionRule[] = [
    { id: 'ret_docs', label: 'Documentos de caso', months: 60, minMonths: 12, action: 'revisar', note: 'Sugestão a validar. Prazo de guarda advocatícia: VERIFICAR.', ...base },
    { id: 'ret_minutas', label: 'Minutas e versões', months: 60, minMonths: 12, action: 'revisar', note: 'Versões aprovadas ficam com o caso.', ...base },
    { id: 'ret_ocr', label: 'Texto OCR e extrações', months: 24, minMonths: 1, action: 'eliminar', note: 'Derivado do documento; elimina junto com ele (SEC-RET-004).', ...base },
    { id: 'ret_cadastro', label: 'Dados cadastrais de clientes', months: 60, minMonths: 12, action: 'anonimizar', note: 'Sugestão a validar.', ...base },
    { id: 'ret_msgs', label: 'Mensagens e opt-ins (WhatsApp)', months: 24, minMonths: 6, action: 'eliminar', note: 'REQ-WA-023: exportação e eliminação sob guarda aplicável.', ...base },
    { id: 'ret_acesso', label: 'Registros de acesso à aplicação', months: 6, minMonths: 6, action: 'eliminar', note: 'Guarda conforme obrigação aplicável a provedores de aplicação: VERIFICAR artigo e prazo (SEC-RET-003).', ...base },
    { id: 'ret_auditoria', label: 'Trilha de auditoria', months: null, minMonths: 0, action: 'preservar', enabled: true, locked: true, suggested: false, note: 'Acompanha a retenção do caso; imutável e não eliminada por pedido de titular (RI-5, SEC-RET-002). Mostra "anonimizado" e mantém o hash.' },
  ];
  const t = (id: string, name: string, purpose: string, basis: LegalBasis, categories: string, subjects: string, sharing: string, retentionId: string, role: 'controlador' | 'operador'): Treatment => ({ id, name, purpose, basis, categories, subjects, sharing, retentionId, role, reviewed: false });
  const ropa: Treatment[] = [
    t('rp_1', 'Gestão do caso', 'Prestação do serviço jurídico ao cliente do escritório', 'exercicio_regular_direitos', 'Identificação, documentos do caso, dados processuais', 'Clientes do escritório', 'Provedor de nuvem (subprocessador)', 'ret_docs', 'operador'),
    t('rp_2', 'Extração por IA com revisão humana', 'Propor dados citados de documentos para conferência por pessoa', 'execucao_contrato', 'Texto de documentos do caso', 'Clientes e terceiros em documentos', 'Provedor de IA com controles configurados (sem dados reais nesta fase)', 'ret_ocr', 'operador'),
    t('rp_3', 'Contato por WhatsApp', 'Solicitar documentos e avisar andamentos sem conteúdo do caso', 'consentimento', 'Telefone, mensagens, opt-in', 'Clientes do escritório', 'Provedor da API de mensagens', 'ret_msgs', 'operador'),
    t('rp_4', 'Contas e acessos de usuários do escritório', 'Autenticar a equipe e proteger a plataforma', 'legitimo_interesse', 'Nome, e-mail, registros de acesso', 'Equipe do escritório', 'Provedor de identidade', 'ret_acesso', 'controlador'),
    t('rp_5', 'Trilha de auditoria', 'Registrar quem fez o quê, de forma encadeada', 'obrigacao_legal', 'Ator, ação, objeto, hash (sem conteúdo)', 'Equipe do escritório', 'Sem compartilhamento', 'ret_auditoria', 'controlador'),
  ];
  const consent = (n: number, titularId: string, name: string, cpf: string, purpose: ConsentPurpose, at: string): Consent => ({ id: `cs_${n}`, titularId, titularName: name, cpfMasked: cpf, anonymized: false, purpose, grantedAt: at });
  const consents: Consent[] = [
    consent(1, 't_a', 'Titular Exemplo A', '***.111.222-**', 'whatsapp', '2026-10-05T12:00:00.000Z'),
    consent(2, 't_a', 'Titular Exemplo A', '***.111.222-**', 'tratamento_dados', '2026-10-05T12:00:00.000Z'),
    consent(3, 't_b', 'Titular Exemplo B', '***.333.444-**', 'whatsapp', '2026-11-02T12:00:00.000Z'),
    consent(4, 't_b', 'Titular Exemplo B', '***.333.444-**', 'ciencia_ia', '2026-11-02T12:00:00.000Z'),
  ];
  const req = (n: number, type: RequestType, titularId: string, name: string, cpf: string, receivedAt: string, status: RequestStatus, responsibleId: string | null, identityVerified: boolean): DsrRequest => ({
    id: `dsr_s${n}`,
    protocol: `DSR-2026-S${String(n).padStart(3, '0')}`,
    type,
    status,
    titularId,
    titularName: name,
    cpfMasked: cpf,
    anonymized: false,
    channel: 'portal',
    receivedAt,
    dueAt: addDays(receivedAt, DSR_DAYS),
    responsibleId,
    identityVerified,
    trail: [{ at: receivedAt, byId: 'm_adm', action: 'recebido', note: 'Pedido registrado pelo canal Portal.' }],
  });
  const requests: DsrRequest[] = [
    req(1, 'acesso', 't_a', 'Titular Exemplo A', '***.111.222-**', '2026-11-20T12:00:00.000Z', 'em_analise', 'm_adv1', true),
    req(2, 'eliminacao', 't_c', 'Titular Exemplo C', '***.555.666-**', '2026-12-08T12:00:00.000Z', 'recebido', null, false),
    req(3, 'revogacao', 't_b', 'Titular Exemplo B', '***.333.444-**', '2026-12-12T12:00:00.000Z', 'recebido', null, false),
  ];
  return { seq: 10, requests, retention, legalHold: { active: false, reason: '' }, ropa, consents, incidents: [] };
}
