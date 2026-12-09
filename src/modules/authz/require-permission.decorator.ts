import { SetMetadata } from '@nestjs/common';
export const PERMISSION_KEY = 'required_permission';
export const AUTHENTICATED_ONLY_KEY = 'authenticated_only';
export const RequirePermission = (code: string) => SetMetadata(PERMISSION_KEY, code);
/** Rota que exige apenas autenticação (ex.: GET /v1/session). Declaração explícita: sem ela, o PermissionsGuard nega (negado por padrão). */
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY_KEY, true);
export const PUBLIC_KEY = 'public_route';
/** Rota sem autenticação (ex.: webhook com assinatura própria, saúde). Exceção explícita e revisada: o padrão é NEGAR (SEC-CI-004). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);
export const PORTAL_ONLY_KEY = 'portal_only';
/** Rota do portal do cliente (/v1/portal/*): só sessão de contato (kind client). Rotas da equipe recusam sessão de portal (REQ-API-022). */
export const PortalOnly = () => SetMetadata(PORTAL_ONLY_KEY, true);
