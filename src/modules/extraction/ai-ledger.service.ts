import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { KeysetCursor, isoCol, notFound, readPage, requireCase, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';

/**
 * EP-AIX-009/010: ledger de execuções de IA SEM conteúdo (sem manifesto, sem entrada/saída; REQ-DAT-022).
 * Custo monetário NÃO é assumido (sem preço medido; PEND-V-82): costAmount/costCurrency saem null; o ledger mede unidades (tokens, latência).
 */
const COLS = `r.id, r.case_id as "caseId", r.purpose::text as purpose, r.status::text as status, r.provider, r.model, r.prompt_template as "promptTemplate",
  r.prompt_version as "promptVersion", r.tokens_in as "tokensIn", r.tokens_out as "tokensOut", null::text as "costAmount", null::text as "costCurrency",
  r.latency_ms as "latencyMs", r.zdr_attested as "zdrAttested", r.error_code as "errorCode", ${isoCol('r.created_at', '"createdAt"')}, ${isoCol('r.finished_at', '"finishedAt"')}`;

const RUN_ONE_SQL = `select ${COLS} from app.ai_runs r where r.tenant_id = $1 and r.id = $2`;
const RUN_LIST_SQL = `select ${COLS}, ${tsKey('r.created_at')} as sort_key from app.ai_runs r where r.tenant_id = $1 and r.case_id = $2
            and ($3::timestamptz is null or (r.created_at, r.id) < ($3::timestamptz, $4::uuid)) order by r.created_at desc, r.id desc limit $5`;

@Injectable()
export class AiLedgerService {
  constructor(@Inject(DB) private readonly db: Database) {}

  get(ctx: RequestContext, runId: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const r = (await tx.query(RUN_ONE_SQL, [ctx.tenantId, runId])).rows[0];
      if (!r) return notFound();
      return r;
    });
  }

  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<{ id: string; sort_key: string }>(RUN_LIST_SQL, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...rest }) => (void _s, rest)) };
    });
  }
}
