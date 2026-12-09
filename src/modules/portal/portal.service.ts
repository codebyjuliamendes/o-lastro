import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { KeysetCursor, isoCol, notFound, readPage, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';

// Leituras do portal (EP-POR-001..004, 007). Colunas EXPLÍCITAS: nada de anotação interna, responsável, valor da causa ou classificação de IA chega ao cliente.
// O RLS (políticas client_*) restringe às linhas autorizadas ao contato; as colunas são restritas aqui (a RLS é por linha).
const PENDING = `(select count(*)::int from app.document_requests r where r.tenant_id = c.tenant_id and r.case_id = c.id and r.status in ('sent','partial','overdue'))`;
const REQ_COLS = `r.id, r.case_id as "caseId", r.title, r.status::text as status, ${isoCol('r.due_at', '"dueAt"')}, r.instruction_text as "instructionText",
  ${isoCol('r.sent_at', '"sentAt"')}, ${isoCol('r.updated_at', '"updatedAt"')}, r.row_version as "rowVersion"`;

const CASES_SQL = `select c.id, c.code, c.title, c.stage::text as stage, ${PENDING} as "pendingRequests", ${tsKey('c.opened_at')} as sort_key
           from app.cases c where c.tenant_id = $1 and ($2::timestamptz is null or (c.opened_at, c.id) < ($2::timestamptz, $3::uuid))
          order by c.opened_at desc, c.id desc limit $4`;
const CASE_ONE_SQL = `select c.id, c.code, c.title, c.stage::text as stage, ${PENDING} as "pendingRequests" from app.cases c where c.tenant_id = $1 and c.id = $2`;
const REQS_SQL = `select ${REQ_COLS}, ${tsKey('r.sent_at')} as sort_key from app.document_requests r
          where r.tenant_id = $1 and r.status in ('sent','partial','overdue') and ($2::timestamptz is null or (r.sent_at, r.id) < ($2::timestamptz, $3::uuid))
          order by r.sent_at desc, r.id desc limit $4`;
const REQ_ONE_SQL = `select ${REQ_COLS} from app.document_requests r where r.tenant_id = $1 and r.id = $2`;
const ITEMS_SQL = `select i.id, i.doc_type as "docType", i.name, i.instructions, i.is_required as "isRequired", i.status::text as status, ${isoCol('i.due_at', '"dueAt"')},
                i.rejection_reason as "rejectionReason", i.position::int as position, i.row_version as "rowVersion"
           from app.document_request_items i where i.tenant_id = $1 and i.request_id = $2 order by i.position, i.id`;
const MESSAGES_SQL = `select m.id, m.case_id as "caseId", m.purpose, m.channel, ${isoCol('m.sent_at', '"sentAt"')}, ${tsKey('m.created_at')} as sort_key
           from app.outbound_messages m where m.tenant_id = $1 and ($2::timestamptz is null or (m.created_at, m.id) < ($2::timestamptz, $3::uuid))
          order by m.created_at desc, m.id desc limit $4`;

@Injectable()
export class PortalService {
  constructor(@Inject(DB) private readonly db: Database) {}

  cases(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ id: string; sort_key: string }>(CASES_SQL, [ctx.tenantId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...o }) => o) };
    });
  }

  caseOne(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query(CASE_ONE_SQL, [ctx.tenantId, id]);
      return r.rows[0] ?? notFound();
    });
  }

  requests(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ id: string; sort_key: string }>(REQS_SQL, [ctx.tenantId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...o }) => o) };
    });
  }

  request(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = (await tx.query(REQ_ONE_SQL, [ctx.tenantId, id])).rows[0] ?? notFound();
      const items = await tx.query(ITEMS_SQL, [ctx.tenantId, id]);
      return { ...r, items: items.rows };
    });
  }

  /** EP-POR-007: mensagens ENVIADAS ao contato (sem corpo: o corpo não é guardado no banco; lacuna registrada). */
  messages(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ id: string; sort_key: string }>(MESSAGES_SQL, [ctx.tenantId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...o }) => o) };
    });
  }
}
