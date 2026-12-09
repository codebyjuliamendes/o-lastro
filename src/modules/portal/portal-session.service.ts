import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { FixedWindowLimiter } from '../../shared/rate-limit';
import { PortalSessionPort, SESSION_PREFIX } from './portal-session.port';
import { PortalTokens, sha256 } from './portal-tokens';

const SESSION_TTL_MS = 4 * 60 * 60 * 1000;
export interface PortalSessionDto {
  sessionToken: string;
  tokenType: 'opaque';
  expiresAt: string;
}
type Row = { tenant_id: string; contact_id: string; session_id: string; expires_at: Date };

/**
 * Sessão do portal (EP-AUTH-004/005). O resgate roda no DEFINER app.portal_redeem (dono portal_owner: sem superusuário, sem BYPASSRLS). Falha SEMPRE 404 link_invalid
 * (sem distinguir expirado/usado/inexistente). Limite por IP no resgate (10/min) contra força bruta; o link ainda trava após 10 falhas (migração 0034).
 */
@Injectable()
export class PortalSessionService implements PortalSessionPort {
  private readonly limiter = new FixedWindowLimiter({ windowMs: 60_000, max: Number(process.env['PORTAL_REDEEM_RATE_PER_MIN'] ?? 10) });
  /** S9: o MESMO link tentado de IPs diferentes (botnet) também é limitado, independentemente do IP. */
  private readonly linkLimiter = new FixedWindowLimiter({ windowMs: 60_000, max: Number(process.env['PORTAL_REDEEM_RATE_PER_LINK_PER_MIN'] ?? 5) });
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly tokens: PortalTokens,
  ) {}

  async redeem(token: string, ip: string | null, requestId: string): Promise<{ dto: PortalSessionDto; ctx: RequestContext }> {
    const wait = this.limiter.check(ip ?? 'unknown');
    if (wait > 0) throw new ProblemError(429, 'rate_limited', 'Limite de requisições excedido');
    if (this.linkLimiter.check(sha256(token).toString('hex')) > 0) throw new ProblemError(429, 'rate_limited', 'Limite de requisições excedido');
    const s = this.tokens.newSession();
    const r = await this.db.bare(
      async (c) =>
        (await c.query<Row>('select * from app.portal_redeem($1,$2,$3,$4::interval)', [sha256(token), s.hash, ip, `${SESSION_TTL_MS} milliseconds`])).rows[0],
    );
    if (!r) throw new ProblemError(404, 'link_invalid', 'Link inválido');
    const ctx = this.ctxOf(r, ip, requestId);
    if (!(await this.contactActive(ctx))) {
      await this.logout(s.token); // contato desativado: a sessão recém-criada é encerrada; falha igual a link inválido
      throw new ProblemError(404, 'link_invalid', 'Link inválido');
    }
    return { dto: { sessionToken: s.token, tokenType: 'opaque', expiresAt: r.expires_at.toISOString() }, ctx };
  }

  /** Resolve o contexto de um token `pst_...`; null se inválido/expirado/revogado/contato inativo (o guard responde 401 genérico). */
  async resolve(raw: string, ip: string | null, requestId: string): Promise<RequestContext | null> {
    if (!raw.startsWith(SESSION_PREFIX) || raw.length > 128) return null;
    const r = await this.db.bare(async (c) => (await c.query<Row>('select * from app.portal_session_resolve($1)', [sha256(raw)])).rows[0]);
    if (!r) return null;
    const ctx = this.ctxOf(r, ip, requestId);
    return (await this.contactActive(ctx)) ? ctx : null; // contato desativado pela equipe: sessão deixa de valer na próxima requisição
  }

  /** O contato lê a PRÓPRIA linha (RLS client_contacts_self_select); desativado ou inexistente = false. */
  private contactActive(ctx: RequestContext): Promise<boolean> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ is_active: boolean }>('select is_active from app.client_contacts where tenant_id = $1 and id = $2', [
        ctx.tenantId,
        ctx.contactId,
      ]);
      return r.rows[0]?.is_active === true;
    });
  }

  async logout(raw: string): Promise<void> {
    await this.db.bare((c) => c.query('select app.portal_session_revoke($1)', [sha256(raw)]));
  }

  private ctxOf(r: Row, ip: string | null, requestId: string): RequestContext {
    return { tenantId: r.tenant_id, membershipId: null, role: null, kind: 'client', type: 'client', userId: null, contactId: r.contact_id, requestId, ip };
  }
}
