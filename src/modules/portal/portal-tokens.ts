import { createHash, createHmac, randomBytes } from 'node:crypto';
import { PortalLinkPort, SESSION_PREFIX } from './portal-session.port';
export const sha256 = (s: string): Buffer => createHash('sha256').update(s).digest();

/**
 * Tokens do portal (REQ-DAT-028; ADR-016). O token do LINK é DERIVADO: HMAC(PORTAL_LINK_SECRET, linkId); no banco fica só o SHA-256 dele.
 * Assim o worker recalcula o token na hora de enviar e NADA secreto trafega pelo outbox. A sessão é opaca (`pst_...`), só o hash vai ao banco.
 * Divergência do contrato registrada: securityScheme portalSession declara JWT; aqui é token opaco com prefixo (PEND-V-77).
 */
export class PortalTokens implements PortalLinkPort {
  private readonly secret: Buffer;
  constructor(secret: string = process.env['PORTAL_LINK_SECRET'] ?? '') {
    if (Buffer.byteLength(secret) < 32) throw new Error('PORTAL_LINK_SECRET obrigatório (>= 32 bytes)');
    this.secret = Buffer.from(secret);
  }
  linkToken(linkId: string): string {
    return createHmac('sha256', this.secret).update(`portal-link:${linkId}`).digest('base64url');
  }
  linkHash(linkId: string): Buffer {
    return sha256(this.linkToken(linkId));
  }
  newSession(): { token: string; hash: Buffer } {
    const token = SESSION_PREFIX + randomBytes(32).toString('base64url');
    return { token, hash: sha256(token) };
  }
}
