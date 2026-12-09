import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  fieldError,
  fkToValidation,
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
import { DOCUMENT_VAULT, DocumentInvalidError, DocumentKind, DocumentVault } from '../clients/document-vault.port';

// MOD-06 parties (T1-004; EP-PAR-001..004). partyId do caminho = app.parties.id (decisão: o contrato é ambíguo); a ligação ao caso é app.case_parties.
// Documento (CPF/CNPJ) nunca em claro: cofre AES-GCM + HMAC; a API só devolve os 4 últimos caracteres.
export interface PartyDto {
  id: string;
  kind: string;
  name: string;
  documentKind: string | null;
  documentLast4: string | null;
  linkedClientId: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  role: string;
  qualificationNote: string | null;
}
const SEL = `select p.id, p.kind::text as kind, p.name, p.document_kind::text as "documentKind", p.document_last4 as "documentLast4",
  p.linked_client_id as "linkedClientId", ${isoCol('p.created_at', '"createdAt"')}, ${isoCol('p.updated_at', '"updatedAt"')},
  p.row_version as "rowVersion", cp.role::text as role, cp.qualification_note as "qualificationNote", ${tsKey('cp.created_at')} as sort_key
  from app.case_parties cp join app.parties p on p.tenant_id = cp.tenant_id and p.id = cp.party_id
  where cp.tenant_id = $1 and cp.case_id = $2 and cp.removed_at is null`;
const ONE_SQL = `${SEL} and p.id = $3`;
const LIST_SQL = `${SEL} and ($3::timestamptz is null or (cp.created_at, p.id) > ($3::timestamptz, $4::uuid)) order by cp.created_at, p.id limit $5`;
const Role = z.enum(['client', 'plaintiff', 'defendant', 'third_party', 'witness', 'expert', 'representative', 'opposing_counsel', 'other']);
const Kind = z.enum(['individual', 'company']);
const Doc = z.enum(['cpf', 'cnpj', 'other']);
const CreateBody = z.object({
  kind: Kind,
  name: z.string().trim().min(1).max(200),
  documentKind: Doc.nullish(),
  document: z.string().max(40).optional(),
  linkedClientId: z.uuid().nullish(),
  role: Role.optional(),
  qualificationNote: z.string().max(2000).nullish(),
});
const PatchBody = z.object({
  kind: Kind.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  documentKind: Doc.nullable().optional(),
  document: z.string().max(40).nullable().optional(),
  linkedClientId: z.uuid().nullable().optional(),
  role: Role.optional(),
  qualificationNote: z.string().max(2000).nullable().optional(),
});
const strip = (r: PartyDto & { sort_key?: string }): PartyDto => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};

@Injectable()
export class PartiesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DOCUMENT_VAULT) private readonly vault: DocumentVault,
  ) {}

  private seal(tenantId: string, kind: DocumentKind, doc: string) {
    try {
      return this.vault.seal(tenantId, kind, doc, 'parties.document_ciphertext');
    } catch (e) {
      if (e instanceof DocumentInvalidError) throw fieldError('/document', 'invalid_document', e.message);
      throw e;
    }
  }
  private async one(tx: Tx, ctx: RequestContext, caseId: string, partyId: string): Promise<PartyDto> {
    const r = await tx.query<PartyDto & { sort_key: string }>(ONE_SQL, [ctx.tenantId, caseId, partyId]);
    return r.rows[0] ? strip(r.rows[0]) : notFound();
  }

  /** EP-PAR-001 */
  list(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<PartyDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<PartyDto & { sort_key: string }>(LIST_SQL, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(strip) };
    });
  }

  /** EP-PAR-002 */
  create(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<PartyDto>> {
    const b = parseBody(CreateBody, raw);
    if ((b.document === undefined) !== (b.documentKind === undefined || b.documentKind === null))
      throw fieldError('/document', 'document_pair', 'document e documentKind andam juntos');
    // B1: hash de idempotência sem o documento em claro (usa o HMAC por tenant).
    const s = b.document !== undefined ? this.seal(ctx.tenantId, b.documentKind as DocumentKind, b.document) : null;
    const idemRequest = { ...b, document: s ? s.hmac.toString('hex') : undefined };
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: false, scope: `POST /v1/cases/${caseId}/parties`, request: idemRequest }, async () => {
        await requireCase(tx, ctx, caseId);
        let id: string;
        try {
          const p = await tx.query<{ id: string }>(
            `insert into app.parties (tenant_id, kind, name, document_kind, document_ciphertext, document_hmac, document_last4, linked_client_id)
             values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
            [ctx.tenantId, b.kind, b.name, s ? b.documentKind : null, s?.ciphertext ?? null, s?.hmac ?? null, s?.last4 ?? null, b.linkedClientId ?? null],
          );
          id = p.rows[0]!.id;
          await tx.query('insert into app.case_parties (tenant_id, case_id, party_id, role, qualification_note) values ($1,$2,$3,$4,$5)', [
            ctx.tenantId,
            caseId,
            id,
            b.role ?? 'other',
            b.qualificationNote ?? null,
          ]);
        } catch (e) {
          throw fkToValidation(e, { linked_client_id: '/linkedClientId' });
        }
        return { status: 201, body: await this.one(tx, ctx, caseId, id) };
      }),
    );
  }

  /** EP-PAR-003: merge-patch; o ETag é o da parte, então toda alteração (inclusive só do papel no caso) toca parties para avançar rowVersion. */
  update(ctx: RequestContext, caseId: string, partyId: string, ifMatch: number, raw: unknown): Promise<PartyDto> {
    const p = parseBody(PatchBody, raw);
    if (Object.keys(p).length === 0) throw fieldError('/', 'empty_patch', 'Informe ao menos um campo');
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const cur = await this.one(tx, ctx, caseId, partyId);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      let dk: string | null = cur.documentKind;
      let sealed: ReturnType<PartiesService['seal']> | null | undefined;
      if ('document' in p || 'documentKind' in p) {
        const kind = (p.documentKind === undefined ? cur.documentKind : p.documentKind) as DocumentKind | null;
        if (p.document === null || (p.document === undefined && kind === null)) {
          sealed = null;
          dk = null;
        } else if (p.document !== undefined) {
          if (!kind) throw fieldError('/documentKind', 'document_pair', 'documentKind obrigatório com document');
          sealed = this.seal(ctx.tenantId, kind, p.document);
          dk = kind;
        } else throw fieldError('/document', 'document_required', 'troca de documentKind exige document');
      }
      try {
        const n = await tx.query(
          `update app.parties set kind = coalesce($2::app.party_kind, kind), name = coalesce($3, name),
              linked_client_id = case when $4::boolean then $5::uuid else linked_client_id end,
              document_kind = case when $6::boolean then $7::app.document_id_kind else document_kind end,
              document_ciphertext = case when $6::boolean then $8::bytea else document_ciphertext end,
              document_hmac = case when $6::boolean then $9::bytea else document_hmac end,
              document_last4 = case when $6::boolean then $10 else document_last4 end
            where tenant_id = $1 and id = $11 and row_version = $12`,
          [
            ctx.tenantId,
            p.kind ?? null,
            p.name ?? null,
            'linkedClientId' in p,
            p.linkedClientId ?? null,
            sealed !== undefined,
            dk,
            sealed?.ciphertext ?? null,
            sealed?.hmac ?? null,
            sealed?.last4 ?? null,
            partyId,
            ifMatch,
          ],
        );
        if (n.rowCount !== 1) preconditionFailed();
        if (p.role !== undefined || 'qualificationNote' in p)
          await tx.query(
            `update app.case_parties set role = coalesce($4::app.case_party_role, role),
                qualification_note = case when $5::boolean then $6 else qualification_note end
              where tenant_id = $1 and case_id = $2 and party_id = $3 and removed_at is null`,
            [ctx.tenantId, caseId, partyId, p.role ?? null, 'qualificationNote' in p, p.qualificationNote ?? null],
          );
      } catch (e) {
        throw fkToValidation(e, { linked_client_id: '/linkedClientId' });
      }
      return this.one(tx, ctx, caseId, partyId);
    });
  }

  /** EP-PAR-004: remoção lógica do vínculo com o caso (a parte pode seguir em outros casos). */
  remove(ctx: RequestContext, caseId: string, partyId: string, ifMatch: number): Promise<void> {
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const cur = await this.one(tx, ctx, caseId, partyId);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      await tx.query('update app.case_parties set removed_at = now() where tenant_id = $1 and case_id = $2 and party_id = $3 and removed_at is null', [
        ctx.tenantId,
        caseId,
        partyId,
      ]);
    });
  }
}
