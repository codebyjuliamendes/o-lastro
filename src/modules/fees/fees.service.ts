import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import {
  IdemOutcome,
  KeysetCursor,
  buildPatch,
  fieldError,
  fkToValidation,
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
import { DB, RequestContext } from '../../shared/request-context';

// MOD-19 fees (T1-023/T1-024; EP-FIN-001..004, 006, 007). Honorários MANUAIS do escritório: nunca alimentam a cobrança da Plataforma
// (salvaguarda OAB-RJ 616/2026, por notícias: VERIFICAR). Pagamento é lançamento imutável (RI-5): estorno = novo lançamento negativo.
// Honorário de êxito/contingência NÃO é aceito pela API nesta fase (cautela OAB-RJ 616/2026; PEND-V-72). Fora: FIN-005/008/009.
export interface FeeAgreementDto {
  id: string;
  caseId: string | null;
  clientId: string;
  kind: string;
  description: string | null;
  totalAmount: string | null;
  hourlyRate: string | null;
  contingencyPct: string | null;
  retainerAmount: string | null;
  billingDay: number | null;
  startsOn: string;
  endsOn: string | null;
  status: string;
  termsDocumentId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface InstallmentDto {
  id: string;
  agreementId: string | null;
  caseId: string | null;
  clientId: string;
  description: string;
  installmentNo: number | null;
  issuedOn: string;
  dueOn: string;
  amount: string;
  status: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}
export interface PaymentDto {
  id: string;
  receivableId: string;
  amount: string;
  paidOn: string;
  method: string;
  reference: string | null;
  reversesPaymentId: string | null;
  recordedBy: string | null;
  createdAt: string;
}
const AG_COLS = `id, case_id as "caseId", client_id as "clientId", kind::text as kind, description, total_amount::text as "totalAmount", hourly_rate::text as "hourlyRate",
  contingency_pct::text as "contingencyPct", retainer_amount::text as "retainerAmount", billing_day as "billingDay", to_char(starts_on, 'YYYY-MM-DD') as "startsOn",
  to_char(ends_on, 'YYYY-MM-DD') as "endsOn", status, terms_document_id as "termsDocumentId", created_by as "createdBy", ${isoCol('created_at', '"createdAt"')},
  ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const RC_COLS = `id, agreement_id as "agreementId", case_id as "caseId", client_id as "clientId", description, installment_no as "installmentNo",
  to_char(issued_on, 'YYYY-MM-DD') as "issuedOn", to_char(due_on, 'YYYY-MM-DD') as "dueOn", amount::text as amount, status::text as status, created_by as "createdBy",
  ${isoCol('created_at', '"createdAt"')}, ${isoCol('updated_at', '"updatedAt"')}, row_version as "rowVersion"`;
const PAY_COLS = `id, receivable_id as "receivableId", amount::text as amount, to_char(paid_on, 'YYYY-MM-DD') as "paidOn", method::text as method, reference,
  reverses_payment_id as "reversesPaymentId", recorded_by as "recordedBy", ${isoCol('created_at', '"createdAt"')}`;
const PAY_ONE = `select ${PAY_COLS} from app.payments where tenant_id = $1 and id = $2`;
const AG_ONE = `select ${AG_COLS} from app.fee_agreements where tenant_id = $1 and id = $2`;
const RC_ONE = `select ${RC_COLS} from app.receivables where tenant_id = $1 and id = $2`;
const KEYSET = `and ($3::timestamptz is null or (created_at, id) > ($3::timestamptz, $4::uuid)) order by created_at, id limit $5`;
const AG_LIST = `select ${AG_COLS}, ${tsKey('created_at')} as sort_key from app.fee_agreements where tenant_id = $1 and case_id = $2 ${KEYSET}`;
const RC_CASE = `select ${RC_COLS}, ${tsKey('created_at')} as sort_key from app.receivables where tenant_id = $1 and case_id = $2 ${KEYSET}`;
const RC_ALL = `select ${RC_COLS}, ${tsKey('created_at')} as sort_key from app.receivables where tenant_id = $1 and $2::uuid is null
  and ($6::date is null or due_on >= $6::date) and ($7::date is null or due_on <= $7::date) and ($8::uuid is null or client_id = $8::uuid)
  and ($9::app.receivable_status is null or status = $9::app.receivable_status)
  and ($3::timestamptz is null or (created_at, id) > ($3::timestamptz, $4::uuid)) order by created_at, id limit $5`;

const Money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'valor decimal com até 2 casas');
const SignedMoney = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'valor decimal com até 2 casas');
const Day = z.iso.date();
const AgBase = {
  description: z.string().max(2000).nullable().optional(),
  totalAmount: Money.nullable().optional(),
  hourlyRate: Money.nullable().optional(),
  retainerAmount: Money.nullable().optional(),
  billingDay: z.number().int().min(1).max(28).nullable().optional(),
  startsOn: Day.optional(),
  endsOn: Day.nullable().optional(),
  termsDocumentId: z.uuid().nullable().optional(),
  contingencyPct: z.string().nullable().optional(),
};
const CreateBody = z.object({ clientId: z.uuid(), kind: z.enum(['fixed', 'hourly', 'retainer', 'mixed', 'contingency']), ...AgBase });
const PatchBody = z.object({ ...AgBase, status: z.enum(['draft', 'active', 'completed', 'canceled']).optional() });
const PayBody = z.object({
  amount: SignedMoney,
  paidOn: Day,
  method: z.enum(['pix', 'boleto', 'card', 'transfer', 'cash', 'other']),
  reference: z.string().max(200).nullable().optional(),
  reversesPaymentId: z.uuid().nullable().optional(),
});
const rm = <T extends { sort_key?: string }>(r: T) => {
  const { sort_key: _s, ...rest } = r;
  void _s;
  return rest;
};
const rejectSuccessFee = (b: { kind?: string; contingencyPct?: string | null }): void => {
  if (b.kind === 'contingency' || (b.contingencyPct !== undefined && b.contingencyPct !== null))
    throw fieldError(
      b.kind === 'contingency' ? '/kind' : '/contingencyPct',
      'not_supported',
      'Honorário de êxito não é aceito nesta fase (cautela OAB-RJ 616/2026: VERIFICAR)',
    );
};

@Injectable()
export class FeesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  private async agreement(tx: Tx, ctx: RequestContext, id: string): Promise<FeeAgreementDto> {
    return (await tx.query<FeeAgreementDto>(AG_ONE, [ctx.tenantId, id])).rows[0] ?? notFound();
  }
  /** Consistência (CONSIDERAR do security-reviewer, PEND-V-75): o cliente do contrato é o do caso e o documento dos termos pertence ao MESMO caso. */
  private async assertConsistent(
    tx: Tx,
    ctx: RequestContext,
    caseId: string,
    clientId: string | undefined,
    termsDocumentId: string | null | undefined,
  ): Promise<void> {
    if (clientId !== undefined) {
      const r = await tx.query<{ client_id: string }>('select client_id from app.cases where tenant_id = $1 and id = $2', [ctx.tenantId, caseId]);
      if (r.rows[0] && r.rows[0].client_id !== clientId) throw fieldError('/clientId', 'client_mismatch', 'O cliente do contrato deve ser o cliente do caso');
    }
    if (termsDocumentId) {
      const d = await tx.query('select 1 from app.documents where tenant_id = $1 and id = $2 and case_id = $3', [ctx.tenantId, termsDocumentId, caseId]);
      if (!d.rowCount) throw fieldError('/termsDocumentId', 'terms_document_case_mismatch', 'O documento dos termos deve pertencer ao mesmo caso');
    }
  }
  private async recv(tx: Tx, ctx: RequestContext, id: string): Promise<InstallmentDto> {
    return (await tx.query<InstallmentDto>(RC_ONE, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  /** EP-FIN-001 */
  listAgreements(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<FeeAgreementDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<FeeAgreementDto & { sort_key: string }>(AG_LIST, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) as FeeAgreementDto[] };
    });
  }

  /** EP-FIN-002 */
  createAgreement(ctx: RequestContext, caseId: string, key: unknown, raw: unknown): Promise<IdemOutcome<FeeAgreementDto>> {
    const b = parseBody(CreateBody, raw);
    rejectSuccessFee(b);
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/cases/${caseId}/fee-agreements`, request: b, caseId }, async () => {
        await requireCase(tx, ctx, caseId);
        await this.assertConsistent(tx, ctx, caseId, b.clientId, b.termsDocumentId);
        let id: string;
        try {
          id = (
            await tx.query<{ id: string }>(
              `insert into app.fee_agreements (tenant_id, case_id, client_id, kind, description, total_amount, hourly_rate, retainer_amount, billing_day, starts_on, ends_on, terms_document_id, created_by)
               values ($1,$2,$3,$4::app.fee_kind,$5,$6,$7,$8,$9,coalesce($10::date, current_date),$11,$12,$13) returning id`,
              [
                ctx.tenantId,
                caseId,
                b.clientId,
                b.kind,
                b.description ?? null,
                b.totalAmount ?? null,
                b.hourlyRate ?? null,
                b.retainerAmount ?? null,
                b.billingDay ?? null,
                b.startsOn ?? null,
                b.endsOn ?? null,
                b.termsDocumentId ?? null,
                ctx.membershipId,
              ],
            )
          ).rows[0]!.id;
        } catch (e) {
          throw fkToValidation(e, { client: '/clientId', terms_document: '/termsDocumentId' });
        }
        return { status: 201, body: await this.agreement(tx, ctx, id) };
      }),
    );
  }

  /** EP-FIN-003 (merge-patch) */
  updateAgreement(ctx: RequestContext, id: string, ifMatch: number, raw: unknown): Promise<FeeAgreementDto> {
    const p = parseBody(PatchBody, raw);
    rejectSuccessFee(p);
    return this.db.inContext(ctx, async (tx) => {
      const cur = await this.agreement(tx, ctx, id);
      if (cur.rowVersion !== ifMatch) preconditionFailed();
      if (cur.status === 'completed' || cur.status === 'canceled') invalidState('Contrato encerrado não é editável');
      if (cur.caseId) await this.assertConsistent(tx, ctx, cur.caseId, undefined, p.termsDocumentId);
      const q = buildPatch(
        'app.fee_agreements',
        {
          description: 'description',
          totalAmount: 'total_amount',
          hourlyRate: 'hourly_rate',
          retainerAmount: 'retainer_amount',
          billingDay: 'billing_day',
          startsOn: 'starts_on',
          endsOn: 'ends_on',
          termsDocumentId: 'terms_document_id',
          status: 'status',
        },
        p as Record<string, unknown>,
        { idParam: id, extra: `and row_version = ${Number(ifMatch)}` },
      );
      let n;
      try {
        n = await tx.query(q.sql, q.values);
      } catch (e) {
        throw fkToValidation(e, { terms_document: '/termsDocumentId' });
      }
      if (n.rowCount !== 1) preconditionFailed();
      return this.agreement(tx, ctx, id);
    });
  }

  /** EP-FIN-004 */
  listInstallments(ctx: RequestContext, caseId: string, q: { limit?: string; cursor?: string }): Promise<Page<InstallmentDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const r = await tx.query<InstallmentDto & { sort_key: string }>(RC_CASE, [ctx.tenantId, caseId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) as InstallmentDto[] };
    });
  }

  /** EP-FIN-007 */
  receivables(
    ctx: RequestContext,
    q: { limit?: string; cursor?: string; dueFrom?: string; dueTo?: string; clientId?: string; status?: string },
  ): Promise<Page<InstallmentDto>> {
    const { limit, after } = readPage(q);
    const f = parseBody(
      z.object({
        dueFrom: Day.optional(),
        dueTo: Day.optional(),
        clientId: z.uuid().optional(),
        status: z.enum(['open', 'partially_paid', 'paid', 'overdue', 'canceled', 'written_off']).optional(),
      }),
      { dueFrom: q.dueFrom, dueTo: q.dueTo, clientId: q.clientId, status: q.status },
    );
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<InstallmentDto & { sort_key: string }>(RC_ALL, [
        ctx.tenantId,
        null,
        after?.k ?? null,
        after?.id ?? null,
        limit + 1,
        f.dueFrom ?? null,
        f.dueTo ?? null,
        f.clientId ?? null,
        f.status ?? null,
      ]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(rm) as InstallmentDto[] };
    });
  }

  /** EP-FIN-006: lançamento imutável; estorno referencia o original (mesmo recebível, valor ≤ original). Situação da parcela é derivada da soma. */
  pay(ctx: RequestContext, receivableId: string, key: unknown, raw: unknown): Promise<IdemOutcome<PaymentDto>> {
    const b = parseBody(PayBody, raw);
    const amount = Number(b.amount);
    if (amount === 0) throw fieldError('/amount', 'invalid_amount', 'Valor deve ser diferente de zero');
    if (amount < 0 !== !!b.reversesPaymentId)
      throw fieldError(
        amount < 0 ? '/reversesPaymentId' : '/amount',
        'reversal_mismatch',
        'Estorno exige valor negativo e reversesPaymentId; pagamento exige valor positivo',
      );
    return this.db.inContext(ctx, (tx) =>
      runIdempotent(tx, ctx, { key, required: true, scope: `POST /v1/installments/${receivableId}/payments`, request: b }, async () => {
        const lock = await tx.query<{ amount: string; status: string }>(
          'select amount::text as amount, status::text as status from app.receivables where tenant_id = $1 and id = $2 for update',
          [ctx.tenantId, receivableId],
        );
        const rc = lock.rows[0] ?? notFound();
        if (rc.status === 'canceled' || rc.status === 'written_off') invalidState('Parcela cancelada ou baixada não recebe lançamento');
        if (b.reversesPaymentId) {
          // S6: dinheiro só em numeric no SQL (nunca Number/float). Estorno = valor oposto ao original (0023 payments_rules).
          const o = await tx.query<{ pos: boolean; same: boolean }>(
            'select (amount > 0) as pos, (amount = -$4::numeric) as same from app.payments where tenant_id = $1 and id = $2 and receivable_id = $3',
            [ctx.tenantId, b.reversesPaymentId, receivableId, b.amount],
          );
          const orig = o.rows[0];
          if (!orig || !orig.pos) throw fieldError('/reversesPaymentId', 'payment_not_found', 'Pagamento original inexistente nesta parcela');
          if (!orig.same) throw fieldError('/amount', 'reversal_mismatch', 'Estorno deve ter o valor oposto ao do pagamento original');
          const dup = await tx.query('select 1 from app.payments where tenant_id = $1 and reverses_payment_id = $2', [ctx.tenantId, b.reversesPaymentId]);
          if (dup.rowCount) invalidState('Pagamento já estornado');
        } else {
          const s = await tx.query<{ over: boolean }>(
            'select (coalesce(sum(amount), 0) + $3::numeric > $4::numeric) as over from app.payments where tenant_id = $1 and receivable_id = $2',
            [ctx.tenantId, receivableId, b.amount, rc.amount],
          );
          if (s.rows[0]!.over) throw fieldError('/amount', 'overpayment', 'Pagamento excede o saldo da parcela');
        }
        let id: string;
        try {
          id = (
            await tx.query<{ id: string }>(
              `insert into app.payments (tenant_id, receivable_id, amount, paid_on, method, reference, reverses_payment_id, recorded_by)
               values ($1,$2,$3,$4::date,$5::app.payment_method,$6,$7,$8) returning id`,
              [ctx.tenantId, receivableId, b.amount, b.paidOn, b.method, b.reference ?? null, b.reversesPaymentId ?? null, ctx.membershipId],
            )
          ).rows[0]!.id;
        } catch (e) {
          if (/payments_reversal_uq/.test(String((e as { constraint?: string; message?: string }).constraint ?? (e as Error).message)))
            throw invalidState('Pagamento já estornado');
          throw e;
        }
        await tx.query(
          `update app.receivables r set status = case
             when t.s >= r.amount then 'paid'::app.receivable_status
             when t.s > 0 then 'partially_paid'::app.receivable_status
             when r.due_on < current_date then 'overdue'::app.receivable_status
             else 'open'::app.receivable_status end
           from (select coalesce(sum(amount), 0) as s from app.payments where tenant_id = $1 and receivable_id = $2) t
           where r.tenant_id = $1 and r.id = $2`,
          [ctx.tenantId, receivableId],
        );
        const pay = (await tx.query<PaymentDto>(PAY_ONE, [ctx.tenantId, id])).rows[0]!;
        return { status: 201, body: pay };
      }),
    );
  }
}
