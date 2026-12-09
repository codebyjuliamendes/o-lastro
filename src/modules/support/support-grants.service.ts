import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { KeysetCursor, fieldError, isoCol, notFound, parseBody, readPage, runIdempotent, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { invalidState } from '../../shared/api';
import { DB, RequestContext } from '../../shared/request-context';

const SCOPES = ['diagnostics', 'case_metadata', 'case_content', 'audit_read'] as const;
const Body = z.object({
  reason: z.string().trim().min(5).max(1000),
  expiresAt: z.iso.datetime({ offset: true }),
  scope: z.array(z.enum(SCOPES)).min(1).max(4).optional(),
});
const COLS = `g.id, g.reason, g.scope, g.granted_by as "grantedBy", ${isoCol('g.granted_at', '"grantedAt"')}, ${isoCol('g.expires_at', '"expiresAt"')},
  ${isoCol('g.revoked_at', '"revokedAt"')}, (g.revoked_at is null and g.expires_at > now()) as active`;
const SQL_ONE = `select ${COLS} from app.support_access_grants g where g.tenant_id = $1 and g.id = $2`;
const SQL_LIST = `select ${COLS}, ${tsKey('g.granted_at')} as sort_key from app.support_access_grants g where g.tenant_id = $1
    and ($2::timestamptz is null or (g.granted_at, g.id) < ($2::timestamptz, $3::uuid)) order by g.granted_at desc, g.id desc limit $4`;
const MAX_MS = 7 * 24 * 3600 * 1000;

/**
 * EP-SUP-001..003 (T3-005): a PESSOA do escritório (support.grant: owner/admin) concede acesso temporário e delimitado ao suporte; revoga a qualquer momento.
 * A concessão fica na trilha (audit.capture) e visível ao escritório. O USO da concessão pela plataforma (ator de suporte) depende de autenticação da
 * plataforma (V-52/ADR-016) e NÃO existe aqui: a concessão, sozinha, não dá acesso a ninguém.
 */
@Injectable()
export class SupportGrantsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  list(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ id: string; sort_key: string }>(SQL_LIST, [ctx.tenantId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...g }) => (void _s, g)) };
    });
  }

  create(ctx: RequestContext, key: unknown, raw: unknown) {
    const b = parseBody(Body, raw);
    const exp = Date.parse(b.expiresAt);
    if (exp <= Date.now()) throw fieldError('/expiresAt', 'invalid', 'A concessão deve expirar no futuro');
    if (exp > Date.now() + MAX_MS) throw fieldError('/expiresAt', 'invalid', 'A concessão dura no máximo 7 dias');
    const scope = b.scope ?? ['diagnostics'];
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(
        tx,
        ctx,
        { key, required: true, scope: 'POST /v1/support/grants', request: { reason: b.reason, expiresAt: b.expiresAt, scope } },
        async () => {
          const id = (
            await tx.query<{ id: string }>(
              'insert into app.support_access_grants (tenant_id, reason, scope, granted_by, expires_at) values ($1,$2,$3,$4,$5) returning id',
              [ctx.tenantId, b.reason, scope, ctx.membershipId, b.expiresAt],
            )
          ).rows[0]!.id;
          return { status: 201, body: (await tx.query(SQL_ONE, [ctx.tenantId, id])).rows[0] as Record<string, unknown> };
        },
      ),
    );
  }

  revoke(ctx: RequestContext, id: string): Promise<void> {
    return this.db.inContext(ctx, async (tx) => {
      const g = (
        await tx.query<{ revoked: boolean }>('select (revoked_at is not null) as revoked from app.support_access_grants where tenant_id = $1 and id = $2', [
          ctx.tenantId,
          id,
        ])
      ).rows[0];
      if (!g) return notFound();
      if (g.revoked) return invalidState('Concessão já revogada');
      await tx.query('update app.support_access_grants set revoked_at = now() where tenant_id = $1 and id = $2', [ctx.tenantId, id]);
    });
  }
}
