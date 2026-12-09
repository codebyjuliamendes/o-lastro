import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { IdemOutcome, KeysetCursor, isoCol, parseBody, readPage, requireCase, runIdempotent, toPage } from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

const Body = z.object({}).passthrough();
const SQL_LATEST = `select id, version_no as "versionNo", validated_facts as "validatedFacts", pending_facts as "pendingFacts", dropped_unsourced as "droppedUnsourced",
    ${isoCol('created_at', '"createdAt"')} from app.case_summaries where tenant_id = $1 and case_id = $2 order by version_no desc limit 1`;
// citação resumida (documento+página); o trecho (quote) não sai aqui: o resumo/linha do tempo não carrega conteúdo de documento
const SQL_ITEMS = `select i.id, i.section::text as section, i.position, i.kind, i.text, i.fact_id as "factId", to_char(i.event_date, 'YYYY-MM-DD') as "eventDate",
    i.date_ambiguous as "dateAmbiguous",
    (select jsonb_build_object('id', c.id, 'documentVersionId', c.document_version_id, 'pageNo', c.page_no) from app.citations c
      where c.tenant_id = i.tenant_id and c.summary_item_id = i.id order by c.page_no, c.char_start limit 1) as citation
  from app.case_summary_items i where i.tenant_id = $1 and i.summary_id = $2 order by i.section, i.position`;
const SQL_TIMELINE = `select f.id, to_char(f.value_date, 'YYYY-MM-DD') as "date", f.label, f.fact_type::text as "factType", f.status::text as status,
    (select jsonb_build_object('id', c.id, 'documentVersionId', c.document_version_id, 'pageNo', c.page_no) from app.citations c
      where c.tenant_id = f.tenant_id and c.fact_id = f.id order by c.page_no, c.char_start limit 1) as citation,
    to_char(f.value_date, 'YYYY-MM-DD') as sort_key
  from app.extracted_facts f where f.tenant_id = $1 and f.case_id = $2 and f.value_date is not null and f.status in ('confirmed','corrected')
    and ($3::text is null or (f.value_date, f.id) > ($3::date, $4::uuid))
  order by f.value_date, f.id limit $5`;

/** Resumo (T3-021; rota FORA do contrato, PEND-V-84) e linha do tempo (EP-CAS-014, T3-022): só fato CONFERIDO, sempre com documento+página. */
@Injectable()
export class SummariesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}

  request(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<{ id: string; replayed: boolean }> {
    parseBody(Body, raw);
    return this.db
      .inContext(ctx, (tx) =>
        runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/summaries`, request: {}, caseId }, async () => {
          await requireCase(tx, ctx, caseId);
          const id = await this.ops.create(tx, ctx, { type: 'summary', caseId, resourceType: 'case', resourceId: caseId, total: 1 });
          await this.jobs.publish(tx, 'case', caseId, 'case_summary.requested', { caseId, operationId: id, requestedBy: ctx.membershipId });
          return { status: 202, body: { id } };
        }),
      )
      .then((o: IdemOutcome<{ id: string }>) => ({ id: o.body.id, replayed: o.replayed }));
  }

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }

  latest(ctx: RequestContext, caseId: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const s = (await tx.query<Record<string, unknown> & { id: string }>(SQL_LATEST, [ctx.tenantId, caseId])).rows[0];
      if (!s) throw new ProblemError(404, 'not_found', 'Recurso não encontrado');
      const items = (await tx.query(SQL_ITEMS, [ctx.tenantId, s.id])).rows;
      return { ...s, caseId, items };
    });
  }

  timeline(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<Record<string, unknown> & { id: string; sort_key: string }>(SQL_TIMELINE, [
        ctx.tenantId,
        caseId,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...e }) => (void _s, e)) };
    });
  }
}
