import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { DB, RequestContext } from '../../shared/request-context';
import { OperationType } from './operations.port';

/** piso do limite de abandono (banco e job): uma operação legítima (handler + lease + folga) nunca é fechada antes disso */
export const REAP_FLOOR_MINUTES = 5;
export const OPERATION_TYPES: readonly OperationType[] = ['extraction', 'reprocess', 'summary', 'draft_generation', 'review', 'audit_export', 'audit_verify'];
export type ReapLimits = Partial<Record<OperationType, number>>;
const DEFAULT_MINUTES: Record<OperationType, number> = {
  audit_verify: 15,
  extraction: 60,
  reprocess: 60,
  summary: 60,
  draft_generation: 60,
  review: 60,
  audit_export: 60,
};
const LEASE_MS = 30_000;
const MARGIN_MS = 60_000;

/**
 * Limites do reaper por tipo a partir do ambiente. ERRO DE BOOT (não correção silenciosa) se o valor for inválido, abaixo do piso ou menor que
 * `maxRuntime do handler + lease + folga` (aí o reaper fecharia verificação/operação legítima). `AUDIT_VERIFY_REAP_MINUTES` vale para audit_verify
 * (padrão 15); `OPERATION_REAP_MINUTES` para os demais tipos (padrão 60).
 */
export function parseReapLimits(env: Record<string, string | undefined>, maxRuntimeMs: ReapLimits = {}): Record<OperationType, number> {
  const parse = (name: string, def: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return def;
    if (!/^\d{1,5}$/.test(raw)) throw new Error(`${name} inválido: esperado inteiro de minutos (>= ${REAP_FLOOR_MINUTES})`);
    return Number(raw);
  };
  const other = parse('OPERATION_REAP_MINUTES', 60);
  const out = {} as Record<OperationType, number>;
  for (const t of OPERATION_TYPES) {
    const m = t === 'audit_verify' ? parse('AUDIT_VERIFY_REAP_MINUTES', DEFAULT_MINUTES.audit_verify) : other;
    if (m < REAP_FLOOR_MINUTES) throw new Error(`limite do reaper de ${t} (${m} min) abaixo do piso de ${REAP_FLOOR_MINUTES} min`);
    const rt = maxRuntimeMs[t];
    if (rt !== undefined && m * 60_000 < rt + LEASE_MS + MARGIN_MS)
      throw new Error(
        `limite do reaper de ${t} (${m} min) menor que o tempo máximo do handler + lease + folga (${Math.ceil((rt + LEASE_MS + MARGIN_MS) / 60_000)} min)`,
      );
    out[t] = m;
  }
  return out;
}

/**
 * Reaper de operações presas (A1/A3/A4): operação `queued/running` SEM ATIVIDADE (updated_at) há mais que o limite do tipo vira failed(timeout) e libera o tenant
 * (o unique parcial de 1 audit_verify em voo e o teto de operações de IA em voo travariam o tenant se o handler caísse, estourasse o tempo, não existisse ou o hook de
 * DLQ falhasse). Vale para TODOS os tipos; o limite é por tipo e nunca abaixo de 5 min. Roda no worker (ator system), idempotente.
 * Enumeração cross-tenant por função DEFINER restrita (só códigos de tenant, com teto por ciclo); o fechamento é por tenant, no contexto dele, com os direitos do worker.
 * Falha em um tenant não impede os demais (try/catch por tenant; só a classe do erro vai ao log).
 */
@Injectable()
export class OperationReaperJob {
  constructor(@Inject(DB) private readonly db: Database) {}

  private ctx(tenantId: string): RequestContext {
    return { tenantId, membershipId: null, role: null, kind: 'system', type: 'system', userId: null, contactId: null, requestId: randomUUID(), ip: null };
  }

  /** `limits`: minutos por tipo (só os tipos presentes são varridos); número = o mesmo limite para todos os tipos */
  async runOnce(
    limits: number | ReapLimits = DEFAULT_MINUTES,
    opts: { maxTenantsPerCycle?: number } = {},
  ): Promise<{ tenants: number; reaped: number; errors: number }> {
    const entries: Array<[OperationType, number]> =
      typeof limits === 'number' ? OPERATION_TYPES.map((t) => [t, limits]) : (Object.entries(limits) as Array<[OperationType, number]>);
    for (const [t, m] of entries)
      if (!Number.isInteger(m) || m < REAP_FLOOR_MINUTES) throw new Error(`limite do reaper de ${t} deve ser inteiro >= ${REAP_FLOOR_MINUTES} (piso)`);
    const cap = opts.maxTenantsPerCycle ?? 100;
    if (!Number.isInteger(cap) || cap < 1 || cap > 1000) throw new Error('maxTenantsPerCycle deve estar entre 1 e 1000');
    let tenantsSeen = 0;
    let reaped = 0;
    let errors = 0;
    for (const [type, minutes] of entries) {
      const age = `${minutes} minutes`;
      let tenants: string[];
      try {
        tenants = await this.db.inContext(this.ctx('00000000-0000-0000-0000-000000000000'), async (tx) =>
          (await tx.query<{ t: string }>('select t from app.stuck_operation_tenants($1, $2::interval, $3) as t', [type, age, cap])).rows.map((r) => r.t),
        );
      } catch (e) {
        errors++;
        console.error(JSON.stringify({ level: 'error', msg: 'operation_reaper_enum_error', op_type: type, err_class: (e as Error)?.constructor?.name }));
        continue;
      }
      for (const t of tenants) {
        tenantsSeen++;
        try {
          reaped += await this.db.inContext(this.ctx(t), async (tx) =>
            Number((await tx.query<{ n: number }>('select app.reap_stuck_operations($1, $2::interval) as n', [type, age])).rows[0]!.n),
          );
        } catch (e) {
          errors++; // um tenant ruim não segura os demais; sem conteúdo no log (OBS-003)
          console.error(
            JSON.stringify({ level: 'error', msg: 'operation_reaper_tenant_error', op_type: type, tenant_id: t, err_class: (e as Error)?.constructor?.name }),
          );
        }
      }
    }
    return { tenants: tenantsSeen, reaped, errors };
  }
}
