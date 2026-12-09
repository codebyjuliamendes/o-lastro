import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';

// RFC 9457 problem+json conforme contracts/openapi (Problem): code do enum ProblemCode, requestId, retryable.
// 404 e não 403 para recurso de outro tenant (ARQ-CI-004/anti-enumeração).
export interface FieldError {
  pointer: string;
  code: string;
  message: string;
}

export class ProblemError extends HttpException {
  constructor(
    status: number,
    public readonly code: string,
    title: string,
    public readonly errors?: FieldError[],
    /** 429: segundos até poder tentar de novo (vira Retry-After) */
    public readonly retryAfterSec?: number,
  ) {
    super({ status, code, title }, status);
  }
}

const BY_STATUS: Record<number, [string, string]> = {
  400: ['invalid_request', 'Requisição inválida'],
  401: ['unauthenticated', 'Autenticação necessária'],
  403: ['permission_denied', 'Acesso negado'],
  404: ['not_found', 'Não encontrado'],
  409: ['conflict', 'Conflito'],
  412: ['precondition_failed', 'Pré-condição falhou'],
  413: ['payload_too_large', 'Conteúdo grande demais'],
  415: ['unsupported_media_type', 'Tipo de mídia não suportado'],
  422: ['validation_failed', 'Falha de validação'],
  428: ['precondition_required', 'Pré-condição obrigatória'],
  429: ['rate_limited', 'Limite de requisições excedido'],
  503: ['service_unavailable', 'Serviço indisponível'],
};
const RETRYABLE = new Set([429, 502, 503, 504]);

// SQLSTATE do banco -> problem+json (nunca devolve mensagem/detalhe do banco; SEC-API-*). Violação de RLS/privilégio vira 403 genérico.
const PG_MAP: Record<string, [number, string, string]> = {
  '23505': [409, 'conflict', 'Conflito com registro existente'],
  '23503': [422, 'validation_failed', 'Referência inválida'],
  '23514': [422, 'validation_failed', 'Valor fora das regras do recurso'],
  '23502': [422, 'validation_failed', 'Campo obrigatório ausente'],
  '22P02': [422, 'validation_failed', 'Formato de valor inválido'],
  '22007': [422, 'validation_failed', 'Data inválida'],
  '22008': [422, 'validation_failed', 'Data inválida'],
  '22003': [422, 'validation_failed', 'Valor fora do intervalo'],
  '22001': [422, 'validation_failed', 'Texto longo demais'],
  '55000': [409, 'invalid_state', 'Estado inválido para a operação'],
  '42501': [403, 'permission_denied', 'Acesso negado'],
  P0403: [403, 'permission_denied', 'Acesso negado'],
  '40001': [409, 'conflict', 'Conflito de concorrência; tente novamente'],
  '40P01': [409, 'conflict', 'Conflito de concorrência; tente novamente'],
  '57014': [503, 'service_unavailable', 'Tempo limite excedido'],
  '55P03': [503, 'service_unavailable', 'Recurso ocupado; tente novamente'],
};

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse();
    const req = host.switchToHttp().getRequest();
    let status = 500,
      code = 'internal_error',
      title = 'Erro interno';
    let errors: FieldError[] | undefined;
    if (e instanceof ProblemError) {
      status = e.getStatus();
      code = e.code;
      title = (e.getResponse() as { title: string }).title;
      errors = e.errors;
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      [code, title] = BY_STATUS[status] ?? (status >= 500 ? ['internal_error', 'Erro interno'] : ['invalid_request', 'Requisição inválida']);
    } else if (Number.isInteger((e as { status?: unknown })?.status) && (e as { status: number }).status >= 400 && (e as { status: number }).status < 500) {
      // erros 4xx do body-parser (413, 400 de JSON malformado) não são HttpException: não podem virar 500
      status = (e as { status: number }).status;
      [code, title] = BY_STATUS[status] ?? ['invalid_request', 'Requisição inválida'];
    } else if (typeof (e as { code?: unknown })?.code === 'string' && PG_MAP[(e as { code: string }).code]) {
      [status, code, title] = PG_MAP[(e as { code: string }).code]!;
    }
    const requestId: string = req.requestId ?? '';
    if (status >= 500 && status !== 501) {
      // 501 é resposta deliberada (recurso não implementado, ex.: consentimentos POR-008), não falha: sem log de unhandled_error (PEND-V-80).
      // PEND-V-59c: 500 nunca some em silêncio. Só classe e ids opacos (OBS-003: sem mensagem de banco, conteúdo ou PII).
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'unhandled_error',
          request_id: requestId,
          status,
          code,
          err_class: (e as Error)?.constructor?.name ?? 'unknown',
        }),
      );
    }
    if (requestId) res.setHeader('X-Request-Id', requestId);
    if (status === 429 && !res.getHeader?.('Retry-After'))
      res.setHeader('Retry-After', String(e instanceof ProblemError && e.retryAfterSec ? Math.min(e.retryAfterSec, 86_400) : 30));
    // Nunca devolver mensagem de banco/stack ao cliente (SEC-API-*).
    res
      .status(status)
      .type('application/problem+json')
      .json({ type: `urn:problem:${code}`, title, status, code, requestId, retryable: RETRYABLE.has(status), ...(errors ? { errors } : {}) });
  }
}
