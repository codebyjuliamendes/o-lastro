import { Inject, Injectable } from '@nestjs/common';
import { Database, Tx } from '../../shared/database';
import { isoCol, notFound } from '../../shared/api';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { OperationType, OperationsPort } from './operations.port';

const COLS = `id, type, status, resource_type as "rt", resource_id as "rid", progress, result, error_code as "errorCode",
  ${isoCol('created_at', '"createdAt"')}, ${isoCol('updated_at', '"updatedAt"')}`;

@Injectable()
export class OperationsService implements OperationsPort {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(
    tx: Tx,
    ctx: RequestContext,
    o: {
      type: OperationType;
      caseId: string | null;
      resourceType: string;
      resourceId: string;
      total: number;
      result?: Record<string, unknown>;
      progressExtra?: Record<string, unknown>;
    },
  ): Promise<string> {
    const done = o.total === 0;
    // audit_verify não é operação de IA: o limite dela é 1 em voo por tenant (serviço + unique parcial) e @Costly na rota
    if (!done && o.type !== 'audit_verify') await this.guardAiLoad(tx, ctx, o.caseId ?? '');
    const r = await tx.query<{ id: string }>(
      `insert into app.operations (tenant_id, case_id, type, status, resource_type, resource_id, progress, result, finished_at, created_by)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10) returning id`,
      [
        ctx.tenantId,
        o.caseId,
        o.type,
        done ? 'succeeded' : 'queued',
        o.resourceType,
        o.resourceId,
        JSON.stringify({ ...(o.progressExtra ?? {}), stage: o.type, done: 0, total: o.total }),
        done ? JSON.stringify({ processed: 0, ...(o.result ?? {}) }) : null,
        done ? new Date().toISOString() : null,
        ctx.membershipId,
      ],
    );
    return r.rows[0]!.id;
  }

  /**
   * S8: teto de operações de IA em voo (por tenant e por caso) e limite por usuário/minuto; 429 + Retry-After. Valores por env, lidos a cada chamada.
   * LIMITE CONHECIDO: contagem no banco sem lock global; concorrência extrema pode ultrapassar o teto em poucas unidades (o custo continua limitado pela franquia/alerta).
   */
  private async guardAiLoad(tx: Tx, ctx: RequestContext, caseId: string): Promise<void> {
    const num = (k: string, d: number) => (/^\d{1,6}$/.test(process.env[k] ?? '') ? Number(process.env[k]) : d);
    const q = (
      await tx.query<{ tenant_n: number; case_n: number; user_n: number }>(
        `select count(*) filter (where status in ('queued','running'))::int as tenant_n,
                count(*) filter (where status in ('queued','running') and case_id = $2)::int as case_n,
                count(*) filter (where created_by = $3 and created_at > now() - interval '1 minute')::int as user_n
           from app.operations where tenant_id = $1 and (status in ('queued','running') or created_at > now() - interval '1 minute')`,
        [ctx.tenantId, caseId, ctx.membershipId],
      )
    ).rows[0]!;
    if (
      q.tenant_n >= num('AI_MAX_INFLIGHT_PER_TENANT', 50) ||
      q.case_n >= num('AI_MAX_INFLIGHT_PER_CASE', 10) ||
      q.user_n >= num('AI_RATE_PER_USER_PER_MIN', 30)
    )
      throw new ProblemError(429, 'rate_limited', 'Limite de operações de IA em andamento excedido');
  }

  async advance(tx: Tx, tenantId: string, operationId: string, result: Record<string, unknown> = {}): Promise<void> {
    // atômico por linha: n eventos concorrentes da mesma operação não perdem contagem
    await tx.query(
      `update app.operations set
         progress = jsonb_set(progress, '{done}', to_jsonb(least((progress->>'done')::int + 1, (progress->>'total')::int))),
         status = case when (progress->>'done')::int + 1 >= (progress->>'total')::int then 'succeeded' else 'running' end,
         result = case when (progress->>'done')::int + 1 >= (progress->>'total')::int then coalesce(result, '{}'::jsonb) || jsonb_build_object('processed', (progress->>'total')::int) || $3::jsonb else result end,
         finished_at = case when (progress->>'done')::int + 1 >= (progress->>'total')::int then now() else finished_at end
       where tenant_id = $1 and id = $2 and status in ('queued','running')`,
      [tenantId, operationId, JSON.stringify(result)],
    );
  }

  async fail(tx: Tx, tenantId: string, operationId: string, errorCode: string, onlyTypes?: readonly OperationType[]): Promise<void> {
    await tx.query(
      `update app.operations set status = 'failed', error_code = $3, finished_at = now()
        where tenant_id = $1 and id = $2 and status in ('queued','running') and ($4::text[] is null or type = any($4::text[]))`,
      [tenantId, operationId, errorCode.slice(0, 64), onlyTypes ? [...onlyTypes] : null],
    );
  }

  /** EP-OPS-001: qualquer membro ativo lê as operações que criou; quem tem ai.run lê as do escritório (RLS operations_select). */
  describe(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.get(ctx, id);
  }
  get(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const r =
        (
          await tx.query<Record<string, unknown> & { rt: string; rid: string; errorCode: string | null }>(
            `select ${COLS} from app.operations where tenant_id = $1 and id = $2`,
            [ctx.tenantId, id],
          )
        ).rows[0] ?? notFound();
      const { rt, rid, errorCode, ...rest } = r;
      return {
        ...rest,
        resource: { type: rt, id: rid },
        error: errorCode ? { status: 500, code: errorCode, title: 'Operação falhou', requestId: ctx.requestId, retryable: false } : null,
      };
    });
  }
}
