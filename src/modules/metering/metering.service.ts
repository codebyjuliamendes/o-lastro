import { Inject, Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { Metering, UsageRecord, UsageState } from './metering.port';

@Injectable()
export class MeteringService implements Metering {
  constructor(@Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher) {}

  async record(tx: Tx, tenantId: string, u: UsageRecord): Promise<UsageState> {
    if (!Number.isInteger(u.quantity) || u.quantity <= 0) throw new Error('quantidade de uso deve ser inteira e positiva');
    const r = (
      await tx.query<{
        o_applied: boolean;
        o_used: string;
        o_limit: string | null;
        o_percent: number | null;
        o_crossed_warn: boolean;
        o_crossed_exceeded: boolean;
        o_period: string;
      }>(
        `select o_applied, o_used::text, o_limit::text, o_percent, o_crossed_warn, o_crossed_exceeded, o_period::text from app.consume_usage($1::app.usage_metric,$2,$3,$4,$5,$6)`,
        [u.metric, u.quantity, u.idempotencyKey, u.sourceType, u.sourceId ?? null, u.caseId ?? null],
      )
    ).rows[0]!;
    const state: UsageState = {
      applied: r.o_applied,
      used: Number(r.o_used),
      limit: r.o_limit === null ? null : Number(r.o_limit),
      percent: r.o_percent,
      crossedWarn: r.o_crossed_warn,
      crossedExceeded: r.o_crossed_exceeded,
    };
    if (state.crossedWarn && state.percent !== null)
      await this.jobs.publish(tx, 'tenant', tenantId, 'quota.threshold_reached', { metric: u.metric, percent: state.percent });
    if (state.crossedExceeded) {
      const p = new Date(`${r.o_period}T00:00:00Z`);
      const resetAt = new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth() + 1, 1)).toISOString();
      await this.jobs.publish(tx, 'tenant', tenantId, 'quota.exceeded', { metric: u.metric, resetAt });
    }
    return state;
  }
}
