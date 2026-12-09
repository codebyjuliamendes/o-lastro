import { Inject, Injectable, Optional } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';

export interface AuditVerifyOptions {
  /** selos por chamada ao banco (lote retomável) */
  chunkSeals?: number;
  /** orçamento de relógio do handler: esgotado, devolve parcial (complete=false) e o próximo pedido continua do último selo */
  budgetMs?: number;
  /** `statement_timeout` de CADA lote (o limite do statement em curso é do chamador; a função do banco não o define) */
  statementTimeoutMs?: number;
  /** incremental sem verificação completa (do selo 0) nos últimos N dias é escalado a full */
  fullEveryDays?: number;
}
export const AUDIT_VERIFY_OPTIONS = Symbol('AUDIT_VERIFY_OPTIONS');
/** SQL fixo (sem interpolação, SEC-CI-009): o teto do lote é arredondado para cima ao degrau mais próximo */
const STMT_STEPS: ReadonlyArray<readonly [number, string]> = [
  [5_000, "set local statement_timeout = '5s'"],
  [15_000, "set local statement_timeout = '15s'"],
  [30_000, "set local statement_timeout = '30s'"],
  [60_000, "set local statement_timeout = '60s'"],
  [120_000, "set local statement_timeout = '120s'"],
];
const stmtStep = (ms: number) => STMT_STEPS.find(([m]) => ms <= m) ?? STMT_STEPS[STMT_STEPS.length - 1]!;
const num = (k: string, d: number) => (/^\d{1,9}$/.test(process.env[k] ?? '') ? Number(process.env[k]) : d);

/**
 * Worker (ator system; RI-1/RI-5): executa a verificação da cadeia de selos do tenant FORA da requisição (pool da API não fica preso).
 * O resultado é calculado pelo BANCO (`audit.verify_chain_current`, só ator system) e entra na operação já criada pelo gatilho como `queued`.
 * - Em LOTES de selos dentro de um orçamento de tempo: estouro => resultado parcial (`complete=false`), retomável (o incremental parte do último selo verificado).
 * - BASELINE = a "passada" MAIS RECENTE (maior `passStartedAt`; empate: maior `lastSeal`) entre as verificações sem quebra (`noBreakFound`). Incremental parte do último selo
 *   dessa passada e CONFIA nele (não o recomputa); se a passada tem mais de `fullEveryDays` dias (padrão 7), o incremental é ESCALADO a full (`periodic_full`, passada nova).
 *   Full explícito CONTINUA a passada full incompleta e recente (não recomeça do 0 a cada pedido: sem livelock); com a passada completa, recomeça do selo 0.
 *   O pedido de full tem cooldown por tenant na API (`AUDIT_VERIFY_FULL_COOLDOWN_MINUTES`, padrão 60). LIMITE: o verificador ainda ocupa o loop serial do worker por até
 *   `maxRuntimeMs` (~85 s) por pedido; consumidor/fila separada para a verificação NÃO foi feito (PEND-V-99).
 * - `verified` só é true com `complete=true` e sem quebra; `noBreakFound` diz apenas que o trecho verificado não tem quebra (resultado parcial).
 * - LIMITE: eventos depois do último selo (cauda não selada) não entram na verificação; o resultado informa `tailUnsealedEvents`.
 * - Erro do banco fecha a operação (`failed`: `timeout` para statement_timeout, senão `verification_error`; sem retentar: idempotente, o usuário pede de novo);
 *   timeout do handler/DLQ/handler ausente são fechados pelo hook de DLQ do consumer e, em último caso, pelo reaper (`OperationReaperJob`).
 */
@Injectable()
export class AuditVerifyHandler {
  private readonly chunkSeals: number;
  private readonly budgetMs: number;
  private readonly statementTimeoutMs: number;
  private readonly fullEveryDays: number;
  constructor(
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
    @Optional() @Inject(AUDIT_VERIFY_OPTIONS) opts?: AuditVerifyOptions,
  ) {
    this.chunkSeals = opts?.chunkSeals ?? num('AUDIT_VERIFY_CHUNK_SEALS', 500);
    this.budgetMs = opts?.budgetMs ?? num('AUDIT_VERIFY_BUDGET_MS', 45_000);
    this.statementTimeoutMs = opts?.statementTimeoutMs ?? num('AUDIT_VERIFY_STATEMENT_TIMEOUT_MS', 30_000);
    this.fullEveryDays = opts?.fullEveryDays ?? num('AUDIT_VERIFY_FULL_EVERY_DAYS', 7);
  }
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);
  /** teto de relógio coerente com o orçamento + o lote em curso (o consumer usa como timeout do tipo de evento) */
  get maxRuntimeMs(): number {
    return this.budgetMs + stmtStep(this.statementTimeoutMs)[0] + 10_000;
  }

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const opId = String(ev.payload['operationId'] ?? '');
    const requested = ev.payload['mode'] === 'full' ? 'full' : 'incremental';
    const op = (
      await tx.query<{ status: string; type: string; resource_type: string; resource_id: string }>(
        `select status, type, resource_type, resource_id from app.operations where tenant_id = $1 and id = $2`,
        [ev.tenantId, opId],
      )
    ).rows[0];
    if (!op) return; // operação inexistente
    // a operação precisa ser a verificação DESTE tenant (evento e operação amarrados; payload mal formado/adulterado não age sobre operação alheia)
    if (
      op.type !== 'audit_verify' ||
      op.resource_type !== 'audit' ||
      op.resource_id !== ev.tenantId ||
      ev.aggregateType !== 'audit' ||
      ev.aggregateId !== ev.tenantId
    )
      throw new PermanentJobError('operation_mismatch');
    if (!['queued', 'running'].includes(op.status)) return; // entrega repetida
    await tx.query(stmtStep(this.statementTimeoutMs)[1]);
    await tx.query('savepoint audit_verify');
    try {
      let mode: 'full' | 'incremental' = requested;
      let escalatedReason: string | undefined;
      let from = 0;
      let passStartedAt = new Date().toISOString();
      // baseline = passada mais recente sem quebra (ver doc da classe); legado sem passStartedAt não é baseline (recomeça do 0)
      const base = await tx.query<{ n: string | null; p: string | null; c: string | null }>(
        `select result->>'lastSeal' as n, result->>'passStartedAt' as p, result->>'complete' as c from app.operations
          where tenant_id = $1 and type = 'audit_verify' and status = 'succeeded' and coalesce(result->>'noBreakFound', result->>'verified') = 'true' and result ? 'passStartedAt'
          order by (result->>'passStartedAt')::timestamptz desc, (result->>'lastSeal')::bigint desc, finished_at desc limit 1`,
        [ev.tenantId],
      );
      const bn = Number(base.rows[0]?.n ?? 0);
      const passAt = base.rows[0]?.p ? Date.parse(base.rows[0].p) : NaN;
      const fresh = !Number.isNaN(passAt) && passAt >= Date.now() - this.fullEveryDays * 86_400_000;
      if (bn > 0) {
        if (requested === 'incremental') {
          if (fresh) {
            from = bn;
            passStartedAt = new Date(passAt).toISOString();
          } else {
            // o selo de partida é CONFIADO (não recomputado): sem passada recente desde o selo 0, refaz a cadeia inteira (passada nova)
            mode = 'full';
            escalatedReason = 'periodic_full';
          }
        } else if (fresh && base.rows[0]?.c === 'false') {
          from = bn; // full explícito continua a passada incompleta
          passStartedAt = new Date(passAt).toISOString();
        }
      }
      const t0 = Date.now();
      let r: Record<string, unknown> = {};
      let checked = 0;
      let firstFrom: number | undefined;
      const broken: unknown[] = [];
      let brokenTotal = 0;
      for (;;) {
        r = (await tx.query<{ r: Record<string, unknown> }>('select audit.verify_chain_current($1, 50, $2) as r', [from, this.chunkSeals])).rows[0]!.r;
        firstFrom ??= Number(r['fromSeal']);
        checked += Number(r['sealsChecked']);
        brokenTotal += Number(r['brokenTotal']);
        for (const b of (r['broken'] as unknown[]) ?? []) if (broken.length < 50) broken.push(b);
        if (r['complete'] === true || brokenTotal > 0 || Date.now() - t0 >= this.budgetMs) break;
        from = Number(r['lastSeal']);
      }
      await this.ops.advance(tx, ev.tenantId, opId, {
        ...r,
        fromSeal: firstFrom ?? 0,
        sealsChecked: checked,
        noBreakFound: brokenTotal === 0,
        verified: brokenTotal === 0 && r['complete'] === true,
        brokenTotal,
        broken,
        brokenTruncated: brokenTotal > broken.length,
        mode,
        requestedMode: requested,
        passStartedAt,
        ...(escalatedReason ? { escalatedReason } : {}),
      });
    } catch (e) {
      await tx.query('rollback to savepoint audit_verify');
      console.error(JSON.stringify({ level: 'error', msg: 'audit_verify_failed', err_class: (e as Error)?.constructor?.name }));
      await this.ops.fail(tx, ev.tenantId, opId, (e as { code?: string })?.code === '57014' ? 'timeout' : 'verification_error');
    }
  }
}
