import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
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
  preconditionFailed,
  readPage,
  requireCase,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext, VERIFIER_DB } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';
import { CITATION_VERIFIER, CitationVerifier } from '../research/citation-verifier.port';
import { DraftContent, DraftContentSchema, DirectivesSchema, citationTextShows, textShowsFactValue } from './draft-content';
import { insertDraftVersion, recordVerdicts } from './draft-writer';
const KEY_RE = /^[a-z][a-z0-9_.]{0,60}$/; // mesma regra de chave de variável do modelo (docx-reader), sem acoplar módulos
import { TEMPLATE_CATALOG, TemplateCatalog, buildSkeletonBlocks } from '../templates/templates.port';

export interface DraftDto {
  id: string;
  caseId: string;
  templateVersionId: string | null;
  title: string;
  currentApprovedVersionId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface DraftVersionDto {
  id: string;
  draftId: string;
  caseId: string;
  versionNo: number;
  parentVersionId: string | null;
  templateVersionId: string | null;
  content: DraftContent;
  contentHash: string;
  unfilledVariables: number;
  changeNote: string | null;
  createdByActor: string;
  createdBy: string | null;
  aiRunId: string | null;
  reviewState: string;
  storedReviewState: string;
  isLatest: boolean;
  /** ETag da versão imutável = versionNo (REQ-API-008; S5): o EtagInterceptor emite W/"<versionNo>" */
  rowVersion: number;
  /** RI-3: a aprovação só vale enquanto a versão aprovada for a mais recente (edição posterior a invalida) */
  approvalValid: boolean;
  stateChangedAt: string;
  createdAt: string;
}
// A aprovação vigente é DERIVADA (versão aprovada E mais recente): não há coluna mutável de "aprovada atual" que uma edição precise zerar.
const DRAFT_COLS = `d.id, d.case_id as "caseId", d.title, d.created_by as "createdBy", ${isoCol('d.created_at', '"createdAt"')}, ${isoCol('d.updated_at', '"updatedAt"')},
  d.row_version as "rowVersion",
  (select t.template_version_id from app.draft_templates t where t.tenant_id = d.tenant_id and t.draft_id = d.id) as "templateVersionId",
  (select v.id from app.draft_versions v where v.tenant_id = d.tenant_id and v.draft_id = d.id and v.review_state = 'approved'
      and not exists (select 1 from app.draft_versions n where n.tenant_id = v.tenant_id and n.draft_id = v.draft_id and n.version_no > v.version_no)
    order by v.version_no desc limit 1) as "currentApprovedVersionId"`;
const VER_COLS = `v.id, v.draft_id as "draftId", v.case_id as "caseId", v.version_no as "versionNo", v.parent_version_id as "parentVersionId", v.content,
  encode(v.content_sha256, 'hex') as "contentHash", v.unfilled_variables as "unfilledVariables", v.change_note as "changeNote", v.created_by_actor::text as "createdByActor",
  v.created_by as "createdBy", v.ai_run_id as "aiRunId",
  (select t.template_version_id from app.draft_templates t where t.tenant_id = v.tenant_id and t.draft_id = v.draft_id) as "templateVersionId", v.review_state::text as "storedReviewState", ${isoCol('v.state_changed_at', '"stateChangedAt"')},
  ${isoCol('v.created_at', '"createdAt"')},
  not exists (select 1 from app.draft_versions n where n.tenant_id = v.tenant_id and n.draft_id = v.draft_id and n.version_no > v.version_no) as "isLatest"`;
type VerRow = Omit<DraftVersionDto, 'reviewState' | 'approvalValid' | 'rowVersion'>;
const shape = (r: VerRow): DraftVersionDto => ({
  ...r,
  rowVersion: r.versionNo,
  // versão que deixou de ser a mais recente e não está encerrada (rejeitada) aparece como `superseded` (contrato ReviewState)
  reviewState: !r.isLatest && r.storedReviewState !== 'rejected' ? 'superseded' : r.storedReviewState,
  approvalValid: r.storedReviewState === 'approved' && r.isLatest,
});

const CreateBody = z.object({ title: z.string().trim().min(1).max(300), templateVersionId: z.uuid().optional() }).passthrough();
const VersionBody = z.object({
  /** S5: obrigatório; null só na PRIMEIRA versão da minuta */
  parentVersionId: z.uuid().nullable(),
  content: z.unknown(),
  changeNote: z.string().trim().max(1000).optional(),
});
const GenBody = z.object({ directives: DirectivesSchema.optional() }).passthrough();

const SQL_1 = `select ${DRAFT_COLS} from app.drafts d where d.tenant_id = $1 and d.id = $2`;
const SQL_2 = `select ${VER_COLS} from app.draft_versions v where v.tenant_id = $1 and v.id = $2`;
const SQL_3 = `select ${DRAFT_COLS}, ${tsKey('d.created_at')} as sort_key from app.drafts d where d.tenant_id = $1 and d.case_id = $2
            and ($3::timestamptz is null or (d.created_at, d.id) > ($3::timestamptz, $4::uuid)) order by d.created_at, d.id limit $5`;
const SQL_4 = `select ${VER_COLS} from app.draft_versions v where v.tenant_id = $1 and v.draft_id = $2 order by v.version_no`;
const SQL_5 = `select ${VER_COLS}, lpad(v.version_no::text, 12, '0') as sort_key from app.draft_versions v where v.tenant_id = $1 and v.draft_id = $2
            and ($3::text is null or (lpad(v.version_no::text, 12, '0'), v.id) > ($3::text, $4::uuid)) order by v.version_no limit $5`;

type PreVerified = Map<string, Awaited<ReturnType<CitationVerifier['verify']>>>;

@Injectable()
export class DraftsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(VERIFIER_DB) private readonly verifierDb: Database | null,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
    @Inject(CITATION_VERIFIER) private readonly verifier: CitationVerifier,
    @Inject(TEMPLATE_CATALOG) private readonly templates: TemplateCatalog,
  ) {}

  private async draft(tx: Tx, ctx: RequestContext, id: string): Promise<DraftDto> {
    const r = (await tx.query<DraftDto>(SQL_1, [ctx.tenantId, id])).rows[0];
    return r ?? notFound();
  }
  private async version(tx: Tx, ctx: RequestContext, id: string): Promise<DraftVersionDto> {
    const r = (await tx.query<VerRow>(SQL_2, [ctx.tenantId, id])).rows[0];
    return r ? shape(r) : notFound();
  }

  /** EP-DRF-001 */
  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<DraftDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<DraftDto & { sort_key: string }>(SQL_3, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...d }) => (void _s, d) as DraftDto) };
    });
  }

  /** EP-DRF-002: minuta em branco ou a partir de versão de modelo HOMOLOGADA (v1 = esqueleto do modelo com lacunas; o banco recusa modelo não homologado: US-13-03). */
  create(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<DraftDto>> {
    const b = parseBody(CreateBody, raw);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(
        tx,
        ctx,
        { key, required: true, scope: `POST /v1/cases/${caseId}/drafts`, request: { title: b.title, tpl: b.templateVersionId ?? null }, caseId },
        async () => {
          await requireCase(tx, ctx, caseId);
          const id = (
            await tx.query<{ id: string }>('insert into app.drafts (tenant_id, case_id, title, created_by) values ($1,$2,$3,$4) returning id', [
              ctx.tenantId,
              caseId,
              b.title,
              ctx.membershipId,
            ])
          ).rows[0]!.id;
          if (b.templateVersionId) {
            await this.templates.linkDraft(tx, ctx, id, b.templateVersionId);
            const sk = (await this.templates.skeleton(tx, ctx.tenantId, b.templateVersionId))!;
            const p = await this.prepare(tx, ctx, caseId, { blocks: buildSkeletonBlocks(sk, new Map()) });
            const vid = await insertDraftVersion(tx, {
              tenantId: ctx.tenantId,
              draftId: id,
              caseId,
              content: p.content,
              legal: p.legal,
              actor: 'user',
              createdBy: ctx.membershipId,
              aiRunId: null,
              state: 'sealed',
              note: 'esqueleto do modelo',
            });
            await this.jobs.publish(tx, 'draft_version', vid, 'draft_version.created', { draftId: id, caseId, actor: 'user' });
          }
          return { status: 201, body: await this.draft(tx, ctx, id) };
        },
      ),
    );
  }

  /** EP-DRF-003 */
  detail(ctx: RequestContext, id: string): Promise<DraftDto & { versions: DraftVersionDto[] }> {
    return this.db.inContext(ctx, async (tx) => {
      const d = await this.draft(tx, ctx, id);
      const vs = (await tx.query<VerRow>(SQL_4, [ctx.tenantId, id])).rows;
      return { ...d, versions: vs.map(shape) };
    });
  }

  /** EP-DRF-005 */
  versions(ctx: RequestContext, draftId: string, q: { limit?: string; cursor?: string }): Promise<Page<DraftVersionDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await this.draft(tx, ctx, draftId);
      const r = await tx.query<VerRow & { sort_key: string }>(SQL_5, [ctx.tenantId, draftId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...v }) => (void _s, shape(v as VerRow))) };
    });
  }

  /** EP-DRF-006: conteúdo, hash, estado + achados tratados/não tratados + proporção de dados conferidos (T3-019). */
  getVersion(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const v = await this.version(tx, ctx, id);
      const f = (
        await tx.query<{ open: number; treated: number; open_critical: number }>(
          `select count(*) filter (where status = 'open')::int as open, count(*) filter (where status <> 'open')::int as treated,
                  count(*) filter (where status = 'open' and severity = 'critical')::int as open_critical
             from app.review_findings where tenant_id = $1 and draft_version_id = $2`,
          [ctx.tenantId, id],
        )
      ).rows[0]!;
      const ver = (
        await tx.query<{ fact_id: string; label: string; status: string }>(
          `select distinct r.fact_id, f.label, f.status::text as status from app.draft_version_references r
             join app.extracted_facts f on f.tenant_id = r.tenant_id and f.id = r.fact_id where r.tenant_id = $1 and r.draft_version_id = $2 and r.ref_kind = 'fact'`,
          [ctx.tenantId, id],
        )
      ).rows;
      const legal = (
        await tx.query<{ verified: number; unverified: number }>(
          `select count(*) filter (where verification = 'verified')::int as verified, count(*) filter (where verification = 'unverified')::int as unverified
             from app.draft_version_references where tenant_id = $1 and draft_version_id = $2 and ref_kind = 'legal'`,
          [ctx.tenantId, id],
        )
      ).rows[0]!;
      const checked = ver.filter((x) => x.status === 'confirmed' || x.status === 'corrected').length;
      return {
        ...v,
        findingsSummary: { open: f.open, treated: f.treated, openCritical: f.open_critical },
        // T3-019: "12/20 conferidos" e os NÃO conferidos listados (rejeitado também não está conferido como fundamento)
        verification: {
          factsReferenced: ver.length,
          factsChecked: checked,
          unchecked: ver
            .filter((x) => x.status !== 'confirmed' && x.status !== 'corrected')
            .map((x) => ({ factId: x.fact_id, label: x.label, status: x.status })),
        },
        legalCitations: legal,
      };
    });
  }

  /** S1: consulta a fonte jurídica ANTES de abrir transação (a consulta externa não segura conexão/locks do banco). Conteúdo inválido: devolve vazio e o `prepare` reporta o erro. */
  private async preVerify(raw: unknown): Promise<PreVerified> {
    const out: PreVerified = new Map();
    const parsed = DraftContentSchema.safeParse(raw);
    if (!parsed.success) return out;
    for (const b of parsed.data.blocks) if (b.type === 'legal_citation') out.set(b.id, await this.verifier.verify(b.citation.kind, b.citation.reference));
    return out;
  }

  /** Valida e prepara o conteúdo: fatos do caso e não rejeitados (RI-2); citações jurídicas passam pelo VERIFICADOR (resultado gravado, nunca presumido). */
  private async prepare(tx: Tx, ctx: RequestContext, caseId: string, raw: unknown, pre?: PreVerified) {
    const parsed = DraftContentSchema.safeParse(raw);
    if (!parsed.success)
      throw new ProblemError(
        422,
        'validation_failed',
        'Falha de validação',
        parsed.error.issues.map((i) => ({
          pointer: `/content/${i.path.join('/')}`,
          code: i.message === 'too_many_citations' ? 'too_many_citations' : i.code,
          message: i.message,
        })),
      );
    const content = parsed.data;
    const ids = [...new Set(content.blocks.flatMap((b) => (b.type === 'assertion' ? b.factIds : [])))];
    const st = new Map<string, string>();
    if (ids.length) {
      const r = await tx.query<{ id: string; status: string }>(
        'select id, status::text as status from app.extracted_facts where tenant_id = $1 and case_id = $2 and id = any($3::uuid[])',
        [ctx.tenantId, caseId, ids],
      );
      for (const x of r.rows) st.set(x.id, x.status);
    }
    content.blocks.forEach((b, i) => {
      if (b.type !== 'assertion') return;
      for (const fid of b.factIds) {
        if (!st.has(fid)) throw fieldError(`/content/blocks/${i}/factIds`, 'reference_not_found', 'Fato inexistente neste caso');
        if (st.get(fid) === 'rejected') throw fieldError(`/content/blocks/${i}/factIds`, 'fact_rejected', 'Fato rejeitado não fundamenta a minuta');
      }
    });
    const legal = new Map<string, Awaited<ReturnType<CitationVerifier['verify']>>>();
    for (const [i, b] of content.blocks.entries()) {
      if (b.type !== 'legal_citation') continue;
      const v = pre?.get(b.id) ?? (await this.verifier.verify(b.citation.kind, b.citation.reference));
      legal.set(b.id, v);
      if (v.status !== 'verified') continue; // marcada sem fonte: bloqueia aprovação; sem forma canônica para conferir o texto
      // B1/RI-2: o texto do bloco CONTÉM a citação canônica da fonte (ou é renderizado a partir dela)
      if (b.text.trim() === '') content.blocks[i] = { ...b, text: v.canonicalCitation };
      else if (!citationTextShows(b.text, v.canonicalCitation))
        throw fieldError(`/content/blocks/${i}/text`, 'citation_text_mismatch', 'O texto do bloco deve conter a citação canônica verificada na fonte');
    }
    // C1: o veredito é gravado pela conexão do VERIFICADOR (login próprio), fora da transação do request
    await recordVerdicts(this.verifierDb, { tenantId: ctx.tenantId, requestId: ctx.requestId, ip: ctx.ip }, content, legal);
    return { content, legal };
  }

  /** EP-DRF-007: a EDIÇÃO humana nunca altera versão existente: gera NOVA versão (RI-3/RI-5); aprovação anterior deixa de valer. */
  async createVersion(ctx: RequestContext, draftId: string, key: unknown, raw: unknown): Promise<IdemOutcome<DraftVersionDto>> {
    const b = parseBody(VersionBody, raw);
    if (b.content === undefined) throw fieldError('/content', 'required', 'Conteúdo obrigatório para nova versão');
    const pre = await this.preVerify(b.content);
    return this.db
      .inContext(ctx, async (tx) => {
        const d = await this.draft(tx, ctx, draftId);
        return runIdempotent(
          tx,
          ctx,
          {
            key,
            required: true,
            scope: `POST /v1/drafts/${draftId}/versions`,
            request: { parent: b.parentVersionId, content: b.content, note: b.changeNote ?? null },
            caseId: d.caseId,
            // S3: só o id vai a ops.idempotency_keys (o conteúdo da minuta é sigiloso); o replay relê a versão
            snapshot: { store: (v: DraftVersionDto) => ({ id: v.id }), restore: (s: unknown) => this.version(tx, ctx, (s as { id: string }).id) },
          },
          async () => {
            await requireCase(tx, ctx, d.caseId);
            await this.lockDraft(tx, draftId); // atômico com o insert: sem lost update entre a checagem do pai e a numeração
            const latest = (
              await tx.query<{ id: string }>('select id from app.draft_versions where tenant_id = $1 and draft_id = $2 order by version_no desc limit 1', [
                ctx.tenantId,
                draftId,
              ])
            ).rows[0];
            if ((b.parentVersionId ?? null) !== (latest?.id ?? null))
              throw new ProblemError(409, 'conflict', 'Edição partiu de versão que não é a mais recente');
            const p = await this.prepare(tx, ctx, d.caseId, b.content, pre);
            const id = await insertDraftVersion(tx, {
              tenantId: ctx.tenantId,
              draftId,
              caseId: d.caseId,
              content: p.content,
              legal: p.legal,
              actor: 'user',
              createdBy: ctx.membershipId,
              aiRunId: null,
              state: 'sealed',
              note: b.changeNote ?? null,
            });
            await this.jobs.publish(tx, 'draft_version', id, 'draft_version.created', { draftId, caseId: d.caseId, actor: 'user' });
            return { status: 201, body: await this.version(tx, ctx, id) };
          },
        );
      })
      .catch((e: unknown) => {
        // RI-2 conferida no COMMIT pelo banco (constraint trigger): vira 422, nunca 500
        if ((e as { code?: string })?.code === '23514')
          throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
            { pointer: '/content', code: 'source_required', message: 'Afirmação sem fonte' },
          ]);
        throw e;
      });
  }

  /**
   * EP-DRF-011: a PESSOA envia a versão (inclusive a gerada por IA) à revisão; só a mais recente. Atômico: o lock da minuta (mesmo da numeração/edição) serializa a
   * decisão "sou a mais recente e posso ser enviada", o estado é RELIDO sob o lock e o UPDATE é condicionado ao estado lido; errcode 55000 do
   * `draft_versions_state_guard` (corrida residual) vira 409, nunca 500. LIMITE: o ETag é `versionNo` (imutável), então If-Match só barra valor inventado/obsoleto
   * de versão; incluir o estado no ETag mudaria o contrato (decisão da fundadora: PEND-V-98).
   */
  submitReview(ctx: RequestContext, versionId: string, ifMatch: number, key: unknown): Promise<IdemOutcome<DraftVersionDto>> {
    return this.db
      .inContext(ctx, async (tx) => {
        const cur = await this.version(tx, ctx, versionId);
        if (cur.rowVersion !== ifMatch) preconditionFailed();
        return runIdempotent(
          tx,
          ctx,
          {
            key,
            required: true,
            scope: `POST /v1/draft-versions/${versionId}/submit-review`,
            request: { ifMatch },
            caseId: cur.caseId,
            snapshot: { store: (v: DraftVersionDto) => ({ id: v.id }), restore: (st: unknown) => this.version(tx, ctx, (st as { id: string }).id) },
          },
          async () => {
            await requireCase(tx, ctx, cur.caseId);
            await this.lockDraft(tx, cur.draftId);
            const now = await this.version(tx, ctx, versionId); // relê sob o lock: a leitura anterior pode estar velha
            if (!now.isLatest) throw new ProblemError(409, 'invalid_state', 'Há versão mais recente: envie a mais recente à revisão');
            if (!['ai_draft', 'sealed', 'changes_requested'].includes(now.storedReviewState))
              invalidState('Versão não pode ser enviada à revisão neste estado');
            const up = await tx.query(`update app.draft_versions set review_state = 'in_review' where tenant_id = $1 and id = $2 and review_state::text = $3`, [
              ctx.tenantId,
              versionId,
              now.storedReviewState,
            ]);
            if (up.rowCount !== 1) invalidState('Estado da versão mudou durante o envio à revisão');
            await this.jobs.publish(tx, 'draft_version', versionId, 'draft_version.submitted', { draftId: now.draftId, caseId: now.caseId });
            return { status: 200, body: await this.version(tx, ctx, versionId) };
          },
        );
      })
      .catch((e: unknown) => {
        if ((e as { code?: string })?.code === '55000') throw new ProblemError(409, 'invalid_state', 'Estado da versão não permite o envio à revisão');
        throw e;
      });
  }

  /** EP-DRF-009: diferença por BLOCO (modelo estruturado; REQ-IA-MIN-017). */
  diff(ctx: RequestContext, versionId: string, otherId: string): Promise<Record<string, unknown>> {
    return this.db.inContext(ctx, async (tx) => {
      const a = await this.version(tx, ctx, versionId);
      const b = await this.version(tx, ctx, otherId);
      if (a.draftId !== b.draftId) throw fieldError('/otherVersionId', 'invalid_value', 'Versões de minutas diferentes');
      const mb = new Map(b.content.blocks.map((x) => [x.id, x]));
      const ma = new Map(a.content.blocks.map((x) => [x.id, x]));
      const changes: Array<{ blockId: string; change: 'added' | 'removed' | 'changed' }> = [];
      for (const x of a.content.blocks) {
        const y = mb.get(x.id);
        if (!y) changes.push({ blockId: x.id, change: 'removed' });
        else if (JSON.stringify(x) !== JSON.stringify(y)) changes.push({ blockId: x.id, change: 'changed' });
      }
      for (const y of b.content.blocks) if (!ma.has(y.id)) changes.push({ blockId: y.id, change: 'added' });
      return { versionId, otherVersionId: otherId, identical: a.contentHash === b.contentHash, changes };
    });
  }

  /** EP-DRF-012: citações documento+página dos fatos que fundamentam a versão (âncora do bloco em `references`). */
  citations(ctx: RequestContext, versionId: string, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await this.version(tx, ctx, versionId);
      const r = await tx.query<{ id: string; sort_key: string } & Record<string, unknown>>(
        `select c.id, c.case_id as "caseId", c.fact_id as "factId", c.document_version_id as "documentVersionId", c.page_no as "pageNo", c.quote, c.char_start as "charStart",
                c.char_end as "charEnd", ${isoCol('c.created_at', '"createdAt"')}, r.anchor as "references", ${tsKey('c.created_at')} as sort_key
           from app.draft_version_references r join app.citations c on c.tenant_id = r.tenant_id and c.fact_id = r.fact_id
          where r.tenant_id = $1 and r.draft_version_id = $2 and ($3::timestamptz is null or (c.created_at, c.id) > ($3::timestamptz, $4::uuid))
          order by c.created_at, c.id limit $5`,
        [ctx.tenantId, versionId, after?.k ?? null, after?.id ?? null, limit + 1],
      );
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...c }) => (void _s, c)) };
    });
  }

  /** EP-DRF-004 (202): a IA só GERA PROPOSTA (`ai_draft`); nada a aprova. Fila + worker; fatos de entrada = só os CONFERIDOS por pessoa. */
  generate(ctx: RequestContext, draftId: string, key: unknown, raw: unknown): Promise<{ id: string; replayed: boolean }> {
    const b = parseBody(GenBody, raw);
    return this.db
      .inContext(ctx, async (tx) => {
        const d = await this.draft(tx, ctx, draftId);
        return runIdempotent(
          tx,
          ctx,
          { key, required: true, scope: `POST /v1/drafts/${draftId}/generate`, request: { directives: b.directives ?? null }, caseId: d.caseId },
          async () => {
            await requireCase(tx, ctx, d.caseId);
            const id = await this.ops.create(tx, ctx, { type: 'draft_generation', caseId: d.caseId, resourceType: 'draft', resourceId: draftId, total: 1 });
            await this.jobs.publish(tx, 'draft', draftId, 'draft.generation_requested', {
              draftId,
              caseId: d.caseId,
              operationId: id,
              requestedBy: ctx.membershipId,
              directives: b.directives ?? {},
            });
            return { status: 202, body: { id } };
          },
        );
      })
      .then((o) => ({ id: o.body.id, replayed: o.replayed }));
  }

  // ---------------------------------------------------------------- variáveis (DRF-008/013/014)
  private varId(versionId: string, name: string): string {
    const h = createHash('sha256').update(`${versionId}:${name}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  }
  private slots(v: DraftVersionDto): Array<{ name: string; blocks: number[] }> {
    const by = new Map<string, number[]>();
    v.content.blocks.forEach((b, i) => {
      const m = /^p\d+\.v\d+\.(.+)$/.exec(b.id);
      const name = b.type === 'placeholder' ? b.name : m?.[1];
      if (name) by.set(name, [...(by.get(name) ?? []), i]);
    });
    return [...by].map(([name, blocks]) => ({ name, blocks }));
  }
  private toVariable(v: DraftVersionDto, slot: { name: string; blocks: number[] }): Record<string, unknown> {
    const b = v.content.blocks[slot.blocks[0]!]!;
    const open = slot.blocks.some((i) => v.content.blocks[i]!.type === 'placeholder');
    const text = b.type === 'text' || b.type === 'assertion' ? b.text : null;
    return {
      id: this.varId(v.id, slot.name),
      name: slot.name,
      source: open ? 'default' : b.type === 'assertion' ? 'extracted_fact' : 'human',
      value: open || text === null ? null : { text },
      factId: !open && b.type === 'assertion' ? b.factIds[0]! : null,
    };
  }

  /** EP-DRF-013: variáveis do conteúdo da versão (lacunas abertas e valores já preenchidos, com a origem). */
  variables(ctx: RequestContext, versionId: string, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const v = await this.version(tx, ctx, versionId);
      const all = this.slots(v).map((sl) => ({ ...this.toVariable(v, sl), sort: sl.name }) as Record<string, unknown> & { sort: string; id: string });
      const rows = all.filter((x) => !after || x.sort > String(after.k)).slice(0, limit + 1);
      const p = toPage(rows, limit, (x) => ({ k: x.sort, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort: _s, ...d }) => (void _s, d)) };
    });
  }

  private static readonly VarValue = z.union([
    z.string().trim().min(1).max(5000),
    z.object({ text: z.string().trim().min(1).max(5000), factId: z.uuid().optional() }).strict(),
  ]);

  /** Preenche a variável `name` (todas as ocorrências) com valor HUMANO; com factId, vira afirmação fundamentada em fato conferido (RI-2). Nunca 'ai_generated'. */
  private async fill(
    tx: Tx,
    ctx: RequestContext,
    blocks: DraftContent['blocks'],
    name: string,
    raw: unknown,
    pointer: string,
  ): Promise<DraftContent['blocks']> {
    const val = DraftsService.VarValue.safeParse(raw);
    if (!val.success) throw fieldError(pointer, 'invalid_value', 'Valor deve ser texto ou { text, factId? }');
    const text = typeof val.data === 'string' ? val.data : val.data.text;
    const factId = typeof val.data === 'string' ? undefined : val.data.factId;
    if (!KEY_RE.test(name)) throw fieldError(pointer, 'invalid_value', 'Nome de variável inválido');
    const SLOT = /^p\d+\.v\d+\.(.+)$/; // o nome do usuário NUNCA entra em RegExp (B2): comparação de string
    const idx = blocks.map((b, i) => ((b.type === 'placeholder' && b.name === name) || SLOT.exec(b.id)?.[1] === name ? i : -1)).filter((i) => i >= 0);
    if (idx.length === 0) throw fieldError(pointer, 'reference_not_found', 'Variável inexistente nesta versão');
    if (factId) {
      const f = (
        await tx.query<{ factType: string; valueText: string | null; valueNumeric: string | null; valueDate: string | null; status: string }>(
          `select fact_type::text as "factType", value_text as "valueText", value_numeric::text as "valueNumeric", to_char(value_date,'YYYY-MM-DD') as "valueDate", status::text as status
             from app.extracted_facts where tenant_id = $1 and id = $2`,
          [ctx.tenantId, factId],
        )
      ).rows[0];
      if (!f) throw fieldError(pointer, 'reference_not_found', 'Fato inexistente');
      if (f.status !== 'confirmed' && f.status !== 'corrected')
        throw fieldError(pointer, 'fact_not_checked', 'Só fato conferido por pessoa fundamenta a variável');
      if (!textShowsFactValue(text, f)) throw fieldError(pointer, 'fact_value_mismatch', 'O texto não reproduz o valor do fato citado');
    }
    const out = [...blocks];
    for (const i of idx) {
      const b = out[i]!;
      out[i] = factId ? { type: 'assertion', id: b.id, text, factIds: [factId] } : { type: 'text', id: b.id, text };
    }
    return out;
  }

  /** Mesmo advisory lock do gatilho `draft_versions_before_insert` (0045; chave 41 por minuta): serializa quem decide "sou a mais recente" e quem numera. */
  private async lockDraft(tx: Tx, draftId: string): Promise<void> {
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1::uuid::text, 41))', [draftId]);
  }

  /** nova versão HUMANA (sealed) sobre a mais recente; edição nunca altera versão existente (RI-3/RI-5) */
  private async userVersion(tx: Tx, ctx: RequestContext, v: DraftVersionDto, content: unknown, note: string, pre?: PreVerified): Promise<string> {
    // isLatest lido antes (sem lock) pode estar velho: com o lock, relê a mais recente (edições concorrentes: só uma vence, as outras 409)
    await this.lockDraft(tx, v.draftId);
    const latest = (
      await tx.query<{ id: string }>('select id from app.draft_versions where tenant_id = $1 and draft_id = $2 order by version_no desc limit 1', [
        ctx.tenantId,
        v.draftId,
      ])
    ).rows[0];
    if (!v.isLatest || latest?.id !== v.id) throw new ProblemError(409, 'conflict', 'Só a versão mais recente pode ser editada');
    const p = await this.prepare(tx, ctx, v.caseId, content, pre);
    const id = await insertDraftVersion(tx, {
      tenantId: ctx.tenantId,
      draftId: v.draftId,
      caseId: v.caseId,
      content: p.content,
      legal: p.legal,
      actor: 'user',
      createdBy: ctx.membershipId,
      aiRunId: null,
      state: 'sealed',
      note,
    });
    await this.jobs.publish(tx, 'draft_version', id, 'draft_version.created', { draftId: v.draftId, caseId: v.caseId, actor: 'user' });
    return id;
  }

  /**
   * S5: consulta a fonte ANTES da transação de escrita. Sem `content` novo, usa o da versão (lida em transação curta e fechada).
   * O If-Match é conferido ANTES de qualquer consulta externa (412 não gasta chamada ao verificador).
   */
  private async preVerifyFor(ctx: RequestContext, versionId: string, content: unknown, ifMatch: number): Promise<PreVerified> {
    const v = await this.db.inContext(ctx, (tx) => this.version(tx, ctx, versionId));
    if (v.rowVersion !== ifMatch) preconditionFailed();
    return this.preVerify(content !== undefined ? content : { blocks: v.content.blocks });
  }

  /** EP-DRF-014 (200): preenche variável com valor humano = NOVA versão; resposta = DraftVariable + `versionId` (aditivo). */
  putVariable(
    ctx: RequestContext,
    versionId: string,
    name: string,
    ifMatch: number,
    key: unknown,
    raw: unknown,
  ): Promise<IdemOutcome<Record<string, unknown>>> {
    const body = z.object({ value: z.unknown(), source: z.enum(['human', 'extracted_fact', 'ai_generated', 'default', 'computed']).optional() }).passthrough();
    const b = parseBody(body, raw);
    if (b.source !== undefined && b.source !== 'human' && b.source !== 'extracted_fact')
      throw fieldError('/source', 'not_supported', 'Esta rota só grava valor humano ou de fato conferido (RI-1)');
    return this.preVerifyFor(ctx, versionId, undefined, ifMatch).then((pre) =>
      this.db.inContext(ctx, async (tx) => {
        const v = await this.version(tx, ctx, versionId);
        if (v.rowVersion !== ifMatch) preconditionFailed();
        return runIdempotent(
          tx,
          ctx,
          {
            key,
            required: false,
            scope: `PUT /v1/draft-versions/${versionId}/variables/${name}`,
            request: { v: b.value, s: b.source ?? null, ifMatch },
            caseId: v.caseId,
            snapshot: {
              store: (o: Record<string, unknown>) => ({ versionId: o['versionId'], name }),
              restore: async (sn: unknown) => this.variableOf(tx, ctx, String((sn as { versionId: string }).versionId), name),
            },
          },
          async () => {
            await requireCase(tx, ctx, v.caseId);
            const blocks = await this.fill(tx, ctx, v.content.blocks, name, b.value, '/value');
            const id = await this.userVersion(tx, ctx, v, { blocks }, `variável ${name}`, pre);
            return { status: 200, body: await this.variableOf(tx, ctx, id, name) };
          },
        );
      }),
    );
  }
  private async variableOf(tx: Tx, ctx: RequestContext, versionId: string, name: string): Promise<Record<string, unknown>> {
    const v = await this.version(tx, ctx, versionId);
    const sl = this.slots(v).find((x) => x.name === name);
    if (!sl) return notFound();
    const rest = this.toVariable(v, sl);
    return { ...rest, versionId };
  }

  /** EP-DRF-008 (merge-patch): `content` substitui o conteúdo; `fieldValues` preenche variáveis. Versão selada não muda: gera NOVA versão (divergência registrada: PEND-V-89). */
  patchVersion(ctx: RequestContext, versionId: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<DraftVersionDto>> {
    const b = parseBody(z.object({ content: z.unknown().optional(), fieldValues: z.record(z.string(), z.unknown()).optional() }).strict(), raw);
    if (b.content === undefined && b.fieldValues === undefined) throw fieldError('/', 'empty_patch', 'Informe content ou fieldValues');
    return this.preVerifyFor(ctx, versionId, b.content, ifMatch).then((pre) =>
      this.db.inContext(ctx, async (tx) => {
        const v = await this.version(tx, ctx, versionId);
        if (v.rowVersion !== ifMatch) preconditionFailed();
        return runIdempotent(
          tx,
          ctx,
          {
            key,
            required: false,
            scope: `PATCH /v1/draft-versions/${versionId}`,
            request: { c: b.content ?? null, f: b.fieldValues ?? null, ifMatch },
            caseId: v.caseId,
            snapshot: { store: (o: DraftVersionDto) => ({ id: o.id }), restore: (sn: unknown) => this.version(tx, ctx, (sn as { id: string }).id) },
          },
          async () => {
            await requireCase(tx, ctx, v.caseId);
            let content: unknown = b.content ?? { blocks: v.content.blocks };
            if (b.fieldValues) {
              const parsed = DraftContentSchema.safeParse(content);
              if (!parsed.success) throw fieldError('/content', 'validation_failed', 'Conteúdo inválido');
              let blocks = parsed.data.blocks;
              for (const [name, val] of Object.entries(b.fieldValues)) blocks = await this.fill(tx, ctx, blocks, name, val, `/fieldValues/${name}`);
              content = { blocks };
            }
            const id = await this.userVersion(tx, ctx, v, content, 'edição de rascunho', pre);
            return { status: 200, body: await this.version(tx, ctx, id) };
          },
        );
      }),
    );
  }

  operation(ctx: RequestContext, id: string): Promise<Record<string, unknown>> {
    return this.ops.describe(ctx, id);
  }
}
