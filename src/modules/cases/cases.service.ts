import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import { IdemOutcome, KeysetCursor, buildPatch, isoCol, notFound, parseBody, preconditionFailed, readPage, runIdempotent, toPage } from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { CasesPort } from './cases.port';

// MOD-06 cases (T1-003; EP-CAS-001..004). O escopo do caso (visibility/membros) é imposto pela RLS (cases_select/update); aqui só se filtra.
export interface CaseDto {
  id: string;
  clientId: string;
  code: string;
  title: string;
  demandType: string | null;
  status: string;
  stage: string;
  responsibleId: string | null;
  visibility: string;
  claimValue: string | null;
  openedAt: string;
  closedAt: string | null;
  filedMarkedAt: string | null;
  filedOn: string | null;
  classificationConfirmedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export const CASE_COLS = [
  'id',
  'client_id as "clientId"',
  'code',
  'title',
  'demand_type as "demandType"',
  'status::text as status',
  'stage::text as stage',
  'responsible_membership_id as "responsibleId"',
  'visibility::text as visibility',
  'claim_value::text as "claimValue"',
  isoCol('opened_at', '"openedAt"'),
  isoCol('closed_at', '"closedAt"'),
  isoCol('filed_marked_at', '"filedMarkedAt"'),
  'filed_on::text as "filedOn"',
  isoCol('classification_confirmed_at', '"classificationConfirmedAt"'),
  'created_by as "createdBy"',
  isoCol('created_at', '"createdAt"'),
  isoCol('updated_at', '"updatedAt"'),
  'row_version as "rowVersion"',
].join(', ');
export interface CaseDetailDto extends CaseDto {
  aiClassification: Record<string, unknown> | null;
  classificationConfirmedBy: string | null;
  pendingItems: Array<Record<string, unknown>>;
}
const SEL = `select ${CASE_COLS}, to_char(opened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as sort_key from app.cases`;
const LIST_SQL = `${SEL} where tenant_id = $1
  and ($2::uuid is null or client_id = $2::uuid)
  and ($3::text is null or stage::text = $3)
  and ($4::text is null or status::text = $4)
  and ($5::uuid is null or responsible_membership_id = $5::uuid)
  and ($6::timestamptz is null or (opened_at, id) < ($6::timestamptz, $7::uuid))
  order by opened_at desc, id desc limit $8`;
export const CASE_BY_ID = `${SEL} where tenant_id = $1 and id = $2`;
const Money = z.string().regex(/^\d+(\.\d{1,6})?$/);
const Visibility = z.enum(['team', 'restricted']);
const CreateBody = z.object({
  clientId: z.uuid(),
  title: z.string().trim().min(1).max(300),
  demandType: z.string().max(200).nullish(),
  responsibleId: z.uuid().nullish(),
  visibility: Visibility.optional(),
  claimValue: Money.nullish(),
});
const PatchBody = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  demandType: z.string().max(200).nullable().optional(),
  claimValue: Money.nullable().optional(),
});
const STAGES = [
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
];
const STATUSES = ['active', 'on_hold', 'closed', 'archived'];

export const stripSort = <T extends { sort_key?: string }>(r: T): Omit<T, 'sort_key'> => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};

@Injectable()
export class CasesService implements CasesPort {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  private async page(
    ctx: RequestContext,
    f: { clientId?: string; stage?: string; status?: string; responsibleId?: string },
    limit: number,
    after: KeysetCursor | null,
  ): Promise<Page<CaseDto>> {
    const p = await this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<CaseDto & { sort_key: string }>(LIST_SQL, [
        ctx.tenantId,
        f.clientId ?? null,
        f.stage ?? null,
        f.status ?? null,
        f.responsibleId ?? null,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      return toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }));
    });
    return { ...p, data: p.data.map(stripSort) as CaseDto[] };
  }

  list(ctx: RequestContext, q: { limit?: string; cursor?: string; stage?: string; status?: string; responsibleId?: string }): Promise<Page<CaseDto>> {
    const { limit, after } = readPage(q);
    if (q.stage !== undefined && !STAGES.includes(q.stage)) throw new ProblemError(400, 'invalid_filter', 'filter[stage] inválido');
    if (q.status !== undefined && !STATUSES.includes(q.status)) throw new ProblemError(400, 'invalid_filter', 'filter[status] inválido');
    if (q.responsibleId !== undefined && !/^[0-9a-f-]{36}$/i.test(q.responsibleId))
      throw new ProblemError(400, 'invalid_filter', 'filter[responsibleId] inválido');
    return this.page(ctx, { stage: q.stage, status: q.status, responsibleId: q.responsibleId }, limit, after);
  }

  /** CasesPort (CLI-012). */
  listForClient(ctx: RequestContext, clientId: string, limit: number, after: KeysetCursor | null) {
    return this.page(ctx, { clientId }, limit, after);
  }

  /** CaseDetail (EP-CAS-003): caso + sugestão de classificação (nunca oficial sem advogado, RI-1) + pendências. Readiness (RI-6) fora deste corte. */
  get(ctx: RequestContext, id: string): Promise<CaseDetailDto> {
    return this.db.inContext(ctx, (tx) => this.detail(tx, ctx.tenantId, id));
  }

  async detail(tx: Tx, tenantId: string, id: string): Promise<CaseDetailDto> {
    const r = await tx.query<CaseDto & { sort_key: string }>(CASE_BY_ID, [tenantId, id]);
    if (!r.rows[0]) return notFound();
    const dto = stripSort(r.rows[0]) as CaseDto;
    const x = await tx.query<{ ai: Record<string, unknown> | null; by: string | null }>(
      'select ai_classification as ai, classification_confirmed_by as by from app.cases where tenant_id = $1 and id = $2',
      [tenantId, id],
    );
    const pendingItems: Array<Record<string, unknown>> = [];
    if (dto.demandType && !dto.classificationConfirmedAt) pendingItems.push({ code: 'classification_not_confirmed' });
    return { ...dto, aiClassification: x.rows[0]!.ai, classificationConfirmedBy: x.rows[0]!.by, pendingItems };
  }

  create(ctx: RequestContext, key: unknown, raw: unknown): Promise<IdemOutcome<CaseDto>> {
    const b = parseBody(CreateBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: 'POST /v1/cases', request: b }, async () => {
        const cl = await tx.query('select 1 from app.clients where tenant_id = $1 and id = $2 and archived_at is null', [ctx.tenantId, b.clientId]);
        if (!cl.rowCount)
          throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
            { pointer: '/clientId', code: 'client_not_found', message: 'Cliente inexistente ou arquivado' },
          ]);
        const n = await tx.query<{ v: string }>(`select app.next_counter($1, 'case_code') as v`, [ctx.tenantId]);
        const code = `CAS-${String(n.rows[0]!.v).padStart(6, '0')}`;
        let r;
        try {
          r = await tx.query<{ id: string }>(
            `insert into app.cases (tenant_id, client_id, code, title, demand_type, responsible_membership_id, visibility, claim_value, created_by)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
            [
              ctx.tenantId,
              b.clientId,
              code,
              b.title,
              b.demandType ?? null,
              b.responsibleId ?? null,
              b.visibility ?? 'team',
              b.claimValue ?? null,
              ctx.membershipId,
            ],
          );
        } catch (e) {
          if ((e as { code?: string }).code === '23503')
            throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
              { pointer: '/responsibleId', code: 'member_not_found', message: 'Responsável inexistente' },
            ]);
          throw e;
        }
        const row = await tx.query<CaseDto & { sort_key: string }>(CASE_BY_ID, [ctx.tenantId, r.rows[0]!.id]);
        const dto = stripSort(row.rows[0]!) as CaseDto;
        await this.jobs.publish(tx, 'case', dto.id, 'case.created', { caseId: dto.id, clientId: dto.clientId });
        return { status: 201, body: dto };
      }),
    );
  }

  update(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<CaseDto> {
    const p = parseBody(PatchBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await tx.query<{ row_version: number }>('select row_version from app.cases where tenant_id = $1 and id = $2', [ctx.tenantId, id]);
      if (!cur.rows[0]) return notFound();
      if (cur.rows[0].row_version !== ifMatch) preconditionFailed();
      const q = buildPatch('app.cases', { title: 'title', demandType: 'demand_type', claimValue: 'claim_value' }, p, {
        idParam: id,
        extra: `and row_version = ${Number(ifMatch)}`,
      });
      const n = await tx.query(q.sql, q.values);
      if (n.rowCount !== 1) preconditionFailed();
      return this.detail(tx, ctx.tenantId, id);
    });
  }
}
