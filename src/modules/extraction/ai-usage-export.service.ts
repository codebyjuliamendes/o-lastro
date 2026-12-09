import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { parseBody, requireCase, runIdempotent } from '../../shared/api';
import { DB, RequestContext } from '../../shared/request-context';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

const Body = z.object({ caseId: z.uuid(), from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional() });
const MAX_ROWS = 5000;
/** JSON canônico (chaves ordenadas): o resultado é guardado em jsonb, que não preserva a ordem das chaves; o hash vale para qualquer leitor. */
export const canonicalJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x,
  );
// Registro de uso de IA SEM conteúdo (REQ-DAT-022): quem, quando, finalidade, documento/páginas (IDs), modelo. O manifesto é projetado só nas chaves de identificação.
const SQL_ROWS = `select r.id, to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt", r.requested_by as "requestedBy", r.purpose::text as purpose,
    r.status::text as status, r.provider, r.model, r.prompt_template as "promptTemplate", r.prompt_version as "promptVersion",
    r.input_manifest -> 'documentVersionId' as "documentVersionId", r.input_manifest -> 'pages' as pages, r.tokens_in as "tokensIn", r.tokens_out as "tokensOut",
    r.zdr_attested as "zdrAttested"
  from app.ai_runs r where r.tenant_id = $1 and r.case_id = $2 and ($3::timestamptz is null or r.created_at >= $3) and ($4::timestamptz is null or r.created_at < $4)
  order by r.created_at, r.id limit $5`;

/**
 * EP-AUD-005 / T3-025: exportação do registro de uso de IA POR CASO. A rota do contrato é 202 + operação; aqui o relatório é montado na hora (somente leitura,
 * sem conteúdo) e a operação já nasce concluída com o relatório e seu sha256 no resultado. Formato e janela do contrato são "verificar" (PEND-V-84).
 */
@Injectable()
export class AiUsageExportService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}

  async export(ctx: RequestContext, key: unknown, raw: unknown): Promise<{ id: string; replayed: boolean }> {
    const b = parseBody(Body, raw);
    const o = await this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: 'POST /v1/audit/exports', request: b, caseId: b.caseId }, async () => {
        await requireCase(tx, ctx, b.caseId);
        const rows = (await tx.query(SQL_ROWS, [ctx.tenantId, b.caseId, b.from ?? null, b.to ?? null, MAX_ROWS + 1])).rows;
        const truncated = rows.length > MAX_ROWS;
        const data = rows.slice(0, MAX_ROWS);
        const sha256 = createHash('sha256').update(canonicalJson(data)).digest('hex');
        const id = await this.ops.create(tx, ctx, {
          type: 'audit_export',
          caseId: b.caseId,
          resourceType: 'case',
          resourceId: b.caseId,
          total: 0,
          result: { kind: 'ai_usage', format: 'json', rowCount: data.length, truncated, sha256, rows: data },
        });
        return { status: 202, body: { id } };
      }),
    );
    return { id: o.body.id, replayed: o.replayed };
  }

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }
}
