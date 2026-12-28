/**
 * Cliente HTTP tipado do app da equipe (mesmo padrão de `portal/api/client.ts`). Base `/api`: o proxy do Vite injeta o
 * token e repassa ao NestJS (o front nunca guarda credencial). Tenant NUNCA vai no caminho/corpo: vem do token (REQ-API-007).
 * Só os campos que os mapeadores usam; fonte: contracts/openapi/components/schemas.yaml.
 */

export type MemberRoleApi = 'owner' | 'admin' | 'lawyer' | 'paralegal' | 'finance' | 'viewer';

export interface SessionDto {
  user: { id: string; fullName?: string; email?: string };
  tenant: { id: string; displayName?: string };
  membership?: { id?: string; role?: MemberRoleApi };
  role: MemberRoleApi;
  permissions: string[];
}
export interface MemberDto {
  id: string;
  userId: string;
  role: MemberRoleApi;
  status: string;
  email?: string;
  fullName?: string;
}
export interface ClientDto {
  id: string;
  name: string;
  documentLast4?: string | null;
  archivedAt?: string | null;
}
export interface CaseDto {
  id: string;
  clientId: string;
  code: string;
  title: string;
  specialtyId?: string | null;
  status: string;
  stage: string;
  responsibleId?: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  readiness?: { pct: string; formulaVersion: number };
}
export interface DocumentVersionDto {
  id: string;
  documentId: string;
  versionNo: number;
  pageCount?: number | null;
  validationStatus: 'pending' | 'under_review' | 'approved' | 'rejected' | 'resubmission_requested';
  rejectionReason?: string | null;
  createdAt: string;
}
export interface DocumentDto {
  id: string;
  caseId: string;
  title: string;
  docType?: string | null;
  currentVersionId?: string | null;
  createdAt: string;
  rowVersion: number;
  versions?: DocumentVersionDto[];
}
export interface PageTextDto {
  pageNo: number;
  text: string;
  isCurrent?: boolean;
}
export interface CitationDto {
  documentVersionId: string;
  pageNo: number;
  quote: string;
}
export interface FactDto {
  id: string;
  caseId: string;
  label: string;
  valueText?: string | null;
  valueNumeric?: string | null;
  valueDate?: string | null;
  valueJson?: Record<string, unknown> | null;
  confidence?: string | null;
  status: 'proposed' | 'confirmed' | 'corrected' | 'rejected';
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rowVersion: number;
  citations?: CitationDto[];
}
export interface DraftBlockDto {
  id: string;
  type?: string;
  heading?: string;
  title?: string;
  text?: string;
  factIds?: string[];
}
export interface DraftVersionDto {
  id: string;
  draftId: string;
  caseId: string;
  versionNo: number;
  content: { blocks?: DraftBlockDto[] } & Record<string, unknown>;
  contentHash: string;
  createdByActor: 'human' | 'ai' | 'system';
  createdBy?: string | null;
  reviewState: 'sealed' | 'rendering' | 'render_failed' | 'in_review' | 'approved' | 'rejected' | 'superseded';
  createdAt: string;
}
export interface DraftDto {
  id: string;
  caseId: string;
  title: string;
  currentApprovedVersionId?: string | null;
  versions?: DraftVersionDto[];
}
export interface InternalDeadlineDto {
  id: string;
  caseId: string;
  title: string;
  dueAt: string;
  status: 'open' | 'done' | 'missed' | 'canceled';
  source: string;
  rowVersion: number;
}
export interface ProceduralDeadlineDto {
  id: string;
  caseId: string;
  title: string;
  dueDate: string;
  status: 'pending_confirmation' | 'confirmed' | 'fulfilled' | 'missed' | 'canceled' | 'dismissed';
  legalBasis?: string | null;
  rowVersion: number;
}

/** Erro de API com o código estável do problem+json (RFC 9457). status 0 = rede/servidor fora. */
export class HttpApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    detail?: string,
  ) {
    super(detail ?? (status === 0 ? 'Servidor não respondeu' : `HTTP ${status}${code ? ` (${code})` : ''}`));
  }
}

export interface ApiClientOptions {
  /** Padrão `/api` (proxy do Vite). */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  newId?: () => string;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
interface CallOpts {
  body?: unknown;
  ifMatch?: number;
  idempotent?: boolean;
  mergePatch?: boolean;
}

export interface ApiClient {
  call<T>(method: Method, path: string, opts?: CallOpts): Promise<T>;
  /** Lê todas as páginas de uma lista `{data, page:{nextCursor, hasMore}}` (REQ-API-051). */
  list<T>(path: string): Promise<T[]>;
}

const fallbackId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function createApiClient(o: ApiClientOptions = {}): ApiClient {
  const baseUrl = o.baseUrl ?? '/api';
  const fetchImpl = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const newId = o.newId ?? fallbackId;

  async function call<T>(method: Method, path: string, opts: CallOpts = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', 'X-Request-Id': newId() };
    if (opts.body !== undefined) headers['Content-Type'] = opts.mergePatch ? 'application/merge-patch+json' : 'application/json';
    if (opts.ifMatch !== undefined) headers['If-Match'] = `W/"${opts.ifMatch}"`;
    if (opts.idempotent) headers['Idempotency-Key'] = newId();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        cache: 'no-store',
        ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
      });
    } catch {
      throw new HttpApiError(0);
    }
    if (!res.ok) {
      let code: string | undefined;
      let detail: string | undefined;
      try {
        const j = (await res.json()) as { code?: unknown; detail?: unknown; title?: unknown };
        if (typeof j.code === 'string') code = j.code;
        if (typeof j.detail === 'string') detail = j.detail;
        else if (typeof j.title === 'string') detail = j.title;
      } catch {
        /* corpo não-JSON */
      }
      throw new HttpApiError(res.status, code, detail);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async function list<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 50; guard++) {
      const sep = path.includes('?') ? '&' : '?';
      const r = await call<{ data?: T[]; page?: { nextCursor?: string | null; hasMore?: boolean } } | T[]>(
        'GET',
        `${path}${sep}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      if (Array.isArray(r)) return r;
      out.push(...(r.data ?? []));
      if (!r.page?.hasMore || !r.page.nextCursor) break;
      cursor = r.page.nextCursor;
    }
    return out;
  }

  return { call, list };
}

export const enc = encodeURIComponent;
