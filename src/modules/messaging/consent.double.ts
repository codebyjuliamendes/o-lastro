import { ConsentDecision, ConsentPort } from './consent.port';

/** Double: NEGA por padrão (no_consent). `allow`/`optOut` existem só para testes; nenhum dado real, nenhum armazenamento durável. */
export class DenyByDefaultConsent implements ConsentPort {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  private readonly allowed = new Map<string, 'whatsapp' | 'email'>();
  private readonly opted = new Set<string>();
  private k = (t: string, c: string) => `${t}:${c}`;
  allow(tenantId: string, contactId: string, channel: 'whatsapp' | 'email' = 'whatsapp'): void {
    this.allowed.set(this.k(tenantId, contactId), channel);
  }
  optOut(tenantId: string, contactId: string): void {
    this.opted.add(this.k(tenantId, contactId));
  }
  evaluate(q: { tenantId: string; contactId: string; purpose: string }): Promise<ConsentDecision> {
    const key = this.k(q.tenantId, q.contactId);
    if (this.opted.has(key)) return Promise.resolve({ allowed: false, reason: 'opted_out' });
    const ch = this.allowed.get(key);
    return Promise.resolve(ch ? { allowed: true, channel: ch } : { allowed: false, reason: 'no_consent' });
  }
}
