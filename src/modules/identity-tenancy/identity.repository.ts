import { Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';

export interface MembershipRow {
  id: string;
  role: string;
  status: string;
  user_id: string;
}

// DTOs no formato do contrato (camelCase; sem tenant_id, slug, cnpj).
export interface TenantDto {
  id: string;
  legalName: string;
  displayName: string;
  status: string;
  timezone: string;
  defaultCaseVisibility: string;
  msgQuietStart: string;
  msgQuietEnd: string;
  msgMaxPerContactDay: number;
  approvalBlocksOnCriticalFindings: boolean;
  branding: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface UserProfileDto {
  id: string;
  email: string;
  fullName: string;
  phoneE164: string | null;
  locale: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface MemberDto {
  id: string;
  userId: string;
  role: string;
  status: string;
  oabNumber: string | null;
  oabUf: string | null;
  joinedAt: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  email: string;
  fullName: string;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const MEMBER_SQL = `select m.id, m.user_id, m.role::text, m.status::text, m.oab_number, m.oab_uf::text as oab_uf, m.joined_at, m.created_at, m.updated_at,
       m.row_version, p.full_name, p.email
  from app.memberships m join app.user_profiles p on p.user_id = m.user_id`;
// Consultas fixas (constantes): nenhuma interpolação em tx.query (SEC-CI-009; tests/unit/sql-injection-guard).
const MEMBER_LIST_SQL = MEMBER_SQL + ' where m.tenant_id = $1 and ($2::uuid is null or m.id > $2::uuid) order by m.id limit $3';
const MEMBER_ONE_SQL = MEMBER_SQL + ' where m.tenant_id = $1 and m.id = $2';
interface MemberRow {
  id: string;
  user_id: string;
  role: string;
  status: string;
  oab_number: string | null;
  oab_uf: string | null;
  joined_at: Date | null;
  created_at: Date;
  updated_at: Date;
  row_version: number;
  full_name: string;
  email: string;
}
const toMember = (r: MemberRow): MemberDto => ({
  id: r.id,
  userId: r.user_id,
  role: r.role,
  status: r.status,
  oabNumber: r.oab_number,
  oabUf: r.oab_uf,
  joinedAt: iso(r.joined_at),
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  rowVersion: r.row_version,
  email: r.email,
  fullName: r.full_name,
});

@Injectable()
export class IdentityRepository {
  // Toda leitura roda sob RLS do contexto; o filtro explícito de tenant_id é defesa em profundidade, não a barreira (ARQ-TEN-003).
  // Tenant suspenso/cancelado não opera (achado 10): onboarding e active valem.
  async membershipOf(tx: Tx, tenantId: string, userId: string): Promise<MembershipRow | null> {
    const r = await tx.query<MembershipRow>(
      `select m.id, m.role::text, m.status::text, m.user_id from app.memberships m join app.tenants t on t.id = m.tenant_id
        where m.tenant_id = $1 and m.user_id = $2 and t.status in ('onboarding','active')`,
      [tenantId, userId],
    );
    return r.rows[0] ?? null;
  }
  async tenant(tx: Tx, tenantId: string): Promise<TenantDto | null> {
    const r = await tx.query<{
      id: string;
      legal_name: string;
      display_name: string;
      status: string;
      timezone: string;
      default_case_visibility: string;
      msg_quiet_start: string;
      msg_quiet_end: string;
      msg_max_per_contact_day: number;
      approval_blocks_on_critical_findings: boolean;
      branding: Record<string, unknown>;
      created_at: Date;
      updated_at: Date;
      row_version: number;
    }>(
      `select id, legal_name, display_name, status::text, timezone, default_case_visibility::text, msg_quiet_start::text, msg_quiet_end::text,
              msg_max_per_contact_day, approval_blocks_on_critical_findings, branding, created_at, updated_at, row_version
         from app.tenants where id = $1`,
      [tenantId],
    );
    const x = r.rows[0];
    if (!x) return null;
    return {
      id: x.id,
      legalName: x.legal_name,
      displayName: x.display_name,
      status: x.status,
      timezone: x.timezone,
      defaultCaseVisibility: x.default_case_visibility,
      msgQuietStart: x.msg_quiet_start,
      msgQuietEnd: x.msg_quiet_end,
      msgMaxPerContactDay: x.msg_max_per_contact_day,
      approvalBlocksOnCriticalFindings: x.approval_blocks_on_critical_findings,
      branding: x.branding,
      createdAt: x.created_at.toISOString(),
      updatedAt: x.updated_at.toISOString(),
      rowVersion: x.row_version,
    };
  }
  async userProfile(tx: Tx, userId: string): Promise<UserProfileDto | null> {
    const r = await tx.query<{
      user_id: string;
      email: string;
      full_name: string;
      phone_e164: string | null;
      locale: string;
      created_at: Date;
      updated_at: Date;
      row_version: number;
    }>(`select user_id, email, full_name, phone_e164, locale, created_at, updated_at, row_version from app.user_profiles where user_id = $1`, [userId]);
    const x = r.rows[0];
    return x
      ? {
          id: x.user_id,
          email: x.email,
          fullName: x.full_name,
          phoneE164: x.phone_e164,
          locale: x.locale,
          createdAt: x.created_at.toISOString(),
          updatedAt: x.updated_at.toISOString(),
          rowVersion: x.row_version,
        }
      : null;
  }
  async effectivePermissions(tx: Tx): Promise<string[]> {
    const r = await tx.query<{ code: string }>(`select code from app.permissions where app.has_permission(code) order by code`);
    return r.rows.map((x) => x.code);
  }
  async membership(tx: Tx, id: string): Promise<{ id: string; role: string; oabNumber: string | null; oabUf: string | null } | null> {
    const r = await tx.query<{ id: string; role: string; oab_number: string | null; oab_uf: string | null }>(
      `select id, role::text, oab_number, oab_uf::text as oab_uf from app.memberships where id = $1`,
      [id],
    );
    const x = r.rows[0];
    return x ? { id: x.id, role: x.role, oabNumber: x.oab_number, oabUf: x.oab_uf } : null;
  }
  async members(tx: Tx, tenantId: string, limit: number, afterId: string | null): Promise<MemberDto[]> {
    const r = await tx.query<MemberRow>(MEMBER_LIST_SQL, [tenantId, afterId, limit]);
    return r.rows.map(toMember);
  }
  async member(tx: Tx, tenantId: string, id: string): Promise<MemberDto | null> {
    const r = await tx.query<MemberRow>(MEMBER_ONE_SQL, [tenantId, id]);
    return r.rows[0] ? toMember(r.rows[0]) : null;
  }
}
