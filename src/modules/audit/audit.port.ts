import { RequestContext } from '../../shared/request-context';
import { Page } from '../../shared/http';
export type { Page };
// Formato do contrato (AuditEvent): camelCase; hashes em hexadecimal; sem before/after, IP nem user-agent (RI-5/LGPD).
export interface AuditEventDto {
  id: number;
  occurredAt: string;
  actorType: string;
  actorUserId: string | null;
  actorMembershipId: string | null;
  actorContactId: string | null;
  aiRunId: string | null;
  supportGrantId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  caseId: string | null;
  changedFields: string[] | null;
  metadata: Record<string, unknown> | null;
  requestId: string | null;
  rowHash: string;
}
export interface AuditEventQuery {
  from: string;
  to: string;
  actorId?: string[];
  entityType?: string[];
  entityId?: string[];
  action?: string[];
  caseId?: string;
  limit: number;
  after: { t: string; id: string } | null;
}
// Formato do contrato (EP-AUD-003, AuditSeal): camelCase; hashes em hexadecimal.
export interface AuditSealView {
  sealNo: number;
  rowsCount: number;
  rowsHash: string;
  chainHash: string;
  sealedAt: string;
  anchoredAt: string | null;
  anchorRef: string | null;
}
export interface AuditPort {
  seals(ctx: RequestContext, limit: number, afterSealNo: number): Promise<Page<AuditSealView>>;
  events(ctx: RequestContext, q: AuditEventQuery): Promise<Page<AuditEventDto>>;
  verifyChain(ctx: RequestContext): Promise<{ ok: boolean; seals: number }>;
}
export const AUDIT = Symbol('AUDIT');
