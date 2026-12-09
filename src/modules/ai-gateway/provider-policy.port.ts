// Política de provedor (T3-001, REQ-IA-PRV-002, RI-1): dado do escritório só vai a provedor com ZDR APROVADO e VIGENTE, com modelo FIXADO (sem alias móvel).
// Sem isso a tarefa vira PRECISA_HUMANO: NÃO cai em outro provedor. O provedor real é decisão da fundadora (P-IA-1); aqui só porta + doubles.
/** Evidência de ZDR vigente (S5): `zdr_attested` do ledger vem DAQUI, nunca de constante do código. */
export interface ZdrEvidence {
  attested: true;
  /** referência estável da evidência (sem conteúdo) */
  ref: string;
  /** política de retenção declarada na evidência (gravada em ai_runs.retention_policy) */
  retentionPolicy: string;
}
export interface ProviderDecision {
  approved: boolean;
  /** obrigatória quando approved=true: aprovação sem evidência é tratada como negada (zdr_evidence_missing) */
  evidence?: ZdrEvidence;
  /** motivo estável (sem conteúdo): zdr_not_approved | zdr_expired | model_not_pinned */
  reason?: string;
}
export interface ProviderPolicy {
  check(tenantId: string, purpose: string): Promise<ProviderDecision>;
}
export const PROVIDER_POLICY = Symbol('PROVIDER_POLICY');
export class NeedsHumanError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
