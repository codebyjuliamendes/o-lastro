import { Pool, PoolClient } from 'pg';
import { RequestContext } from './request-context';

export interface Tx {
  query<R = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

// Único ponto que abre transação com contexto de tenant (ADR-003: app.begin_request, escopo LOCAL; compatível com pooler em modo transação).
export interface TxLimits {
  statementTimeout: string;
  idleInTransactionTimeout: string;
}

export class Database {
  // Reforço por transação dos timeouts de papel (PEND-V-59a): vale mesmo se o login não herdou o ajuste do papel.
  constructor(
    private readonly pool: Pool,
    private readonly limits: TxLimits = { statementTimeout: '30s', idleInTransactionTimeout: '15s' },
  ) {}

  async inContext<T>(ctx: RequestContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    let failed = false;
    try {
      await c.query('begin');
      await c.query(
        `select app.begin_request($1,$2,$3,$4,$5,$6,$7,$8,$9),
                set_config('statement_timeout', $10, true), set_config('idle_in_transaction_session_timeout', $11, true)`,
        [
          ctx.tenantId,
          ctx.membershipId,
          ctx.role,
          ctx.kind,
          ctx.type,
          ctx.userId,
          ctx.contactId,
          ctx.requestId,
          ctx.ip,
          this.limits.statementTimeout,
          this.limits.idleInTransactionTimeout,
        ],
      );
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) {
      failed = await c.query('rollback').then(
        () => false,
        () => true,
      );
      throw e;
    } finally {
      c.release(failed); // rollback falhou: descarta a conexão em vez de devolver sessão em estado incerto
    }
  }

  // Transação sem contexto: só para a reivindicação global da fila pelo worker (ops.claim_outbox não toca dados de negócio).
  async bare<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}
