import { Database, Tx } from '../../shared/database';
import { RequestContext } from '../../shared/request-context';
import { JobEvent, JobHandler, PermanentJobError } from './job.port';

export interface ClaimedRow {
  event_id: string;
  tenant_id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  attempts: number;
  correlation_id: string | null;
}

/** Chamado quando o evento vai à DLQ (erro permanente ou tentativas esgotadas): permite fechar o estado de negócio que dependia dele (ex.: operação `queued`). */
export type DeadLetterHook = (ev: JobEvent, tx: Tx, errorCode: string) => Promise<void>;

// Consumer da fila (worker_login). Cada evento roda em transação PRÓPRIA com contexto do tenant do evento e ator system (nunca humano: RI-1).
export class JobConsumer {
  private readonly handlers = new Map<string, JobHandler>();
  /** timeout próprio por tipo de evento (handler longo e retomável, ex.: verificação da cadeia); o padrão é `handlerTimeoutMs` */
  private readonly timeouts = new Map<string, number>();
  private deadHook: DeadLetterHook | null = null;
  constructor(
    private readonly db: Database,
    private readonly name: string,
    private readonly maxAttempts = 5,
    private readonly handlerTimeoutMs = 30_000,
    /** lease da reivindicação; o heartbeat a renova enquanto o handler roda (evita reivindicação duplicada de handler lento) */
    private readonly leaseMs = 30_000,
  ) {
    // com heartbeat a lease pode ser menor que o handler; mas precisa de folga mínima para o batimento (lease/3) chegar a tempo
    if (!(handlerTimeoutMs > 0) || leaseMs < 300) throw new Error('handlerTimeoutMs deve ser > 0 e leaseMs >= 300ms');
  }

  private heartbeat(eventId: string, token: number): NodeJS.Timeout {
    const t = setInterval(
      () => {
        this.db
          .bare((c) => c.query("select ops.extend_lease($1, ($2 || ' milliseconds')::interval, $3)", [eventId, String(this.leaseMs), token]))
          .catch((e: unknown) =>
            console.error(JSON.stringify({ level: 'warn', msg: 'heartbeat_failed', event_id: eventId, err_class: (e as Error)?.constructor?.name })),
          );
      },
      Math.floor(this.leaseMs / 3),
    );
    t.unref();
    return t;
  }

  on(type: string, h: JobHandler, opts: { timeoutMs?: number } = {}): this {
    this.handlers.set(type, h);
    if (opts.timeoutMs !== undefined && opts.timeoutMs > 0) this.timeouts.set(type, opts.timeoutMs);
    return this;
  }

  /** hook de DLQ (um só): roda em transação própria, no tenant do evento, DEPOIS de o evento ir a `dead`; falha do hook é só registrada (o reaper cobre) */
  onDead(h: DeadLetterHook): this {
    this.deadHook = h;
    return this;
  }

  async runOnce(batch = 50): Promise<{ done: number; failed: number; skipped: number }> {
    const rows = await this.db.bare(
      async (c) =>
        (await c.query<ClaimedRow>("select * from ops.claim_outbox($1,$2,($3 || ' milliseconds')::interval)", [batch, this.maxAttempts, String(this.leaseMs)]))
          .rows,
    );
    let done = 0,
      failed = 0,
      skipped = 0;
    for (const r of rows) {
      const ev: JobEvent = {
        eventId: r.event_id,
        tenantId: r.tenant_id,
        type: r.event_type,
        version: r.event_version,
        aggregateType: r.aggregate_type,
        aggregateId: r.aggregate_id,
        payload: r.payload,
        attempts: r.attempts,
      };
      const ctx: RequestContext = {
        tenantId: r.tenant_id,
        membershipId: null,
        role: null,
        kind: 'system',
        type: 'system',
        userId: null,
        contactId: null,
        requestId: r.correlation_id ?? r.event_id,
        ip: null,
      };
      try {
        const ran = await this.db.inContext(ctx, async (tx) => {
          // Tenant do payload diferente do tenant do evento = mensagem adulterada/mal formada: erro permanente, não executa (ARQ-CI-007/ARQ-TEN-005).
          const claimed = (r.payload as { tenant_id?: unknown }).tenant_id;
          if (claimed !== undefined && claimed !== r.tenant_id) throw new PermanentJobError('tenant_mismatch');
          const handler = this.handlers.get(r.event_type);
          if (!handler) throw new PermanentJobError('no_handler');
          // Idempotência: entrega repetida do mesmo evento para o mesmo consumer não repete efeito colateral.
          const first = (await tx.query<{ f: boolean }>('select ops.mark_processed($1,$2) as f', [this.name, r.event_id])).rows[0]!.f;
          if (!first) return false;
          const beat = this.heartbeat(r.event_id, r.attempts); // renova a lease enquanto o handler roda
          try {
            await withTimeout(handler(ev, tx), this.timeouts.get(r.event_type) ?? this.handlerTimeoutMs); // handler pendurado não segura a transação nem o lote (achado 9)
          } finally {
            clearInterval(beat);
          }
          return true;
        });
        await this.db.bare((c) => c.query('select ops.complete_event($1, $2)', [r.event_id, r.attempts]));
        if (ran) done++;
        else skipped++;
      } catch (e) {
        failed++;
        const permanent = e instanceof PermanentJobError; // erro armazenado = código/classe, nunca conteúdo (OBS-003)
        const code = permanent ? (e as Error).message : e instanceof HandlerTimeout ? 'handler_timeout' : 'handler_error';
        try {
          const st = (
            await this.db.bare((c) =>
              c.query<{ s: string }>("select ops.fail_event($1,$2,$3,$4,'5 seconds',$5) as s", [
                r.event_id,
                permanent ? code : e instanceof HandlerTimeout ? code : (e as Error).constructor.name,
                permanent,
                this.maxAttempts,
                r.attempts, // token de posse da lease (0031): quem perdeu a posse não falha o evento
              ]),
            )
          ).rows[0]?.s;
          if (st === 'dead' && this.deadHook) await this.runDeadHook(ev, ctx, code);
        } catch (e2) {
          // fail_event falhou: o evento volta pela lease (reaper); um evento ruim não derruba o lote (achado 9).
          console.error(JSON.stringify({ level: 'error', msg: 'fail_event_error', event_id: r.event_id, err_class: (e2 as Error).constructor.name }));
        }
      }
    }
    return { done, failed, skipped };
  }

  private async runDeadHook(ev: JobEvent, ctx: RequestContext, code: string): Promise<void> {
    try {
      await this.db.inContext(ctx, (tx) => this.deadHook!(ev, tx, code));
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'dead_letter_hook_error', event_id: ev.eventId, err_class: (e as Error)?.constructor?.name }));
    }
  }
}

class HandlerTimeout extends Error {}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, rej) => (t = setTimeout(() => rej(new HandlerTimeout('handler_timeout')), ms)))]).finally(() =>
    clearTimeout(t),
  );
}
