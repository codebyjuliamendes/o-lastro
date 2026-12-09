import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  fieldError,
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
import { CASE_BY_ID, CASE_COLS, CaseDetailDto, CaseDto, CasesService, stripSort } from './cases.service';

// MOD-06 cases, ciclo de vida do caso: EP-CAS-005..012 e EP-CAS-015. O escopo do caso é imposto pela RLS (cases_select/update); 404 se fora do escopo.
// RI-1: nenhum desses atos é executável por IA/integração (PolicyService só aceita pessoa da equipe) e "protocolado"/"classificação confirmada"
// têm carimbo humano + permissão também no banco (0017 e 0021).
const STAGE_ORDER = [
  'intake',
  'awaiting_documents',
  'document_analysis',
  'legal_analysis',
  'drafting',
  'professional_review',
  'ready_to_file',
  'filed',
  'monitoring',
  'closed',
] as const;
type Stage = (typeof STAGE_ORDER)[number];
const Stage = z.enum(STAGE_ORDER);
const StageBody = z.object({ toStage: Stage });
const ClassificationBody = z.object({
  specialtyId: z.uuid().nullish(),
  subspecialtyId: z.uuid().nullish(),
  demandType: z.string().trim().min(1).max(200),
});
const MarkFiledBody = z.object({ filedOn: z.iso.date() });
const MemberBody = z.object({ access: z.enum(['owner', 'collaborator', 'viewer']), responsible: z.boolean().optional() });
const VisibilityBody = z.object({ visibility: z.enum(['team', 'restricted']) });

/** Regras determinísticas mínimas de transição (T1-010/workflow ainda não existe: PEND-V-71). "filed" só pelo ato manual mark-filed (RI-1, REQ-DAT-006). */
export function transitionAllowed(from: Stage, to: Stage): { ok: true } | { ok: false; reason: string } {
  if (from === to) return { ok: false, reason: 'caso já está nesta etapa' };
  if (from === 'closed') return { ok: false, reason: 'caso encerrado não muda de etapa' };
  if (to === 'filed') return { ok: false, reason: 'protocolo é ato manual do advogado: use mark-filed' };
  if (from === 'filed' && to !== 'monitoring' && to !== 'closed') return { ok: false, reason: 'após o protocolo só segue para monitoramento ou encerramento' };
  return { ok: true };
}

export interface CaseMemberDto {
  id: string;
  caseId: string;
  membershipId: string;
  access: string;
  grantedAt: string;
}
const UPD_STAGE = `update app.cases set stage = $2::app.case_stage, status = case when $4::boolean then 'closed'::app.case_status else status end,
  closed_at = case when $4::boolean then now() else closed_at end where tenant_id = $3 and id = $1`;
const MEMBER_COLS = `id, case_id as "caseId", membership_id as "membershipId", access::text as access, ${isoCol('granted_at', '"grantedAt"')}`;
const MEMBER_LIST = `select ${MEMBER_COLS}, ${tsKey('granted_at')} as sort_key from app.case_members
  where tenant_id = $1 and case_id = $2 and revoked_at is null and ($3::timestamptz is null or (granted_at, id) > ($3::timestamptz, $4::uuid))
  order by granted_at, id limit $5`;
const MEMBER_ONE = `select ${MEMBER_COLS} from app.case_members where tenant_id = $1 and case_id = $2 and membership_id = $3 and revoked_at is null`;
const SUM_INTERNAL = `select count(*) filter (where status = 'open')::int as open, count(*) filter (where status = 'open' and due_at < now())::int as overdue,
  ${tsKey("min(due_at) filter (where status = 'open')")} as "nextDueAt" from app.internal_deadlines where tenant_id = $1 and case_id = $2`;

@Injectable()
export class CaseLifecycleService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    private readonly cases: CasesService,
  ) {}

  private async locked(tx: Tx, ctx: RequestContext, id: string, ifMatch: number | null): Promise<{ stage: Stage; status: string; rowVersion: number }> {
    const r = await tx.query<{ stage: Stage; status: string; rowVersion: number }>(
      'select stage::text as stage, status::text as status, row_version as "rowVersion" from app.cases where tenant_id = $1 and id = $2 for update',
      [ctx.tenantId, id],
    );
    const c = r.rows[0] ?? notFound();
    if (ifMatch !== null && c.rowVersion !== ifMatch) preconditionFailed();
    return c;
  }
  private async asCase(tx: Tx, ctx: RequestContext, id: string): Promise<CaseDto> {
    const r = await tx.query<CaseDto & { sort_key: string }>(CASE_BY_ID, [ctx.tenantId, id]);
    return stripSort(r.rows[0] ?? notFound()) as CaseDto;
  }

  /** EP-CAS-005 */
  transition(ctx: RequestContext, id: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<CaseDto>> {
    const b = parseBody(StageBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${id}/stage-transitions`, request: { b, ifMatch }, caseId: id }, async () => {
        const cur = await this.locked(tx, ctx, id, ifMatch);
        if (cur.status !== 'active') invalidState('Somente caso ativo muda de etapa');
        const t = transitionAllowed(cur.stage, b.toStage);
        if (!t.ok) invalidState(t.reason);
        const closing = b.toStage === 'closed';
        await tx.query(UPD_STAGE, [id, b.toStage, ctx.tenantId, closing]);
        await this.jobs.publish(tx, 'case', id, 'case.stage_changed', { caseId: id, fromStage: cur.stage, toStage: b.toStage });
        return { status: 200, body: await this.asCase(tx, ctx, id) };
      }),
    );
  }

  /** EP-CAS-006: propõe/altera a classificação. Permanece NÃO confirmada; alterar derruba confirmação anterior (RI-1). */
  classify(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<CaseDetailDto> {
    const b = parseBody(ClassificationBody, raw);
    rejectUnsupported(b as Record<string, unknown>, ['specialtyId', 'subspecialtyId']);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.locked(tx, ctx, id, ifMatch);
      if (cur.status === 'closed' || cur.status === 'archived') invalidState('Caso encerrado');
      await tx.query(
        `update app.cases set demand_type = $2, classification_confirmed_by = null, classification_confirmed_at = null where tenant_id = $3 and id = $1`,
        [id, b.demandType, ctx.tenantId],
      );
      await this.jobs.publish(tx, 'case', id, 'case.classification_proposed', { caseId: id, classificationId: id, proposedBy: 'user' });
      return this.cases.detail(tx, ctx.tenantId, id);
    });
  }

  /** EP-CAS-007: o advogado confirma. Sem classificação não há o que confirmar. If-Match OBRIGATÓRIO (garante que confirma o que viu). */
  confirmClassification(ctx: RequestContext, id: string, ifMatch: number, key: unknown): Promise<IdemOutcome<CaseDetailDto>> {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${id}/classification/confirm`, request: { ifMatch }, caseId: id }, async () => {
        await this.locked(tx, ctx, id, ifMatch);
        const c = await tx.query<{ demand_type: string | null; at: string | null }>(
          'select demand_type, classification_confirmed_at::text as at from app.cases where tenant_id = $1 and id = $2',
          [ctx.tenantId, id],
        );
        if (!c.rows[0]!.demand_type) throw fieldError('/', 'no_classification', 'Não há classificação a confirmar');
        if (c.rows[0]!.at) invalidState('Classificação já confirmada');
        await tx.query('update app.cases set classification_confirmed_by = $2, classification_confirmed_at = now() where tenant_id = $3 and id = $1', [
          id,
          ctx.membershipId,
          ctx.tenantId,
        ]);
        await tx.query(`select audit.log('case.classification_confirmed', 'case', $1, $1, '{}'::jsonb)`, [id]);
        await this.jobs.publish(tx, 'case', id, 'case.classification_confirmed', { caseId: id, classificationId: id });
        return { status: 200, body: await this.cases.detail(tx, ctx.tenantId, id) };
      }),
    );
  }

  /** EP-CAS-008: registra o protocolo feito PELO advogado fora da plataforma. A plataforma nunca protocola (RI-1). */
  markFiled(ctx: RequestContext, id: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<CaseDto>> {
    const b = parseBody(MarkFiledBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${id}/mark-filed`, request: { b, ifMatch }, caseId: id }, async () => {
        const cur = await this.locked(tx, ctx, id, ifMatch);
        if (cur.status !== 'active') invalidState('Somente caso ativo pode ser marcado como protocolado');
        if (cur.stage !== 'ready_to_file') invalidState('Protocolo só pode ser registrado a partir de "ready_to_file"');
        const fut = await tx.query<{ f: boolean }>('select $1::date > current_date as f', [b.filedOn]);
        if (fut.rows[0]!.f) throw fieldError('/filedOn', 'future_date', 'A data do protocolo não pode ser futura');
        await tx.query(
          `update app.cases set filed_marked_by = $2, filed_marked_at = now(), filed_on = $3::date, stage = 'filed' where tenant_id = $4 and id = $1`,
          [id, ctx.membershipId, b.filedOn, ctx.tenantId],
        );
        await tx.query(`select audit.log('case.marked_filed', 'case', $1, $1, jsonb_build_object('filedOn', $2::text))`, [id, b.filedOn]);
        await this.jobs.publish(tx, 'case', id, 'case.marked_filed', { caseId: id, filedOn: b.filedOn });
        await this.jobs.publish(tx, 'case', id, 'case.stage_changed', { caseId: id, fromStage: cur.stage, toStage: 'filed' });
        return { status: 200, body: await this.asCase(tx, ctx, id) };
      }),
    );
  }

  /** EP-CAS-009 */
  async members(ctx: RequestContext, id: string, q: { limit?: string; cursor?: string }): Promise<Page<CaseMemberDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, id);
      const r = await tx.query<CaseMemberDto & { sort_key: string }>(MEMBER_LIST, [ctx.tenantId, id, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(stripSort) as CaseMemberDto[] };
    });
  }

  /** EP-CAS-010: memberId = membership_id (decisão registrada: o contrato não distingue). Responsável é atributo do caso. */
  putMember(ctx: RequestContext, id: string, membershipId: string, raw: unknown): Promise<CaseMemberDto> {
    const b = parseBody(MemberBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      await this.locked(tx, ctx, id, null);
      if (!(await isActiveMember(tx, ctx.tenantId, membershipId))) return notFound();
      const cur = await tx.query<{ id: string; access: string }>(
        'select id, access::text as access from app.case_members where tenant_id = $1 and case_id = $2 and membership_id = $3 and revoked_at is null',
        [ctx.tenantId, id, membershipId],
      );
      let change = 'member_unchanged';
      if (!cur.rows[0]) {
        await tx.query('insert into app.case_members (tenant_id, case_id, membership_id, access, granted_by) values ($1,$2,$3,$4,$5)', [
          ctx.tenantId,
          id,
          membershipId,
          b.access,
          ctx.membershipId,
        ]);
        change = 'member_added';
      } else if (cur.rows[0].access !== b.access) {
        await tx.query('update app.case_members set access = $2 where tenant_id = $3 and id = $1', [cur.rows[0].id, b.access, ctx.tenantId]);
        change = 'member_updated';
      }
      if (b.responsible !== undefined) {
        const resp = await tx.query<{ r: string | null }>('select responsible_membership_id as r from app.cases where tenant_id = $1 and id = $2', [
          ctx.tenantId,
          id,
        ]);
        const isResp = resp.rows[0]!.r === membershipId;
        if (b.responsible && !isResp) {
          await tx.query('update app.cases set responsible_membership_id = $2 where tenant_id = $3 and id = $1', [id, membershipId, ctx.tenantId]);
          change = 'responsible_set';
        } else if (!b.responsible && isResp) {
          await tx.query('update app.cases set responsible_membership_id = null where tenant_id = $2 and id = $1', [id, ctx.tenantId]);
          change = 'responsible_cleared';
        }
      }
      if (change !== 'member_unchanged') await this.jobs.publish(tx, 'case', id, 'case.assigned', { caseId: id, memberId: membershipId, change });
      const r = await tx.query<CaseMemberDto>(MEMBER_ONE, [ctx.tenantId, id, membershipId]);
      return r.rows[0]!;
    });
  }

  /** EP-CAS-011: revoga (lógico). O responsável do caso não pode ser removido por aqui (409): reatribua antes. */
  removeMember(ctx: RequestContext, id: string, membershipId: string): Promise<void> {
    return this.db.inContext(ctx, async (tx) => {
      const c = await this.locked(tx, ctx, id, null);
      void c;
      const resp = await tx.query<{ r: string | null }>('select responsible_membership_id as r from app.cases where tenant_id = $1 and id = $2', [
        ctx.tenantId,
        id,
      ]);
      const n = await tx.query<{ id: string }>(
        'select id from app.case_members where tenant_id = $1 and case_id = $2 and membership_id = $3 and revoked_at is null',
        [ctx.tenantId, id, membershipId],
      );
      if (!n.rows[0]) return notFound();
      if (resp.rows[0]!.r === membershipId) invalidState('Responsável do caso não pode ser removido: reatribua antes');
      await tx.query('update app.case_members set revoked_at = now() where tenant_id = $2 and id = $1', [n.rows[0].id, ctx.tenantId]);
      await this.jobs.publish(tx, 'case', id, 'case.assigned', { caseId: id, memberId: membershipId, change: 'member_removed' });
    });
  }

  /** EP-CAS-012 */
  setVisibility(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<CaseDto> {
    const b = parseBody(VisibilityBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      await this.locked(tx, ctx, id, ifMatch);
      await tx.query('update app.cases set visibility = $2::app.case_visibility where tenant_id = $3 and id = $1', [id, b.visibility, ctx.tenantId]);
      return this.asCase(tx, ctx, id);
    });
  }

  /**
   * EP-CAS-015: painel do caso (formato não fixado no contrato). Prazos INTERNOS e PROCESSUAIS em blocos separados (RI-4).
   * `readiness` fica nulo: o Índice de Preparação (RI-6) depende de fórmula versionada e workflow ainda inexistentes (PEND-V-71).
   */
  summary(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const c = await requireCase(tx, ctx, id);
      const t = ctx.tenantId;
      const one = async (sql: string) => (await tx.query<Record<string, unknown>>(sql, [t, id])).rows[0]!;
      const tasks = await one(
        `select count(*) filter (where status in ('todo','in_progress','blocked'))::int as open,
                count(*) filter (where status in ('todo','in_progress','blocked') and due_at < now())::int as overdue
           from app.tasks where tenant_id = $1 and case_id = $2`,
      );
      const internal = await one(SUM_INTERNAL);
      const procedural = await one(
        `select count(*) filter (where status = 'confirmed')::int as confirmed,
                (min(due_date) filter (where status = 'confirmed'))::text as "nextDueDate"
           from app.procedural_deadlines where tenant_id = $1 and case_id = $2`,
      );
      const docs = await one(`select count(*)::int as total from app.documents where tenant_id = $1 and case_id = $2 and deleted_at is null`);
      const pending = await one(
        `select count(*)::int as n from app.document_versions v join app.documents d on d.id = v.document_id and d.current_version_id = v.id
          where v.tenant_id = $1 and v.case_id = $2 and v.validation_status in ('pending','under_review')`,
      );
      const parties = await one(`select count(*)::int as n from app.case_parties where tenant_id = $1 and case_id = $2 and removed_at is null`);
      return {
        caseId: id,
        stage: c.stage,
        status: c.status,
        tasks,
        internalDeadlines: internal,
        proceduralDeadlines: procedural,
        documents: { total: docs['total'], pendingValidation: pending['n'] },
        parties: parties['n'],
        readiness: null,
      };
    });
  }
}

export { CASE_COLS };
