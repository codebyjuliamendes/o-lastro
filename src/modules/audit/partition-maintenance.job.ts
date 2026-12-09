import { Injectable, Inject } from '@nestjs/common';
import { Database } from '../../shared/database';
import { DB, RequestContext } from '../../shared/request-context';
import { randomUUID } from 'node:crypto';

// Job mensal da partição da trilha (PEND-V-59b). Só ENFILEIRA/EXECUTA manutenção de estrutura: nenhum dado de negócio.
// O agendador (pg_cron/orquestrador; decisão de hospedagem pendente) chama runOnce; idempotente (cria só o que falta).
export interface PartitionReport {
  created: number;
  defaultRows: number;
}

@Injectable()
export class AuditPartitionJob {
  constructor(@Inject(DB) private readonly db: Database) {}
  async runOnce(monthsAhead = 3): Promise<PartitionReport> {
    // Contexto de sistema SEM tenant: a função de manutenção não toca dado de tenant.
    const ctx: RequestContext = {
      tenantId: '00000000-0000-0000-0000-000000000000',
      membershipId: null,
      role: null,
      kind: 'system',
      type: 'system',
      userId: null,
      contactId: null,
      requestId: randomUUID(),
      ip: null,
    };
    return this.db.inContext(ctx, async (tx) => {
      const c = await tx.query<{ n: number }>('select audit.ensure_partitions($1) as n', [monthsAhead]);
      const d = await tx.query<{ n: string }>('select audit.default_partition_rows() as n');
      return { created: c.rows[0]!.n, defaultRows: Number(d.rows[0]!.n) };
    });
  }
}
