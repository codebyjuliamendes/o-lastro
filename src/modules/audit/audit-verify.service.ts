import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { IdemOutcome, runIdempotent } from '../../shared/api';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

/**
 * EP-AUD-004 (T5-026; RI-5): verificação INTERNA da cadeia de selos do próprio tenant, exige audit.read. NÃO é âncora externa (PEND-B03 segue aberta).
 * A requisição só ENFILEIRA (operação `queued` + evento): a verificação roda no worker (`AuditVerifyHandler`), nunca no pool da API.
 * No máximo UMA em voo por tenant: advisory lock + pré-teste (409) e unique parcial no banco (backstop). O resultado vem do banco, nunca do cliente.
 */
@Injectable()
export class AuditVerifyService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  verify(ctx: RequestContext, key: unknown, mode: 'incremental' | 'full'): Promise<IdemOutcome<{ id: string }>> {
    return this.db
      .inContext(ctx, (tx) =>
        runIdempotent(tx, ctx, { key, required: true, scope: 'POST /v1/audit/verify', request: { mode } }, async () => {
          const busy = (): never => {
            throw new ProblemError(409, 'conflict', 'Já há uma verificação da cadeia em andamento para este escritório');
          };
          const got = (await tx.query<{ ok: boolean }>('select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as ok', [`audit.verify:${ctx.tenantId}`]))
            .rows[0]!.ok;
          if (!got) busy();
          const n = (
            await tx.query<{ n: number }>(
              `select count(*)::int as n from app.operations where tenant_id = $1 and type = 'audit_verify' and status in ('queued','running')`,
              [ctx.tenantId],
            )
          ).rows[0]!.n;
          if (n > 0) busy();
          if (mode === 'full') {
            // cooldown do full por tenant: o full é o pedido caro (refaz a cadeia) e ocuparia o loop serial do worker em sequência
            const cd = /^\d{1,5}$/.test(process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] ?? '')
              ? Number(process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'])
              : 60;
            if (cd > 0) {
              const last = (
                await tx.query<{ wait: number | null }>(
                  `select ceil(extract(epoch from (max(created_at) + make_interval(mins => $2) - clock_timestamp())))::int as wait
                     from app.operations where tenant_id = $1 and type = 'audit_verify' and progress->>'mode' = 'full' and created_at > clock_timestamp() - make_interval(mins => $2)`,
                  [ctx.tenantId, cd],
                )
              ).rows[0]!.wait;
              if (last !== null && last > 0)
                throw new ProblemError(429, 'rate_limited', 'Verificação completa solicitada há pouco; aguarde a janela de espera', undefined, last);
            }
          }
          const id = await this.ops.create(tx, ctx, {
            type: 'audit_verify',
            caseId: null,
            resourceType: 'audit',
            resourceId: ctx.tenantId,
            total: 1,
            progressExtra: { mode },
          });
          await this.jobs.publish(tx, 'audit', ctx.tenantId, 'audit.verify_requested', { operationId: id, mode });
          return { status: 202, body: { id } };
        }),
      )
      .catch((e: unknown) => {
        if ((e as { code?: string })?.code === '23505')
          throw new ProblemError(409, 'conflict', 'Já há uma verificação da cadeia em andamento para este escritório');
        throw e;
      });
  }

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }
}
