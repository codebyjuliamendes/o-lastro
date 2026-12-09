import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  KeysetCursor,
  buildPatch,
  invalidState,
  isoCol,
  notFound,
  parseBody,
  preconditionFailed,
  readPage,
  runIdempotent,
  toPage,
  IdemOutcome,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { CASES_PORT, CasesPort, CaseListItem } from '../cases/cases.port';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { DOCUMENT_VAULT, DocumentInvalidError, DocumentKind, DocumentVault } from './document-vault.port';

// MOD-05 clients (T1-001, EP-CLI-001..006, EP-CLI-012). Documento nunca em claro (cofre); duplicidade por HMAC por tenant => 409.
export interface ClientDto {
  id: string;
  kind: string;
  name: string;
  legalName: string | null;
  documentKind: string | null;
  documentLast4: string | null;
  birthDate: string | null;
  address: Record<string, unknown> | null;
  notes: string | null;
  responsibleId: string | null;
  archivedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
const COLS = [
  'id',
  'kind::text as kind',
  'name',
  'legal_name as "legalName"',
  'document_kind::text as "documentKind"',
  'document_last4 as "documentLast4"',
  'birth_date::text as "birthDate"',
  'address',
  'notes',
  'responsible_membership_id as "responsibleId"',
  isoCol('archived_at', '"archivedAt"'),
  'created_by as "createdBy"',
  isoCol('created_at', '"createdAt"'),
  isoCol('updated_at', '"updatedAt"'),
  'row_version as "rowVersion"',
].join(', ');
const SEL = `select ${COLS}, lower(name) as sort_key from app.clients`;
const LIST_SQL = `${SEL} where tenant_id = $1
           and ($2::text is null or position(lower($2) in lower(name)) > 0)
           and ($3::text is null or ($3 = 'archived') = (archived_at is not null))
           and ($4::app.party_kind is null or kind = $4::app.party_kind)
           and ($5::uuid is null or responsible_membership_id = $5)
           and ($6::text is null or (lower(name), id) > ($6, $7::uuid))
         order by lower(name), id limit $8`;
const BY_ID = `${SEL} where tenant_id = $1 and id = $2`;
const Doc = z.enum(['cpf', 'cnpj', 'other']);
const Addr = z.record(z.string(), z.unknown());
const CreateBody = z.object({
  kind: z.enum(['individual', 'company']),
  name: z.string().trim().min(1).max(200),
  legalName: z.string().trim().max(200).nullish(),
  documentKind: Doc.nullish(),
  document: z.string().max(40).optional(),
  birthDate: z.iso.date().nullish(),
  address: Addr.nullish(),
  notes: z.string().max(5000).nullish(),
  responsibleId: z.uuid().nullish(),
});
const PatchBody = z.object({
  kind: z.enum(['individual', 'company']).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  legalName: z.string().trim().max(200).nullable().optional(),
  documentKind: Doc.nullable().optional(),
  document: z.string().max(40).nullable().optional(),
  birthDate: z.iso.date().nullable().optional(),
  address: Addr.nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  responsibleId: z.uuid().nullable().optional(),
});
export type CreateClient = z.infer<typeof CreateBody>;

@Injectable()
export class ClientsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DOCUMENT_VAULT) private readonly vault: DocumentVault,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(CASES_PORT) private readonly cases: CasesPort,
  ) {}

  private seal(tenantId: string, kind: DocumentKind, doc: string) {
    try {
      return this.vault.seal(tenantId, kind, doc, 'clients.document_ciphertext');
    } catch (e) {
      if (e instanceof DocumentInvalidError)
        throw new ProblemError(422, 'validation_failed', 'Falha de validação', [{ pointer: '/document', code: 'invalid_document', message: e.message }]);
      throw e;
    }
  }

  list(
    ctx: RequestContext,
    q: { limit?: string; cursor?: string; q?: string; status?: string; kind?: string; responsibleId?: string },
  ): Promise<Page<ClientDto>> {
    const { limit, after } = readPage(q);
    if (q.status !== undefined && !['active', 'archived'].includes(q.status)) throw new ProblemError(400, 'invalid_filter', 'filter[status] inválido');
    if (q.kind !== undefined && !['individual', 'company'].includes(q.kind)) throw new ProblemError(400, 'invalid_filter', 'filter[kind] inválido');
    if (q.responsibleId !== undefined && !/^[0-9a-f-]{36}$/i.test(q.responsibleId))
      throw new ProblemError(400, 'invalid_filter', 'filter[responsibleId] inválido');
    if (q.q !== undefined && q.q.length > 100) throw new ProblemError(400, 'invalid_filter', 'q longo demais');
    return this.db
      .inContext(ctx, async (tx) => {
        const r = await tx.query<ClientDto & { sort_key: string }>(LIST_SQL, [
          ctx.tenantId,
          q.q ?? null,
          q.status ?? null,
          q.kind ?? null,
          q.responsibleId ?? null,
          after?.k ?? null,
          after?.id ?? null,
          limit + 1,
        ]);
        return toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }));
      })
      .then((p) => ({ ...p, data: p.data.map(strip) }));
  }

  async get(ctx: RequestContext, id: string): Promise<ClientDto> {
    return this.db.inContext(ctx, async (tx) => strip(await one(tx, ctx.tenantId, id)));
  }

  create(ctx: RequestContext, key: unknown, raw: unknown): Promise<IdemOutcome<ClientDto>> {
    const body = parseBody(CreateBody, raw);
    if ((body.document === undefined) !== (body.documentKind === undefined || body.documentKind === null)) {
      throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
        { pointer: '/document', code: 'document_pair', message: 'document e documentKind andam juntos' },
      ]);
    }
    // B1 (security-reviewer): o hash de idempotência NUNCA contém o documento em claro (brute force de CPF anularia o cofre): usa o HMAC por tenant.
    const sealed = body.document !== undefined ? this.seal(ctx.tenantId, body.documentKind as DocumentKind, body.document) : null;
    const idemRequest = { ...body, document: sealed ? sealed.hmac.toString('hex') : undefined };
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: 'POST /v1/clients', request: idemRequest }, async () => {
        let r;
        try {
          r = await tx.query<{ id: string }>(
            `insert into app.clients (tenant_id, kind, name, legal_name, document_kind, document_ciphertext, document_hmac, document_last4, birth_date, address, notes, responsible_membership_id, created_by)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
            [
              ctx.tenantId,
              body.kind,
              body.name,
              body.legalName ?? null,
              sealed ? body.documentKind : null,
              sealed?.ciphertext ?? null,
              sealed?.hmac ?? null,
              sealed?.last4 ?? null,
              body.birthDate ?? null,
              body.address ? JSON.stringify(body.address) : null,
              body.notes ?? null,
              body.responsibleId ?? null,
              ctx.membershipId,
            ],
          );
        } catch (e) {
          throw duplicate(e);
        }
        const dto = strip(await one(tx, ctx.tenantId, r.rows[0]!.id));
        await this.jobs.publish(tx, 'client', dto.id, 'client.created', { clientId: dto.id, kind: dto.kind === 'individual' ? 'person' : 'company' });
        return { status: 201, body: dto };
      }),
    );
  }

  update(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<ClientDto> {
    const p = parseBody(PatchBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await one(tx, ctx.tenantId, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      const patch: Record<string, unknown> = { ...p };
      delete patch['document'];
      delete patch['documentKind'];
      if (p.address !== undefined) patch['address'] = p.address === null ? null : JSON.stringify(p.address);
      const cols: Record<string, string> = {
        kind: 'kind',
        name: 'name',
        legalName: 'legal_name',
        birthDate: 'birth_date',
        address: 'address',
        notes: 'notes',
        responsibleId: 'responsible_membership_id',
      };
      if ('document' in p || 'documentKind' in p) {
        const kind = (p.documentKind === undefined ? cur.documentKind : p.documentKind) as DocumentKind | null;
        if (p.document === null || (p.document === undefined && kind === null)) {
          Object.assign(patch, { dk: null, dc: null, dh: null, dl: null });
        } else if (p.document !== undefined) {
          if (!kind)
            throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
              { pointer: '/documentKind', code: 'document_pair', message: 'documentKind obrigatório com document' },
            ]);
          const s = this.seal(ctx.tenantId, kind, p.document);
          Object.assign(patch, { dk: kind, dc: s.ciphertext, dh: s.hmac, dl: s.last4 });
        } else {
          throw new ProblemError(422, 'validation_failed', 'Falha de validação', [
            { pointer: '/document', code: 'document_required', message: 'troca de documentKind exige document' },
          ]);
        }
        Object.assign(cols, { dk: 'document_kind', dc: 'document_ciphertext', dh: 'document_hmac', dl: 'document_last4' });
      }
      const q = buildPatch('app.clients', cols, patch, { idParam: id, extra: `and row_version = ${Number(ifMatch)}` });
      let n;
      try {
        n = await tx.query(q.sql, q.values);
      } catch (e) {
        throw duplicate(e);
      }
      if (n.rowCount !== 1) preconditionFailed();
      const dto = strip(await one(tx, ctx.tenantId, id));
      await this.jobs.publish(tx, 'client', id, 'client.updated', { clientId: id, changedFields: Object.keys(p).filter((k) => k !== 'document') });
      return dto;
    });
  }

  /** DELETE = arquivamento lógico (nunca DELETE físico). Cliente com caso ativo não é arquivado. */
  archive(ctx: RequestContext, id: string, ifMatch: number): Promise<void> {
    return this.db.inContext(ctx, async (tx) => {
      const cur = await one(tx, ctx.tenantId, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.archivedAt) return;
      const open = await tx.query(`select 1 from app.cases where tenant_id = $1 and client_id = $2 and status in ('active','on_hold') limit 1`, [
        ctx.tenantId,
        id,
      ]);
      if (open.rowCount) invalidState('Cliente com caso em andamento não pode ser arquivado');
      const n = await tx.query('update app.clients set archived_at = now() where id = $1 and row_version = $2', [id, ifMatch]);
      if (n.rowCount !== 1) preconditionFailed();
    });
  }

  async casesOf(ctx: RequestContext, id: string, q: { limit?: string; cursor?: string }): Promise<Page<CaseListItem>> {
    const { limit, after } = readPage(q);
    await this.get(ctx, id); // 404 se o cliente não existe no tenant
    return this.cases.listForClient(ctx, id, limit, after as KeysetCursor | null);
  }
}

const strip = (r: ClientDto & { sort_key?: string }): ClientDto => {
  const { sort_key: _omit, ...rest } = r;
  void _omit;
  return rest;
};
async function one(tx: Tx, tenantId: string, id: string): Promise<ClientDto & { sort_key: string }> {
  const r = await tx.query<ClientDto & { sort_key: string }>(BY_ID, [tenantId, id]);
  return r.rows[0] ?? notFound();
}
function duplicate(e: unknown): unknown {
  if ((e as { code?: string })?.code === '23505')
    return new ProblemError(409, 'conflict', 'Conflito com registro existente', [
      { pointer: '/document', code: 'duplicate_document', message: 'Já existe cliente com este documento' },
    ]);
  return e;
}
