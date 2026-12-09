import { Tx } from '../../shared/database';
// Portas do MOD-04 (ADR-005): domínio só conhece estas interfaces; a fila concreta (Postgres/SKIP LOCKED hoje) fica atrás delas.
export interface JobEvent {
  eventId: string;
  tenantId: string;
  type: string;
  version: number;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  attempts: number;
}
export interface JobPublisher {
  // Chamado DENTRO da transação de negócio (outbox transacional): commit grava dado + evento, rollback descarta ambos.
  publish(tx: Tx, aggregateType: string, aggregateId: string, type: string, payload: Record<string, unknown>): Promise<string>;
}
export const JOB_PUBLISHER = Symbol('JOB_PUBLISHER');
export type JobHandler = (ev: JobEvent, tx: Tx) => Promise<void>;
export class PermanentJobError extends Error {}
