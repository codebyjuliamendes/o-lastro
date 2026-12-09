import { IdemOutcome } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';

/** Superfície pública do módulo de documentos para o portal (ARQ-MOD-001): upload em duas fases do contato, sem expor o serviço interno. */
export interface ClientUploadPort {
  initPortal(
    ctx: RequestContext,
    requestId: string,
    itemId: string,
    key: unknown,
    raw: unknown,
  ): Promise<IdemOutcome<{ uploadId: string; signedUploadUrl: string; expiresAt: string }>>;
  complete(ctx: RequestContext, uploadId: string, key: unknown): Promise<IdemOutcome<unknown>>;
}
export const CLIENT_UPLOADS = Symbol('CLIENT_UPLOADS');
