import { ApiError, NetworkError } from './errors';
import type { DocumentRequest, DocumentVersion, Page, PortalCase, PortalSession, Problem, UploadInitRequest, UploadInitResponse } from './types';

/** Porta do portal: o app só conhece esta interface (HTTP real ou mock). Sem tenant: a API deriva da sessão (REQ-API-007). */
export interface PortalApi {
  /** EP-AUTH-004 POST /v1/portal/links/redeem (sem sessão; Idempotency-Key obrigatório). */
  redeemLink(token: string, idempotencyKey: string): Promise<PortalSession>;
  /** EP-POR-001 GET /v1/portal/cases */
  listCases(): Promise<Page<PortalCase>>;
  /** EP-POR-002 GET /v1/portal/cases/{caseId} */
  getCase(caseId: string): Promise<PortalCase>;
  /** EP-POR-003 GET /v1/portal/requests */
  listRequests(): Promise<Page<DocumentRequest>>;
  /** EP-POR-004 GET /v1/portal/requests/{requestId} */
  getRequest(requestId: string): Promise<DocumentRequest>;
  /** EP-POR-005 POST /v1/portal/requests/{requestId}/items/{itemId}/uploads (Idempotency-Key obrigatório) */
  initUpload(requestId: string, itemId: string, body: UploadInitRequest, idempotencyKey: string): Promise<UploadInitResponse>;
  /** EP-POR-006 POST /v1/portal/uploads/{uploadId}/complete (Idempotency-Key obrigatório) */
  completeUpload(uploadId: string, idempotencyKey: string): Promise<DocumentVersion>;
}

/** Envio direto do arquivo à URL assinada fornecida pela API (fase entre EP-POR-005 e 006). Nunca leva a sessão do portal. */
export interface SignedUploader {
  put(url: string, file: Blob, opts: { contentType: string; onProgress: (fraction: number) => void; signal?: AbortSignal }): Promise<void>;
}

export interface HttpClientOptions {
  baseUrl: string;
  fetchImpl: typeof fetch;
  /** Token em MEMÓRIA (session.ts). Nunca localStorage/cookie legível. */
  getSessionToken: () => string | undefined;
  newId: () => string;
}

export function createHttpPortalApi(o: HttpClientOptions): PortalApi {
  async function call<T>(method: 'GET' | 'POST', path: string, opts: { body?: unknown; idempotencyKey?: string; auth?: boolean } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', 'X-Request-Id': o.newId() };
    if (opts.auth !== false) {
      const t = o.getSessionToken();
      if (t) headers['Authorization'] = `Bearer ${t}`;
    }
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await o.fetchImpl(`${o.baseUrl}${path}`, {
        method,
        headers,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
      });
    } catch {
      throw new NetworkError();
    }
    if (!res.ok) {
      let p: Problem = { status: res.status };
      try {
        const j = (await res.json()) as Partial<Problem>;
        p = { status: res.status, ...(typeof j.code === 'string' && { code: j.code }), ...(typeof j.requestId === 'string' && { requestId: j.requestId }) };
      } catch {
        /* corpo não-JSON: segue só com o status */
      }
      if (!p.requestId) {
        const rid = res.headers.get('X-Request-Id');
        if (rid) p.requestId = rid;
      }
      throw ApiError.fromProblem(p, res.headers.get('Retry-After'));
    }
    return (await res.json()) as T;
  }
  const enc = encodeURIComponent;
  return {
    redeemLink: (token, idempotencyKey) => call('POST', '/v1/portal/links/redeem', { body: { token }, idempotencyKey, auth: false }),
    listCases: () => call('GET', '/v1/portal/cases'),
    getCase: (id) => call('GET', `/v1/portal/cases/${enc(id)}`),
    listRequests: () => call('GET', '/v1/portal/requests'),
    getRequest: (id) => call('GET', `/v1/portal/requests/${enc(id)}`),
    initUpload: (rid, iid, body, idempotencyKey) => call('POST', `/v1/portal/requests/${enc(rid)}/items/${enc(iid)}/uploads`, { body, idempotencyKey }),
    completeUpload: (uid, idempotencyKey) => call('POST', `/v1/portal/uploads/${enc(uid)}/complete`, { idempotencyKey }),
  };
}

/** Envio por XHR (progresso real). Só navegador; sem credenciais; sem Authorization. Resposta do Storage: VERIFICAR (OPEN-API-007). */
export const xhrSignedUploader: SignedUploader = {
  put(url, file, opts) {
    return new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Type', opts.contentType);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) opts.onProgress(e.loaded / e.total);
      };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status >= 500 ? 503 : 422)));
      xhr.onerror = () => reject(new NetworkError());
      xhr.onabort = () => reject(new NetworkError());
      opts.signal?.addEventListener('abort', () => xhr.abort());
      xhr.send(file);
    });
  },
};
