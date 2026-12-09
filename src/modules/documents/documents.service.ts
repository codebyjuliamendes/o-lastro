import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  buildPatch,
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
import { DB, RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { ClientUploadPort } from './documents.port';
import { isSafeFileName, matchesDeclaredMime } from './file-signature';
import { MALWARE_SCANNER, MalwareScanner, OBJECT_STORAGE, ObjectStorage } from './storage.port';

// MOD-07 documents (T1-018..022; EP-DOC-001..008, 012, 013). RI-5: bytes/sha256 de versão são imutáveis (trigger 0018); nova versão nunca sobrescreve.
// RI-1: validar/rejeitar documento é ato humano (trigger 0021 + PolicyService). Download só por URL assinada curta, só de versão com varredura "clean", auditado.
// Fora deste corte: páginas/OCR (DOC-009/010), reprocesso (DOC-011, /v1/operations), busca (DOC-014), portal, legal_hold/purge (PEND-V-67/71).
const MAX_BYTES = 50 * 1024 * 1024;
const UPLOAD_TTL_S = 15 * 60;
const DOWNLOAD_TTL_S = 5 * 60;
const MIME_ALLOWLIST = ['application/pdf', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'];

export interface DocumentDto {
  id: string;
  caseId: string;
  title: string;
  docType: string | null;
  origin: string;
  currentVersionId: string | null;
  visibleToClient: boolean;
  legalHold: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface VersionDto {
  id: string;
  documentId: string;
  caseId: string;
  versionNo: number;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  originalFilename: string | null;
  pageCount: number | null;
  scanStatus: string;
  validationStatus: string;
  rejectionReason: string | null;
  createdAt: string;
}
const DOC_COLS = `id, case_id as "caseId", title, doc_type as "docType", origin::text as origin, current_version_id as "currentVersionId",
  visible_to_client as "visibleToClient", legal_hold as "legalHold", created_by as "createdBy", ${isoCol('created_at', '"createdAt"')},
  ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const VER_COLS = `id, document_id as "documentId", case_id as "caseId", version_no as "versionNo", encode(sha256, 'hex') as sha256, size_bytes::float8 as "sizeBytes",
  mime_type as "mimeType", original_filename as "originalFilename", page_count as "pageCount", scan_status::text as "scanStatus",
  validation_status::text as "validationStatus", rejection_reason as "rejectionReason", ${isoCol('created_at', '"createdAt"')}`;
const DOC_ONE = `select ${DOC_COLS} from app.documents where tenant_id = $1 and id = $2`;
const DOC_LIST = `select ${DOC_COLS}, ${tsKey('created_at')} as sort_key from app.documents where tenant_id = $1 and case_id = $2 and deleted_at is null
  and ($3::timestamptz is null or (created_at, id) > ($3::timestamptz, $4::uuid)) order by created_at, id limit $5`;
const VER_ONE = `select ${VER_COLS} from app.document_versions where tenant_id = $1 and id = $2`;
const VER_LIST = `select ${VER_COLS} from app.document_versions where tenant_id = $1 and document_id = $2 order by version_no desc`;

const Hex = z.string().regex(/^[0-9a-f]{64}$/);
const UploadBody = z.object({
  fileName: z.string().trim().min(1).max(255).refine(isSafeFileName, 'nome de arquivo inválido'),
  mimeType: z.string().refine((v) => MIME_ALLOWLIST.includes(v), 'tipo de arquivo não permitido'),
  sizeBytes: z.number().int().min(1).max(MAX_BYTES),
  sha256: Hex,
  requestItemId: z.uuid().optional(),
});
const PatchBody = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  docType: z.string().trim().max(100).nullable().optional(),
  visibleToClient: z.boolean().optional(),
});
const RejectBody = z.object({ reason: z.string().trim().min(3).max(1000) });
const rm = <T extends { sort_key?: string }>(r: T) => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};

@Injectable()
export class DocumentsService implements ClientUploadPort {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
  ) {}

  private async doc(tx: Tx, ctx: RequestContext, id: string): Promise<DocumentDto> {
    return (await tx.query<DocumentDto>(DOC_ONE, [ctx.tenantId, id])).rows[0] ?? notFound();
  }
  private async ver(tx: Tx, ctx: RequestContext, id: string): Promise<VersionDto> {
    return (await tx.query<VersionDto>(VER_ONE, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-DOC-001 */
  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<DocumentDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<DocumentDto & { sort_key: string }>(DOC_LIST, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) as DocumentDto[] };
    });
  }

  /** EP-DOC-004 */
  detail(ctx: RequestContext, id: string): Promise<DocumentDto & { versions: VersionDto[] }> {
    return this.db.inContext(ctx, async (tx) => {
      const d = await this.doc(tx, ctx, id);
      return { ...d, versions: (await tx.query<VersionDto>(VER_LIST, [ctx.tenantId, id])).rows };
    });
  }

  /** EP-DOC-005 */
  update(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<DocumentDto> {
    const p = parseBody(PatchBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.doc(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      // Expor documento ao cliente é decisão humana de quem pode validar documentos (RI-1; CONSIDERAR do security-reviewer, PEND-V-75).
      if (p.visibleToClient !== undefined && p.visibleToClient !== cur.visibleToClient) {
        const ok = (await tx.query<{ ok: boolean }>(`select app.has_permission('document.validate') as ok`)).rows[0]?.ok === true;
        if (!ok) throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      }
      const q = buildPatch('app.documents', { title: 'title', docType: 'doc_type', visibleToClient: 'visible_to_client' }, p, {
        idParam: id,
        extra: `and row_version = ${Number(ifMatch)}`,
      });
      const n = await tx.query(q.sql, q.values);
      if (n.rowCount !== 1) preconditionFailed();
      return this.doc(tx, ctx, id);
    });
  }

  /** EP-DOC-007 */
  version(ctx: RequestContext, id: string): Promise<VersionDto> {
    return this.db.inContext(ctx, (tx) => this.ver(tx, ctx, id));
  }

  private initUpload(ctx: RequestContext, caseId: string, documentId: string | null, key: unknown, raw: unknown, scope: string, itemId: string | null = null) {
    const b = parseBody(UploadBody, raw);
    const client = ctx.kind === 'client';
    return this.db.inContext(ctx, async (tx) => {
      // S2: a resposta gravada na idempotência NÃO contém a URL assinada (é capacidade de acesso); ela é (re)assinada abaixo, com o replay revalidado (S3).
      const out = await runIdempotent(tx, ctx, { key, required: true, scope, request: b, caseId, replayTtlS: UPLOAD_TTL_S }, async () => {
        await requireCase(tx, ctx, caseId);
        if (b.requestItemId && b.requestItemId !== itemId)
          throw fieldError('/requestItemId', 'not_supported', 'Use o fluxo de solicitação documental para vincular o arquivo');
        if (documentId) {
          const d = await this.doc(tx, ctx, documentId);
          if (d.caseId !== caseId) return notFound();
        }
        const uploadId = randomUUID();
        const path = `${ctx.tenantId}/${caseId}/${uploadId}`; // nunca derivado do nome do arquivo
        const exp = new Date(Date.now() + UPLOAD_TTL_S * 1000);
        await tx.query(
          `insert into app.document_uploads (id, tenant_id, case_id, document_id, file_name, mime_type, size_bytes, sha256, storage_path, expires_at, created_by, created_by_contact_id, request_item_id)
             values ($1,$2,$3,$4,$5,$6,$7,decode($8,'hex'),$9,$10,$11,$12,$13)`,
          [
            uploadId,
            ctx.tenantId,
            caseId,
            documentId,
            b.fileName,
            b.mimeType,
            b.sizeBytes,
            b.sha256,
            path,
            exp.toISOString(),
            client ? null : ctx.membershipId,
            client ? ctx.contactId : null,
            itemId,
          ],
        );
        return { status: 201, body: { uploadId, expiresAt: exp.toISOString() } };
      });
      const u =
        (
          await tx.query<{ path: string; mime: string; size: string; sha: string; done: boolean; ttl: number }>(
            `select storage_path as path, mime_type as mime, size_bytes::text as size, encode(sha256,'hex') as sha, (completed_at is not null) as done,
                  extract(epoch from (expires_at - now()))::float8 as ttl from app.document_uploads where tenant_id = $1 and id = $2`,
            [ctx.tenantId, out.body.uploadId],
          )
        ).rows[0] ?? notFound();
      if (u.done || u.ttl <= 1) invalidState('Upload expirado ou já concluído: inicie outro');
      const signed = await this.storage.signUpload(u.path, { mimeType: u.mime, sizeBytes: Number(u.size), sha256Hex: u.sha, ttlSeconds: Math.floor(u.ttl) });
      return { status: out.status, replayed: out.replayed, body: { uploadId: out.body.uploadId, signedUploadUrl: signed.url, expiresAt: out.body.expiresAt } };
    });
  }
  /**
   * EP-POR-005 (fase 1 do upload do cliente): o item precisa pertencer a uma solicitação ENVIADA ao próprio contato (RLS) e aceitar envio (pendente/rejeitado/recebido);
   * o contato precisa de can_upload no caso (RLS client_can_case). Sempre documento NOVO (cliente nunca versiona documento da equipe).
   */
  async initPortal(ctx: RequestContext, requestId: string, itemId: string, key: unknown, raw: unknown) {
    const it = await this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ case_id: string; status: string }>(
        'select case_id, status::text as status from app.document_request_items where tenant_id = $1 and request_id = $2 and id = $3',
        [ctx.tenantId, requestId, itemId],
      );
      return r.rows[0] ?? notFound();
    });
    if (!['pending', 'rejected', 'received'].includes(it.status)) invalidState('Item não aceita novo envio');
    return this.initUpload(ctx, it.case_id, null, key, raw, `POST /v1/portal/requests/${requestId}/items/${itemId}/uploads`, itemId);
  }

  /** EP-DOC-002 */
  initNew(ctx: RequestContext, caseId: string, key: unknown, raw: unknown) {
    return this.initUpload(ctx, caseId, null, key, raw, `POST /v1/cases/${caseId}/documents/uploads`);
  }
  /** EP-DOC-006: nova versão de documento existente (o caso vem do documento; 404 se fora do escopo). */
  initVersion(ctx: RequestContext, documentId: string, key: unknown, raw: unknown) {
    return this.db
      .inContext(ctx, async (tx) => (await this.doc(tx, ctx, documentId)).caseId)
      .then((caseId) => this.initUpload(ctx, caseId, documentId, key, raw, `POST /v1/documents/${documentId}/versions/uploads`));
  }

  /**
   * EP-DOC-003: confirma o upload. S2 (PEND-V-75): (1) o objeto é PROMOVIDO a uma chave final imutável e a URL de upload deixa de valer (sem troca de bytes
   * depois da checagem); (2) tamanho e SHA-256 do objeto FINAL devem bater com o declarado; (3) magic bytes devem confirmar o MIME declarado; (4) a varredura
   * roda sobre a chave final. Tudo isso é efeito externo e fica FORA da transação de negócio; reprovado = objeto final descartado e nada é criado.
   * Varredura infected nunca vira versão corrente. Replay: reexecução com a mesma chave devolve a resposta gravada (com requireCase refeito e TTL, S3).
   */
  async complete(ctx: RequestContext, uploadId: string, key: unknown): Promise<IdemOutcome<VersionDto>> {
    const client = ctx.kind === 'client';
    const up = await this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ case_id: string; path: string; mime: string; expired: boolean; done: boolean }>(
        `select case_id, storage_path as path, mime_type as mime, (expires_at < now()) as expired, (completed_at is not null) as done
           from app.document_uploads where tenant_id = $1 and id = $2`,
        [ctx.tenantId, uploadId],
      );
      const x = r.rows[0];
      if (x) await requireCase(tx, ctx, x.case_id); // escopo do caso antes de qualquer efeito externo (404 se perdeu acesso)
      return x ?? null;
    });
    let finalPath: string | null = null;
    let verdict: 'clean' | 'infected' | 'error' | null = null;
    let info: { sizeBytes: number; sha256Hex: string } | null = null;
    let signatureOk = false;
    if (up && !up.done && !up.expired) {
      finalPath = `${ctx.tenantId}/${up.case_id}/v/${uploadId}`; // chave final imutável, derivada do upload (idempotente)
      if (await this.storage.promote(up.path, finalPath)) {
        info = await this.storage.stat(finalPath);
        const head = await this.storage.readHead(finalPath, 16);
        signatureOk = !!head && matchesDeclaredMime(head, up.mime);
        verdict = signatureOk ? await this.scanner.scan(finalPath) : null;
      }
    }
    try {
      return await this.db.inContext(ctx, (tx) =>
        runIdempotent(
          tx,
          ctx,
          {
            key,
            required: true,
            scope: `POST ${client ? '/v1/portal/uploads' : '/v1/documents/uploads'}/${uploadId}/complete`,
            request: {},
            caseId: up?.case_id,
            replayTtlS: UPLOAD_TTL_S,
          },
          async () => {
            const u = await tx.query<{
              case_id: string;
              document_id: string | null;
              file_name: string;
              mime_type: string;
              size_bytes: string;
              sha: string;
              expired: boolean;
              done: boolean;
              item_id: string | null;
            }>(
              `select case_id, document_id, file_name, mime_type, size_bytes::text, encode(sha256, 'hex') as sha, (expires_at < now()) as expired,
                      (completed_at is not null) as done, request_item_id as item_id from app.document_uploads where tenant_id = $1 and id = $2 for update`,
              [ctx.tenantId, uploadId],
            );
            const x = u.rows[0] ?? notFound();
            if (x.done) invalidState('Upload já concluído');
            if (x.expired) invalidState('Upload expirado: inicie outro');
            if (!info || !finalPath) throw fieldError('/', 'object_missing', 'Arquivo não encontrado no armazenamento');
            if (String(info.sizeBytes) !== x.size_bytes || info.sha256Hex !== x.sha)
              throw fieldError('/', 'integrity_mismatch', 'Tamanho ou SHA-256 do arquivo diferem do declarado');
            if (!signatureOk) throw fieldError('/', 'content_type_mismatch', 'O conteúdo do arquivo não corresponde ao tipo declarado');
            if (verdict === null) throw fieldError('/', 'object_missing', 'Arquivo não encontrado no armazenamento');
            let documentId = x.document_id;
            let versionNo = 1;
            if (!documentId) {
              documentId = (
                await tx.query<{ id: string }>(
                  `insert into app.documents (tenant_id, case_id, title, origin, created_by_actor, created_by, received_from_contact_id, request_item_id)
                   values ($1,$2,$3,$4::app.document_origin,$5::app.actor_type,$6,$7,$8) returning id`,
                  [
                    ctx.tenantId,
                    x.case_id,
                    x.file_name,
                    client ? 'client_portal' : 'staff_upload',
                    client ? 'client' : 'user',
                    client ? null : ctx.membershipId,
                    client ? ctx.contactId : null,
                    x.item_id,
                  ],
                )
              ).rows[0]!.id;
            } else {
              const l = await tx.query('select 1 from app.documents where tenant_id = $1 and id = $2 and deleted_at is null for update', [
                ctx.tenantId,
                documentId,
              ]);
              if (!l.rowCount) return notFound();
              versionNo = (
                await tx.query<{ n: number }>(
                  'select coalesce(max(version_no), 0)::int + 1 as n from app.document_versions where tenant_id = $1 and document_id = $2',
                  [ctx.tenantId, documentId],
                )
              ).rows[0]!.n;
            }
            const versionId = randomUUID();
            await tx.query(
              `insert into app.document_versions (id, tenant_id, document_id, case_id, version_no, storage_path, sha256, size_bytes, mime_type, original_filename, scan_status, uploaded_by_actor, uploaded_by, uploaded_by_contact_id)
               values ($1,$2,$3,$4,$5,$6,decode($7,'hex'),$8,$9,$10,$11::app.scan_status,$12::app.actor_type,$13,$14)`,
              [
                versionId,
                ctx.tenantId,
                documentId,
                x.case_id,
                versionNo,
                finalPath,
                x.sha,
                x.size_bytes,
                x.mime_type,
                x.file_name,
                verdict,
                client ? 'client' : 'user',
                client ? null : ctx.membershipId,
                client ? ctx.contactId : null,
              ],
            );
            if (verdict === 'clean')
              await tx.query('update app.documents set current_version_id = $3 where tenant_id = $1 and id = $2', [ctx.tenantId, documentId, versionId]);
            await tx.query('update app.document_uploads set completed_at = now() where tenant_id = $1 and id = $2', [ctx.tenantId, uploadId]);
            if (client && x.item_id)
              // O item vira "recebido" (decisão de aprovar/rejeitar continua sendo da equipe: gatilho request_items_decision_guard).
              await tx.query(`update app.document_request_items set status = 'received', last_document_id = $3 where tenant_id = $1 and id = $2`, [
                ctx.tenantId,
                x.item_id,
                documentId,
              ]);
            await this.jobs.publish(tx, 'document_version', versionId, 'document_version.uploaded', {
              documentId,
              versionId,
              caseId: x.case_id,
              source: client ? 'client_portal' : 'staff_upload',
              ...(x.item_id ? { requestItemId: x.item_id } : {}),
            });
            await this.jobs.publish(tx, 'document_version', versionId, 'document_version.scanned', { versionId, scanStatus: verdict });
            return { status: 201, body: await this.ver(tx, ctx, versionId) };
          },
        ),
      );
    } catch (e) {
      // reprovado nas checagens: o objeto final não vira versão; remove (o upload expira sem URL válida)
      if (finalPath && e instanceof ProblemError && e.getStatus() === 422) await this.storage.discard(finalPath);
      throw e;
    }
  }

  /** EP-DOC-008: URL assinada curta; só versão "clean"; auditado. A URL não é gravada na tabela de idempotência (capacidade de acesso). */
  download(ctx: RequestContext, versionId: string, key: unknown): Promise<{ url: string; expiresAt: string }> {
    if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(key))
      throw new ProblemError(400, key === undefined ? 'idempotency_key_required' : 'invalid_request', 'Cabeçalho Idempotency-Key obrigatório e válido');
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ path: string; scan: string; caseId: string; fileName: string | null }>(
        'select storage_path as path, scan_status::text as scan, case_id as "caseId", original_filename as "fileName" from app.document_versions where tenant_id = $1 and id = $2',
        [ctx.tenantId, versionId],
      );
      const v = r.rows[0] ?? notFound();
      if (v.scan !== 'clean') invalidState('Download liberado somente após varredura limpa');
      const s = await this.storage.signDownload(v.path, DOWNLOAD_TTL_S, { fileName: v.fileName ?? 'documento' }); // attachment + nosniff (S2)
      await tx.query(`select audit.log('document.download', 'document_version', $1, $2, '{}'::jsonb)`, [versionId, v.caseId]);
      return { url: s.url, expiresAt: s.expiresAt.toISOString() };
    });
  }

  private decide(
    ctx: RequestContext,
    versionId: string,
    key: unknown,
    scope: string,
    status: 'approved' | 'rejected',
    reason: string | null,
    event: (v: VersionDto) => [string, Record<string, unknown>],
  ) {
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope, request: { reason } }, async () => {
        const cur = await tx.query<{ scan: string; val: string }>(
          'select scan_status::text as scan, validation_status::text as val from app.document_versions where tenant_id = $1 and id = $2 for update',
          [ctx.tenantId, versionId],
        );
        const v = cur.rows[0] ?? notFound();
        if (v.scan !== 'clean') invalidState('Somente versão com varredura limpa é validada ou rejeitada');
        if (v.val !== 'pending' && v.val !== 'under_review') invalidState('Versão já decidida');
        await tx.query(
          'update app.document_versions set validation_status = $3::app.validation_status, rejection_reason = $4 where tenant_id = $1 and id = $2',
          [ctx.tenantId, versionId, status, reason],
        );
        const out = await this.ver(tx, ctx, versionId);
        const [type, payload] = event(out);
        await this.jobs.publish(tx, 'document_version', versionId, type, payload);
        return { status: 200, body: out };
      }),
    );
  }
  /** EP-DOC-012 (ato humano, RI-1) */
  validate(ctx: RequestContext, versionId: string, key: unknown) {
    return this.decide(ctx, versionId, key, `POST /v1/document-versions/${versionId}/validate`, 'approved', null, (v) => [
      'document_version.validated',
      { versionId: v.id, caseId: v.caseId },
    ]);
  }
  /** EP-DOC-013 */
  reject(ctx: RequestContext, versionId: string, key: unknown, raw: unknown) {
    const b = parseBody(RejectBody, raw);
    return this.decide(ctx, versionId, key, `POST /v1/document-versions/${versionId}/reject`, 'rejected', b.reason, (v) => [
      'document_version.rejected',
      { versionId: v.id, caseId: v.caseId, reasonCode: 'reviewer_rejected' },
    ]);
  }
}
