import { ProviderDecision, ProviderPolicy } from './provider-policy.port';

/** Double de CI/dev: aprova (o LLM atual também é double). Produção NÃO usa este double: o adaptador real implementa a porta com a evidência de ZDR do provedor. */
export class ApprovedPolicyDouble implements ProviderPolicy {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  check(): Promise<ProviderDecision> {
    return Promise.resolve({ approved: true, evidence: { attested: true, ref: 'DOUBLE-SINTETICO', retentionPolicy: 'zdr-attested-by-port' } });
  }
}
/** Double que nega (ZDR ausente/vencido/modelo móvel): prova que o provedor NÃO é chamado. */
export class DeniedPolicyDouble implements ProviderPolicy {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  constructor(private readonly reason = 'zdr_not_approved') {}
  check(): Promise<ProviderDecision> {
    return Promise.resolve({ approved: false, reason: this.reason });
  }
}
