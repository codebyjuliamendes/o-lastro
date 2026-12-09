import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { DB, RequestContext } from '../../shared/request-context';
import { encodeCursor } from '../../shared/http';
import { AuditEventDto, AuditEventQuery, AuditPort, AuditSealView, Page } from './audit.port';

@Injectable()
export class AuditService implements AuditPort {
  constructor(@Inject(DB) private readonly db: Database) {}
  // RLS de audit.events limita ao tenant do contexto e exige audit.read; NUNCA projetar before_data/after_data/client_ip/user_agent na API.
  // Janela de tempo obrigatória (REQ-API-056): respeita a partição mensal. Ordem: occurredAt desc, id desc.
  events(ctx: RequestContext, q: AuditEventQuery): Promise<Page<AuditEventDto>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{
        id: string;
        t: string;
        occurred_at: Date;
        actor_type: string;
        actor_user_id: string | null;
        actor_membership_id: string | null;
        actor_contact_id: string | null;
        ai_run_id: string | null;
        support_grant_id: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        case_id: string | null;
        changed_fields: string[] | null;
        metadata: Record<string, unknown> | null;
        request_id: string | null;
        row_hash: string;
      }>(
        `select id::text, occurred_at::text as t, occurred_at, actor_type::text, actor_user_id::text, actor_membership_id::text, actor_contact_id::text,
                ai_run_id::text, support_grant_id::text, action, entity_type, entity_id::text, case_id::text, changed_fields, metadata,
                request_id::text, encode(row_hash,'hex') as row_hash
           from audit.events
          where tenant_id = $1 and occurred_at >= $2::timestamptz and occurred_at < $3::timestamptz
            and ($4::uuid[] is null or actor_membership_id = any($4) or actor_user_id = any($4))
            and ($5::text[] is null or entity_type = any($5))
            and ($6::uuid[] is null or entity_id = any($6))
            and ($7::text[] is null or action = any($7))
            and ($8::uuid is null or case_id = $8)
            and ($9::timestamptz is null or (occurred_at, id) < ($9::timestamptz, $10::bigint))
          order by occurred_at desc, id desc limit $11`,
        [
          ctx.tenantId,
          q.from,
          q.to,
          q.actorId ?? null,
          q.entityType ?? null,
          q.entityId ?? null,
          q.action ?? null,
          q.caseId ?? null,
          q.after?.t ?? null,
          q.after?.id ?? null,
          q.limit + 1,
        ],
      );
      const rows = r.rows.slice(0, q.limit);
      const data: AuditEventDto[] = rows.map((x) => ({
        id: Number(x.id),
        occurredAt: x.occurred_at.toISOString(),
        actorType: x.actor_type,
        actorUserId: x.actor_user_id,
        actorMembershipId: x.actor_membership_id,
        actorContactId: x.actor_contact_id,
        aiRunId: x.ai_run_id,
        supportGrantId: x.support_grant_id,
        action: x.action,
        entityType: x.entity_type,
        entityId: x.entity_id,
        caseId: x.case_id,
        changedFields: x.changed_fields,
        metadata: x.metadata,
        requestId: x.request_id,
        rowHash: x.row_hash,
      }));
      const hasMore = r.rows.length > q.limit;
      const last = rows[rows.length - 1];
      return { data, page: { nextCursor: hasMore && last ? encodeCursor({ t: last.t, id: last.id }) : null, hasMore } };
    });
  }
  // Selos encadeados do tenant do contexto, em ordem crescente (paginação por seal_no). RLS (seals_select) exige audit.read.
  seals(ctx: RequestContext, limit: number, afterSealNo: number): Promise<Page<AuditSealView>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{
        seal_no: string;
        rows_count: string;
        rows_hash: string;
        chain_hash: string;
        sealed_at: Date;
        anchored_at: Date | null;
        anchor_ref: string | null;
      }>(
        `select seal_no, rows_count, encode(rows_hash,'hex') as rows_hash, encode(chain_hash,'hex') as chain_hash, sealed_at, anchored_at, anchor_ref
           from audit.seals where tenant_id = $1 and seal_no > $2 order by seal_no limit $3`,
        [ctx.tenantId, afterSealNo, limit + 1],
      );
      const rows = r.rows.slice(0, limit);
      const data = rows.map((x) => ({
        sealNo: Number(x.seal_no),
        rowsCount: Number(x.rows_count),
        rowsHash: x.rows_hash,
        chainHash: x.chain_hash,
        sealedAt: x.sealed_at.toISOString(),
        anchoredAt: x.anchored_at ? x.anchored_at.toISOString() : null,
        anchorRef: x.anchor_ref,
      }));
      const hasMore = r.rows.length > limit;
      const last = data[data.length - 1];
      return { data, page: { nextCursor: hasMore && last ? Buffer.from(String(last.sealNo)).toString('base64url') : null, hasMore } };
    });
  }
  verifyChain(ctx: RequestContext): Promise<{ ok: boolean; seals: number }> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ ok: boolean }>('select ok from audit.verify_current_tenant()');
      return { ok: r.rows.every((x) => x.ok), seals: r.rows.length };
    });
  }
}
