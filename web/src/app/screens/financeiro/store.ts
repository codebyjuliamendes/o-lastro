import { buildSeed } from '../../domain/seed';
import { appStore } from '../../domain/store';
import { currentMember, type Result } from '../../domain/rules';
import { SliceStore, auditVia } from '../../domain/slice';
import {
  seedPlan,
  createContract,
  registerPayment,
  type Ctx,
  type FinOutcome,
  type FinState,
} from './logic';

/** Estado próprio do financeiro (chave exclusiva). Dados SINTÉTICOS; valores em centavos inteiros. */
export const FIN_KEY = 'lastro.mock.financeiro.v1';

const SEED_AT = '2026-12-14T12:00:00.000Z';

/** Seed construída pelas próprias regras (falha alto se alguma recusar), sobre os 4 casos da seed do app. */
export function buildFinSeed(): FinState {
  const app = buildSeed();
  const adv1 = app.members.find((m) => m.id === 'm_adv1');
  const adv2 = app.members.find((m) => m.id === 'm_adv2');
  const ids = app.cases.map((c) => c.id);
  const ctx = (actor: typeof adv1, at: string): Ctx => ({ actor, at, knownCaseIds: ids });
  let fin: FinState = { contracts: [], entries: [], invoices: [], plan: seedPlan(), seq: 0 };

  const step = <T>(label: string, o: FinOutcome<T>): T => {
    if (!o.result.ok) throw new Error(`seed financeiro: ${label}: ${o.result.message}`);
    fin = o.state;
    return o.result.value;
  };
  const contract = (caseIdx: number, cents: number, n: number, firstDue: string, actor: typeof adv1) =>
    step(`contrato ${caseIdx}`, createContract(fin, { caseId: ids[caseIdx]!, contractedCents: cents, installments: n, firstDue }, ctx(actor, '2026-09-01T12:00:00.000Z')));
  const pay = (caseIdx: number, parcela: number, cents: number, date: string, method: 'pix' | 'boleto' | 'transferencia', actor: typeof adv1) => {
    const c = fin.contracts.find((x) => x.caseId === ids[caseIdx])!;
    step(`recebimento ${caseIdx}/${parcela}`, registerPayment(fin, { caseId: ids[caseIdx]!, installmentId: c.installments[parcela - 1]!.id, amountCents: cents, date, method }, ctx(actor, `${date}T15:00:00.000Z`)));
  };

  // Caso 1: em dia (2 de 3 pagas, a terceira vence amanhã).
  contract(0, 600_000, 3, '2026-10-15', adv1);
  pay(0, 1, 200_000, '2026-10-14', 'pix', adv1);
  pay(0, 2, 200_000, '2026-11-15', 'pix', adv1);
  // Caso 2: parcela 2 paga em parte, parcela 3 em atraso.
  contract(1, 450_000, 3, '2026-09-10', adv2);
  pay(1, 1, 150_000, '2026-09-10', 'boleto', adv2);
  pay(1, 2, 90_000, '2026-10-12', 'transferencia', adv2);
  // Caso 3: nada recebido, 1ª parcela em atraso.
  contract(2, 800_001, 4, '2026-11-20', adv1);
  // Caso 4: 1ª paga, 2ª em atraso.
  contract(3, 500_000, 2, '2026-11-05', adv2);
  pay(3, 1, 250_000, '2026-11-05', 'pix', adv2);

  // Uma fatura simulada de período anterior, para a lista nunca nascer vazia.
  fin = {
    ...fin,
    seq: fin.seq + 1,
    invoices: [
      { id: `fat_${fin.seq + 1}`, number: 'FAT-0001', period: '2026-11', lines: [{ label: `Mensalidade do plano (${fin.plan.name})`, quantity: 1, unitCents: fin.plan.monthlyCents, amountCents: fin.plan.monthlyCents }], totalCents: fin.plan.monthlyCents, usage: { activeCases: 3, documents: 8, ocrPages: 20 }, status: 'simulada', createdAt: SEED_AT, createdById: 'm_ops' },
    ],
  };
  return fin;
}

export const finStore = new SliceStore<FinState>(FIN_KEY, buildFinSeed);

/** Executa uma regra sobre o estado atual. Só grava (e audita, RI-5) se a regra devolveu ok; o chamador exibe o recibo a partir do valor. */
export function finAct<T>(fn: (fin: FinState, ctx: Ctx) => FinOutcome<T>, store: SliceStore<FinState> = finStore): Result<T> {
  const app = appStore.getState();
  const at = new Date().toISOString();
  const o = fn(store.getState(), { actor: currentMember(app), at, knownCaseIds: app.cases.map((c) => c.id) });
  if (o.result.ok) {
    store.set(o.state);
    if (o.audit) auditVia({ ...o.audit, at });
  }
  return o.result;
}
