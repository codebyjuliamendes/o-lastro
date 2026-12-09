import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  fieldError,
  isoCol,
  notFound,
  parseBody,
  preconditionFailed,
  readPage,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';
import { DOCUMENT_VAULT, DocumentVault } from './document-vault.port';

const COL = 'contact_channels.address_ciphertext';
const E164 = /^\+[1-9]\d{7,14}$/;
const Email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'e-mail inválido');
const Phone = z.string().trim().regex(E164, 'telefone deve estar em E.164 (ex.: +5598999990000)');
const CreateBody = z.object({
  name: z.string().trim().min(1).max(200),
  roleLabel: z.string().trim().max(100).nullish(),
  isPrimary: z.boolean().optional(),
  email: Email.nullish(),
  phoneE164: Phone.nullish(),
});
const UpdateBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  roleLabel: z.string().trim().max(100).nullish(),
  isPrimary: z.boolean().nullish(),
  isActive: z.boolean().nullish(),
  email: Email.nullish(),
  phoneE164: Phone.nullish(),
});
export interface Row {
  id: string;
  clientId: string;
  name: string;
  roleLabel: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
const COLS = `c.id, c.client_id as "clientId", c.name, c.role_label as "roleLabel", c.is_primary as "isPrimary", c.is_active as "isActive",
  ${isoCol('c.created_at', '"createdAt"')}, ${isoCol('c.updated_at', '"updatedAt"')}, c.row_version as "rowVersion"`;
const SQL_ONE = `select ${COLS} from app.client_contacts c where c.tenant_id = $1 and c.id = $2 and c.client_id = $3`;
const SQL_ONE_LOCK = `${SQL_ONE} for update of c`;
const SQL_LIST = `select ${COLS}, ${tsKey('c.created_at')} as sort_key from app.client_contacts c where c.tenant_id = $1 and c.client_id = $2
    and ($3::timestamptz is null or (c.created_at, c.id) > ($3::timestamptz, $4::uuid)) order by c.created_at, c.id limit $5`;
const SQL_CHANNELS = `select contact_id, channel, address_ciphertext from app.contact_channels where tenant_id = $1 and contact_id = any($2::uuid[]) and is_active
    order by is_primary desc, created_at desc`;

/**
 * EP-CLI-007..009: contatos do cliente. O endereço (telefone/e-mail) é PII: vai CIFRADO para `contact_channels` (cofre, AAD por coluna/tenant) com HMAC por tenant
 * para unicidade; nunca em claro no banco nem em log. O endereço é imutável: trocar = desativar o canal antigo e criar outro. Consentimento NÃO é tratado aqui (PEND-V-68).
 */
@Injectable()
export class ContactsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DOCUMENT_VAULT) private readonly vault: DocumentVault,
  ) {}

  private async requireClient(tx: Tx, ctx: RequestContext, clientId: string): Promise<void> {
    if (!(await tx.query('select 1 from app.clients where tenant_id = $1 and id = $2', [ctx.tenantId, clientId])).rowCount) notFound();
  }

  private async dto(tx: Tx, ctx: RequestContext, rows: Row[]): Promise<Array<Row & { email: string | null; phoneE164: string | null }>> {
    if (rows.length === 0) return [];
    const ch = (await tx.query<{ contact_id: string; channel: string; address_ciphertext: Buffer }>(SQL_CHANNELS, [ctx.tenantId, rows.map((r) => r.id)])).rows;
    const pick = (id: string, channel: string): string | null => {
      const c = ch.find((x) => x.contact_id === id && x.channel === channel);
      return c ? this.vault.open(ctx.tenantId, COL, c.address_ciphertext) : null;
    };
    return rows.map((r) => ({ ...r, email: pick(r.id, 'email'), phoneE164: pick(r.id, 'whatsapp') }));
  }

  private async setChannel(tx: Tx, ctx: RequestContext, contactId: string, channel: 'email' | 'whatsapp', address: string | null | undefined): Promise<void> {
    if (address === undefined) return;
    const cur = (
      await tx.query<{ id: string; address_ciphertext: Buffer }>(
        'select id, address_ciphertext from app.contact_channels where tenant_id = $1 and contact_id = $2 and channel = $3 and is_active',
        [ctx.tenantId, contactId, channel],
      )
    ).rows;
    const same = address !== null && cur.some((c) => this.vault.open(ctx.tenantId, COL, c.address_ciphertext) === address);
    if (same) return;
    for (const c of cur)
      await tx.query('update app.contact_channels set is_active = false, is_primary = false where tenant_id = $1 and id = $2', [ctx.tenantId, c.id]);
    if (address === null) return;
    const hmac = this.vault.hmacText(ctx.tenantId, `contact:${channel}`, address);
    // mesmo endereço já usado (e desativado) por este contato: reativa em vez de duplicar (unique por HMAC)
    const old = await tx.query(
      'update app.contact_channels set is_active = true, is_primary = true where tenant_id = $1 and contact_id = $2 and channel = $3 and address_hmac = $4',
      [ctx.tenantId, contactId, channel, hmac],
    );
    if (old.rowCount) return;
    await tx.query(
      'insert into app.contact_channels (tenant_id, contact_id, channel, address_ciphertext, address_hmac, is_primary) values ($1,$2,$3,$4,$5,true)',
      [ctx.tenantId, contactId, channel, this.vault.sealText(ctx.tenantId, COL, address), hmac],
    );
  }

  list(ctx: RequestContext, clientId: string, q: { limit?: string; cursor?: string }): Promise<Page<Row & { email: string | null; phoneE164: string | null }>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await this.requireClient(tx, ctx, clientId);
      const r = await tx.query<Row & { sort_key: string }>(SQL_LIST, [ctx.tenantId, clientId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      const data = await this.dto(
        tx,
        ctx,
        p.data.map(({ sort_key: _s, ...c }) => (void _s, c)),
      );
      return { ...p, data };
    });
  }

  create(ctx: RequestContext, clientId: string, key: unknown, raw: unknown): Promise<IdemOutcome<Record<string, unknown>>> {
    const b = parseBody(CreateBody, raw);
    return this.db.inContext(ctx, async (tx) => {
      await this.requireClient(tx, ctx, clientId);
      // o corpo (com endereço) entra no hash de idempotência só como HMAC: nenhum PII em claro em idempotency_keys
      const sig = {
        name: b.name,
        roleLabel: b.roleLabel ?? null,
        isPrimary: b.isPrimary ?? false,
        e: b.email ? this.vault.hmacText(ctx.tenantId, 'contact:email', b.email).toString('hex') : null,
        p: b.phoneE164 ? this.vault.hmacText(ctx.tenantId, 'contact:whatsapp', b.phoneE164).toString('hex') : null,
      };
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: false,
          scope: `POST /v1/clients/${clientId}/contacts`,
          request: sig,
          caseId: undefined,
          snapshot: {
            store: (body) => ({ id: (body as { id: string }).id }),
            restore: async (stored) => {
              const row = (await tx.query<Row>(SQL_ONE, [ctx.tenantId, (stored as { id: string }).id, clientId])).rows[0] ?? notFound();
              return (await this.dto(tx, ctx, [row]))[0]! as unknown as Record<string, unknown>;
            },
          },
        },
        async () => {
          if (b.isPrimary)
            await tx.query('update app.client_contacts set is_primary = false where tenant_id = $1 and client_id = $2 and is_primary', [
              ctx.tenantId,
              clientId,
            ]);
          const id = (
            await tx.query<{ id: string }>(
              'insert into app.client_contacts (tenant_id, client_id, name, role_label, is_primary) values ($1,$2,$3,$4,$5) returning id',
              [ctx.tenantId, clientId, b.name, b.roleLabel ?? null, b.isPrimary ?? false],
            )
          ).rows[0]!.id;
          await this.setChannel(tx, ctx, id, 'email', b.email);
          await this.setChannel(tx, ctx, id, 'whatsapp', b.phoneE164);
          const row = (await tx.query<Row>(SQL_ONE, [ctx.tenantId, id, clientId])).rows[0]!;
          return { status: 201, body: (await this.dto(tx, ctx, [row]))[0]! as unknown as Record<string, unknown> };
        },
      );
    });
  }

  update(ctx: RequestContext, clientId: string, contactId: string, ifMatch: number, raw: unknown): Promise<Record<string, unknown>> {
    const b = parseBody(UpdateBody, raw);
    if (Object.values(b).every((v) => v === undefined)) throw fieldError('/', 'required', 'Informe ao menos um campo');
    if (b.name === undefined && 'name' in (raw as object)) throw fieldError('/name', 'invalid', 'name não pode ser nulo');
    return this.db.inContext(ctx, async (tx) => {
      const cur = (await tx.query<Row>(SQL_ONE_LOCK, [ctx.tenantId, contactId, clientId])).rows[0] ?? notFound();
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (b.isPrimary)
        await tx.query('update app.client_contacts set is_primary = false where tenant_id = $1 and client_id = $2 and is_primary and id <> $3', [
          ctx.tenantId,
          clientId,
          contactId,
        ]);
      await tx.query(
        `update app.client_contacts set name = coalesce($3, name), role_label = case when $4::boolean then $5 else role_label end,
                is_primary = coalesce($6, is_primary), is_active = coalesce($7, is_active) where tenant_id = $1 and id = $2`,
        [ctx.tenantId, contactId, b.name ?? null, b.roleLabel !== undefined, b.roleLabel ?? null, b.isPrimary ?? null, b.isActive ?? null],
      );
      await this.setChannel(tx, ctx, contactId, 'email', b.email);
      await this.setChannel(tx, ctx, contactId, 'whatsapp', b.phoneE164);
      const row = (await tx.query<Row>(SQL_ONE, [ctx.tenantId, contactId, clientId])).rows[0]!;
      return (await this.dto(tx, ctx, [row]))[0]! as unknown as Record<string, unknown>;
    });
  }
}
