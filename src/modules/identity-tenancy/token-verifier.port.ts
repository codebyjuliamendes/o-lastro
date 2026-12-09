// Porta de verificação de token (MOD-01). A implementação real (JWKS do IdP) é decisão pendente (P-ARQ/OPEN-DAT-006); CI usa chave local sintética.
export interface VerifiedToken {
  userId: string; // claim sub
  tenantId: string | null; // app_metadata.tenant_id (só o servidor de auth grava); user_metadata NUNCA é lido
  actorType: 'user' | 'client' | 'integration';
}
export interface TokenVerifier {
  verify(bearer: string): Promise<VerifiedToken>;
}
export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
