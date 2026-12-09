import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  fieldError,
  invalidState,
  isoCol,
  notFound,
  parseBody,
  preconditionFailed,
  readPage,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';

// MOD-AIX fatos extraídos (EP-AIX-002..005). A IA só propõe (worker); aqui a PESSOA confere campo a campo: confirmar, corrigir ou rejeitar.
// O banco exige fact.review + ator humano e carimba o revisor (extracted_facts_review_guard); o valor proposto é preservado em original_value.
export interface CitationDto {
  id: string;
  caseId: string;
  factId: string;
  documentVersionId: string;
  pageNo: number;
  quote: string;
  charStart: number;
  charEnd: number;
  createdAt: string;
}
export interface FactDto {
  id: string;
  caseId: string;
  factType: string;
  label: string;
  valueText: string | null;
  valueNumeric: string | null;
  valueDate: string | null;
  valueJson: Record<string, unknown> | null;
  unit: string | null;
  confidence: string | null;
  status: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  citations: CitationDto[];
}
const COLS = `f.id, f.case_id as "caseId", f.fact_type::text as "factType", f.label, f.value_text as "valueText", f.value_numeric::text as "valueNumeric",
  to_char(f.value_date, 'YYYY-MM-DD') as "valueDate", f.value_json as "valueJson", f.unit, f.confidence::text as confidence, f.status::text as status,
  f.reviewed_by as "reviewedBy", ${isoCol('f.reviewed_at', '"reviewedAt"')}, ${isoCol('f.created_at', '"createdAt"')}, ${isoCol('f.updated_at', '"updatedAt"')},
  f.row_version as "rowVersion",
  coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'caseId', c.case_id, 'factId', c.fact_id, 'documentVersionId', c.document_version_id, 'pageNo', c.page_no,
     'quote', c.quote, 'charStart', c.char_start, 'charEnd', c.char_end, 'createdAt', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by c.page_no, c.char_start)
     from app.citations c where c.tenant_id = f.tenant_id and c.fact_id = f.id), '[]'::jsonb) as citations`;
const FACT_ONE_SQL = `select ${COLS} from app.extracted_facts f where f.tenant_id = $1 and f.id = $2`;
const FACT_LIST_SQL = `select ${COLS}, ${tsKey('f.created_at')} as sort_key from app.extracted_facts f where f.tenant_id = $1 and f.case_id = $2
           and ($3::text is null or f.status::text = $3) and ($4::timestamptz is null or (f.created_at, f.id) > ($4::timestamptz, $5::uuid))
         order by f.created_at, f.id limit $6`;
const Correction = z
  .object({
    valueText: z.string().max(5000).nullish(),
    valueNumeric: z
      .string()
      .regex(/^-?\d{1,14}(\.\d{1,4})?$/)
      .nullish(),
    valueDate: z.iso.date().nullish(),
    valueJson: z.record(z.string(), z.unknown()).nullish(),
    unit: z.string().max(50).nullish(),
  })
  .refine((b) => [b.valueText, b.valueNumeric, b.valueDate, b.valueJson].some((v) => v !== undefined && v !== null), { message: 'Informe ao menos um valor' });
const Review = z.object({ decision: z.enum(['confirmed', 'rejected']), reason: z.string().trim().max(2000).optional() });

@Injectable()
export class FactsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<FactDto> {
    return (await tx.query<FactDto>(FACT_ONE_SQL, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-AIX-002 */
  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string; status?: string }): Promise<Page<FactDto>> {
    const { limit, after } = readPage(q);
    if (q.status !== undefined && !['proposed', 'confirmed', 'corrected', 'rejected'].includes(q.status))
      throw fieldError('/filter[status]', 'invalid_value', 'Situação inválida');
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<FactDto & { sort_key: string }>(FACT_LIST_SQL, [
        ctx.tenantId,
        caseId,
        q.status ?? null,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...rest }) => (void _s, rest) as FactDto) };
    });
  }

  /** EP-AIX-003 */
  get(ctx: RequestContext, id: string): Promise<FactDto> {
    return this.db.inContext(ctx, (tx) => this.one(tx, ctx, id));
  }

  /** EP-AIX-004: correção humana; a citação original permanece (e o valor proposto fica em original_value). */
  correct(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<FactDto> {
    const b = parseBody(Correction, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.one(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status !== 'proposed') invalidState('Fato já decidido por pessoa');
      const n = await tx.query(
        `update app.extracted_facts set status = 'corrected', value_text = $3, value_numeric = $4, value_date = $5, value_json = $6::jsonb, unit = coalesce($7, unit)
          where tenant_id = $1 and id = $2 and row_version = $8`,
        [
          ctx.tenantId,
          id,
          b.valueText ?? null,
          b.valueNumeric ?? null,
          b.valueDate ?? null,
          b.valueJson ? JSON.stringify(b.valueJson) : null,
          b.unit ?? null,
          ifMatch,
        ],
      );
      if (n.rowCount !== 1) preconditionFailed();
      const f = await this.one(tx, ctx, id);
      await this.jobs.publish(tx, 'fact', id, 'fact.reviewed', { factId: id, caseId: f.caseId, decision: 'corrected' });
      return f;
    });
  }

  /** EP-AIX-005: aceita ou rejeita (ato humano com fact.review). */
  review(ctx: RequestContext, id: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<FactDto>> {
    const b = parseBody(Review, raw);
    if (b.decision === 'rejected' && !b.reason) throw fieldError('/reason', 'required', 'Motivo obrigatório ao rejeitar');
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/facts/${id}/review`, request: { b, ifMatch } }, async () => {
        const cur = await this.one(tx, ctx, id);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        if (cur.status !== 'proposed') invalidState('Fato já decidido por pessoa');
        const n = await tx.query(
          `update app.extracted_facts set status = $3::app.fact_status, review_reason = $4 where tenant_id = $1 and id = $2 and row_version = $5`,
          [ctx.tenantId, id, b.decision, b.reason ?? null, ifMatch],
        );
        if (n.rowCount !== 1) preconditionFailed();
        const f = await this.one(tx, ctx, id);
        await this.jobs.publish(tx, 'fact', id, 'fact.reviewed', { factId: id, caseId: f.caseId, decision: b.decision });
        return { status: 200, body: f };
      }),
    );
  }
}
