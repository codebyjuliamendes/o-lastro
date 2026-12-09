/**
 * Tipos MÍNIMOS escritos à mão a partir de contracts/openapi (sem gerador instalado; PEND-V-100).
 * Fonte: schemas PortalCase, CaseStage, DocumentRequest(+Item), UploadInitRequest/Response, DocumentVersion,
 * PortalRedeemRequest, PortalSession, Problem, Page. Só os campos que o portal usa. Não editar para "adivinhar" a API.
 */
export type CaseStage =
  | 'intake'
  | 'awaiting_documents'
  | 'document_analysis'
  | 'legal_analysis'
  | 'drafting'
  | 'professional_review'
  | 'ready_to_file'
  | 'filed'
  | 'monitoring'
  | 'closed';

/** PortalCase (x-status: verificar). `pendingRequests` é PROPOSTA do contrato: pode faltar (ausente != zero). */
export interface PortalCase {
  id: string;
  code?: string;
  title: string;
  stage: CaseStage;
  pendingRequests?: number;
}

export interface Page<T> {
  data: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export type RequestItemStatus = 'pending' | 'received' | 'under_review' | 'approved' | 'rejected' | 'waived';
export type RequestStatus = 'draft' | 'sent' | 'partial' | 'complete' | 'overdue' | 'canceled';

export interface DocumentRequestItem {
  id: string;
  docType: string;
  name: string;
  isRequired: boolean;
  status: RequestItemStatus;
  position: number;
  instructions?: string | null;
  rejectionReason?: string | null;
  dueAt?: string | null;
}

export interface DocumentRequest {
  id: string;
  caseId: string;
  title: string;
  status: RequestStatus;
  dueAt?: string | null;
  items?: DocumentRequestItem[];
}

export interface UploadInitRequest {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  requestItemId?: string;
}

export interface UploadInitResponse {
  uploadId: string;
  signedUploadUrl: string;
  expiresAt: string;
}

export interface DocumentVersion {
  id: string;
  documentId: string;
  caseId: string;
  versionNo: number;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  originalFilename?: string | null;
  scanStatus: 'pending' | 'clean' | 'infected' | 'error';
  validationStatus: 'pending' | 'under_review' | 'approved' | 'rejected' | 'resubmission_requested';
  createdAt: string;
}

export interface PortalSession {
  sessionToken: string;
  tokenType: 'opaque';
  expiresAt: string;
}

/** Problem (RFC 9457). */
export interface Problem {
  type?: string;
  title?: string;
  status: number;
  code?: string;
  detail?: string;
  requestId?: string;
  retryable?: boolean;
}
