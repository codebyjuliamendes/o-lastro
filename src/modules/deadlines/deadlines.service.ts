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
  rejectUnsupported,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { POLICY, PolicyService } from '../authz/policy.port';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';

// MOD-17 deadlines (T1-011/T1-012, EP-DLN-001..007 e 011). RI-4: prazo INTERNO (automatizável) e PROCESSUAL (só humano) vivem em tabelas, endpoints
// e DTOs separados. Nenhum caminho deste módulo cria prazo processual a partir de automação: a rota exige pessoa da equipe (PolicyService), o banco
// recusa ator não humano (0017) e o worker não tem privilégio algum sobre a tabela processual (0019). Sugestões (DLN-008..010) = Fase 3 (PEND-V-69).
export interface InternalDeadlineDto {
  id: string;
  caseId: string;
  kind: string;
  title: string;
  dueAt: string;
  status: string;
  source: string;
  responsibleId: string | null;
  completedAt: string | null;
  createdByActor: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  reminderOffsets: string[];
}
export interface ProceduralDeadlineDto {
  id: string;
  caseId: string;
  proceedingId: string | null;
  title: string;
  actType: string | null;
  triggerEventDate: string | null;
  dueDate: string;
  isFatal: boolean;
  countingNotes: string;
  legalBasis: string | null;
  status: string;
  responsibleId: string;
  confirmedBy: string;
  confirmedAt: string;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  reminderOffsets: string[];
}
// Intervalos como duração ISO 8601 em segundos (PT259200S = 3 dias): sem depender de IntervalStyle da sessão.
const REM = `array(select 'PT' || extract(epoch from o)::bigint || 'S' from unnest(reminder_offsets) with ordinality t(o, i) order by i) as "reminderOffsets"`;
const INT_COLS = `id, case_id as "caseId", kind, title, ${isoCol('due_at', '"dueAt"')}, status::text as status, source, responsible_membership_id as "responsibleId",
  ${isoCol('completed_at', '"completedAt"')}, created_by_actor::text as "createdByActor", created_by as "createdBy", ${isoCol('created_at', '"createdAt"')},
  ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion", ${REM}`;
const PROC_COLS = `id, case_id as "caseId", proceeding_id as "proceedingId", title, act_type as "actType", trigger_event_date::text as "triggerEventDate",
  due_date::text as "dueDate", is_fatal as "isFatal", counting_notes as "countingNotes", legal_basis as "legalBasis", status::text as status,
  responsible_membership_id as "responsibleId", confirmed_by as "confirmedBy", ${isoCol('confirmed_at', '"confirmedAt"')}, ${isoCol('fulfilled_at', '"fulfilledAt"')},
  ${isoCol('created_at', '"createdAt"')}, ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion", ${REM}`;

const DateTime = z.iso.datetime({ offset: true });
const KINDS = ['client_document_submission', 'internal_review', 'team_task', 'custom'] as const;
const IntCreate = z.object({
  kind: z.enum(KINDS),
  title: z.string().trim().min(1).max(300),
  dueAt: DateTime,
  responsibleId: z.uuid().nullish(),
  workflowStepId: z.uuid().nullish(),
  documentRequestId: z.uuid().nullish(),
  taskId: z.uuid().nullish(),
});
const IntPatch = z.object({
  kind: z.enum(KINDS).optional(),
  title: z.string().trim().min(1).max(300).optional(),
  dueAt: DateTime.optional(),
  status: z.enum(['open', 'done', 'canceled']).optional(),
  responsibleId: z.uuid().nullable().optional(),
});
const Day = z.iso.date();
const ProcCreate = z.object({
  proceedingId: z.uuid().nullish(),
  title: z.string().trim().min(1).max(300),
  actType: z.string().trim().max(200).nullish(),
  triggerEventDate: Day.nullish(),
  dueDate: Day,
  isFatal: z.boolean().optional(),
  countingNotes: z.string().trim().min(3).max(2000),
  legalBasis: z.string().trim().max(500).nullish(),
  responsibleId: z.uuid(),
});
const ProcPatch = z.object({
  proceedingId: z.uuid().nullable().optional(),
  title: z.string().trim().min(1).max(300).optional(),
  actType: z.string().trim().max(200).nullable().optional(),
  triggerEventDate: Day.nullable().optional(),
  dueDate: Day.optional(),
  isFatal: z.boolean().optional(),
  countingNotes: z.string().trim().min(3).max(2000).optional(),
  legalBasis: z.string().trim().max(500).nullable().optional(),
  responsibleId: z.uuid().optional(),
});
/** Campos que alteram o conteúdo juridicamente relevante: editar = reconfirmar (0017), logo exigem procedural_deadline.confirm. */
const CONFIRM_FIELDS = ['dueDate', 'countingNotes', 'isFatal', 'legalBasis', 'triggerEventDate', 'actType'];
const AcceptBody = ProcCreate.extend({ title: z.string().trim().min(1).max(300).optional() });
const DismissBody = z.object({ reason: z.string().trim().min(3).max(1000) });
export interface DeadlineSuggestionDto {
  id: string;
  caseId: string;
  factId: string;
  hintText: string;
  aiRunId: string | null;
  status: string;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  citationIds: string[];
}
const SUG_COLS = `s.id, s.case_id as "caseId", s.fact_id as "factId", s.hint_text as "hintText", s.ai_run_id as "aiRunId", s.status::text as status,
  s.decided_by as "decidedBy", ${isoCol('s.decided_at', '"decidedAt"')}, ${isoCol('s.created_at', '"createdAt"')},
  array(select c.id from app.citations c where c.tenant_id = s.tenant_id and c.fact_id = s.fact_id order by c.created_at, c.id) as "citationIds"`;
const LIST_SUG = `select ${SUG_COLS}, ${tsKey('s.created_at')} as sort_key from app.procedural_deadline_suggestions s
  where s.tenant_id = $1 and s.case_id = $2 and ($3::text is null or (${tsKey('s.created_at')}, s.id::text) > ($3, $4::text)) order by s.created_at, s.id limit $5`;
const ONE_SUG = `select ${SUG_COLS} from app.procedural_deadline_suggestions s where s.tenant_id = $1 and s.id = $2`;
const INS_PROC = `insert into app.procedural_deadlines (tenant_id, case_id, proceeding_id, title, act_type, trigger_event_date, due_date, is_fatal, counting_notes, legal_basis, responsible_membership_id, confirmed_by)
  values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`;
const ACCEPT_SUG = `update app.procedural_deadline_suggestions set status = 'accepted', accepted_deadline_id = $3 where tenant_id = $1 and id = $2 and status = 'proposed'`;
const DISMISS_SUG = `update app.procedural_deadline_suggestions set status = 'dismissed', dismiss_reason = $3 where tenant_id = $1 and id = $2 and status = 'proposed'`;
const withSort = <T extends { sort_key?: string }>(r: T) => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};
const LIST_INT = `select ${INT_COLS}, ${tsKey('due_at')} as sort_key from app.internal_deadlines
  where tenant_id = $1 and case_id = $2 and ($3::timestamptz is null or (due_at, id) > ($3::timestamptz, $4::uuid)) order by due_at, id limit $5`;
const ONE_INT = `select ${INT_COLS} from app.internal_deadlines where tenant_id = $1 and id = $2`;
const LIST_PROC = `select ${PROC_COLS}, due_date::text as sort_key from app.procedural_deadlines
  where tenant_id = $1 and case_id = $2 and ($3::date is null or (due_date, id) > ($3::date, $4::uuid)) order by due_date, id limit $5`;
const ONE_PROC = `select ${PROC_COLS} from app.procedural_deadlines where tenant_id = $1 and id = $2`;
const UPCOMING = `select * from (
  select id, 'internal' as type, case_id as "caseId", title, ${tsKey('due_at')} as "dueAt", null::boolean as "isFatal", status::text as status, ${tsKey('due_at')} as sort_key
    from app.internal_deadlines where tenant_id = $1 and status = 'open' and due_at < now() + interval '90 days'
  union all
  select id, 'procedural', case_id, title, to_char(due_date, 'YYYY-MM-DD"T"00:00:00.000"Z"'), is_fatal, status::text, to_char(due_date, 'YYYY-MM-DD"T"00:00:00.000000"Z"')
    from app.procedural_deadlines where tenant_id = $1 and status = 'confirmed' and due_date < current_date + 90
) u where ($2::text is null or (sort_key, id) > ($2::text, $3::uuid)) order by sort_key, id limit $4`;

@Injectable()
export class DeadlinesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(POLICY) private readonly policy: PolicyService,
  ) {}

  // ---------------------------------------------------------------- internos
  listInternal(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<InternalDeadlineDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<InternalDeadlineDto & { sort_key: string }>(LIST_INT, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(withSort) as InternalDeadlineDto[] };
    });
  }
  private async internalOne(tx: Tx, ctx: RequestContext, id: string): Promise<InternalDeadlineDto> {
    const r = await tx.query<InternalDeadlineDto>(ONE_INT, [ctx.tenantId, id]);
    return r.rows[0] ?? notFound();
  }
  createInternal(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<InternalDeadlineDto>> {
    const b = parseBody(IntCreate, raw);
    rejectUnsupported(b as Record<string, unknown>, ['workflowStepId', 'documentRequestId', 'taskId']);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/internal-deadlines`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        let id: string;
        try {
          const r = await tx.query<{ id: string }>(
            `insert into app.internal_deadlines (tenant_id, case_id, kind, title, due_at, source, responsible_membership_id, created_by_actor, created_by)
             values ($1,$2,$3,$4,$5,'manual',$6,'user',$7) returning id`,
            [ctx.tenantId, caseId, b.kind, b.title, b.dueAt, b.responsibleId ?? null, ctx.membershipId],
          );
          id = r.rows[0]!.id;
        } catch (e) {
          throw fkToValidation(e, { responsible: '/responsibleId' });
        }
        return { status: 201, body: await this.internalOne(tx, ctx, id) };
      }),
    );
  }
  updateInternal(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<InternalDeadlineDto> {
    const p = parseBody(IntPatch, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.internalOne(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status === 'missed') invalidState('Prazo vencido pela varredura não é editado');
      const patch: Record<string, unknown> = { ...p };
      if (p.status !== undefined) {
        patch['completed_at'] = p.status === 'done' ? new Date().toISOString() : null;
      }
      const q = buildPatch(
        'app.internal_deadlines',
        { kind: 'kind', title: 'title', dueAt: 'due_at', status: 'status', responsibleId: 'responsible_membership_id', completed_at: 'completed_at' },
        patch,
        { idParam: id, extra: `and row_version = ${Number(ifMatch)}` },
      );
      let n;
      try {
        n = await tx.query(q.sql, q.values);
      } catch (e) {
        throw fkToValidation(e, { responsible: '/responsibleId' });
      }
      if (n.rowCount !== 1) preconditionFailed();
      return this.internalOne(tx, ctx, id);
    });
  }

  // -------------------------------------------------------------- processuais
  private async procOne(tx: Tx, ctx: RequestContext, id: string): Promise<ProceduralDeadlineDto> {
    const r = await tx.query<ProceduralDeadlineDto>(ONE_PROC, [ctx.tenantId, id]);
    return r.rows[0] ?? notFound();
  }
  listProcedural(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<ProceduralDeadlineDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<ProceduralDeadlineDto & { sort_key: string }>(LIST_PROC, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(withSort) as ProceduralDeadlineDto[] };
    });
  }
  /** EP-DLN-005: o carimbo "confirmado por [usuário, data]" é imposto pelo banco ao inserir (T1-012; trigger 0017). */
  createProcedural(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<ProceduralDeadlineDto>> {
    const b = parseBody(ProcCreate, raw);
    return this.db.inContext(ctx, async (tx) => {
      // B2 (RI-1/RI-4): criar prazo processual = confirmá-lo (carimbo do banco): exige procedural_deadline.confirm, como no PATCH.
      if (!(await tx.query<{ ok: boolean }>(`select app.has_permission('procedural_deadline.confirm') as ok`)).rows[0]?.ok)
        throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      return runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/procedural-deadlines`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        if (b.proceedingId) {
          const pr = await tx.query('select 1 from app.proceedings where tenant_id = $1 and id = $2 and case_id = $3', [ctx.tenantId, b.proceedingId, caseId]);
          if (!pr.rowCount) throw fieldError('/proceedingId', 'proceeding_not_in_case', 'Processo inexistente neste caso');
        }
        let id: string, dueDate: string;
        try {
          const r = await tx.query<{ id: string }>(
            `insert into app.procedural_deadlines (tenant_id, case_id, proceeding_id, title, act_type, trigger_event_date, due_date, is_fatal, counting_notes, legal_basis, responsible_membership_id, confirmed_by)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
            [
              ctx.tenantId,
              caseId,
              b.proceedingId ?? null,
              b.title,
              b.actType ?? null,
              b.triggerEventDate ?? null,
              b.dueDate,
              b.isFatal ?? true,
              b.countingNotes,
              b.legalBasis ?? null,
              b.responsibleId,
              ctx.membershipId,
            ],
          );
          id = r.rows[0]!.id;
          dueDate = b.dueDate;
        } catch (e) {
          throw fkToValidation(e, { responsible: '/responsibleId' });
        }
        await this.jobs.publish(tx, 'procedural_deadline', id, 'procedural_deadline.created', { deadlineId: id, caseId, dueDate });
        return { status: 201, body: await this.procOne(tx, ctx, id) };
      });
    });
  }
  /**
   * EP-DLN-006. Neste corte todo prazo processual nasce confirmado por pessoa (T1-012; sem "pendente": sugestões são Fase 3). Alterar o conteúdo
   * jurídico RECONFIRMA (carimbo passa ao editor, trigger 0017) e por isso exige também procedural_deadline.confirm. Divergência registrada em PEND-V-72.
   */
  async updateProcedural(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<ProceduralDeadlineDto> {
    const p = parseBody(ProcPatch, raw);
    if (Object.keys(p).some((k) => CONFIRM_FIELDS.includes(k)) && !(await this.policy.can(ctx, 'procedural_deadline.confirm')))
      throw new ProblemError(403, 'permission_denied', 'Acesso negado');
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.procOne(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status !== 'confirmed') invalidState('Somente prazo em aberto é editado');
      if (p.proceedingId) {
        const pr = await tx.query('select 1 from app.proceedings where tenant_id = $1 and id = $2 and case_id = $3', [
          ctx.tenantId,
          p.proceedingId,
          cur.caseId,
        ]);
        if (!pr.rowCount) throw fieldError('/proceedingId', 'proceeding_not_in_case', 'Processo inexistente neste caso');
      }
      const q = buildPatch(
        'app.procedural_deadlines',
        {
          proceedingId: 'proceeding_id',
          title: 'title',
          actType: 'act_type',
          triggerEventDate: 'trigger_event_date',
          dueDate: 'due_date',
          isFatal: 'is_fatal',
          countingNotes: 'counting_notes',
          legalBasis: 'legal_basis',
          responsibleId: 'responsible_membership_id',
        },
        p,
        { idParam: id, extra: `and row_version = ${Number(ifMatch)}` },
      );
      let n;
      try {
        n = await tx.query(q.sql, q.values);
      } catch (e) {
        throw fkToValidation(e, { responsible: '/responsibleId' });
      }
      if (n.rowCount !== 1) preconditionFailed();
      return this.procOne(tx, ctx, id);
    });
  }
  /** EP-DLN-007: o advogado (procedural_deadline.confirm) confirma. Reconfirmação por outro advogado passa o carimbo a ele; do mesmo, é idempotente. */
  confirmProcedural(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<ProceduralDeadlineDto>> {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/procedural-deadlines/${id}/confirm`, request: { ifMatch } }, async () => {
        const cur = await this.procOne(tx, ctx, id);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        if (cur.status !== 'confirmed') invalidState('Somente prazo em aberto é confirmado');
        if (cur.confirmedBy !== ctx.membershipId) {
          const n = await tx.query(
            'update app.procedural_deadlines set confirmed_by = $2, confirmed_at = clock_timestamp() where tenant_id = $3 and id = $1 and row_version = $4',
            [id, ctx.membershipId, ctx.tenantId, ifMatch],
          );
          if (n.rowCount !== 1) preconditionFailed();
          await this.jobs.publish(tx, 'procedural_deadline', id, 'procedural_deadline.confirmed', { deadlineId: id, caseId: cur.caseId, dueDate: cur.dueDate });
        }
        return { status: 200, body: await this.procOne(tx, ctx, id) };
      }),
    );
  }

  // ------------------------------------------------------------------ agenda
  /**
   * EP-DLN-011 (formato não fixado no contrato): agenda unificada com `type` = internal | procedural, rótulos distintos (RI-4). Só os casos acessíveis
   * (RLS). Janela: de hoje a +90 dias por padrão. O worker não lê esta consulta (a tabela processual lhe é inacessível).
   */
  async upcoming(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{
        id: string;
        type: string;
        caseId: string;
        title: string;
        dueAt: string;
        isFatal: boolean | null;
        status: string;
        sort_key: string;
      }>(UPCOMING, [ctx.tenantId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(withSort) };
    });
  }

  // ------------------------------------------------- sugestões da IA (T3-024; EP-DLN-008..010; RI-1/RI-2/RI-4)
  /** EP-DLN-008: sugestões com citação. Sugestão NÃO é prazo: não entra na agenda nem gera alerta. */
  listSuggestions(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<DeadlineSuggestionDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<DeadlineSuggestionDto & { sort_key: string }>(LIST_SUG, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(withSort) as DeadlineSuggestionDto[] };
    });
  }
  private async suggestion(tx: Tx, ctx: RequestContext, id: string): Promise<DeadlineSuggestionDto> {
    return (await tx.query<DeadlineSuggestionDto>(ONE_SUG, [ctx.tenantId, id])).rows[0] ?? notFound();
  }
  /**
   * EP-DLN-009 (RI-4): a PESSOA com procedural_deadline.confirm informa data e contagem e o prazo nasce CONFIRMADO por ela (carimbo do banco); a sugestão vira accepted.
   * Divergência de contrato (PEND-V-81): o contrato não traz corpo nem diz "confirmado"; a sugestão só tem texto, sem data, e o banco não admite prazo processual sem confirmação.
   */
  acceptSuggestion(ctx: RequestContext, id: string, key: unknown, raw: unknown): Promise<IdemOutcome<ProceduralDeadlineDto>> {
    const b = parseBody(AcceptBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      if (!(await tx.query<{ ok: boolean }>(`select app.has_permission('procedural_deadline.confirm') as ok`)).rows[0]?.ok)
        throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      return runIdempotent(
        tx,
        ctx,
        { key, required: true, scope: `POST /v1/procedural-deadline-suggestions/${id}/accept`, request: { id, ...b } },
        async () => {
          const sg = await this.suggestion(tx, ctx, id);
          if (sg.status !== 'proposed') invalidState('Sugestão já decidida');
          let did: string;
          try {
            did = (
              await tx.query<{ id: string }>(INS_PROC, [
                ctx.tenantId,
                sg.caseId,
                b.proceedingId ?? null,
                b.title ?? sg.hintText.slice(0, 300),
                b.actType ?? null,
                b.triggerEventDate ?? null,
                b.dueDate,
                b.isFatal ?? true,
                b.countingNotes,
                b.legalBasis ?? null,
                b.responsibleId,
                ctx.membershipId,
              ])
            ).rows[0]!.id;
          } catch (e) {
            throw fkToValidation(e, { responsible: '/responsibleId' });
          }
          if ((await tx.query(ACCEPT_SUG, [ctx.tenantId, id, did])).rowCount !== 1) invalidState('Sugestão já decidida');
          await this.jobs.publish(tx, 'procedural_deadline', did, 'procedural_deadline.created', { deadlineId: did, caseId: sg.caseId, dueDate: b.dueDate });
          return { status: 201, body: await this.procOne(tx, ctx, did) };
        },
      );
    });
  }
  /** EP-DLN-010: descartar com motivo (ato humano). */
  dismissSuggestion(ctx: RequestContext, id: string, raw: unknown): Promise<DeadlineSuggestionDto> {
    const b = parseBody(DismissBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const sg = await this.suggestion(tx, ctx, id);
      if (sg.status !== 'proposed') invalidState('Sugestão já decidida');
      if ((await tx.query(DISMISS_SUG, [ctx.tenantId, id, b.reason])).rowCount !== 1) invalidState('Sugestão já decidida');
      return this.suggestion(tx, ctx, id);
    });
  }
}
