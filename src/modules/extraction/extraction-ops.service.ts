import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { IdemOutcome, fieldError, invalidState, isoCol, notFound, parseBody, readPage, requireCase, runIdempotent } from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

const ExtractionBody = z.object({ documentVersionIds: z.array(z.uuid()).max(200).optional() });

/**
 * EP-AIX-001 / EP-DOC-011 (202 + /v1/operations/{id}). RI-1: a operação só ENFILEIRA processamento pelo pipeline (OCR/LLM por portas, worker ator system);
 * os fatos nascem `proposed` com citação e só pessoa decide. Sem provedor real: doubles. Consumo de franquia (metering) NÃO implementado (EP-20, Fase 5).
 */
const PAGES_SQL = `select p.id, p.page_no as "pageNo", p.legibility_score::float8 as "legibilityScore",
                (select max(t.revision) from app.document_page_texts t where t.tenant_id = p.tenant_id and t.page_id = p.id) as "currentRevision",
                ${isoCol('p.created_at', '"createdAt"')}
           from app.document_pages p where p.tenant_id = $1 and p.document_version_id = $2 and p.page_no > $3 order by p.page_no limit $4`;
const PAGE_TEXT_SQL = `select t.id, t.document_version_id as "documentVersionId", t.case_id as "caseId", t.page_no as "pageNo", t.revision, t.source::text as source, t.text,
                t.engine, t.confidence::float8 as confidence, true as "isCurrent", ${isoCol('t.created_at', '"createdAt"')}
           from app.document_page_texts t where t.tenant_id = $1 and t.document_version_id = $2 and t.page_no = $3 order by t.revision desc limit 1`;

@Injectable()
export class ExtractionOpsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }

  async extractCase(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<{ id: string; replayed: boolean }> {
    const b = parseBody(ExtractionBody, raw);
    const out = await this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/extractions`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        const vs = (
          await tx.query<{ id: string }>(
            `select v.id from app.document_versions v where v.tenant_id = $1 and v.case_id = $2 and v.scan_status = 'clean'
                and ($3::uuid[] is null or v.id = any($3::uuid[]))
                and not exists (select 1 from app.document_pages p where p.tenant_id = v.tenant_id and p.document_version_id = v.id) order by v.created_at, v.id`,
            [ctx.tenantId, caseId, b.documentVersionIds ?? null],
          )
        ).rows;
        if (b.documentVersionIds) {
          const known = (
            await tx.query<{ n: number }>(
              'select count(*)::int as n from app.document_versions where tenant_id = $1 and case_id = $2 and id = any($3::uuid[])',
              [ctx.tenantId, caseId, b.documentVersionIds],
            )
          ).rows[0]!.n;
          if (known !== new Set(b.documentVersionIds).size) throw fieldError('/documentVersionIds', 'reference_not_found', 'Versão inexistente neste caso');
        }
        const id = await this.ops.create(tx, ctx, { type: 'extraction', caseId, resourceType: 'case', resourceId: caseId, total: vs.length });
        for (const v of vs)
          await this.jobs.publish(tx, 'document_version', v.id, 'document_version.scanned', { versionId: v.id, scanStatus: 'clean', operationId: id });
        return { status: 202, body: { id } };
      }),
    );
    return { id: out.body.id, replayed: out.replayed };
  }

  async reprocess(ctx: RequestContext, versionId: string, key: unknown): Promise<{ id: string; replayed: boolean }> {
    const out: IdemOutcome<{ id: string }> = await this.db.inContext(ctx, async (tx) => {
      const v = (
        await tx.query<{ case_id: string; scan: string }>(
          'select case_id, scan_status::text as scan from app.document_versions where tenant_id = $1 and id = $2',
          [ctx.tenantId, versionId],
        )
      ).rows[0];
      if (!v) return notFound();
      return runIdempotent(
        tx,
        ctx,
        { key, required: true, scope: `POST /v1/document-versions/${versionId}/reprocess`, request: {}, caseId: v.case_id },
        async () => {
          await requireCase(tx, ctx, v.case_id);
          if (v.scan !== 'clean') invalidState('Somente versão sem ameaça (varredura clean) é processada');
          const id = await this.ops.create(tx, ctx, {
            type: 'reprocess',
            caseId: v.case_id,
            resourceType: 'document_version',
            resourceId: versionId,
            total: 1,
          });
          await this.jobs.publish(tx, 'document_version', versionId, 'document_version.scanned', { versionId, scanStatus: 'clean', operationId: id });
          return { status: 202, body: { id } };
        },
      );
    });
    return { id: out.body.id, replayed: out.replayed };
  }

  /** EP-DOC-009: páginas e estado do OCR, SEM texto (o texto é EP-DOC-010). */
  pages(ctx: RequestContext, versionId: string, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit } = readPage(q);
    const after = q.cursor ? Number(Buffer.from(q.cursor, 'base64url').toString()) : 0;
    if (!Number.isInteger(after) || after < 0) throw fieldError('/cursor', 'invalid_cursor', 'Cursor inválido');
    return this.db.inContext(ctx, async (tx) => {
      const ok = await tx.query('select 1 from app.document_versions where tenant_id = $1 and id = $2', [ctx.tenantId, versionId]);
      if (!ok.rowCount) notFound();
      const r = await tx.query<{ pageNo: number }>(PAGES_SQL, [ctx.tenantId, versionId, after, limit + 1]);
      const data = r.rows.slice(0, limit); // cursor = nº da última página (ordem estável por page_no)
      const hasMore = r.rows.length > limit;
      const last = data[data.length - 1];
      return { data, page: { nextCursor: hasMore && last ? Buffer.from(String(last.pageNo)).toString('base64url') : null, hasMore } };
    });
  }

  /** EP-DOC-010: texto corrente da página (maior revisão) com confiança do OCR; base das citações (RI-2). */
  pageText(ctx: RequestContext, versionId: string, pageNo: number): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query(PAGE_TEXT_SQL, [ctx.tenantId, versionId, pageNo]);
      return r.rows[0] ?? notFound();
    });
  }
}
