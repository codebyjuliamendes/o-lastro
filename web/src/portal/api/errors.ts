import type { Problem } from './types';

export type ErrorKind = 'session' | 'not_found' | 'forbidden' | 'rate_limited' | 'server' | 'network' | 'rejected';

/** Erro do cliente HTTP. `kind` é só classificação para a UX; mensagens vivem em strings.ts. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  constructor(status: number, opts: { code?: string; requestId?: string; retryAfterSeconds?: number } = {}) {
    super(`api_error_${status}`); // sem corpo/URL/token na mensagem (OBS-003)
    this.name = 'ApiError';
    this.status = status;
    if (opts.code !== undefined) this.code = opts.code;
    if (opts.requestId !== undefined) this.requestId = opts.requestId;
    if (opts.retryAfterSeconds !== undefined) this.retryAfterSeconds = opts.retryAfterSeconds;
  }
  static fromProblem(p: Problem, retryAfter?: string | null): ApiError {
    const secs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined;
    return new ApiError(p.status, {
      ...(p.code !== undefined && { code: p.code }),
      ...(p.requestId !== undefined && { requestId: p.requestId }),
      ...(secs !== undefined && { retryAfterSeconds: secs }),
    });
  }
}

/** Falha de transporte (sem resposta HTTP). */
export class NetworkError extends Error {
  constructor() {
    super('network_error');
    this.name = 'NetworkError';
  }
}

export function classifyError(e: unknown): { kind: ErrorKind; requestId?: string; retryAfterSeconds?: number } {
  if (e instanceof ApiError) {
    const extra = {
      ...(e.requestId !== undefined && { requestId: e.requestId }),
      ...(e.retryAfterSeconds !== undefined && { retryAfterSeconds: e.retryAfterSeconds }),
    };
    if (e.status === 401) return { kind: 'session', ...extra };
    if (e.status === 404) return { kind: 'not_found', ...extra };
    if (e.status === 403) return { kind: 'forbidden', ...extra };
    if (e.status === 429) return { kind: 'rate_limited', ...extra };
    if (e.status >= 500) return { kind: 'server', ...extra };
    return { kind: 'rejected', ...extra }; // 400/402/409/413/415/422...
  }
  return { kind: 'network' };
}
