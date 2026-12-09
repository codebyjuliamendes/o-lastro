// Porta de consentimento/base legal (PEND-V-68). NÃO há consentimento real implementado: só a porta e um double que NEGA por padrão.
// O portão de mensageria (REQ-006) consulta esta porta; enquanto a fundadora não decide base legal/canal, nada é enviado ao cliente.
export type ConsentDecision = { allowed: true; channel: 'whatsapp' | 'email' } | { allowed: false; reason: 'no_consent' | 'opted_out' | 'no_channel' };
export interface ConsentPort {
  evaluate(q: { tenantId: string; contactId: string; purpose: string }): Promise<ConsentDecision>;
}
export const CONSENT_PORT = Symbol('CONSENT_PORT');
