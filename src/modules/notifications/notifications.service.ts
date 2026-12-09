import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import { IdemOutcome, KeysetCursor, isoCol, notFound, parseBody, readPage, runIdempotent, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { NewNotification, NotificationsPort } from './notifications.port';

// MOD-20 notifications (T1-026; EP-NOT-001..005). A notificação é do destinatário (RLS: ninguém lê a de outro). Preferência in_app=false filtra na LEITURA
// (o criador não enxerga a preferência alheia sob RLS). Preferência do formato do contrato é "verificar": adotado { items: [{ kind, inApp, email }] }.
export interface NotificationDto {
  id: string;
  kind: string;
  severity: string;
  title: string;
  body: string | null;
  caseId: string | null;
  linkPath: string | null;
  readAt: string | null;
  createdAt: string;
}
const COLS = `n.id, n.kind, n.severity, n.title, n.body, n.case_id as "caseId", n.link_path as "linkPath", ${isoCol('n.read_at', '"readAt"')}, ${isoCol('n.created_at', '"createdAt"')}`;
const LIST_SQL = `select ${COLS}, ${tsKey('n.created_at')} as sort_key from app.notifications n
  where n.tenant_id = $1 and n.recipient_membership_id = $2
    and not exists (select 1 from app.notification_preferences p where p.tenant_id = n.tenant_id and p.membership_id = n.recipient_membership_id and p.kind = n.kind and not p.in_app)
    and ($3::timestamptz is null or (n.created_at, n.id) < ($3::timestamptz, $4::uuid))
  order by n.created_at desc, n.id desc limit $5`;
const ONE_SQL = `select ${COLS} from app.notifications n where n.tenant_id = $1 and n.recipient_membership_id = $2 and n.id = $3`;
const PrefBody = z.object({
  items: z.array(z.object({ kind: z.string().regex(/^[a-z_.]{3,64}$/), inApp: z.boolean(), email: z.boolean() })).max(100),
});

function humanOnly(ctx: RequestContext): string {
  if (ctx.kind !== 'staff' || ctx.type !== 'user' || !ctx.membershipId) throw new ProblemError(403, 'permission_denied', 'Acesso negado');
  return ctx.membershipId;
}

@Injectable()
export class NotificationsService implements NotificationsPort {
  constructor(@Inject(DB) private readonly db: Database) {}

  async notify(tx: Tx, ctx: RequestContext, n: NewNotification): Promise<void> {
    await tx.query(
      `insert into app.notifications (tenant_id, recipient_membership_id, kind, severity, title, body, case_id, link_path) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ctx.tenantId, n.recipientMembershipId, n.kind, n.severity ?? 'info', n.title, n.body ?? null, n.caseId ?? null, n.linkPath ?? null],
    );
  }

  /** EP-NOT-001 */
  list(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<NotificationDto>> {
    const me = humanOnly(ctx);
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<NotificationDto & { sort_key: string }>(LIST_SQL, [ctx.tenantId, me, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return {
        ...p,
        data: p.data.map((x) => {
          const { sort_key: _s, ...rest } = x;
          void _s;
          return rest;
        }),
      };
    });
  }

  /** EP-NOT-002: idempotente por natureza (readAt só é gravado uma vez). */
  read(ctx: RequestContext, id: string, key: unknown): Promise<IdemOutcome<NotificationDto>> {
    const me = humanOnly(ctx);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/notifications/${id}/read`, request: {} }, async () => {
        const n = await tx.query(
          'update app.notifications set read_at = coalesce(read_at, now()) where tenant_id = $1 and recipient_membership_id = $2 and id = $3',
          [ctx.tenantId, me, id],
        );
        if (n.rowCount !== 1) return notFound();
        return { status: 200, body: (await tx.query<NotificationDto>(ONE_SQL, [ctx.tenantId, me, id])).rows[0]! };
      }),
    );
  }

  /** EP-NOT-003 */
  async readAll(ctx: RequestContext, key: unknown): Promise<void> {
    const me = humanOnly(ctx);
    await this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: 'POST /v1/notifications/read-all', request: {} }, async () => {
        await tx.query('update app.notifications set read_at = now() where tenant_id = $1 and recipient_membership_id = $2 and read_at is null', [
          ctx.tenantId,
          me,
        ]);
        return { status: 204, body: null };
      }),
    );
  }

  /** EP-NOT-004 */
  async prefs(ctx: RequestContext): Promise<{ items: Array<{ kind: string; inApp: boolean; email: boolean }> }> {
    const me = humanOnly(ctx);
    return this.db.inContext(ctx, async (tx) => ({
      items: (
        await tx.query<{ kind: string; inApp: boolean; email: boolean }>(
          'select kind, in_app as "inApp", email from app.notification_preferences where tenant_id = $1 and membership_id = $2 order by kind',
          [ctx.tenantId, me],
        )
      ).rows,
    }));
  }

  /** EP-NOT-005: upsert por tipo. procedural_deadline.due nunca fica sem canal (CHECK no banco; 422 aqui antes de gravar). */
  async putPrefs(ctx: RequestContext, raw: unknown): Promise<{ items: Array<{ kind: string; inApp: boolean; email: boolean }> }> {
    const me = humanOnly(ctx);
    const b = parseBody(PrefBody, raw);
    b.items.forEach((it, i) => {
      if (it.kind === 'procedural_deadline.due' && !it.inApp && !it.email)
        throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
          { pointer: `/items/${i}`, code: 'channel_required', message: 'Alerta de prazo processual exige ao menos um canal' },
        ]);
    });
    await this.db.inContext(ctx, async (tx) => {
      for (const it of b.items)
        await tx.query(
          `insert into app.notification_preferences (tenant_id, membership_id, kind, in_app, email) values ($1,$2,$3,$4,$5)
           on conflict (tenant_id, membership_id, kind) do update set in_app = excluded.in_app, email = excluded.email, updated_at = now()`,
          [ctx.tenantId, me, it.kind, it.inApp, it.email],
        );
    });
    return this.prefs(ctx);
  }
}
