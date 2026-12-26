import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  fieldError,
  invalidState,
  isoCol,
  notFound,
  parseBody,
  readPage,
  rejectUnsupported,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { FieldError, ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { OBJECT_STORAGE, ObjectStorage } from '../documents/storage.port';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { DocxError, readDocx } from './docx-reader';
import { readZip } from './zip';
import { TemplateCatalog, TemplateSkeleton } from './templates.port';

const MAX_DOCX_BYTES = 190_000; // base64 em JSON cabe no limite de corpo de 256 KB (divergência de contrato registrada: upload em duas fases é a evolução)
const HEX = /^[0-9a-f]{64}$/;

export interface TemplateVersionDto {
  id: string;
  familyId: string;
  versionNo: number;
  status: string;
  sha256: string;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
  homologatedBy: string | null;
  homologatedAt: string | null;
  retiredBy: string | null;
  retiredAt: string | null;
  fidelity: unknown;
  variables: Array<{ key: string; label: string; type: string; isRequired: boolean; position: number }>;
}
export interface TemplateDto {
  id: string;
  name: string;
  docKind: string;
  demandType: string | null;
  specialtyId: null;
  isActive: boolean;
  currentVersionId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  versions?: TemplateVersionDto[];
}
const FAM_COLS = `f.id, f.name, f.doc_kind as "docKind", f.demand_type as "demandType", f.is_active as "isActive", f.current_version_id as "currentVersionId", f.created_by as "createdBy",
  ${isoCol('f.created_at', '"createdAt"')}, ${isoCol('f.updated_at', '"updatedAt"')}, f.row_version as "rowVersion"`;
const VER_COLS = `v.id, v.family_id as "familyId", v.version_no as "versionNo", v.status::text as status, encode(v.sha256, 'hex') as sha256, v.size_bytes::int as "sizeBytes",
  v.created_by as "createdBy", ${isoCol('v.created_at', '"createdAt"')}, v.homologated_by as "homologatedBy", ${isoCol('v.homologated_at', '"homologatedAt"')},
  v.retired_by as "retiredBy", ${isoCol('v.retired_at', '"retiredAt"')}, v.parse_report->'fidelity' as fidelity,
  coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'type', t.type::text, 'isRequired', t.is_required, 'position', t.position) order by t.position)
              from app.template_variables t where t.tenant_id = v.tenant_id and t.template_version_id = v.id), '[]'::jsonb) as variables`;

const SQL_FAM = `select ${FAM_COLS} from app.template_families f where f.tenant_id = $1 and f.id = $2`;
const SQL_FAM_VERS = `select ${VER_COLS} from app.template_versions v where v.tenant_id = $1 and v.family_id = $2 order by v.version_no`;
const SQL_VER = `select ${VER_COLS} from app.template_versions v where v.tenant_id = $1 and v.id = $2`;
const SQL_LIST = `select ${FAM_COLS}, ${tsKey('f.created_at')} as sort_key from app.template_families f where f.tenant_id = $1
            and ($2::text[] is null or f.doc_kind = any($2)) and ($3::text[] is null or exists (select 1 from app.template_versions v where v.tenant_id = f.tenant_id and v.family_id = f.id and v.status::text = any($3)))
            and ($4::timestamptz is null or (f.created_at, f.id) > ($4::timestamptz, $5::uuid)) order by f.created_at, f.id limit $6`;
const Create = z
  .object({ name: z.string().trim().min(1).max(200), docKind: z.string().trim().min(1).max(100), demandType: z.string().trim().min(1).max(100).nullish() })
  .passthrough();
const VersionBody = z.object({ contentBase64: z.string().min(8).max(260_000), sha256: z.string().optional(), fileName: z.string().max(255).optional() });
/** dica de preenchimento automático por tipo de variável (só vira valor se houver fato CONFERIDO daquele tipo; RI-2) */
const FACT_OF: Record<string, string> = { money: 'amount', date: 'date', party: 'party_qualification' };
const STATUSES = ['draft', 'homologated', 'retired'];

@Injectable()
export class TemplatesService implements TemplateCatalog {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  // ---------------------------------------------------------------- porta para a minuta
  async skeleton(tx: Tx, tenantId: string, versionId: string): Promise<TemplateSkeleton | null> {
    const v = (
      await tx.query<{ status: string; report: { paragraphs?: string[] } }>(
        'select status::text as status, parse_report as report from app.template_versions where tenant_id = $1 and id = $2',
        [tenantId, versionId],
      )
    ).rows[0];
    if (!v) return null;
    const vars = (
      await tx.query<{ key: string; label: string; type: string; isRequired: boolean; sourceFactType: string | null; aiInstruction: string | null }>(
        `select key, label, type::text as type, is_required as "isRequired", source_fact_type::text as "sourceFactType", ai_instruction as "aiInstruction"
           from app.template_variables where tenant_id = $1 and template_version_id = $2 order by position, key`,
        [tenantId, versionId],
      )
    ).rows;
    return { versionId, status: v.status, paragraphs: v.report.paragraphs ?? [], variables: vars };
  }
  async skeletonOfDraft(tx: Tx, tenantId: string, draftId: string): Promise<TemplateSkeleton | null> {
    const l = (
      await tx.query<{ v: string }>('select template_version_id as v from app.draft_templates where tenant_id = $1 and draft_id = $2', [tenantId, draftId])
    ).rows[0];
    return l ? this.skeleton(tx, tenantId, l.v) : null;
  }
  async linkDraft(tx: Tx, ctx: RequestContext, draftId: string, versionId: string): Promise<void> {
    const sk = await this.skeleton(tx, ctx.tenantId, versionId);
    if (!sk) throw fieldError('/templateVersionId', 'reference_not_found', 'Versão de modelo inexistente');
    if (sk.status !== 'homologated') throw fieldError('/templateVersionId', 'template_not_homologated', 'Modelo não homologado não gera peça');
    await tx.query('insert into app.draft_templates (tenant_id, draft_id, template_version_id, linked_by) values ($1,$2,$3,$4)', [
      ctx.tenantId,
      draftId,
      versionId,
      ctx.membershipId,
    ]);
  }

  async packageOfDraft(tx: Tx, tenantId: string, draftId: string): Promise<{ versionId: string; parts: Map<string, Buffer> } | null> {
    const t = (
      await tx.query<{ id: string; path: string; sha: string }>(
        `select v.id, v.storage_path as path, encode(v.sha256, 'hex') as sha from app.draft_templates d
           join app.template_versions v on v.tenant_id = d.tenant_id and v.id = d.template_version_id where d.tenant_id = $1 and d.draft_id = $2`,
        [tenantId, draftId],
      )
    ).rows[0];
    if (!t) return null;
    const bytes = await this.storage.read(t.path);
    if (!bytes || createHash('sha256').update(bytes).digest('hex') !== t.sha)
      throw new ProblemError(409, 'conflict', 'Arquivo do modelo vinculado ausente ou divergente do homologado: exportação recusada');
    return { versionId: t.id, parts: readZip(bytes) };
  }

  // ---------------------------------------------------------------- leitura
  private async family(tx: Tx, ctx: RequestContext, id: string, withVersions: boolean): Promise<TemplateDto> {
    const f = (await tx.query<TemplateDto>(SQL_FAM, [ctx.tenantId, id])).rows[0];
    if (!f) return notFound();
    const out: TemplateDto = { ...f, specialtyId: null };
    if (withVersions) out.versions = (await tx.query<TemplateVersionDto>(SQL_FAM_VERS, [ctx.tenantId, id])).rows;
    return out;
  }
  private async version(tx: Tx, ctx: RequestContext, id: string): Promise<TemplateVersionDto> {
    return (await tx.query<TemplateVersionDto>(SQL_VER, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-TPL-001 */
  list(ctx: RequestContext, q: { limit?: string; cursor?: string; type?: string; status?: string }): Promise<Page<TemplateDto>> {
    const { limit, after } = readPage(q);
    const types = q.type
      ? q.type
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
    const statuses = q.status
      ? q.status
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
    if (statuses?.some((s) => !STATUSES.includes(s))) throw new ProblemError(400, 'invalid_request', 'filter[status] inválido');
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<TemplateDto & { sort_key: string }>(SQL_LIST, [ctx.tenantId, types, statuses, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...d }) => (void _s, { ...d, specialtyId: null }) as TemplateDto) };
    });
  }

  /** EP-TPL-003 */
  detail(ctx: RequestContext, id: string): Promise<TemplateDto> {
    return this.db.inContext(ctx, (tx) => this.family(tx, ctx, id, true));
  }

  // ---------------------------------------------------------------- escrita
  /** EP-TPL-002: família em rascunho (sem versão: o arquivo vem em EP-TPL-004). `specialtyId` não existe no modelo (PEND-V-88). */
  create(ctx: RequestContext, key: unknown, raw: unknown): Promise<IdemOutcome<TemplateDto>> {
    const b = parseBody(Create, raw);
    rejectUnsupported(b as Record<string, unknown>, ['specialtyId']);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: 'POST /v1/templates',
          request: { n: b.name, k: b.docKind, d: b.demandType ?? null },
          snapshot: { store: (t: TemplateDto) => ({ id: t.id }), restore: (s: unknown) => this.family(tx, ctx, (s as { id: string }).id, false) },
        },
        async () => {
          const id = (
            await tx.query<{ id: string }>(
              'insert into app.template_families (tenant_id, name, doc_kind, demand_type, created_by) values ($1,$2,$3,$4,$5) returning id',
              [ctx.tenantId, b.name, b.docKind, b.demandType ?? null, ctx.membershipId],
            )
          ).rows[0]!.id;
          return { status: 201, body: await this.family(tx, ctx, id, false) };
        },
      ),
    );
  }

  /** EP-TPL-004: nova versão imutável (.docx em base64 no corpo; lido por CÓDIGO: variáveis e fidelidade). Nasce `draft`; homologar é ato posterior e humano. */
  createVersion(ctx: RequestContext, familyId: string, key: unknown, raw: unknown): Promise<IdemOutcome<TemplateVersionDto>> {
    const b = parseBody(VersionBody, raw);
    const bytes = Buffer.from(b.contentBase64, 'base64');
    if (bytes.length === 0 || bytes.toString('base64').replace(/=+$/, '') !== b.contentBase64.replace(/=+$/, ''))
      throw fieldError('/contentBase64', 'invalid_value', 'Base64 inválido');
    if (bytes.length > MAX_DOCX_BYTES) throw new ProblemError(413, 'payload_too_large', 'Modelo acima do limite desta rota (190 KB)');
    const sha = createHash('sha256').update(bytes).digest();
    if (b.sha256 !== undefined && (!HEX.test(b.sha256) || b.sha256 !== sha.toString('hex')))
      throw fieldError('/sha256', 'hash_mismatch', 'sha256 não confere com o arquivo');
    let report;
    try {
      report = readDocx(bytes);
    } catch (e) {
      if (e instanceof DocxError) throw fieldError('/contentBase64', e.code, e.message);
      throw e;
    }
    return this.db.inContext(ctx, async (tx) => {
      await this.family(tx, ctx, familyId, false); // 404 se de outro tenant
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/templates/${familyId}/versions`,
          request: { sha: sha.toString('hex') },
          snapshot: { store: (v: TemplateVersionDto) => ({ id: v.id }), restore: (s: unknown) => this.version(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const fam = (
            await tx.query<{ is_active: boolean }>('select is_active from app.template_families where tenant_id = $1 and id = $2', [ctx.tenantId, familyId])
          ).rows[0]!;
          if (!fam.is_active) invalidState('Modelo inativo');
          const path = `${ctx.tenantId}/templates/${familyId}/${randomUUID()}.docx`;
          const id = (
            await tx.query<{ id: string }>(
              `insert into app.template_versions (tenant_id, family_id, version_no, storage_path, sha256, size_bytes, parse_report, created_by)
               values ($1,$2,1,$3,$4,$5,$6::jsonb,$7) returning id`,
              [
                ctx.tenantId,
                familyId,
                path,
                sha,
                bytes.length,
                JSON.stringify({ paragraphs: report.paragraphs, variables: report.variables, fidelity: report.fidelity }),
                ctx.membershipId,
              ],
            )
          ).rows[0]!.id;
          for (const [i, v] of report.variables.entries())
            await tx.query(
              'insert into app.template_variables (tenant_id, template_version_id, key, label, type, position, ai_instruction, source_fact_type) values ($1,$2,$3,$4,$5::app.variable_type,$6,$7,$8::app.fact_type)',
              [
                ctx.tenantId,
                id,
                v.key,
                v.key.replace(/[._]/g, ' ').slice(0, 200),
                v.type,
                i + 1,
                v.type === 'ai_block' ? `Redigir o trecho "${v.key.replace(/[._]/g, ' ')}" a partir dos fatos conferidos` : null,
                FACT_OF[v.type] ?? null,
              ],
            );
          await this.storage.write(path, bytes);
          await this.jobs.publish(tx, 'template_version', id, 'template_version.created', { familyId, versionId: id });
          return { status: 201, body: await this.version(tx, ctx, id) };
        },
      );
    });
  }

  /** EP-TPL-005: homologar é ATO HUMANO (template.homologate + gatilho no banco); exige fidelidade OK (T4-002). Só o rascunho; a família passa a apontar a versão vigente. */
  homologate(ctx: RequestContext, versionId: string, key: unknown): Promise<IdemOutcome<TemplateVersionDto>> {
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.version(tx, ctx, versionId);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/template-versions/${versionId}/homologate`,
          request: {},
          snapshot: { store: (v: TemplateVersionDto) => ({ id: v.id }), restore: (s: unknown) => this.version(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const locked = (
            await tx.query<{ s: string }>('select status::text as s from app.template_versions where tenant_id = $1 and id = $2 for update', [
              ctx.tenantId,
              versionId,
            ])
          ).rows[0];
          if (locked?.s !== 'draft') invalidState('Só versão em rascunho pode ser homologada');
          const fid = cur.fidelity as { ok?: boolean; issues?: string[] } | null;
          if (!fid?.ok)
            throw new ProblemError(
              422,
              'validation_failed',
              'Falha de validação',
              (fid?.issues ?? ['fidelidade_ausente']).map((i): FieldError => ({ pointer: '/fidelity', code: 'fidelity_failed', message: i })),
            );
          await tx.query(`update app.template_versions set status = 'homologated' where tenant_id = $1 and id = $2 and status = 'draft'`, [
            ctx.tenantId,
            versionId,
          ]);
          await tx.query('update app.template_families set current_version_id = $3 where tenant_id = $1 and id = $2', [ctx.tenantId, cur.familyId, versionId]);
          await this.jobs.publish(tx, 'template_version', versionId, 'template_version.homologated', { familyId: cur.familyId, versionId });
          return { status: 200, body: await this.version(tx, ctx, versionId) };
        },
      );
    });
  }

  /** EP-TPL-006: aposenta versão homologada (terminal). Minutas já geradas continuam apontando a versão. */
  retire(ctx: RequestContext, versionId: string, key: unknown): Promise<IdemOutcome<TemplateVersionDto>> {
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.version(tx, ctx, versionId);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: false,
          scope: `POST /v1/template-versions/${versionId}/retire`,
          request: {},
          snapshot: { store: (v: TemplateVersionDto) => ({ id: v.id }), restore: (s: unknown) => this.version(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const locked = (
            await tx.query<{ s: string }>('select status::text as s from app.template_versions where tenant_id = $1 and id = $2 for update', [
              ctx.tenantId,
              versionId,
            ])
          ).rows[0];
          if (locked?.s !== 'homologated') invalidState('Só versão homologada pode ser aposentada');
          await tx.query(`update app.template_versions set status = 'retired' where tenant_id = $1 and id = $2 and status = 'homologated'`, [
            ctx.tenantId,
            versionId,
          ]);
          await tx.query('update app.template_families set current_version_id = null where tenant_id = $1 and id = $2 and current_version_id = $3', [
            ctx.tenantId,
            cur.familyId,
            versionId,
          ]);
          await this.jobs.publish(tx, 'template_version', versionId, 'template_version.retired', { familyId: cur.familyId, versionId });
          return { status: 200, body: await this.version(tx, ctx, versionId) };
        },
      );
    });
  }
}
