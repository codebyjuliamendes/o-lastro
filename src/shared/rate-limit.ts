// Limite de taxa em memória por chave (janela fixa). Primeira defesa da aplicação (SEC-API-*, REQ-API-0xx: 429 + Retry-After).
// LIMITE CONHECIDO: por instância; a quota global/por plano é do gateway/borda (PEND-V-70). Chave = IP de req.ip (trust proxy declarado em configureApp).
import { isProductionLike } from './production-guard';
export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** teto de chaves rastreadas (anti-exaustão de memória por IP forjado); acima dele, as mais antigas são descartadas */
  maxKeys?: number;
  now?: () => number;
}

export class FixedWindowLimiter {
  private readonly hits = new Map<string, { start: number; n: number }>();
  constructor(private readonly o: RateLimitOptions) {}
  /** devolve segundos até liberar (>0) se excedeu; 0 se permitido */
  check(key: string): number {
    const now = (this.o.now ?? Date.now)();
    const cur = this.hits.get(key);
    if (!cur || now - cur.start >= this.o.windowMs) {
      this.hits.delete(key); // reinsere ao final (ordem de inserção = mais recente)
      this.hits.set(key, { start: now, n: 1 });
      this.evict();
      return 0;
    }
    cur.n += 1;
    return cur.n > this.o.max ? Math.max(1, Math.ceil((cur.start + this.o.windowMs - now) / 1000)) : 0;
  }
  /**
   * Acima do teto, descarta em LOTE (até 90% do teto): primeiro as chaves cuja janela já expirou, depois as NÃO bloqueadas de menor `start`;
   * chaves bloqueadas só saem se não restar outra (varrer milhares de /64s não zera contador de quem já foi bloqueado).
   */
  private evict(): void {
    const cap = this.o.maxKeys ?? 10_000;
    if (this.hits.size <= cap) return;
    const now = (this.o.now ?? Date.now)();
    const target = Math.floor(cap * 0.9);
    for (const [k, v] of this.hits) if (now - v.start >= this.o.windowMs) this.hits.delete(k);
    if (this.hits.size <= target) return;
    const order = [...this.hits.entries()].sort(([, a], [, b]) => Number(a.n > this.o.max) - Number(b.n > this.o.max) || a.start - b.start);
    for (const [k] of order) {
      if (this.hits.size <= target) break;
      this.hits.delete(k);
    }
  }
}

type Req = { ip?: string; socket?: { remoteAddress?: string }; requestId?: string };
type Res = { setHeader(k: string, v: string | number): void; status(n: number): Res; type(t: string): Res; json(b: unknown): void };

export function rateLimitMiddleware(limiter: FixedWindowLimiter) {
  return (req: Req, res: Res, next: () => void): void => {
    const wait = limiter.check(clientKey(req.ip ?? req.socket?.remoteAddress));
    if (wait > 0) {
      // Middleware roda antes dos filtros do Nest: responde problem+json aqui, no mesmo formato do ProblemFilter.
      res.setHeader('Retry-After', wait);
      res
        .status(429)
        .type('application/problem+json')
        .json({
          type: 'urn:problem:rate_limited',
          title: 'Limite de requisições excedido',
          status: 429,
          code: 'rate_limited',
          requestId: req.requestId ?? '',
          retryable: true,
        });
      return;
    }
    next();
  };
}

/** Chave do cliente por rede: IPv4 inteiro; IPv6 pelo prefixo /64 (um host controla o /64 inteiro, rodar o endereço não burla o limite); IPv4 mapeado vira IPv4. */
export function clientKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower);
  if (mapped) return mapped[1]!;
  if (!lower.includes(':')) return lower;
  const [head = '', tail = ''] = lower.split('::') as [string?, string?];
  const h = head === '' ? [] : head.split(':');
  const t = lower.includes('::') && tail !== '' ? tail.split(':') : [];
  const groups = lower.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  const num = (g: string | undefined): number => (g === undefined || g === '' ? 0 : Number.parseInt(g, 16));
  // IPv4 mapeado na forma hexadecimal (::ffff:7f00:1 = 127.0.0.1): mesma chave do IPv4, senão um host teria duas "identidades"
  if (groups.length === 8 && groups.slice(0, 5).every((g) => num(g) === 0) && num(groups[5]) === 0xffff) {
    const hi = num(groups[6]);
    const lo = num(groups[7]);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${groups
    .slice(0, 4)
    .map((g) => (g === '' ? '0' : g.replace(/^0+(?=.)/, '')))
    .join(':')}::/64`;
}

/** RATE_LIMIT_PER_MIN: inteiro positivo; valor inválido NUNCA vira "sem limite" em silêncio. 0 (desliga, só carga) é recusado em produção. */
export function resolveRateLimit(nodeEnv: string | undefined, raw: string | undefined, fallback = 600): number {
  if (raw === undefined) return fallback;
  if (!/^\d{1,6}$/.test(raw)) throw new Error('RATE_LIMIT_PER_MIN inválido: informe um inteiro positivo (limite de requisições por minuto por cliente)');
  const n = Number(raw);
  if (n === 0 && isProductionLike(nodeEnv)) throw new Error('RATE_LIMIT_PER_MIN=0 (sem limite) é proibido em produção');
  return n;
}
