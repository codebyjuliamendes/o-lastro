import type { PortalApi, SignedUploader } from './client';
import { ApiError, NetworkError } from './errors';
import type { CaseStage, DocumentRequest, DocumentVersion, Page, PortalCase, PortalSession, UploadInitRequest, UploadInitResponse } from './types';

/**
 * DOUBLE local do cliente HTTP (sem rede, sem backend). Fixtures 100% SINTÉTICAS (CLAUDE.md §9.2).
 * Não reproduz regra de negócio: devolve o que o teste/cenário mandar. Falhas injetáveis por operação.
 */
export const FIXTURE = {
  caseId: '00000000-0000-4000-8000-000000000001',
  requestId: '00000000-0000-4000-8000-0000000000a1',
  itemIds: ['00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2'],
  token: 'lnk_SINTETICO_NAO_REAL',
  sessionToken: 'pst_SINTETICO_NAO_REAL',
};

export function fixtureCase(stage: CaseStage = 'awaiting_documents', pendingRequests: number | 'absent' = 2): PortalCase {
  return { id: FIXTURE.caseId, code: '0001/2026', title: 'Contrato social', stage, ...(pendingRequests !== 'absent' && { pendingRequests }) };
}

export function fixtureRequest(): DocumentRequest {
  return {
    id: FIXTURE.requestId,
    caseId: FIXTURE.caseId,
    title: 'Documentos do contrato social',
    status: 'sent',
    items: [
      { id: FIXTURE.itemIds[0]!, docType: 'id_document', name: 'Documento de identidade (sintético)', isRequired: true, status: 'pending', position: 1 },
      {
        id: FIXTURE.itemIds[1]!,
        docType: 'proof_of_address',
        name: 'Comprovante de endereço (sintético)',
        isRequired: true,
        status: 'rejected',
        position: 2,
        rejectionReason: 'Imagem cortada (texto sintético)',
      },
    ],
  };
}

const page = <T>(data: T[]): Page<T> => ({ data, page: { nextCursor: null, hasMore: false } });

export type MockOp = keyof PortalApi;

export class MockPortalApi implements PortalApi {
  case: PortalCase = fixtureCase();
  requests: DocumentRequest[] = [fixtureRequest()];
  /** Chamadas feitas (para asserções): só nome e chaves de idempotência, nunca segredos. */
  readonly calls: { op: MockOp; idempotencyKey?: string }[] = [];
  private failures: Partial<Record<MockOp, (ApiError | NetworkError)[]>> = {};
  private seq = 0;

  /** Enfileira falha para as próximas chamadas da operação. */
  failNext(op: MockOp, err: ApiError | NetworkError, times = 1): void {
    this.failures[op] = [...(this.failures[op] ?? []), ...Array.from({ length: times }, () => err)];
  }
  private enter(op: MockOp, idempotencyKey?: string): void {
    this.calls.push({ op, ...(idempotencyKey !== undefined && { idempotencyKey }) });
    const q = this.failures[op];
    const f = q?.shift();
    if (f) throw f;
  }
  async redeemLink(token: string, idempotencyKey: string): Promise<PortalSession> {
    this.enter('redeemLink', idempotencyKey);
    if (token !== FIXTURE.token) throw new ApiError(404, { code: 'link_invalid', requestId: 'req-mock-redeem' });
    return { sessionToken: FIXTURE.sessionToken, tokenType: 'opaque', expiresAt: '2030-01-01T00:00:00Z' };
  }
  async listCases(): Promise<Page<PortalCase>> {
    this.enter('listCases');
    return page([this.case]);
  }
  async getCase(caseId: string): Promise<PortalCase> {
    this.enter('getCase');
    if (caseId !== this.case.id) throw new ApiError(404, { code: 'not_found', requestId: 'req-mock-case' });
    return this.case;
  }
  async listRequests(): Promise<Page<DocumentRequest>> {
    this.enter('listRequests');
    return page(this.requests);
  }
  async getRequest(id: string): Promise<DocumentRequest> {
    this.enter('getRequest');
    const r = this.requests.find((x) => x.id === id);
    if (!r) throw new ApiError(404, { code: 'not_found', requestId: 'req-mock-request' });
    return r;
  }
  async initUpload(_rid: string, _iid: string, body: UploadInitRequest, idempotencyKey: string): Promise<UploadInitResponse> {
    this.enter('initUpload', idempotencyKey);
    this.seq += 1;
    void body;
    return { uploadId: `00000000-0000-4000-8000-00000000c${String(this.seq).padStart(3, '0')}`, signedUploadUrl: 'https://storage.exemplo.invalid/signed/sintetico', expiresAt: '2030-01-01T00:00:00Z' };
  }
  async completeUpload(uploadId: string, idempotencyKey: string): Promise<DocumentVersion> {
    this.enter('completeUpload', idempotencyKey);
    return {
      id: `${uploadId}-v`,
      documentId: `${uploadId}-d`,
      caseId: FIXTURE.caseId,
      versionNo: 1,
      sha256: '0'.repeat(64),
      sizeBytes: 1,
      mimeType: 'application/pdf',
      scanStatus: 'pending',
      validationStatus: 'pending',
      createdAt: '2030-01-01T00:00:00Z',
    };
  }
}

/** Uploader simulado: progresso em 4 passos; falhas injetáveis (rede ou HTTP do storage). */
export class MockSignedUploader implements SignedUploader {
  readonly puts: { url: string; size: number }[] = [];
  private failures: (ApiError | NetworkError)[] = [];
  failNext(err: ApiError | NetworkError, times = 1): void {
    this.failures.push(...Array.from({ length: times }, () => err));
  }
  async put(url: string, file: Blob, opts: { onProgress: (f: number) => void }): Promise<void> {
    this.puts.push({ url, size: file.size });
    const f = this.failures.shift();
    if (f) {
      opts.onProgress(0.3);
      throw f;
    }
    for (const x of [0.25, 0.5, 0.75, 1]) opts.onProgress(x);
  }
}
