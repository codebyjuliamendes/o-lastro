import { Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { JobPublisher } from './job.port';

@Injectable()
export class OutboxPublisher implements JobPublisher {
  async publish(tx: Tx, aggregateType: string, aggregateId: string, type: string, payload: Record<string, unknown>): Promise<string> {
    // O tenant vem do contexto da transação (ops.emit_event), nunca de parâmetro: impossível emitir evento para outro tenant.
    const r = await tx.query<{ id: string }>('select ops.emit_event($1,$2,$3,$4::jsonb) as id', [aggregateType, aggregateId, type, JSON.stringify(payload)]);
    return r.rows[0]!.id;
  }
}
