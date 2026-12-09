import { RequestContext } from '../../shared/request-context';

/** Superfície pública da sessão do portal (ARQ-MOD-001): usada pelo AuthGuard global e pelo controller do portal. */
export interface PortalSessionPort {
  redeem(
    token: string,
    ip: string | null,
    requestId: string,
  ): Promise<{ dto: { sessionToken: string; tokenType: 'opaque'; expiresAt: string }; ctx: RequestContext }>;
  resolve(raw: string, ip: string | null, requestId: string): Promise<RequestContext | null>;
  logout(raw: string): Promise<void>;
}
export const PORTAL_SESSIONS = Symbol('PORTAL_SESSIONS');
export const SESSION_PREFIX = 'pst_';

/** Token do link do portal, DERIVADO do id do link (nada secreto trafega no outbox). Usado por REQ-006 (hash) e pelo worker (token). */
export interface PortalLinkPort {
  linkToken(linkId: string): string;
  linkHash(linkId: string): Buffer;
}
export const PORTAL_LINKS = Symbol('PORTAL_LINKS');
