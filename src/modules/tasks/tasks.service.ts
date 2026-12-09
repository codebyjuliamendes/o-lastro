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
  isActiveMember,
  isoCol,
  notFound,
  parseBody,
  preconditionFailed,
  readPage,
  rejectUnsupported,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { NOTIFICATIONS_PORT, NotificationsPort } from '../notifications/notifications.port';

// MOD-18 tasks (T1-009; EP-TSK-001..008). Escopo da tarefa de caso = escopo do caso (RLS tasks_*); tarefa avulsa só do criador/responsável.
// Conclusão é ato de pessoa da equipe (carimbo humano, trigger 0020). Notificação de atribuição é criada pelo backend (port), não por worker.
export interface TaskDto {
  id: string;
  caseId: string | null;
  title: string;
  description: string | null;
  kind: string;
  status: string;
  priority: string;
  origin: string;
  assigneeId: string | null;
  dueAt: string | null;
  createdByActor: string;
  createdBy: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
const COLS = `id, case_id as "caseId", title, description, kind::text as kind, status::text as status, priority::text as priority, origin::text as origin,
  assignee_membership_id as "assigneeId", ${isoCol('due_at', '"dueAt"')}, created_by_actor::text as "createdByActor", created_by as "createdBy",
  ${isoCol('started_at', '"startedAt"')}, ${isoCol('completed_at', '"completedAt"')}, completed_by as "completedBy", ${isoCol('created_at', '"createdAt"')},
  ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const ONE_SQL = `select ${COLS} from app.tasks where tenant_id = $1 and id = $2`;
const KEYSET = `and ($4::timestamptz is null or (created_at, id) < ($4::timestamptz, $5::uuid)) order by created_at desc, id desc limit $6`;
const MINE_SQL = `select ${COLS}, ${tsKey('created_at')} as sort_key from app.tasks
  where tenant_id = $1 and assignee_membership_id = $2 and status in ('todo','in_progress','blocked') and $3::boolean ${KEYSET}`;
const CASE_SQL = `select ${COLS}, ${tsKey('created_at')} as sort_key from app.tasks where tenant_id = $1 and case_id = $2 and $3::boolean ${KEYSET}`;
const UNSUPPORTED = ['caseWorkflowStepId', 'documentId', 'draftId', 'documentRequestId'];
const Kind = z.enum(['general', 'review_document', 'review_draft', 'request_documents', 'follow_up', 'confirm_deadline']);
const Priority = z.enum(['low', 'normal', 'high', 'urgent']);
const DateTime = z.iso.datetime({ offset: true });
const CreateBody = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(10000).nullish(),
  kind: Kind.optional(),
  priority: Priority.optional(),
  assigneeId: z.uuid().nullish(),
  dueAt: DateTime.nullish(),
  caseWorkflowStepId: z.uuid().nullish(),
  documentId: z.uuid().nullish(),
  draftId: z.uuid().nullish(),
  documentRequestId: z.uuid().nullish(),
});
const PatchBody = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().max(10000).nullable().optional(),
  kind: Kind.optional(),
  // done/canceled têm rota própria (complete / DELETE): carimbo e histórico corretos
  status: z.enum(['todo', 'in_progress', 'blocked']).optional(),
  priority: Priority.optional(),
  assigneeId: z.uuid().nullable().optional(),
  dueAt: DateTime.nullable().optional(),
});
const rm = (r: TaskDto & { sort_key?: string }): TaskDto => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};

@Injectable()
export class TasksService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(NOTIFICATIONS_PORT) private readonly notif: NotificationsPort,
  ) {}

  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<TaskDto> {
    return (await tx.query<TaskDto>(ONE_SQL, [ctx.tenantId, id])).rows[0] ?? notFound();
  }
  private async assigned(tx: Tx, ctx: RequestContext, t: TaskDto): Promise<void> {
    if (!t.assigneeId || t.assigneeId === ctx.membershipId) return;
    await this.notif.notify(tx, ctx, {
      recipientMembershipId: t.assigneeId,
      kind: 'task.assigned',
      title: `Tarefa atribuída: ${t.title.slice(0, 120)}`,
      caseId: t.caseId,
      linkPath: `/tasks/${t.id}`,
    });
  }
  private async checkAssignee(tx: Tx, ctx: RequestContext, id: string | null | undefined): Promise<void> {
    if (id && !(await isActiveMember(tx, ctx.tenantId, id))) throw fieldError('/assigneeId', 'member_not_found', 'Responsável inexistente ou inativo');
  }

  /** EP-TSK-001 */
  mine(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<TaskDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<TaskDto & { sort_key: string }>(MINE_SQL, [
        ctx.tenantId,
        ctx.membershipId,
        true,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) };
    });
  }
  /** EP-TSK-002 */
  ofCase(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<TaskDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<TaskDto & { sort_key: string }>(CASE_SQL, [ctx.tenantId, caseId, true, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) };
    });
  }
  /** EP-TSK-004 */
  get(ctx: RequestContext, id: string): Promise<TaskDto> {
    return this.db.inContext(ctx, (tx) => this.one(tx, ctx, id));
  }

  /** EP-TSK-003 */
  create(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<TaskDto>> {
    const b = parseBody(CreateBody, raw);
    rejectUnsupported(b as Record<string, unknown>, UNSUPPORTED);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/tasks`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        await this.checkAssignee(tx, ctx, b.assigneeId);
        let id: string;
        try {
          id = (
            await tx.query<{ id: string }>(
              `insert into app.tasks (tenant_id, case_id, title, description, kind, priority, origin, assignee_membership_id, due_at, created_by_actor, created_by)
               values ($1,$2,$3,$4,coalesce($5::app.task_kind,'general'),coalesce($6::app.task_priority,'normal'),'manual',$7,$8,'user',$9) returning id`,
              [
                ctx.tenantId,
                caseId,
                b.title,
                b.description ?? null,
                b.kind ?? null,
                b.priority ?? null,
                b.assigneeId ?? null,
                b.dueAt ?? null,
                ctx.membershipId,
              ],
            )
          ).rows[0]!.id;
        } catch (e) {
          throw fkToValidation(e, { assignee: '/assigneeId' });
        }
        const t = await this.one(tx, ctx, id);
        await this.assigned(tx, ctx, t);
        // Esquema do evento exige assigneeId e dueAt: só publica quando ambos existem (lacuna do contrato de eventos, PEND-V-72).
        if (t.assigneeId && t.dueAt) await this.jobs.publish(tx, 'task', id, 'task.created', { taskId: id, caseId, assigneeId: t.assigneeId, dueAt: t.dueAt });
        return { status: 201, body: t };
      }),
    );
  }

  /** EP-TSK-005 */
  update(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<TaskDto> {
    const p = parseBody(PatchBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.one(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status === 'done' || cur.status === 'canceled') invalidState('Tarefa concluída ou cancelada: reabra antes de editar');
      if (p.assigneeId !== undefined) await this.checkAssignee(tx, ctx, p.assigneeId);
      const patch: Record<string, unknown> = { ...p };
      if (p.status === 'in_progress' && !cur.startedAt) patch['started_at'] = new Date().toISOString();
      const q = buildPatch(
        'app.tasks',
        {
          title: 'title',
          description: 'description',
          kind: 'kind',
          status: 'status',
          priority: 'priority',
          assigneeId: 'assignee_membership_id',
          dueAt: 'due_at',
          started_at: 'started_at',
        },
        patch,
        { idParam: id, extra: `and row_version = ${Number(ifMatch)}` },
      );
      let n;
      try {
        n = await tx.query(q.sql, q.values);
      } catch (e) {
        throw fkToValidation(e, { assignee: '/assigneeId' });
      }
      if (n.rowCount !== 1) preconditionFailed();
      const t = await this.one(tx, ctx, id);
      if (p.assigneeId && p.assigneeId !== cur.assigneeId) await this.assigned(tx, ctx, t);
      return t;
    });
  }

  /** EP-TSK-008: cancelamento lógico. */
  cancel(ctx: RequestContext, id: string, ifMatch: number): Promise<void> {
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.one(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status === 'done') invalidState('Tarefa concluída não é cancelada: reabra antes');
      if (cur.status === 'canceled') return;
      const n = await tx.query(`update app.tasks set status = 'canceled' where tenant_id = $1 and id = $2 and row_version = $3`, [ctx.tenantId, id, ifMatch]);
      if (n.rowCount !== 1) preconditionFailed();
    });
  }

  /** EP-TSK-006: a conclusão é carimbada pelo próprio usuário (trigger tasks_human_stamp). */
  complete(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<TaskDto>> {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/tasks/${id}/complete`, request: { ifMatch } }, async () => {
        const cur = await this.one(tx, ctx, id);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        if (cur.status === 'done' || cur.status === 'canceled') invalidState('Tarefa já concluída ou cancelada');
        const n = await tx.query(
          `update app.tasks set status = 'done', completed_at = now(), completed_by = $3 where tenant_id = $1 and id = $2 and row_version = $4`,
          [ctx.tenantId, id, ctx.membershipId, ifMatch],
        );
        if (n.rowCount !== 1) preconditionFailed();
        if (cur.caseId) await this.jobs.publish(tx, 'task', id, 'task.completed', { taskId: id, caseId: cur.caseId });
        return { status: 200, body: await this.one(tx, ctx, id) };
      }),
    );
  }

  /** EP-TSK-007 */
  reopen(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<TaskDto>> {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/tasks/${id}/reopen`, request: { ifMatch } }, async () => {
        const cur = await this.one(tx, ctx, id);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        if (cur.status !== 'done' && cur.status !== 'canceled') invalidState('Somente tarefa concluída ou cancelada é reaberta');
        const n = await tx.query(
          `update app.tasks set status = 'todo', completed_at = null, completed_by = null where tenant_id = $1 and id = $2 and row_version = $3`,
          [ctx.tenantId, id, ifMatch],
        );
        if (n.rowCount !== 1) preconditionFailed();
        return { status: 200, body: await this.one(tx, ctx, id) };
      }),
    );
  }
}
