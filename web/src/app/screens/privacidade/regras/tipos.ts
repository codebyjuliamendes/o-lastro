import { type Result } from '../../../domain/rules';
import type { Role } from '../../../domain/types';

/**
 * Privacidade e direitos do titular (mock). Regras PURAS `(estado, entrada) => { state, result, audit? }`.
 * Referências: SEC-LGPD-012/018..020/022..027, SEC-RET-001/002/007 (doc 07), REQ-WA-023, TLA-ADM-018.
 * Todo texto jurídico aqui é MINUTA sujeita a parecer jurídico (P-LGPD): prazos e padrões são sugestões a validar.
 * RI-1: atendimento de titular só por pessoa. RI-5: eliminação nunca apaga a trilha de auditoria (ela não guarda dado
 * pessoal: usa só protocolo/id) e o hash do pedido é mantido. CPF: só mascarado, o número completo nunca é guardado.
 */

export const MINUTA = 'Minuta sujeita a parecer jurídico (P-LGPD). Prazos, bases legais e períodos são sugestões a validar pelo escritório com assessoria especializada.';
export const DSR_DAYS = 15;
export const DAY_MS = 86_400_000;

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
