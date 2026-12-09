import type { KeyObject } from 'node:crypto';
import { createLocalJWKSet, jwtVerify, JSONWebKeySet, CryptoKey } from 'jose';
import { TokenVerifier, VerifiedToken } from './token-verifier.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class JoseTokenVerifier implements TokenVerifier {
  constructor(
    private readonly key: JSONWebKeySet | CryptoKey | KeyObject | Uint8Array,
    private readonly issuer: string,
    private readonly audience: string,
  ) {}

  async verify(bearer: string): Promise<VerifiedToken> {
    const keyOrSet =
      typeof this.key === 'object' && 'keys' in this.key ? createLocalJWKSet(this.key as JSONWebKeySet) : (this.key as CryptoKey | KeyObject | Uint8Array);
    // Algoritmos explícitos: 'none' e HS* com chave pública ficam de fora (SEC-AUT-*).
    const { payload } = await jwtVerify(bearer, keyOrSet as never, {
      issuer: this.issuer,
      audience: this.audience,
      algorithms: ['RS256', 'ES256', 'EdDSA'],
      requiredClaims: ['sub', 'exp', 'iat'],
      clockTolerance: '30s', // tolerância curta a desvio de relógio
      maxTokenAge: '1h', // iat obrigatório e idade limitada: token longevo não vale mesmo com exp distante
    });
    const sub = String(payload.sub);
    if (!UUID.test(sub)) throw new Error('sub inválido');
    const meta = (payload['app_metadata'] ?? {}) as Record<string, unknown>;
    const t = typeof meta['tenant_id'] === 'string' && UUID.test(meta['tenant_id']) ? meta['tenant_id'] : null;
    const at = meta['actor_type'];
    // S1: tipo do principal vem do servidor de auth; ausente = pessoa. Não-humano nunca entra como staff (identity.service recusa).
    const actorType = at === 'client' || at === 'integration' ? at : 'user';
    return { userId: sub, tenantId: t, actorType };
  }
}
