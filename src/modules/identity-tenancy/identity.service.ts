import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { DB, MemberRole, RequestContext } from '../../shared/request-context';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { IdentityRepository, MemberDto, TenantDto, UserProfileDto } from './identity.repository';
import { VerifiedToken } from './token-verifier.port';

export interface SessionDto {
  user: UserProfileDto;
  tenant: { id: string; displayName: string };
  membership: { id: string; role: string; oabNumber: string | null; oabUf: string | null };
  role: string;
  permissions: string[];
}

@Injectable()
export class IdentityService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly repo: IdentityRepository,
  ) {}

  // Resolve o contexto a partir do token VERIFICADO. O tenant vem do token; o papel vem do banco (membership ativo), nunca do token.
  async resolveContext(t: VerifiedToken, ip: string | null, requestId: string): Promise<RequestContext> {
    if (!t.tenantId || t.actorType !== 'user') throw new ProblemError(403, 'permission_denied', 'Acesso negado');
    const probe: RequestContext = {
      tenantId: t.tenantId,
      membershipId: null,
      role: null,
      kind: 'staff',
      type: 'user',
      userId: t.userId,
      contactId: null,
      requestId,
      ip,
    };
    const m = await this.db.inContext(probe, (tx) => this.repo.membershipOf(tx, t.tenantId!, t.userId));
    // Sem vínculo, vínculo não ativo, tenant inexistente/suspenso/cancelado: resposta idêntica (anti-enumeração).
    if (!m || m.status !== 'active') throw new ProblemError(403, 'permission_denied', 'Acesso negado');
    return { ...probe, membershipId: m.id, role: m.role as MemberRole };
  }

  session(ctx: RequestContext): Promise<SessionDto> {
    return this.db.inContext(ctx, async (tx) => {
      const [user, tenant, mem, permissions] = await Promise.all([
        this.repo.userProfile(tx, ctx.userId!),
        this.repo.tenant(tx, ctx.tenantId),
        this.repo.membership(tx, ctx.membershipId!),
        this.repo.effectivePermissions(tx),
      ]);
      if (!user || !tenant || !mem) throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      return { user, tenant: { id: tenant.id, displayName: tenant.displayName }, membership: mem, role: mem.role, permissions };
    });
  }
  currentTenant(ctx: RequestContext): Promise<TenantDto> {
    return this.db.inContext(ctx, async (tx) => {
      const row = await this.repo.tenant(tx, ctx.tenantId);
      if (!row) throw new ProblemError(404, 'not_found', 'Não encontrado');
      return row;
    });
  }
  listMembers(ctx: RequestContext, limit: number, afterId: string | null): Promise<Page<MemberDto>> {
    return this.db.inContext(ctx, async (tx) => {
      const rows = await this.repo.members(tx, ctx.tenantId, limit + 1, afterId);
      const data = rows.slice(0, limit);
      const hasMore = rows.length > limit;
      const last = data[data.length - 1];
      return { data, page: { nextCursor: hasMore && last ? Buffer.from(JSON.stringify({ id: last.id })).toString('base64url') : null, hasMore } };
    });
  }
  // IDOR: id de outro tenant é invisível pela RLS => 404 igual ao inexistente (ARQ-CI-004).
  getMember(ctx: RequestContext, id: string): Promise<MemberDto> {
    return this.db.inContext(ctx, async (tx) => {
      const row = await this.repo.member(tx, ctx.tenantId, id);
      if (!row) throw new ProblemError(404, 'not_found', 'Não encontrado');
      return row;
    });
  }
}
