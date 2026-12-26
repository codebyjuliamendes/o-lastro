import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import { IdemOutcome, KeysetCursor, fieldError, isoCol, notFound, parseBody, readPage, requireCase, runIdempotent, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { OBJECT_STORAGE, ObjectStorage } from '../documents/storage.port';
import { TEMPLATE_CATALOG, TemplateCatalog } from '../templates/templates.port';
import { DraftContentSchema } from './draft-content';
import { DOCX_RENDERER, renderDocx } from './docx-writer';

// T4-011 (US-15-04; REQ-GOV-003/004; ADR-009/012/015; RI-1, RI-3, RI-5): exportação SÓ da ÚLTIMA versão aprovada, idêntica a ela.
// Fluxo: (1) lê a vigência canônica (app.draft_current_approved) e confere hash da versão = hash da aprovação = hash recalculado do conteúdo selado;
// (2) gera o .docx de forma DETERMINÍSTICA a partir dos blocos (+ modelo do escritório, se houver); (3) grava no Storage privado em chave fixa
// por aprovação (repetição = mesmos bytes; objeto divergente = 409); (4) registra a exportação (o banco repete as travas de RI-3 e a trilha captura).
// Download: URL assinada curta emitida pela API depois de conferir o SHA-256 do objeto contra o registrado (DEF-03); emissão auditada.
// Síncrono (201) como modelado no contrato (x-gap "201 x 202"): a renderização é por código, sem provedor, limitada pelo tamanho da minuta (500 blocos).

export interface ExportDto {
  id: string;
  caseId: string;
  draftVersionId: string;
  approvalId: string;
  format: string;
  artifactHash: string;
  exportedBy: string;
  exportedAt: string;
}
const COLS = `e.id, e.case_id as "caseId", e.draft_version_id as "draftVersionId", e.approval_id as "approvalId", e.format,
  encode(e.artifact_sha256, 'hex') as "artifactHash", e.exported_by as "exportedBy", ${isoCol('e.exported_at', '"exportedAt"')}`;
const SQL_ONE = `select ${COLS} from app.exports e where e.tenant_id = $1 and e.id = $2`;
const SQL_LIST = `select ${COLS}, ${tsKey('e.exported_at')} as sort_key from app.exports e where e.tenant_id = $1 and e.draft_id = $2
            and ($3::timestamptz is null or (e.exported_at, e.id) > ($3::timestamptz, $4::uuid)) order by e.exported_at, e.id limit $5`;
const Body = z.object({ format: z.enum(['docx', 'pdf']) });
const DOWNLOAD_TTL_S = 300;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

@Injectable()
export class ExportsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(TEMPLATE_CATALOG) private readonly templates: TemplateCatalog,
  ) {}

  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<ExportDto> {
    return (await tx.query<ExportDto>(SQL_ONE, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-APR-005 */
  create(ctx: RequestContext, draftId: string, key: unknown, raw: unknown): Promise<IdemOutcome<ExportDto>> {
    const b = parseBody(Body, raw);
    if (b.format === 'pdf') throw fieldError('/format', 'not_supported', 'Exportação em PDF ainda não disponível (PEND-B01): use docx');
    return this.db.inContext(ctx, async (tx) => {
      const d = (await tx.query<{ caseId: string }>('select case_id as "caseId" from app.drafts where tenant_id = $1 and id = $2', [ctx.tenantId, draftId]))
        .rows[0];
      if (!d) return notFound(); // IDOR: outro tenant/fora do escopo = inexistente
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/drafts/${draftId}/exports`,
          request: b,
          caseId: d.caseId,
          snapshot: { store: (e: ExportDto) => ({ id: e.id }), restore: (s: unknown) => this.one(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          await requireCase(tx, ctx, d.caseId);
          const cur = (
            await tx.query<{ versionId: string; versionNo: number; approvalId: string; vhash: string; ahash: string; rehash: string; content: unknown }>(
              `select c.version_id as "versionId", c.version_no as "versionNo", c.approval_id as "approvalId", encode(c.content_sha256, 'hex') as vhash,
                      encode(a.content_sha256, 'hex') as ahash, encode(extensions.digest(convert_to(v.content::text, 'UTF8'), 'sha256'), 'hex') as rehash, v.content
                 from app.draft_current_approved c
                 join app.approvals a on a.tenant_id = c.tenant_id and a.id = c.approval_id
                 join app.draft_versions v on v.tenant_id = c.tenant_id and v.id = c.version_id
                where c.tenant_id = $1 and c.draft_id = $2`,
              [ctx.tenantId, draftId],
            )
          ).rows[0];
          if (!cur)
            throw new ProblemError(
              409,
              'invalid_state',
              'Minuta sem versão aprovada vigente: exporta-se só a ÚLTIMA versão aprovada, sem edição posterior (RI-3)',
            );
          if (cur.vhash !== cur.ahash || cur.rehash !== cur.vhash)
            throw new ProblemError(409, 'conflict', 'Hash do snapshot selado diverge do hash aprovado: exportação recusada (RI-3)');
          const prev = (
            await tx.query<{ id: string }>('select id from app.exports where tenant_id = $1 and approval_id = $2 and format = $3', [
              ctx.tenantId,
              cur.approvalId,
              b.format,
            ])
          ).rows[0];
          if (prev) return { status: 200, body: await this.one(tx, ctx, prev.id) }; // mesma aprovação = mesmo artefato (nada duplicado)

          const content = DraftContentSchema.parse(cur.content);
          const pkg = await this.templates.packageOfDraft(tx, ctx.tenantId, draftId);
          const bytes = renderDocx(content, { versionNo: cur.versionNo, contentSha256: cur.vhash, approvalId: cur.approvalId }, pkg?.parts);
          const hash = sha256(bytes);
          const path = `${ctx.tenantId}/${d.caseId}/exports/${cur.approvalId}.${b.format}`;
          // Efeito no Storage antes do COMMIT: chave fixa por aprovação e bytes determinísticos tornam a repetição inócua (rollback deixa o mesmo objeto)
          const st = await this.storage.stat(path);
          if (st && st.sha256Hex !== hash) throw new ProblemError(409, 'conflict', 'Artefato já gravado diverge da versão aprovada: exportação recusada');
          if (!st) await this.storage.write(path, bytes);
          const id = (
            await tx.query<{ id: string }>(
              `insert into app.exports (tenant_id, case_id, draft_id, draft_version_id, approval_id, format, content_sha256, artifact_sha256, size_bytes, storage_path,
                                        template_version_id, renderer, exported_by, request_id)
               values ($1,$2,$3,$4,$5,$6,decode($7,'hex'),decode($8,'hex'),$9,$10,$11,$12,$13,$14) returning id`,
              [
                ctx.tenantId,
                d.caseId,
                draftId,
                cur.versionId,
                cur.approvalId,
                b.format,
                cur.vhash,
                hash,
                bytes.length,
                path,
                pkg?.versionId ?? null,
                DOCX_RENDERER,
                ctx.membershipId,
                ctx.requestId,
              ],
            )
          ).rows[0]!.id;
          return { status: 201, body: await this.one(tx, ctx, id) };
        },
      );
    });
  }

  /** EP-APR-006 */
  list(ctx: RequestContext, draftId: string, q: { limit?: string; cursor?: string }): Promise<Page<ExportDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const ok = await tx.query('select 1 from app.drafts where tenant_id = $1 and id = $2', [ctx.tenantId, draftId]);
      if (!ok.rowCount) notFound();
      const r = await tx.query<ExportDto & { sort_key: string }>(SQL_LIST, [ctx.tenantId, draftId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...e }) => (void _s, e)) };
    });
  }

  /** EP-APR-007: URL assinada curta; confere o SHA-256 do objeto antes de emitir; auditada. A URL (capacidade de acesso) não vai à tabela de idempotência. */
  downloadUrl(ctx: RequestContext, exportId: string, key: unknown): Promise<{ url: string; expiresAt: string }> {
    if (typeof key !== 'string' || !KEY_RE.test(key))
      throw new ProblemError(400, key === undefined ? 'idempotency_key_required' : 'invalid_request', 'Cabeçalho Idempotency-Key obrigatório e válido');
    return this.db.inContext(ctx, async (tx) => {
      const e = (
        await tx.query<{ caseId: string; path: string; hash: string; format: string; versionNo: number; current: boolean }>(
          `select e.case_id as "caseId", e.storage_path as path, encode(e.artifact_sha256, 'hex') as hash, e.format, v.version_no as "versionNo"
                  , exists (select 1 from app.draft_current_approved c where c.tenant_id = e.tenant_id and c.draft_id = e.draft_id and c.approval_id = e.approval_id) as current
             from app.exports e join app.draft_versions v on v.tenant_id = e.tenant_id and v.id = e.draft_version_id where e.tenant_id = $1 and e.id = $2`,
          [ctx.tenantId, exportId],
        )
      ).rows[0];
      if (!e) return notFound();
      // RI-3 (security-reviewer, alto): artefato de aprovação que deixou de ser a vigente (edição ou nova aprovação posterior) não é mais entregue
      if (!e.current) throw new ProblemError(409, 'invalid_state', 'Exportação de versão que não é mais a última aprovada: exporte de novo (RI-3)');
      const st = await this.storage.stat(e.path);
      if (!st || st.sha256Hex !== e.hash)
        throw new ProblemError(409, 'conflict', 'Arquivo exportado ausente ou divergente do hash registrado: download recusado (RI-3)');
      const s = await this.storage.signDownload(e.path, DOWNLOAD_TTL_S, { fileName: `minuta-v${e.versionNo}.${e.format}` });
      await tx.query(`select audit.log('export.download', 'export', $1, $2, jsonb_build_object('artifactSha256', $3::text))`, [exportId, e.caseId, e.hash]);
      return { url: s.url, expiresAt: s.expiresAt.toISOString() };
    });
  }
}
