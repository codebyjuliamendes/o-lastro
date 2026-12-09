// Contexto de requisição derivado SEMPRE do token verificado no servidor (REQ-API-007, ARQ-TEN-002). Nunca de caminho/corpo/cabeçalho.
export type ActorKind = 'staff' | 'client' | 'system';
export type ActorType = 'user' | 'client' | 'system' | 'ai' | 'integration';
export type MemberRole = 'owner' | 'admin' | 'lawyer' | 'paralegal' | 'finance' | 'viewer';

export interface RequestContext {
  tenantId: string;
  membershipId: string | null;
  role: MemberRole | null;
  kind: ActorKind;
  type: ActorType;
  userId: string | null;
  contactId: string | null;
  requestId: string;
  ip: string | null;
}

export const DB = Symbol('DB');
/** Conexão do VERIFICADOR de citações (login próprio; único com EXECUTE em app.record_citation_verdict; schema-reviewer C1). Ausente = grava nada (falha fechada). */
export const VERIFIER_DB = Symbol('VERIFIER_DB');
