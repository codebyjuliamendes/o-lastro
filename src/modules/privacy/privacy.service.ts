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
  preconditionFailed,
  readPage,
  runIdempotent,
  toPage,
  tsKey,
} from '../../shared/api';
import { Page } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { DOCUMENT_VAULT, DocumentInvalidError, DocumentKind, DocumentVault } from '../clients/document-vault.port';

/** Prazo padrão de resposta (dias corridos). LGPD art. 19, II fala em 15 dias para declaração completa; regulamentação/tenant: VERIFICAR (SEC-LGPD-020; PEND-V-93). */
export const DSR_DEADLINE_DAYS = 15;
const KINDS = ['confirmation', 'access', 'correction', 'anonymization', 'portability', 'erasure', 'consent_revocation', 'sharing_info', 'objection'] as const;
const STATUSES = ['received', 'in_analysis', 'answered', 'rejected'];
const CHANNELS = ['email', 'phone', 'in_person', 'portal', 'whatsapp', 'letter', 'other'] as const;
const OUTCOMES = ['fulfilled', 'partially_fulfilled', 'denied_retention', 'denied_other', 'forwarded_to_controller'] as const;
const DISPOSITIONS = ['included_in_response', 'excluded_not_subject', 'retained', 'correction_applied', 'eligible_for_erasure'] as const;

export interface DsrDto {
  id: string;
  kind: string;
  status: string;
  subjectName: string;
  subjectDocumentKind: string | null;
  subjectDocumentLast4: string | null;
  channel: string;
  receivedAt: string;
  dueAt: string;
  overdue: boolean;
  identityVerifiedBy: string | null;
  identityVerifiedAt: string | null;
  identityMethod: string | null;
  outcome: string | null;
  responseSummary: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
  pendingItems: number;
}
export interface DsrItemDto {
  id: string;
  requestId: string;
  entityType: string;
  entityId: string;
  caseId: string | null;
  matchBasis: string;
  retentionImpediments: string[];
  disposition: string;
  justification: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  rowVersion: number;
}
const COLS = `r.id, r.kind::text as kind, r.status::text as status, r.subject_name as "subjectName", r.subject_document_kind::text as "subjectDocumentKind",
  r.subject_document_last4 as "subjectDocumentLast4", r.channel, ${isoCol('r.received_at', '"receivedAt"')}, ${isoCol('r.due_at', '"dueAt"')},
  (r.status in ('received','in_analysis') and r.due_at < now()) as overdue, r.identity_verified_by as "identityVerifiedBy", ${isoCol('r.identity_verified_at', '"identityVerifiedAt"')}, r.identity_method as "identityMethod",
  r.outcome::text as outcome, r.response_summary as "responseSummary", r.answered_by as "answeredBy", ${isoCol('r.answered_at', '"answeredAt"')},
  r.created_by as "createdBy", ${isoCol('r.created_at', '"createdAt"')}, ${isoCol('r.updated_at', '"updatedAt"')}, r.row_version as "rowVersion",
  (select count(*)::int from app.data_subject_request_items i where i.tenant_id = r.tenant_id and i.request_id = r.id and i.disposition = 'pending') as "pendingItems"`;
const ITEM_COLS = `i.id, i.request_id as "requestId", i.entity_type as "entityType", i.entity_id as "entityId", i.case_id as "caseId", i.match_basis as "matchBasis",
  i.retention_impediments as "retentionImpediments", i.disposition::text as disposition, i.justification, i.decided_by as "decidedBy", ${isoCol('i.decided_at', '"decidedAt"')},
  i.row_version as "rowVersion"`;

const SQL_0 = `select ${COLS} from app.data_subject_requests r where r.tenant_id = $1 and r.id = $2`;
const SQL_0_LOCK = `select ${COLS} from app.data_subject_requests r where r.tenant_id = $1 and r.id = $2 for update`;
const SQL_1 = `select ${COLS}, ${tsKey('r.due_at')} as sort_key from app.data_subject_requests r where r.tenant_id = $1
           and ($2::text[] is null or r.status::text = any($2)) and ($3::text[] is null or r.kind::text = any($3))
           and ($4::boolean is null or (r.status in ('received','in_analysis') and r.due_at < now()) = $4)
           and ($5::timestamptz is null or (r.due_at, r.id) > ($5::timestamptz, $6::uuid)) order by r.due_at, r.id limit $7`;
const SQL_2 = `select ${ITEM_COLS} from app.data_subject_request_items i where i.tenant_id = $1 and i.request_id = $2 order by i.entity_type, i.id`;
const SQL_3 = `select id, event_type as "eventType", actor_membership_id as "actorMembershipId", detail, ${isoCol('created_at', '"createdAt"')}
           from app.data_subject_request_events where tenant_id = $1 and request_id = $2 order by created_at, id`;
const SQL_4 = `select ${ITEM_COLS} from app.data_subject_request_items i where i.tenant_id = $1 and i.request_id = $2 and i.id = $3`;
const Create = z.object({
  kind: z.enum(KINDS),
  subjectName: z.string().trim().min(1).max(200),
  documentKind: z.enum(['cpf', 'cnpj', 'other']).optional(),
  document: z.string().trim().min(1).max(40).optional(),
  channel: z.enum(CHANNELS),
});
const Decision = z.object({ disposition: z.enum(DISPOSITIONS), justification: z.string().trim().min(1).max(2000).optional() });
const IDENTITY_METHODS = ['document_check', 'video_call', 'in_person', 'authenticated_channel', 'other'] as const;
// evidência = REFERÊNCIA (protocolo, nº de atendimento), nunca o documento em claro (o banco recusa 11 dígitos seguidos)
const Identity = z.object({
  method: z.enum(IDENTITY_METHODS),
  evidenceRef: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .regex(/^(?!.*[0-9]{11})/, 'não informe documento em claro'),
});
const Answer = z.object({ outcome: z.enum(OUTCOMES), responseSummary: z.string().trim().min(1).max(4000) });

/** Notas globais de retenção (SEC-RET-002; LGPD art. 16, I): valem para toda solicitação e aparecem no relatório. */
const RETENTION_NOTES = [
  {
    code: 'audit_trail_immutable',
    message: 'A trilha de auditoria e as versões aprovadas não são eliminadas por pedido de titular enquanto houver base legal e finalidade (SEC-RET-002).',
  },
  {
    code: 'legal_basis_review',
    message: 'Exceções de retenção (art. 16 da LGPD) dependem de conferência do encarregado: lista de impedimentos é apoio, não parecer (PEND-14 do doc 01).',
  },
];

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(DOCUMENT_VAULT) private readonly vault: DocumentVault,
  ) {}

  private async load(tx: Tx, ctx: RequestContext, id: string, lock = false): Promise<DsrDto> {
    const r = (await tx.query<DsrDto>(lock ? SQL_0_LOCK : SQL_0, [ctx.tenantId, id])).rows[0];
    return r ?? notFound();
  }
  /** Só o evento `located` vem da aplicação; os demais (created, identity_verified, item_decided, answered/rejected) são gerados pelos gatilhos do banco (0052, M7). */
  private async event(tx: Tx, ctx: RequestContext, requestId: string, type: 'located', detail: Record<string, unknown> = {}): Promise<void> {
    await tx.query(
      'insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail) values ($1,$2,$3,$4,$5::jsonb)',
      [ctx.tenantId, requestId, type, ctx.membershipId, JSON.stringify(detail)],
    );
  }
  private open(r: DsrDto): void {
    if (r.status === 'answered' || r.status === 'rejected') invalidState('Solicitação encerrada é imutável (abra nova solicitação)');
  }

  // ------------------------------------------------------------------ leitura
  list(ctx: RequestContext, q: { limit?: string; cursor?: string; status?: string; kind?: string; overdue?: string }): Promise<Page<DsrDto>> {
    const { limit, after } = readPage(q);
    const csv = (v: string | undefined, allowed: readonly string[], name: string): string[] | null => {
      if (!v) return null;
      const xs = v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (xs.some((s) => !allowed.includes(s))) throw new ProblemError(400, 'invalid_filter', `${name} inválido`);
      return xs;
    };
    const statuses = csv(q.status, STATUSES, 'filter[status]');
    const kinds = csv(q.kind, KINDS, 'filter[kind]');
    if (q.overdue !== undefined && q.overdue !== 'true' && q.overdue !== 'false') throw new ProblemError(400, 'invalid_filter', 'filter[overdue] inválido');
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<DsrDto & { sort_key: string }>(SQL_1, [
        ctx.tenantId,
        statuses,
        kinds,
        q.overdue === undefined ? null : q.overdue === 'true',
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...d }) => (void _s, d) as DsrDto) };
    });
  }

  private async full(tx: Tx, ctx: RequestContext, id: string) {
    const r = await this.load(tx, ctx, id);
    const items = (await tx.query<DsrItemDto>(SQL_2, [ctx.tenantId, id])).rows;
    const events = (await tx.query<{ id: string; eventType: string; actorMembershipId: string; detail: unknown; createdAt: string }>(SQL_3, [ctx.tenantId, id]))
      .rows;
    // a localização reflete o que o ATOR enxerga (RLS de caso): nunca apresentar como relatório completo do tenant
    return { ...r, items, events, retentionNotes: RETENTION_NOTES, completeness: 'visible_to_actor' as const };
  }
  detail(ctx: RequestContext, id: string) {
    return this.db.inContext(ctx, (tx) => this.full(tx, ctx, id));
  }

  // ------------------------------------------------------------------ escrita
  create(ctx: RequestContext, key: unknown, raw: unknown): Promise<IdemOutcome<DsrDto>> {
    const b = parseBody(Create, raw);
    if ((b.document === undefined) !== (b.documentKind === undefined))
      throw fieldError('/document', 'required_together', 'Informe documentKind e document juntos');
    let sealed: { hmac: Buffer; last4: string | null } | null = null;
    if (b.document !== undefined) {
      try {
        const s = this.vault.seal(ctx.tenantId, b.documentKind as DocumentKind, b.document, 'data_subject_requests.subject_document');
        sealed = { hmac: s.hmac, last4: s.last4 };
      } catch (e) {
        if (e instanceof DocumentInvalidError) throw fieldError('/document', 'invalid_document', e.message);
        throw e;
      }
    }
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: 'POST /v1/data-subject-requests',
          request: { k: b.kind, n: b.subjectName, d: sealed?.hmac.toString('hex') ?? null, dk: b.documentKind ?? null, c: b.channel },
          snapshot: { store: (d: DsrDto) => ({ id: d.id }), restore: (s: unknown) => this.load(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const id = (
            await tx.query<{ id: string }>(
              `insert into app.data_subject_requests (tenant_id, kind, subject_name, subject_document_kind, subject_document_hmac, subject_document_last4, channel, due_at, created_by)
               values ($1,$2::app.dsr_kind,$3,$4::app.document_id_kind,$5,$6,$7, now() + ($8 || ' days')::interval, $9) returning id`,
              [
                ctx.tenantId,
                b.kind,
                b.subjectName,
                b.documentKind ?? null,
                sealed?.hmac ?? null,
                sealed?.last4 ?? null,
                b.channel,
                String(DSR_DEADLINE_DAYS),
                ctx.membershipId,
              ],
            )
          ).rows[0]!.id;
          return { status: 201, body: await this.load(tx, ctx, id) };
        },
      ),
    );
  }

  /** DSR-004: localiza onde o titular aparece (referências, sem copiar dado pessoal). Repetir só ACRESCENTA o que é novo; decisões já tomadas ficam. */
  locate(ctx: RequestContext, id: string, ifMatch: number, key: unknown) {
    return this.db.inContext(ctx, async (tx) => {
      await this.load(tx, ctx, id);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/data-subject-requests/${id}/locate`,
          request: { v: ifMatch },
          snapshot: { store: (d: unknown) => ({ id: (d as DsrDto).id }), restore: (s: unknown) => this.full(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const r = await this.load(tx, ctx, id, true);
          this.open(r);
          if (r.rowVersion !== ifMatch) preconditionFailed();
          const sub = (
            await tx.query<{ h: Buffer | null; k: string | null; n: string }>(
              'select subject_document_hmac as h, subject_document_kind::text as k, subject_name as n from app.data_subject_requests where tenant_id = $1 and id = $2',
              [ctx.tenantId, id],
            )
          ).rows[0]!;
          const ins = async (sql: string, params: unknown[]): Promise<number> => (await tx.query(sql, params)).rowCount ?? 0;
          // M8: só um item CONFIRMADO (documento ou decisão humana que o mantém) propaga para contatos, casos e documentos: homônimo por nome não arrasta dados de terceiros
          const CONF = `(match_basis = 'document' or disposition in ('included_in_response','correction_applied','retained','eligible_for_erasure'))`;
          const base = [ctx.tenantId, id];
          let added = 0;
          added += await ins(
            `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, match_basis)
            select $1, $2, 'client', c.id, case when c.document_hmac = $3::bytea and c.document_kind::text = $4::text then 'document' else 'name' end
              from app.clients c where c.tenant_id = $1 and ((c.document_hmac = $3::bytea and c.document_kind::text = $4::text) or lower(btrim(c.name)) = lower($5::text) or lower(btrim(coalesce(c.legal_name, ''))) = lower($5::text))
              limit 500 on conflict do nothing`,
            [...base, sub.h, sub.k, sub.n],
          );
          added += await ins(
            `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, match_basis)
            select $1, $2, 'party', p.id, case when p.document_hmac = $3::bytea and p.document_kind::text = $4::text then 'document' else 'name' end
              from app.parties p where p.tenant_id = $1 and ((p.document_hmac = $3::bytea and p.document_kind::text = $4::text) or lower(btrim(p.name)) = lower($5::text))
              limit 500 on conflict do nothing`,
            [...base, sub.h, sub.k, sub.n],
          );
          added += await ins(
            `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, match_basis)
            select $1, $2, 'client_contact', cc.id, case when lower(btrim(cc.name)) = lower($3::text) then 'name' else 'linked' end
              from app.client_contacts cc where cc.tenant_id = $1 and (lower(btrim(cc.name)) = lower($3::text)
                or cc.client_id in (select entity_id from app.data_subject_request_items where tenant_id = $1 and request_id = $2 and entity_type = 'client' and ${CONF} and disposition <> 'excluded_not_subject'))
              limit 500 on conflict do nothing`,
            [...base, sub.n],
          );
          added += await ins(
            `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, case_id, match_basis)
            select $1, $2, 'case', k.id, k.id, 'linked'
              from app.cases k where k.tenant_id = $1 and (k.client_id in (select entity_id from app.data_subject_request_items where tenant_id = $1 and request_id = $2 and entity_type = 'client' and ${CONF} and disposition <> 'excluded_not_subject')
                or k.id in (select cp.case_id from app.case_parties cp where cp.tenant_id = $1 and cp.party_id in (select entity_id from app.data_subject_request_items where tenant_id = $1 and request_id = $2 and entity_type = 'party' and ${CONF} and disposition <> 'excluded_not_subject')))
              limit 500 on conflict do nothing`,
            base,
          );
          added += await ins(
            `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, case_id, match_basis)
            select $1, $2, 'document', d.id, d.case_id, 'linked'
              from app.documents d
             where d.tenant_id = $1 and d.deleted_at is null and d.case_id in (select case_id from app.data_subject_request_items where tenant_id = $1 and request_id = $2 and entity_type = 'case' and disposition <> 'excluded_not_subject')
             limit 2000 on conflict do nothing`,
            base,
          );
          const total = (
            await tx.query<{ n: number }>('select count(*)::int as n from app.data_subject_request_items where tenant_id = $1 and request_id = $2', [
              ctx.tenantId,
              id,
            ])
          ).rows[0]!.n;
          if (r.status === 'received')
            await tx.query(`update app.data_subject_requests set status = 'in_analysis' where tenant_id = $1 and id = $2`, [ctx.tenantId, id]);
          await this.event(tx, ctx, id, 'located', { added, total });
          return { status: 200, body: await this.full(tx, ctx, id) };
        },
      );
    });
  }

  /** DSR-005: verificação de identidade do titular = ATO HUMANO, uma vez (o carimbo é do próprio ator). */
  verifyIdentity(ctx: RequestContext, id: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<DsrDto>> {
    const b = parseBody(Identity, raw);
    return this.db.inContext(ctx, async (tx) => {
      await this.load(tx, ctx, id);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: false,
          scope: `POST /v1/data-subject-requests/${id}/verify-identity`,
          request: { v: ifMatch, m: b.method, e: b.evidenceRef },
          snapshot: { store: (d: DsrDto) => ({ id: d.id }), restore: (s: unknown) => this.load(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const r = await this.load(tx, ctx, id, true);
          this.open(r);
          if (r.rowVersion !== ifMatch) preconditionFailed();
          if (r.identityVerifiedAt) invalidState('Identidade já verificada');
          await tx.query(
            // quem e quando: o banco carimba ao chegar método+evidência (colunas de carimbo fora do GRANT); quatro olhos e evidência são conferidos no gatilho
            `update app.data_subject_requests set identity_method = $3, identity_evidence_ref = $4, status = 'in_analysis'
              where tenant_id = $1 and id = $2`,
            [ctx.tenantId, id, b.method, b.evidenceRef],
          );
          return { status: 200, body: await this.load(tx, ctx, id) };
        },
      );
    });
  }

  /** DSR-006: decisão HUMANA por item. Item com impedimento de retenção nunca é "elegível à eliminação"; reter/excluir exige justificativa. */
  decide(ctx: RequestContext, id: string, itemId: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<DsrItemDto>> {
    const b = parseBody(Decision, raw);
    const itemOf = async (tx: Tx): Promise<DsrItemDto> => (await tx.query<DsrItemDto>(SQL_4, [ctx.tenantId, id, itemId])).rows[0] ?? notFound();
    return this.db.inContext(ctx, async (tx) => {
      await this.load(tx, ctx, id);
      await itemOf(tx);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: false,
          scope: `POST /v1/data-subject-requests/${id}/items/${itemId}/decision`,
          request: { b, v: ifMatch },
          snapshot: { store: (d: DsrItemDto) => ({ id: d.id }), restore: () => itemOf(tx) },
        },
        async () => {
          const r = await this.load(tx, ctx, id, true);
          this.open(r);
          const it = await itemOf(tx);
          if (it.rowVersion !== ifMatch) preconditionFailed();
          if ((b.disposition === 'retained' || b.disposition === 'excluded_not_subject') && !b.justification)
            throw fieldError('/justification', 'required', 'Justificativa obrigatória para reter ou excluir o item');
          if (b.disposition === 'eligible_for_erasure' && it.retentionImpediments.length > 0)
            throw fieldError(
              '/disposition',
              'retention_impediment',
              `Impedimento de retenção (${it.retentionImpediments.join(', ')}): não pode ser elegível à eliminação`,
            );
          await tx.query(
            'update app.data_subject_request_items set disposition = $4::app.dsr_disposition, justification = $5 where tenant_id = $1 and request_id = $2 and id = $3',
            [ctx.tenantId, id, itemId, b.disposition, b.justification ?? null],
          );
          return { status: 200, body: await itemOf(tx) };
        },
      );
    });
  }

  /** DSR-007: resposta = ATO HUMANO; cumprir exige identidade verificada e nenhum item pendente (o banco repete a regra). Eliminação/anonimização NÃO executam aqui (PEND-V-93). */
  answer(ctx: RequestContext, id: string, ifMatch: number, key: unknown, raw: unknown): Promise<IdemOutcome<DsrDto>> {
    const b = parseBody(Answer, raw);
    return this.db.inContext(ctx, async (tx) => {
      await this.load(tx, ctx, id);
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/data-subject-requests/${id}/answer`,
          request: { b, v: ifMatch },
          snapshot: { store: (d: DsrDto) => ({ id: d.id }), restore: (s: unknown) => this.load(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          const r = await this.load(tx, ctx, id, true);
          this.open(r);
          if (r.rowVersion !== ifMatch) preconditionFailed();
          const fulfils = b.outcome === 'fulfilled' || b.outcome === 'partially_fulfilled';
          if (fulfils && !r.identityVerifiedAt) invalidState('Cumprir o pedido exige identidade verificada por pessoa');
          if (fulfils && r.pendingItems > 0) invalidState(`${r.pendingItems} item(ns) sem decisão humana`);
          await tx.query(
            `update app.data_subject_requests set status = $3::app.dsr_status, outcome = $4::app.dsr_outcome, response_summary = $5 where tenant_id = $1 and id = $2`,
            [ctx.tenantId, id, fulfils ? 'answered' : 'rejected', b.outcome, b.responseSummary],
          );
          return { status: 200, body: await this.load(tx, ctx, id) };
        },
      );
    });
  }
}
