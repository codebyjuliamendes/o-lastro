import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FixedWindowLimiter } from '../../shared/rate-limit';
import { ProblemError } from '../../shared/problem';
import { RequestContext } from '../../shared/request-context';

export const COSTLY_KEY = 'costly_route';
/** Rota CARA (IA, leitura de .docx, pesquisa, varredura de titular, exportação): cota por MEMBRO e por TENANT, além do limite por IP (PEND-V-92 S4). */
export const Costly = () => SetMetadata(COSTLY_KEY, true);

const intEnv = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^[1-9]\d{0,5}$/.test(raw)) throw new Error(`${name} inválido: inteiro positivo`);
  return Number(raw);
};

/**
 * Guard GLOBAL depois da autorização (403 não gasta cota). Chave = tenant derivado do TOKEN (nunca do cliente). Por instância (PEND-V-70: cota global é de borda).
 * Cota do membro é conferida primeiro: recusa por membro não consome o balde do tenant.
 */
@Injectable()
export class CostlyRouteGuard implements CanActivate {
  private readonly perMember = new FixedWindowLimiter({ windowMs: 60_000, max: intEnv('COSTLY_PER_MEMBER_PER_MIN', 60) });
  private readonly perTenant = new FixedWindowLimiter({ windowMs: 60_000, max: intEnv('COSTLY_PER_TENANT_PER_MIN', 300) });
  constructor(private readonly reflector: Reflector) {}
  canActivate(c: ExecutionContext): boolean {
    // handler OU classe (@Costly no controller vale para todas as rotas dele)
    if (this.reflector.getAllAndOverride<boolean | undefined>(COSTLY_KEY, [c.getHandler(), c.getClass()]) !== true) return true;
    const req = c.switchToHttp().getRequest<{ ctx?: RequestContext }>();
    const ctx = req.ctx;
    if (!ctx) throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária'); // falha fechada: rota cara nunca roda sem contexto
    const who = ctx.membershipId ?? ctx.userId ?? ctx.contactId ?? 'anon';
    const wait = this.perMember.check(`${ctx.tenantId}:${who}`) || this.perTenant.check(ctx.tenantId);
    if (wait > 0) {
      const res = c.switchToHttp().getResponse<{ setHeader(k: string, v: string | number): void }>();
      res.setHeader('Retry-After', wait);
      throw new ProblemError(429, 'rate_limited', 'Limite de operações caras excedido');
    }
    return true;
  }
}
