import { Tx } from '../../shared/database';
import { RequestContext } from '../../shared/request-context';

export type OperationType = 'extraction' | 'reprocess' | 'summary' | 'draft_generation' | 'review' | 'audit_export' | 'audit_verify';
/** Superfície pública de operações assíncronas (202 + /v1/operations/{id}; doc 05 §9). */
export interface OperationsPort {
  /** cria a operação (staff com ai.run, na transação do chamador); total = unidades de trabalho (0 = já nasce concluída) */
  create(
    tx: Tx,
    ctx: RequestContext,
    o: {
      type: OperationType;
      caseId: string | null;
      resourceType: string;
      resourceId: string;
      total: number;
      result?: Record<string, unknown>;
      /** chaves extras de `progress` (o banco só preserva as que conhece; ex.: `mode` do audit_verify) */
      progressExtra?: Record<string, unknown>;
    },
  ): Promise<string>;
  /** leitura da operação (já commitada) no formato do contrato */
  describe(ctx: RequestContext, id: string): Promise<Record<string, unknown>>;
  /** worker: uma unidade concluída; ao completar todas, a operação fecha como succeeded */
  advance(tx: Tx, tenantId: string, operationId: string, result?: Record<string, unknown>): Promise<void>;
  /**
   * worker: falha terminal da operação (código, nunca conteúdo). `onlyTypes`: só fecha se a operação for de um destes tipos
   * (o hook de DLQ amarra o tipo do evento ao tipo da operação; payload adulterado/mal formado não fecha operação alheia).
   */
  fail(tx: Tx, tenantId: string, operationId: string, errorCode: string, onlyTypes?: readonly OperationType[]): Promise<void>;
}
export const OPERATIONS = Symbol('OPERATIONS');
