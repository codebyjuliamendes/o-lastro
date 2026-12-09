import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DB, RequestContext } from '../../shared/request-context';
import { Database } from '../../shared/database';
import { ProblemError } from '../../shared/problem';
import { AUTHENTICATED_ONLY_KEY, PERMISSION_KEY, PORTAL_ONLY_KEY, PUBLIC_KEY } from './require-permission.decorator';
import { POLICY, PolicyService } from './policy.port';

// Negado por padrão: rota sem @RequirePermission nem @AuthenticatedOnly é recusada (esquecer a declaração não abre a rota).
// Falha de permissão é auditada (permission.denied) sem conteúdo.
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(POLICY) private readonly policy: PolicyService,
    @Inject(DB) private readonly db: Database,
  ) {}
  async canActivate(c: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, [c.getHandler(), c.getClass()]) === true) return true;
    const portalOnly = this.reflector.get<boolean | undefined>(PORTAL_ONLY_KEY, c.getHandler()) === true;
    const rq = c.switchToHttp().getRequest().ctx as RequestContext | undefined;
    if (portalOnly) {
      // Sessão de contato nas rotas do portal; qualquer outro ator (equipe) é recusado aqui. 403 sem detalhe.
      if (!rq) throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária');
      if (rq.kind !== 'client') throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      return true;
    }
    // Sessão de portal NUNCA alcança rota da equipe, mesmo que a rota declare só AuthenticatedOnly (REQ-API-022).
    if (rq && rq.kind === 'client') throw new ProblemError(403, 'permission_denied', 'Acesso negado');
    const need = this.reflector.get<string | undefined>(PERMISSION_KEY, c.getHandler());
    if (!need) {
      if (this.reflector.get<boolean | undefined>(AUTHENTICATED_ONLY_KEY, c.getHandler()) === true) return true;
      throw new ProblemError(403, 'permission_denied', 'Acesso negado');
    }
    const ctx = c.switchToHttp().getRequest().ctx as RequestContext | undefined;
    if (!ctx) throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária');
    if (await this.policy.can(ctx, need)) return true;
    await this.db
      .inContext(ctx, (tx) => tx.query(`select audit.log('permission.denied', 'permission', null, null, jsonb_build_object('permission', $1::text))`, [need]))
      .catch((e: unknown) =>
        // Falha ao auditar a negação não pode sumir (PEND-V-59d): log estruturado sem conteúdo; a resposta segue 403.
        console.error(
          JSON.stringify({
            level: 'error',
            msg: 'audit_denied_failed',
            tenant_id: ctx.tenantId,
            request_id: ctx.requestId,
            err_class: (e as Error)?.constructor?.name,
          }),
        ),
      );
    throw new ProblemError(403, 'permission_denied', 'Acesso negado');
  }
}
