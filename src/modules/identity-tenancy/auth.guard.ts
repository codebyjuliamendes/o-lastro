import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProblemError } from '../../shared/problem';
import { PORTAL_SESSIONS, PortalSessionPort, SESSION_PREFIX } from '../portal/portal-session.port';
import { PUBLIC_KEY } from '../authz/require-permission.decorator';
import { IdentityService } from './identity.service';
import { TOKEN_VERIFIER, TokenVerifier } from './token-verifier.port';

// Guard GLOBAL (APP_GUARD): toda rota exige token, exceto as marcadas @Public() (achado 8).
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier,
    private readonly identity: IdentityService,
    private readonly reflector: Reflector,
    @Inject(PORTAL_SESSIONS) private readonly portal: PortalSessionPort,
  ) {}

  async canActivate(c: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, [c.getHandler(), c.getClass()]) === true) return true;
    const req = c.switchToHttp().getRequest();
    const h = String(req.headers['authorization'] ?? '');
    const m = /^Bearer ([A-Za-z0-9._~+/=-]+)$/.exec(h);
    if (!m) throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária');
    if (m[1]!.startsWith(SESSION_PREFIX)) {
      // Sessão opaca do portal (contato do cliente): tenant e contato vêm do BANCO (hash do token), nunca da requisição.
      const ctx = await this.portal.resolve(m[1]!, req.ip ?? null, req.requestId);
      if (!ctx) throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária');
      req.ctx = ctx;
      return true;
    }
    let token;
    try {
      token = await this.verifier.verify(m[1]!);
    } catch {
      throw new ProblemError(401, 'unauthenticated', 'Autenticação necessária');
    }
    // Tenant e ator: SOMENTE do token + banco. Cabeçalhos X-Tenant-*, corpo e caminho são ignorados (REQ-API-007).
    req.ctx = await this.identity.resolveContext(token, req.ip ?? null, req.requestId);
    return true;
  }
}
