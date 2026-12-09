import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  buildPatch,
  fieldError,
  fkToValidation,
  invalidState,
  isoCol,
  notFound,
  parseBody,
  preconditionFailed,
  readPage,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { REQUEST_TEMPLATES } from './request-templates';
import { MESSAGING, MessagingPort } from '../messaging/messaging.port';
import { ProblemError } from '../../shared/problem';

// MOD-20 solicitações documentais (T2; EP-REQ-001..005, 007, 008). Fora deste corte: EP-REQ-006 (envio ao cliente: exige canal + consentimento, PEND-V-68) e
// EP-REQ-009 (modelos). Aprovar/rejeitar/dispensar item é decisão humana com document.validate (gatilho 0027); texto de IA não é aceito aqui (instruction_source=human).
export interface ItemDto {
  id: string;
  docType: string;
  name: string;
  instructions: string | null;
  isRequired: boolean;
  status: string;
  dueAt: string | null;
  lastDocumentId: string | null;
  rejectionReason: string | null;
  position: number;
  updatedAt: string;
  rowVersion: number;
}
export interface RequestDto {
  id: string;
  caseId: string;
  contactId: string;
  title: string;
  status: string;
  dueAt: string | null;
  instructionText: string | null;
  instructionSource: string;
  sentAt: string | null;
  completedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  items: ItemDto[];
}
const ITEM_COLS = `id, doc_type as "docType", name, instructions, is_required as "isRequired", status::text as status, ${isoCol('due_at', '"dueAt"')},
  last_document_id as "lastDocumentId", rejection_reason as "rejectionReason", position::int as position, ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const REQ_COLS = `id, case_id as "caseId", contact_id as "contactId", title, status::text as status, ${isoCol('due_at', '"dueAt"')}, instruction_text as "instructionText",
  instruction_source as "instructionSource", ${isoCol('sent_at', '"sentAt"')}, ${isoCol('completed_at', '"completedAt"')}, created_by as "createdBy",
  ${isoCol('created_at', '"createdAt"')}, ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const ITEMS_SQL = `select ${ITEM_COLS} from app.document_request_items where tenant_id = $1 and request_id = $2 order by position, id`;
const ITEM_ONE_SQL = `select ${ITEM_COLS} from app.document_request_items where tenant_id = $1 and request_id = $2 and id = $3`;
const REQ_ONE_SQL = `select ${REQ_COLS} from app.document_requests where tenant_id = $1 and id = $2`;
const REQ_LIST_SQL = `select ${REQ_COLS}, ${tsKey('created_at')} as sort_key from app.document_requests where tenant_id = $1 and case_id = $2
           and ($3::timestamptz is null or (created_at, id) < ($3::timestamptz, $4::uuid)) order by created_at desc, id desc limit $5`;
const DateTime = z.iso.datetime({ offset: true });
const ItemCreate = z.object({
  docType: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(300),
  instructions: z.string().max(5000).nullish(),
  isRequired: z.boolean().optional(),
  dueAt: DateTime.nullish(),
  position: z.number().int().min(1).max(500).optional(),
});
const CreateBody = z.object({
  contactId: z.uuid(),
  title: z.string().trim().min(1).max(300),
  dueAt: DateTime.nullish(),
  instructionText: z.string().max(10000).nullish(),
  items: z.array(ItemCreate).max(100).optional(),
});
const UpdateBody = z.object({
  title: z.string().trim().min(1).max(300).nullish(),
  dueAt: DateTime.nullish(),
  instructionText: z.string().max(10000).nullish(),
});
const ItemUpdate = z.object({
  docType: z.string().trim().min(1).max(100).nullish(),
  name: z.string().trim().min(1).max(300).nullish(),
  instructions: z.string().max(5000).nullish(),
  isRequired: z.boolean().nullish(),
  dueAt: DateTime.nullish(),
  status: z.enum(['pending', 'received', 'under_review', 'approved', 'rejected', 'waived']).nullish(),
  rejectionReason: z.string().trim().min(3).max(2000).nullish(),
});
const LinkBody = z.object({ documentId: z.uuid() });
const strip = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

@Injectable()
export class RequestsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(MESSAGING) private readonly messaging: MessagingPort,
  ) {}

  private async items(tx: Tx, ctx: RequestContext, requestId: string): Promise<ItemDto[]> {
    return (await tx.query<ItemDto>(ITEMS_SQL, [ctx.tenantId, requestId])).rows;
  }
  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<RequestDto> {
    const r = (await tx.query<Omit<RequestDto, 'items'>>(REQ_ONE_SQL, [ctx.tenantId, id])).rows[0] ?? notFound();
    return { ...r, items: await this.items(tx, ctx, id) };
  }
  private async itemRow(tx: Tx, ctx: RequestContext, requestId: string, itemId: string): Promise<ItemDto> {
    return (await tx.query<ItemDto>(ITEM_ONE_SQL, [ctx.tenantId, requestId, itemId])).rows[0] ?? notFound();
  }
  private async insertItem(tx: Tx, ctx: RequestContext, requestId: string, caseId: string, i: z.infer<typeof ItemCreate>, pos: number): Promise<string> {
    return (
      await tx.query<{ id: string }>(
        `insert into app.document_request_items (tenant_id, request_id, case_id, doc_type, name, instructions, is_required, due_at, position)
         values ($1,$2,$3,$4,$5,$6,coalesce($7,true),$8,$9) returning id`,
        [ctx.tenantId, requestId, caseId, i.docType, i.name, i.instructions ?? null, i.isRequired ?? null, i.dueAt ?? null, i.position ?? pos],
      )
    ).rows[0]!.id;
  }
  /** Situação da solicitação derivada dos itens (nunca decisão da IA): todos os obrigatórios aprovados/dispensados = complete; algum recebido = partial. */
  private async recompute(tx: Tx, ctx: RequestContext, requestId: string): Promise<void> {
    const r = (
      await tx.query<{ status: string; caseId: string; open_req: number; any_in: number }>(
        `select r.status::text as status, r.case_id as "caseId",
                (select count(*)::int from app.document_request_items i where i.tenant_id = r.tenant_id and i.request_id = r.id and i.is_required and i.status not in ('approved','waived')) as open_req,
                (select count(*)::int from app.document_request_items i where i.tenant_id = r.tenant_id and i.request_id = r.id and i.status in ('received','under_review','approved')) as any_in
           from app.document_requests r where r.tenant_id = $1 and r.id = $2`,
        [ctx.tenantId, requestId],
      )
    ).rows[0];
    if (!r || !['sent', 'partial', 'overdue'].includes(r.status)) return; // rascunho/cancelada/concluída não são recalculadas
    const next = r.open_req === 0 ? 'complete' : r.any_in > 0 ? 'partial' : r.status;
    if (next === r.status) return;
    await tx.query(
      `update app.document_requests set status = $3::app.request_status, completed_at = case when $3 = 'complete' then now() else completed_at end where tenant_id = $1 and id = $2`,
      [ctx.tenantId, requestId, next],
    );
    if (next === 'complete') await this.jobs.publish(tx, 'document_request', requestId, 'document_request.completed', { requestId, caseId: r.caseId });
  }

  /** EP-REQ-001 */
  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<RequestDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<Omit<RequestDto, 'items'> & { sort_key: string }>(REQ_LIST_SQL, [
        ctx.tenantId,
        caseId,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      const data: RequestDto[] = [];
      for (const row of p.data) {
        const { sort_key: _s, ...rest } = row;
        void _s;
        data.push({ ...rest, items: await this.items(tx, ctx, row.id) });
      }
      return { ...p, data };
    });
  }

  /** EP-REQ-002 */
  create(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<RequestDto>> {
    const b = parseBody(CreateBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/document-requests`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        const ct = await tx.query(
          `select 1 from app.client_contacts c join app.cases k on k.tenant_id = c.tenant_id and k.client_id = c.client_id
            where c.tenant_id = $1 and c.id = $2 and k.id = $3 and c.is_active`,
          [ctx.tenantId, b.contactId, caseId],
        );
        if (!ct.rowCount) throw fieldError('/contactId', 'contact_not_found', 'Contato inexistente, inativo ou de outro cliente');
        const id = (
          await tx.query<{ id: string }>(
            `insert into app.document_requests (tenant_id, case_id, contact_id, title, due_at, instruction_text, instruction_source, created_by)
             values ($1,$2,$3,$4,$5,$6,'human',$7) returning id`,
            [ctx.tenantId, caseId, b.contactId, b.title, b.dueAt ?? null, b.instructionText ?? null, ctx.membershipId],
          )
        ).rows[0]!.id;
        let pos = 1;
        for (const i of b.items ?? []) await this.insertItem(tx, ctx, id, caseId, i, pos++);
        await this.jobs.publish(tx, 'document_request', id, 'document_request.created', { requestId: id, caseId, itemCount: (b.items ?? []).length });
        return { status: 201, body: await this.one(tx, ctx, id) };
      }),
    );
  }

  /** EP-REQ-003: só rascunho muda (o que já foi ao cliente não é reescrito em silêncio). */
  update(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<RequestDto> {
    const p = parseBody(UpdateBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.one(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status !== 'draft') invalidState('Só solicitação em rascunho é editada');
      const patch = strip({ title: p.title, dueAt: p.dueAt, instructionText: p.instructionText });
      if (p.dueAt === null) patch['dueAt'] = null;
      if (p.instructionText === null) patch['instructionText'] = null;
      const q = buildPatch('app.document_requests', { title: 'title', dueAt: 'due_at', instructionText: 'instruction_text' }, patch, {
        idParam: id,
        extra: `and tenant_id = '${ctx.tenantId}' and row_version = ${Number(ifMatch)}`,
      });
      if ((await tx.query(q.sql, q.values)).rowCount !== 1) preconditionFailed();
      return this.one(tx, ctx, id);
    });
  }

  /** EP-REQ-004 */
  addItem(ctx: RequestContext, requestId: string, key: unknown, raw: unknown): Promise<IdemOutcome<ItemDto>> {
    const b = parseBody(ItemCreate, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/document-requests/${requestId}/items`, request: b }, async () => {
        const rq = (await this.one(tx, ctx, requestId)) ?? notFound();
        if (rq.status === 'canceled' || rq.status === 'complete') invalidState('Solicitação encerrada não recebe itens');
        const itemId = await this.insertItem(tx, ctx, requestId, rq.caseId, b, rq.items.length + 1);
        return { status: 201, body: await this.itemRow(tx, ctx, requestId, itemId) };
      }),
    );
  }

  /** EP-REQ-005: status approved/rejected/waived = decisão humana (gatilho exige document.validate e carimba o ator). */
  updateItem(ctx: RequestContext, requestId: string, itemId: string, ifMatch: number, raw: unknown): Promise<ItemDto> {
    const p = parseBody(ItemUpdate, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.itemRow(tx, ctx, requestId, itemId);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      const rq = await this.one(tx, ctx, requestId);
      if (rq.status === 'canceled') invalidState('Solicitação cancelada');
      if (p.status === 'rejected' && !p.rejectionReason) throw fieldError('/rejectionReason', 'required', 'Motivo da rejeição obrigatório');
      const patch = strip({
        docType: p.docType,
        name: p.name,
        instructions: p.instructions,
        isRequired: p.isRequired,
        dueAt: p.dueAt,
        status: p.status,
        rejectionReason: p.rejectionReason,
      });
      const q = buildPatch(
        'app.document_request_items',
        {
          docType: 'doc_type',
          name: 'name',
          instructions: 'instructions',
          isRequired: 'is_required',
          dueAt: 'due_at',
          status: 'status',
          rejectionReason: 'rejection_reason',
        },
        patch,
        { idParam: itemId, extra: `and tenant_id = '${ctx.tenantId}' and request_id = '${requestId}' and row_version = ${Number(ifMatch)}` },
      );
      const n = await tx.query(q.sql, q.values); // P0403 (sem document.validate) sobe como 403 pelo filtro de problemas
      if (n.rowCount !== 1) preconditionFailed();
      await this.recompute(tx, ctx, requestId);
      return this.itemRow(tx, ctx, requestId, itemId);
    });
  }

  /** EP-REQ-007: vínculo feito por pessoa; o documento precisa ser do MESMO caso (IDOR 404). */
  linkDocument(ctx: RequestContext, requestId: string, itemId: string, key: unknown, raw: unknown): Promise<IdemOutcome<ItemDto>> {
    const b = parseBody(LinkBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/document-requests/${requestId}/items/${itemId}/link-document`, request: b }, async () => {
        const rq = await this.one(tx, ctx, requestId);
        const it = rq.items.find((x) => x.id === itemId) ?? notFound();
        if (rq.status === 'canceled') invalidState('Solicitação cancelada');
        const d = await tx.query('select 1 from app.documents where tenant_id = $1 and id = $2 and case_id = $3 and deleted_at is null', [
          ctx.tenantId,
          b.documentId,
          rq.caseId,
        ]);
        if (!d.rowCount) notFound();
        try {
          await tx.query('update app.documents set request_item_id = $3 where tenant_id = $1 and id = $2', [ctx.tenantId, b.documentId, itemId]);
        } catch (e) {
          throw fkToValidation(e, { request_item: '/documentId' });
        }
        await tx.query(
          `update app.document_request_items set last_document_id = $3, status = case when status in ('pending','rejected') then 'received'::app.request_item_status else status end,
                  rejection_reason = case when status = 'rejected' then null else rejection_reason end
            where tenant_id = $1 and id = $2`,
          [ctx.tenantId, it.id, b.documentId],
        );
        await this.recompute(tx, ctx, requestId);
        return { status: 200, body: await this.itemRow(tx, ctx, requestId, itemId) };
      }),
    );
  }

  /** EP-REQ-008 */
  cancel(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<RequestDto>> {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/document-requests/${id}/cancel`, request: { ifMatch } }, async () => {
        const cur = await this.one(tx, ctx, id);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        if (cur.status === 'complete') invalidState('Solicitação concluída não é cancelada');
        if (cur.status !== 'canceled') {
          const n = await tx.query(`update app.document_requests set status = 'canceled' where tenant_id = $1 and id = $2 and row_version = $3`, [
            ctx.tenantId,
            id,
            ifMatch,
          ]);
          if (n.rowCount !== 1) preconditionFailed();
        }
        return { status: 200, body: await this.one(tx, ctx, id) };
      }),
    );
  }

  /**
   * EP-REQ-006: envia ao cliente pelo canal. Portão de mensageria (ERR-029): bloqueado = 422 messaging_blocked (a mensagem bloqueada e o evento FICAM registrados;
   * a solicitação continua rascunho). Liberado = grava mensagem `queued` + link do portal (hash) + evento message.queued; o ENVIO é do worker (porta de canal).
   * Texto de IA só sai com aprovação de pessoa (CHECK document_requests). Só rascunho é enviado; reenvio/lembrete fica para a Fase de lembretes.
   */
  async send(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<RequestDto>> {
    const out = await this.db.inContext(ctx, (tx) =>
      runIdempotent<RequestDto | { blocked: string }>(
        tx,
        ctx,
        { key, required: true, scope: `POST /v1/document-requests/${id}/send`, request: { ifMatch } },
        async () => {
          const cur = await this.one(tx, ctx, id);
          await requireCase(tx, ctx, cur.caseId);
          if (cur.rowVersion !== ifMatch) preconditionFailed();
          if (cur.status !== 'draft') invalidState('Somente solicitação em rascunho é enviada');
          if (cur.items.length === 0) throw fieldError('/items', 'required', 'Inclua ao menos um item antes de enviar');
          if (cur.instructionSource !== 'human')
            throw fieldError('/instructionText', 'approval_required', 'Texto redigido por IA exige aprovação de pessoa antes do envio');
          const r = await this.messaging.queueRequestMessage(tx, ctx, {
            caseId: cur.caseId,
            requestId: id,
            contactId: cur.contactId,
            purpose: 'document_request',
          });
          if (r.blocked) return { status: 422, body: { blocked: r.blocked } };
          const n = await tx.query(`update app.document_requests set status = 'sent', sent_at = now() where tenant_id = $1 and id = $2 and row_version = $3`, [
            ctx.tenantId,
            id,
            ifMatch,
          ]);
          if (n.rowCount !== 1) preconditionFailed();
          await this.jobs.publish(tx, 'document_request', id, 'document_request.sent', { requestId: id, caseId: cur.caseId, messageId: r.messageId });
          return { status: 200, body: await this.one(tx, ctx, id) };
        },
      ),
    );
    if ('blocked' in out.body)
      throw new ProblemError(422, 'messaging_blocked', 'Envio bloqueado pelo portão de mensageria', [
        { pointer: '/', code: out.body.blocked, message: 'Mensagem não enviada; motivo registrado' },
      ]);
    return out as IdemOutcome<RequestDto>;
  }

  /** EP-REQ-009 */
  templates(demandType?: string): { data: typeof REQUEST_TEMPLATES; page: { nextCursor: null; hasMore: false } } {
    const data = demandType ? REQUEST_TEMPLATES.filter((t) => t.demandType === demandType || t.demandType === 'generic') : REQUEST_TEMPLATES;
    return { data, page: { nextCursor: null, hasMore: false } };
  }
}
