import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { buildPatch, fieldError, parseBody, preconditionFailed } from '../../shared/api';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { IdentityRepository, TenantDto } from './identity.repository';

// MOD-01 identity-tenancy, administração do escritório (EP-TEN-002..004; permissão tenant.manage, imposta também pela RLS tenants_update).
// Janela de step-up (OPEN-API-004) e retenção configurável NÃO têm coluna nem mecanismo: ficam fora (PEND-V-67). TEN-005/006 (matriz de permissões) = VERIFICAR.
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/);
const validZone = (z0: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z0 });
    return true;
  } catch {
    return false;
  }
};
const TenantPatch = z.object({
  displayName: z.string().trim().min(1).max(200).optional(),
  timezone: z.string().max(64).refine(validZone, 'fuso IANA inválido').optional(),
  msgQuietStart: Time.optional(),
  msgQuietEnd: Time.optional(),
  msgMaxPerContactDay: z.number().int().min(1).max(20).optional(),
});
const Obj = z.record(z.string(), z.unknown());
const SettingsPatch = z.object({
  defaultCaseVisibility: z.enum(['team', 'restricted']).optional(),
  approvalBlocksOnCriticalFindings: z.boolean().optional(),
  settings: Obj.nullish(),
  branding: Obj.nullish(),
});
const MAX_JSON = 16 * 1024;

export interface TenantSettingsDto {
  defaultCaseVisibility: string;
  approvalBlocksOnCriticalFindings: boolean;
  branding: Record<string, unknown>;
  settings: Record<string, unknown>;
  rowVersion: number;
}

/** RFC 7396 (JSON Merge Patch): null remove a chave; objetos mesclam recursivamente; o resto substitui. Profundidade limitada. */
export function mergePatch(target: unknown, patch: unknown, depth = 0): unknown {
  if (depth > 6) throw fieldError('/', 'too_deep', 'Objeto aninhado demais');
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const base: Record<string, unknown> = target && typeof target === 'object' && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw fieldError(`/${k}`, 'forbidden_key', 'Chave não permitida');
    if (v === null) delete base[k];
    else base[k] = mergePatch(base[k], v, depth + 1);
  }
  return base;
}

@Injectable()
export class TenantAdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly repo: IdentityRepository,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  /** EP-TEN-002 */
  update(ctx: RequestContext, ifMatch: number, raw: unknown): Promise<TenantDto> {
    const p = parseBody(TenantPatch, raw);
    return this.db.inContext(ctx, async (tx) => {
      const q = buildPatch(
        'app.tenants',
        {
          displayName: 'display_name',
          timezone: 'timezone',
          msgQuietStart: 'msg_quiet_start',
          msgQuietEnd: 'msg_quiet_end',
          msgMaxPerContactDay: 'msg_max_per_contact_day',
        },
        p,
        { idParam: ctx.tenantId, extra: `and row_version = ${Number(ifMatch)}` },
      );
      const n = await tx.query(q.sql, q.values);
      if (n.rowCount !== 1) preconditionFailed(); // RLS só deixa ver o próprio tenant: id alheio/ausente cai aqui também
      await this.jobs.publish(tx, 'tenant', ctx.tenantId, 'tenant.updated', { changedKeys: Object.keys(p) });
      return (await this.repo.tenant(tx, ctx.tenantId))!;
    });
  }

  private async settingsRow(tx: Parameters<IdentityRepository['tenant']>[0], tenantId: string): Promise<TenantSettingsDto> {
    const r = await tx.query<{ v: string; a: boolean; b: Record<string, unknown>; s: Record<string, unknown>; rv: number }>(
      `select default_case_visibility::text as v, approval_blocks_on_critical_findings as a, branding as b, settings as s, row_version as rv
         from app.tenants where id = $1`,
      [tenantId],
    );
    const x = r.rows[0]!;
    return { defaultCaseVisibility: x.v, approvalBlocksOnCriticalFindings: x.a, branding: x.b, settings: x.s, rowVersion: x.rv };
  }

  /** EP-TEN-003 */
  settings(ctx: RequestContext): Promise<TenantSettingsDto> {
    return this.db.inContext(ctx, (tx) => this.settingsRow(tx, ctx.tenantId));
  }

  /** EP-TEN-004: merge-patch em settings/branding sob trava de linha (sem If-Match no contrato; a trava evita perda de atualização). */
  updateSettings(ctx: RequestContext, raw: unknown): Promise<TenantSettingsDto> {
    const p = parseBody(SettingsPatch, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await tx.query<{ b: Record<string, unknown>; s: Record<string, unknown> }>(
        'select branding as b, settings as s from app.tenants where id = $1 for update',
        [ctx.tenantId],
      );
      const row = cur.rows[0];
      if (!row) return preconditionFailed();
      const settings = p.settings === undefined ? row.s : (mergePatch(row.s, p.settings ?? {}) as Record<string, unknown>);
      const branding = p.branding === undefined ? row.b : (mergePatch(row.b, p.branding ?? {}) as Record<string, unknown>);
      if (JSON.stringify(settings).length > MAX_JSON) throw fieldError('/settings', 'too_large', 'settings acima de 16 KB');
      if (JSON.stringify(branding).length > MAX_JSON) throw fieldError('/branding', 'too_large', 'branding acima de 16 KB');
      const n = await tx.query(
        `update app.tenants set default_case_visibility = coalesce($2::app.case_visibility, default_case_visibility),
            approval_blocks_on_critical_findings = coalesce($3::boolean, approval_blocks_on_critical_findings), settings = $4::jsonb, branding = $5::jsonb
          where id = $1`,
        [ctx.tenantId, p.defaultCaseVisibility ?? null, p.approvalBlocksOnCriticalFindings ?? null, JSON.stringify(settings), JSON.stringify(branding)],
      );
      if (n.rowCount !== 1) preconditionFailed();
      await this.jobs.publish(tx, 'tenant', ctx.tenantId, 'tenant.updated', { changedKeys: Object.keys(p) });
      return this.settingsRow(tx, ctx.tenantId);
    });
  }
}
