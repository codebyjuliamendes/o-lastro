import { Module } from '@nestjs/common';
import { AuditModule } from './modules/audit/audit.module';
import { AuditVerifyHandler } from './modules/audit/audit-verify.handler';
import { DraftGenerationHandler } from './modules/drafts/draft-generation.handler';
import { DraftsModule } from './modules/drafts/drafts.module';
import { ReviewHandler } from './modules/drafts/review.handler';
import { ExtractionHandler } from './modules/extraction/extraction.handler';
import { ExtractionModule } from './modules/extraction/extraction.module';
import { DeadLetterHook, JobConsumer } from './modules/jobs/job-consumer';
import { OperationsPort, OperationType } from './modules/operations/operations.port';
import { JobsModule } from './modules/jobs/jobs.module';
import { MessageDispatchHandler } from './modules/messaging/message-dispatch.handler';
import { MessagingModule } from './modules/messaging/messaging.module';
import { SummariesModule } from './modules/summaries/summaries.module';
import { SummaryHandler } from './modules/summaries/summary.handler';
import { OperationsModule } from './modules/operations/operations.module';
import { PortalCoreModule } from './modules/portal/portal.module';
import { Database } from './shared/database';

// Composição do WORKER (sem HTTP): registra os handlers de eventos no consumer. Login de worker (app_worker), ator system; nunca decide (RI-1).
// Limite conhecido: Storage/OCR/LLM/canal são DOUBLES em memória por processo (PEND-V-53/F-*): em produção real o worker precisa dos adaptadores.
@Module({ imports: [JobsModule, OperationsModule, PortalCoreModule, ExtractionModule, MessagingModule, DraftsModule, SummariesModule, AuditModule] })
export class WorkerModule {}

export const HANDLED_EVENTS = [
  'document_version.scanned',
  'message.queued',
  'draft.generation_requested',
  'review.requested',
  'case_summary.requested',
  'audit.verify_requested',
] as const;

export interface FaseTresHandlers {
  generation: DraftGenerationHandler;
  review: ReviewHandler;
  summary?: SummaryHandler;
  /** obrigatório: sem ele a verificação da cadeia ficaria `queued` (no_handler); o consumer ainda fecha a operação via DLQ, mas o worker não deve subir assim */
  auditVerify: AuditVerifyHandler;
}

/** Tipo de evento -> tipos de operação que ele pode fechar na DLQ. Evento fora do mapa nunca fecha operação (payload não é confiável para isso). */
export const EVENT_OPERATION_TYPES: Readonly<Record<string, readonly OperationType[]>> = {
  'document_version.scanned': ['extraction', 'reprocess'],
  'draft.generation_requested': ['draft_generation'],
  'review.requested': ['review'],
  'case_summary.requested': ['summary'],
  'audit.verify_requested': ['audit_verify'],
};

/**
 * DLQ (erro permanente, handler ausente ou tentativas esgotadas) fecha a operação assíncrona do evento, AMARRADA ao tipo: o tipo do evento só fecha operação do tipo
 * correspondente (A1/A7). Se o hook falhar (só é registrado), o `OperationReaperJob` genérico fecha a operação por inatividade.
 */
export function closeOperationOnDead(ops: OperationsPort): DeadLetterHook {
  return async (ev, tx, code) => {
    const id = ev.payload['operationId'];
    const types = EVENT_OPERATION_TYPES[ev.type];
    if (types && typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      await ops.fail(tx, ev.tenantId, id, code, types);
  };
}

export function buildConsumer(
  db: Database,
  name: string,
  ext: ExtractionHandler,
  dispatch: MessageDispatchHandler,
  ops: OperationsPort,
  f3?: FaseTresHandlers,
): JobConsumer {
  // `ops` é obrigatório: sem ele o hook de DLQ ficaria desligado em silêncio e operações ficariam `queued` (só o reaper as fecharia)
  if (!ops) throw new Error('buildConsumer exige OperationsPort (hook de DLQ obrigatório)');
  const c = new JobConsumer(db, name).on('document_version.scanned', ext.handle).on('message.queued', dispatch.handle);
  c.onDead(closeOperationOnDead(ops));
  if (f3) c.on('draft.generation_requested', f3.generation.handle).on('review.requested', f3.review.handle);
  if (f3?.summary) c.on('case_summary.requested', f3.summary.handle);
  if (f3?.auditVerify) c.on('audit.verify_requested', f3.auditVerify.handle, { timeoutMs: f3.auditVerify.maxRuntimeMs });
  return c;
}
