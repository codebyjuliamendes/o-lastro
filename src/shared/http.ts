import { CallHandler, ExecutionContext, INestApplication, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Observable, map } from 'rxjs';
import { ProblemFilter } from './problem';
import { isProductionLike } from './production-guard';
import { FixedWindowLimiter, rateLimitMiddleware, resolveRateLimit } from './rate-limit';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// REQ-API-009: X-Request-Id gerado se ausente/inválido; ecoado na resposta (e usado em log e auditoria).
export function requestIdMiddleware(
  req: { headers: Record<string, unknown>; requestId?: string },
  res: { setHeader(k: string, v: string): void },
  next: () => void,
): void {
  const h = String(req.headers['x-request-id'] ?? '');
  req.requestId = UUID.test(h) ? h.toLowerCase() : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

// S7: cabeçalhos de segurança (sem dependência nova): nosniff, HSTS, referrer, sem cache de resposta de API. CORS: allowlist configurável abaixo.
export function securityHeadersMiddleware(_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
}

// S7: CORS por allowlist EXATA e configurável (CORS_ALLOWED_ORIGINS, lista separada por vírgula; padrão vazio = nenhum). Sem curinga, sem credenciais por cookie
// (a API usa bearer). Origem fora da lista: sem cabeçalhos CORS (o navegador bloqueia); preflight negado = 403.
export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') return [];
  return raw.split(',').map((o) => {
    const v = o.trim();
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      throw new Error(`CORS_ALLOWED_ORIGINS: origem inválida "${v}"`);
    }
    if (!['https:', 'http:'].includes(u.protocol) || u.origin !== v || v.includes('*'))
      throw new Error(`CORS_ALLOWED_ORIGINS: use origem exata (esquema://host[:porta]), sem curinga: "${v}"`);
    return v;
  });
}
type CorsReq = { method?: string; headers: Record<string, unknown> };
type CorsRes = { setHeader(k: string, v: string): void; statusCode: number; end(): void };
export function corsMiddleware(allowed: string[]): (req: CorsReq, res: CorsRes, next: () => void) => void {
  const set = new Set(allowed);
  return (req, res, next) => {
    const origin = req.headers['origin'];
    if (typeof origin !== 'string') return next();
    res.setHeader('Vary', 'Origin');
    const preflight = req.method === 'OPTIONS' && typeof req.headers['access-control-request-method'] === 'string';
    if (!set.has(origin)) {
      if (preflight) {
        res.statusCode = 403;
        return res.end();
      }
      return next();
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Location, X-Request-Id, Idempotency-Replayed, Retry-After');
    if (preflight) {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, If-Match, X-Request-Id');
      res.setHeader('Access-Control-Max-Age', '600');
      res.statusCode = 204;
      return res.end();
    }
    next();
  };
}

// REQ-API-008: recurso único com rowVersion ganha ETag fraco W/"<rowVersion>".
@Injectable()
export class EtagInterceptor implements NestInterceptor {
  intercept(c: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = c.switchToHttp().getResponse<{ setHeader(k: string, v: string): void }>();
    return next.handle().pipe(
      map((body) => {
        if (body && typeof body === 'object' && !Array.isArray(body) && 'rowVersion' in body && Number.isInteger((body as { rowVersion: unknown }).rowVersion))
          res.setHeader('ETag', `W/"${(body as { rowVersion: number }).rowVersion}"`);
        return body;
      }),
    );
  }
}

/** Configuração HTTP única (produção e testes): request-id, ETag, problem+json. */
export interface HttpOptions {
  /** limite por IP; omitido = padrão de produção (RATE_LIMIT_PER_MIN ou 600/min). 0 desliga (somente testes de carga). */
  rateLimitPerMin?: number;
  /** origens CORS permitidas; omitido = CORS_ALLOWED_ORIGINS (padrão vazio). */
  corsOrigins?: string[];
}
/** S9/PEND-V-59g: req.ip só é confiável atrás de proxy declarado; em produção TRUST_PROXY_HOPS é OBRIGATÓRIO (0-99). Fora dela, opcional. */
export function resolveTrustProxy(nodeEnv: string | undefined, hops: string | undefined): number | null {
  const ok = hops !== undefined && /^\d{1,2}$/.test(hops);
  // Produção: 1 a 3 (0 = req.ip é o proxy, todos os clientes dividem um balde; >3 = cliente forja X-Forwarded-For e foge do limite).
  if (isProductionLike(nodeEnv) && (!ok || Number(hops) < 1 || Number(hops) > 3))
    throw new Error('TRUST_PROXY_HOPS é obrigatório em produção (inteiro de 1 a 3: nº de proxies confiáveis à frente da API)');
  return ok ? Number(hops) : null;
}
export function configureApp(app: INestApplication, opts: HttpOptions = {}): void {
  const hops = resolveTrustProxy(process.env['NODE_ENV'], process.env['TRUST_PROXY_HOPS']);
  if (hops !== null) (app.getHttpAdapter().getInstance() as { set(k: string, v: number): void }).set('trust proxy', hops);
  // PATCH usa application/merge-patch+json (RFC 7396; REQ-API-0xx): mesmo parser do JSON, com limite explícito de corpo.
  (app as unknown as { useBodyParser(t: string, o: object): void }).useBodyParser('json', {
    type: ['application/json', 'application/merge-patch+json'],
    limit: '256kb',
  });
  (app.getHttpAdapter().getInstance() as { disable(k: string): void }).disable('x-powered-by');
  app.use(corsMiddleware(opts.corsOrigins ?? parseCorsOrigins(process.env['CORS_ALLOWED_ORIGINS']))); // S7: antes dos demais (preflight não passa por auth)
  app.use(securityHeadersMiddleware); // S7
  app.use(requestIdMiddleware);
  const max = opts.rateLimitPerMin ?? resolveRateLimit(process.env['NODE_ENV'], process.env['RATE_LIMIT_PER_MIN']);
  if (max > 0) app.use(rateLimitMiddleware(new FixedWindowLimiter({ windowMs: 60_000, max })));
  app.useGlobalInterceptors(new EtagInterceptor());
  app.useGlobalFilters(new ProblemFilter());
}

/** Parâmetro de paginação do contrato: limit 1..100 (padrão 25) e cursor opaco (REQ-API-050/051). */
export function parseLimit(limit: string | undefined, fail: (m: string) => never): number {
  if (limit === undefined) return 25;
  if (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) return fail('Parâmetro limit inválido');
  return Number(limit);
}
export const encodeCursor = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
export function decodeCursor<T>(c: string, fail: () => never): T {
  try {
    if (!/^[A-Za-z0-9_-]{1,512}$/.test(c)) return fail();
    return JSON.parse(Buffer.from(c, 'base64url').toString()) as T;
  } catch {
    return fail();
  }
}
export interface Page<T> {
  data: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}
