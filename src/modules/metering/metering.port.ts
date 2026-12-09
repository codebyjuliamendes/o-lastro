import { Tx } from '../../shared/database';

export type UsageMetric = 'ocr_pages' | 'ai_runs' | 'whatsapp_messages' | 'storage_bytes';
export interface UsageRecord {
  metric: UsageMetric;
  quantity: number;
  /** chave de negócio: repetir a mesma chave NUNCA soma de novo (consumidor idempotente) */
  idempotencyKey: string;
  sourceType: string;
  sourceId?: string | null;
  caseId?: string | null;
}
export interface UsageState {
  applied: boolean;
  used: number;
  limit: number | null;
  percent: number | null;
  crossedWarn: boolean;
  crossedExceeded: boolean;
}
/**
 * Metering (T3-002, REQ-DAT-021): registra consumo na MESMA transação do fato medido e publica quota.* por outbox.
 * Política VERIFICAR (PEND-12): exceder a franquia NUNCA bloqueia; só registra e alerta.
 */
export interface Metering {
  record(tx: Tx, tenantId: string, u: UsageRecord): Promise<UsageState>;
}
export const METERING = Symbol('METERING');
