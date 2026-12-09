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
  readPage,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

export interface FindingDto {
  id: string;
  draftVersionId: string | null;
  caseId: string;
  category: string;
  severity: string;
  status: string;
  /** tratado por pessoa (resolvido ou dispensado) */
  treated: boolean;
  ruleCode: string;
  message: string;
  anchor: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
const COLS = `f.id, f.draft_version_id as "draftVersionId", f.case_id as "caseId", f.category::text as category, f.severity::text as severity, f.status::text as status,
  (f.status <> 'open') as treated, f.rule_code as "ruleCode", f.message, f.anchor, f.resolved_by as "resolvedBy", ${isoCol('f.resolved_at', '"resolvedAt"')},
  f.resolution_note as "resolutionNote", ${isoCol('f.created_at', '"createdAt"')}, ${isoCol('f.updated_at', '"updatedAt"')}, f.row_version as "rowVersion"`;
const Resolve = z.object({ resolution: z.enum(['resolved', 'dismissed']), note: z.string().trim().min(3).max(2000) });
const ReviewBody = z.object({ draftVersionId: z.uuid().optional() });

const SQL_1 = `select ${COLS}, ${tsKey('f.created_at')} as sort_key from app.review_findings f where f.tenant_id = $1 and f.case_id = $2
            and ($3::uuid is null or f.draft_version_id = $3) and ($4::text is null or f.status::text = $4) and ($5::text is null or f.severity::text = $5)
            and ($6::timestamptz is null or (f.created_at, f.id) > ($6::timestamptz, $7::uuid)) order by f.created_at, f.id limit $8`;
const SQL_2 = `select ${COLS} from app.review_findings f where f.tenant_id = $1 and f.id = $2`;

@Injectable()
export class FindingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}

  /** EP-AIX-006: por caso; filtros por versão da minuta, estado (tratados/não tratados) e gravidade. */
  list(
    ctx: RequestContext,
    caseId: string,
    q: { limit?: string; cursor?: string; draftVersionId?: string; status?: string; severity?: string },
  ): Promise<Page<FindingDto>> {
    const { limit, after } = readPage(q);
    if (q.status !== undefined && !['open', 'acknowledged', 'resolved', 'dismissed'].includes(q.status))
      throw fieldError('/filter[status]', 'invalid_value', 'Situação inválida');
    if (q.severity !== undefined && !['info', 'warning', 'critical'].includes(q.severity))
      throw fieldError('/filter[severity]', 'invalid_value', 'Gravidade inválida');
    if (q.draftVersionId !== undefined && !z.uuid().safeParse(q.draftVersionId).success)
      throw fieldError('/filter[draftVersionId]', 'invalid_value', 'Identificador inválido');
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<FindingDto & { sort_key: string }>(SQL_1, [
        ctx.tenantId,
        caseId,
        q.draftVersionId ?? null,
        q.status ?? null,
        q.severity ?? null,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...f }) => (void _s, f as FindingDto)) };
    });
  }

  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<FindingDto> {
    return (await tx.query<FindingDto>(SQL_2, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-AIX-008: tratar achado = ato HUMANO (finding.resolve; carimbo pelo banco). "Sem achados" nunca destrava nada por si (REQ-IA-REV-006). */
  resolve(ctx: RequestContext, id: string, key: unknown, raw: unknown): Promise<IdemOutcome<FindingDto>> {
    const b = parseBody(Resolve, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.one(tx, ctx, id);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/findings/${id}/resolve`,
          request: b,
          caseId: cur.caseId,
          snapshot: { store: (f: FindingDto) => ({ id: f.id }), restore: (s: unknown) => this.one(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          await requireCase(tx, ctx, cur.caseId);
          if (cur.status !== 'open') invalidState('Achado já tratado por pessoa');
          await tx.query(`update app.review_findings set status = $3::app.finding_status, resolution_note = $4 where tenant_id = $1 and id = $2`, [
            ctx.tenantId,
            id,
            b.resolution,
            b.note,
          ]);
          await this.jobs.publish(tx, 'finding', id, 'finding.resolved', { findingId: id, caseId: cur.caseId, resolution: b.resolution });
          return { status: 200, body: await this.one(tx, ctx, id) };
        },
      );
    });
  }

  /** EP-AIX-007 (202): dispara a revisão assistiva da versão (ou do caso). O revisor PROPÕE achados; não edita, não aprova (RI-1). */
  review(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<{ id: string; replayed: boolean }> {
    const b = parseBody(ReviewBody, raw);
    return this.db
      .inContext(ctx, (tx) =>
        runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/reviews`, request: b, caseId }, async () => {
          await requireCase(tx, ctx, caseId);
          if (b.draftVersionId) {
            const ok = await tx.query('select 1 from app.draft_versions where tenant_id = $1 and id = $2 and case_id = $3', [
              ctx.tenantId,
              b.draftVersionId,
              caseId,
            ]);
            if (!ok.rowCount) throw fieldError('/draftVersionId', 'reference_not_found', 'Versão inexistente neste caso');
          }
          const id = await this.ops.create(tx, ctx, {
            type: 'review',
            caseId,
            resourceType: b.draftVersionId ? 'draft_version' : 'case',
            resourceId: b.draftVersionId ?? caseId,
            total: 1,
          });
          await this.jobs.publish(tx, 'case', caseId, 'review.requested', {
            caseId,
            draftVersionId: b.draftVersionId ?? null,
            operationId: id,
            requestedBy: ctx.membershipId,
          });
          return { status: 202, body: { id } };
        }),
      )
      .then((o) => ({ id: o.body.id, replayed: o.replayed }));
  }

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }
}
