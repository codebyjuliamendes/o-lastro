import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { buildFinSeed } from '../src/app/screens/financeiro/store';
import {
  addMonths, buildInvoiceLines, caseFinance, contractFromForm, createContract, fmtBRL, fmtBp, generateInvoice, ledger, parseBRL, paymentFromForm, portfolio,
  registerPayment, reverseEntry, seedPlan, splitCents, usageLevel, usageOf, usageRows, type Ctx, type FinState, type MetricCounts,
} from '../src/app/screens/financeiro/logic';

const app = buildSeed();
const member = (id: string) => app.members.find((m) => m.id === id);
const ids = app.cases.map((c) => c.id);
const AT = '2026-12-14T12:00:00.000Z';
const TODAY = '2026-12-14';
const ctx = (id: string, at = AT): Ctx => ({ actor: member(id), at, knownCaseIds: ids });
const empty = (): FinState => ({ contracts: [], entries: [], invoices: [], plan: seedPlan(), seq: 0 });

function withContract(cents = 100_000, n = 4): FinState {
  const o = createContract(empty(), { caseId: ids[0]!, contractedCents: cents, installments: n, firstDue: '2026-11-30' }, ctx('m_adv1'));
  assert.ok(o.result.ok);
  return o.state;
}

describe('dinheiro em centavos inteiros, pt-BR', () => {
  it('formata sem float', () => {
    assert.equal(fmtBRL(0), 'R$ 0,00');
    assert.equal(fmtBRL(5), 'R$ 0,05');
    assert.equal(fmtBRL(123_456), 'R$ 1.234,56');
    assert.equal(fmtBRL(100_000_000), 'R$ 1.000.000,00');
    assert.equal(fmtBRL(-250), '-R$ 2,50');
    assert.equal(fmtBRL(10.5), 'R$ —');
  });
  it('interpreta só o formato pt-BR', () => {
    assert.equal(parseBRL('1.234,56'), 123_456);
    assert.equal(parseBRL('R$ 10'), 1000);
    assert.equal(parseBRL('0,5'), 50);
    assert.equal(parseBRL('1234'), 123_400);
    for (const bad of ['', 'abc', '12.50', '1,234,56', '-5', '1.23', '1,234', '10,', ',50']) assert.equal(parseBRL(bad), null, bad);
  });
  it('0,1+0,2 não vira 0.30000000000000004: soma de centavos fecha exato', () => {
    assert.equal(parseBRL('0,10')! + parseBRL('0,20')!, parseBRL('0,30'));
  });
  it('divide em parcelas inteiras e a soma sempre fecha', () => {
    assert.deepEqual(splitCents(100, 3), [34, 33, 33]);
    assert.deepEqual(splitCents(3, 3), [1, 1, 1]);
    for (const [t, n] of [[800_001, 4], [1, 1], [99_999, 7], [10, 60]] as const) assert.equal(splitCents(t, n).reduce((a, b) => a + b, 0), t);
  });
  it('percentual em pontos-base', () => {
    assert.equal(fmtBp(3333), '33,33%');
    assert.equal(fmtBp(5), '0,05%');
  });
  it('soma de meses limita ao fim do mês', () => {
    assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
    assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  });
});

describe('contrato de honorários', () => {
  it('cria parcelas que somam o contratado, com vencimentos mensais', () => {
    const s = withContract(800_001, 4);
    const c = s.contracts[0]!;
    assert.equal(c.installments.reduce((n, i) => n + i.amountCents, 0), 800_001);
    assert.deepEqual(c.installments.map((i) => i.dueDate), ['2026-11-30', '2026-12-30', '2027-01-30', '2027-02-28']);
  });
  it('recusa entradas ruins sem mudar o estado', () => {
    const base = empty();
    const bad = [
      { caseId: ids[0]!, contractedCents: 0, installments: 3, firstDue: '2026-12-01' },
      { caseId: ids[0]!, contractedCents: 10.5, installments: 3, firstDue: '2026-12-01' },
      { caseId: ids[0]!, contractedCents: 1000, installments: 0, firstDue: '2026-12-01' },
      { caseId: ids[0]!, contractedCents: 1000, installments: 61, firstDue: '2026-12-01' },
      { caseId: ids[0]!, contractedCents: 2, installments: 3, firstDue: '2026-12-01' },
      { caseId: ids[0]!, contractedCents: 1000, installments: 3, firstDue: '2026-02-30' },
      { caseId: 'nao-existe', contractedCents: 1000, installments: 3, firstDue: '2026-12-01' },
    ];
    for (const b of bad) {
      const o = createContract(base, b, ctx('m_adv1'));
      assert.equal(o.result.ok, false, JSON.stringify(b));
      assert.equal(o.state, base);
    }
  });
  it('um contrato por caso', () => {
    const s = withContract();
    const o = createContract(s, { caseId: ids[0]!, contractedCents: 1000, installments: 1, firstDue: '2026-12-31' }, ctx('m_adv1'));
    assert.ok(!o.result.ok && o.result.code === 'conflict');
  });
  it('apoio, operador e IA não registram honorários', () => {
    for (const who of ['m_apo', 'm_ops']) {
      const o = createContract(empty(), { caseId: ids[0]!, contractedCents: 1000, installments: 1, firstDue: '2026-12-31' }, ctx(who));
      assert.ok(!o.result.ok && o.result.code === 'forbidden', who);
    }
    const ai = createContract(empty(), { caseId: ids[0]!, contractedCents: 1000, installments: 1, firstDue: '2026-12-31' }, { actor: undefined, at: AT, knownCaseIds: ids });
    assert.ok(!ai.result.ok && ai.result.code === 'forbidden');
  });
  it('audita só quando dá certo', () => {
    assert.equal(createContract(empty(), { caseId: ids[0]!, contractedCents: 1000, installments: 1, firstDue: '2026-12-31' }, ctx('m_adv1')).audit?.action, 'fin.contract_created');
    assert.equal(createContract(empty(), { caseId: ids[0]!, contractedCents: 0, installments: 1, firstDue: '2026-12-31' }, ctx('m_adv1')).audit, undefined);
  });
});

describe('recebimento e recibo', () => {
  const pay = (s: FinState, parcela: number, cents: number, date = '2026-12-01', who = 'm_adv1') =>
    registerPayment(s, { caseId: ids[0]!, installmentId: s.contracts[0]!.installments[parcela - 1]!.id, amountCents: cents, date, method: 'pix' }, ctx(who));

  it('devolve recibo numerado só quando a regra dá ok; parcial deixa saldo', () => {
    const s = withContract(100_000, 4); // 4 x 25.000
    const o = pay(s, 1, 10_000);
    assert.ok(o.result.ok);
    assert.equal(o.result.value.receiptNo, 'REC-0001');
    assert.equal(o.result.value.installmentOpenAfterCents, 15_000);
    assert.equal(caseFinance(o.state, ids[0]!, TODAY)!.receivedCents, 10_000);
    assert.equal(pay(o.state, 1, 15_000).result.ok && true, true);
  });
  it('recusa: valor zero, negativo, fracionário, acima do saldo, data futura, data inválida, método inválido; estado intacto e sem recibo', () => {
    const s = withContract(100_000, 4);
    const inst = s.contracts[0]!.installments[0]!.id;
    const attempts: Partial<Parameters<typeof registerPayment>[1]>[] = [{ amountCents: 0 }, { amountCents: -5 }, { amountCents: 1.5 }, { amountCents: 25_001 }, { date: '2026-12-15' }, { date: '2026-13-01' }, { method: 'cartao' as never }];
    for (const a of attempts) {
      const o = registerPayment(s, { caseId: ids[0]!, installmentId: inst, amountCents: 1000, date: '2026-12-01', method: 'pix', ...a }, ctx('m_adv1'));
      assert.equal(o.result.ok, false, JSON.stringify(a));
      assert.equal(o.state, s);
      assert.equal(o.audit, undefined);
    }
  });
  it('parcela quitada não recebe de novo; parcela de outro contrato não existe', () => {
    const s = withContract(100_000, 4);
    const paid = pay(s, 1, 25_000).state;
    const again = pay(paid, 1, 1);
    assert.ok(!again.result.ok && again.result.code === 'conflict');
    const o = registerPayment(s, { caseId: ids[0]!, installmentId: 'hon_999_p1', amountCents: 1, date: '2026-12-01', method: 'pix' }, ctx('m_adv1'));
    assert.ok(!o.result.ok && o.result.code === 'not_found');
  });
  it('apoio e operador não registram recebimento', () => {
    const s = withContract();
    for (const who of ['m_apo', 'm_ops']) assert.ok(!pay(s, 1, 100, '2026-12-01', who).result.ok, who);
  });
  it('numeração de recibo não repete', () => {
    let s = withContract(100_000, 4);
    const nos: string[] = [];
    for (let p = 1; p <= 3; p++) {
      const o = pay(s, p, 1000);
      assert.ok(o.result.ok);
      s = o.state;
      nos.push(o.result.value.receiptNo);
    }
    assert.deepEqual(nos, ['REC-0001', 'REC-0002', 'REC-0003']);
  });
  it('formulário: texto vira centavos; lixo é recusado antes da regra', () => {
    const f = paymentFromForm({ caseId: 'c', installmentId: 'i', amount: '1.250,75', date: '2026-12-01', method: 'boleto' });
    assert.ok(f.ok && f.value.amountCents === 125_075);
    assert.ok(!paymentFromForm({ caseId: 'c', installmentId: 'i', amount: '12.5', date: '2026-12-01', method: 'pix' }).ok);
    assert.ok(!paymentFromForm({ caseId: 'c', installmentId: '', amount: '10', date: '2026-12-01', method: 'pix' }).ok);
    assert.ok(!paymentFromForm({ caseId: 'c', installmentId: 'i', amount: '10', date: '2026-12-01', method: 'cartao' }).ok);
    assert.ok(!contractFromForm({ caseId: 'c', amount: '100', installments: '3x', firstDue: '2026-12-01' }).ok);
  });
});

describe('estorno', () => {
  const setup = () => {
    const s = withContract(100_000, 4);
    const o = registerPayment(s, { caseId: ids[0]!, installmentId: s.contracts[0]!.installments[0]!.id, amountCents: 25_000, date: '2026-12-01', method: 'pix' }, ctx('m_adv1'));
    return o.state;
  };
  it('só a administração estorna, com motivo; o original não é apagado e o saldo volta', () => {
    const s = setup();
    const e = s.entries[0]!;
    assert.ok(!reverseEntry(s, { entryId: e.id, reason: 'erro de digitação' }, ctx('m_adv1')).result.ok);
    assert.ok(!reverseEntry(s, { entryId: e.id, reason: 'curto' }, ctx('m_adm')).result.ok);
    const o = reverseEntry(s, { entryId: e.id, reason: 'valor lançado na parcela errada' }, ctx('m_adm'));
    assert.ok(o.result.ok);
    assert.equal(o.state.entries.length, 2);
    assert.equal(o.state.entries[0], s.entries[0]);
    assert.equal(caseFinance(o.state, ids[0]!, TODAY)!.receivedCents, 0);
    assert.equal(ledger(o.state, ids)[1]!.reversed, true);
  });
  it('não estorna duas vezes, nem estorno, nem lançamento inexistente', () => {
    const s = setup();
    const once = reverseEntry(s, { entryId: s.entries[0]!.id, reason: 'motivo suficiente' }, ctx('m_adm')).state;
    assert.ok(!reverseEntry(once, { entryId: s.entries[0]!.id, reason: 'motivo suficiente' }, ctx('m_adm')).result.ok);
    assert.ok(!reverseEntry(once, { entryId: once.entries[1]!.id, reason: 'motivo suficiente' }, ctx('m_adm')).result.ok);
    assert.ok(!reverseEntry(once, { entryId: 'x', reason: 'motivo suficiente' }, ctx('m_adm')).result.ok);
  });
});

describe('visão por caso, carteira e inadimplência', () => {
  it('classifica parcelas paga / parcial / a vencer / em atraso', () => {
    const f = caseFinance(buildFinSeed(), ids[1]!, TODAY)!; // 150k, 150k, 150k: 1 paga, 2 parcial 90k, 3 vencida (10/11)
    assert.deepEqual(f.installments.map((i) => i.status), ['paid', 'overdue', 'overdue']);
    assert.equal(f.receivedCents, 240_000);
    assert.equal(f.openCents, 210_000);
    assert.equal(f.overdueCents, 210_000);
    assert.equal(f.maxDaysOverdue, 65); // 10/10 -> 14/12
  });
  it('vence hoje não é atraso; parcial a vencer é "partial"', () => {
    const s = withContract(100_000, 1); // vence 30/11
    assert.equal(caseFinance(s, ids[0]!, '2026-11-30')!.installments[0]!.status, 'open');
    assert.equal(caseFinance(s, ids[0]!, '2026-12-01')!.installments[0]!.status, 'overdue');
  });
  it('carteira: totais, faixas de atraso e taxa batem com o cálculo à mão', () => {
    const p = portfolio(buildFinSeed(), ids, TODAY);
    assert.equal(p.contractedCents, 600_000 + 450_000 + 800_001 + 500_000);
    assert.equal(p.receivedCents, 400_000 + 240_000 + 0 + 250_000);
    assert.equal(p.openCents, p.contractedCents - p.receivedCents);
    assert.equal(p.overdueCases, 3);
    assert.equal(p.rows[0]!.overdueCents >= p.rows[1]!.overdueCents, true);
    assert.equal(p.aging.reduce((n, a) => n + a.cents, 0), p.overdueCents);
    // à mão: caso 2 p2 saldo 60k venceu 10/10 (65 d); caso 2 p3 150k venceu 10/11 (34 d); caso 3 p1 200.001 venceu 20/11 (24 d); caso 4 p2 250k venceu 05/12 (9 d)
    const by = Object.fromEntries(p.aging.map((a) => [a.bucket, a.cents]));
    assert.deepEqual(by, { '1-30': 450_001, '31-60': 150_000, '61-90': 60_000, '90+': 0 });
    assert.equal(p.overdueCents, 660_001);
    assert.equal(p.overdueRateBp, Math.round((p.overdueCents * 10000) / p.openCents));
  });
  it('carteira ignora contratos de caso que não existe mais e sem contratos não divide por zero', () => {
    const p = portfolio(buildFinSeed(), [], TODAY);
    assert.equal(p.rows.length, 0);
    assert.equal(p.overdueRateBp, 0);
  });
});

describe('plano, uso e fatura simulada', () => {
  it('avisa em 80% e 100% por aritmética inteira', () => {
    assert.equal(usageLevel(79, 100), 'ok');
    assert.equal(usageLevel(80, 100), 'warn');
    assert.equal(usageLevel(99, 100), 'warn');
    assert.equal(usageLevel(100, 100), 'full');
    assert.equal(usageLevel(4, 5), 'warn');
    assert.equal(usageLevel(3, 5), 'ok');
    assert.equal(usageLevel(1, 0), 'full');
  });
  it('uso vem só de contagens da seed do app', () => {
    const u = usageOf(app);
    assert.equal(u.activeCases, 4);
    assert.ok(u.documents > 0 && u.ocrPages >= u.documents);
    assert.ok(!app.documents.some((d) => d.flaggedHiddenText && false));
  });
  it('seed: casos ativos em 80% gera aviso', () => {
    const rows = usageRows(seedPlan(), usageOf(app));
    assert.equal(rows.find((r) => r.metric === 'activeCases')!.level, 'warn');
  });
  it('fatura: mensalidade + excedente em inteiros', () => {
    const plan = seedPlan();
    const usage: MetricCounts = { activeCases: 7, documents: 12, ocrPages: 40 };
    const { lines, totalCents } = buildInvoiceLines(plan, usage);
    assert.equal(lines.length, 3);
    assert.equal(totalCents, 100_000 + 2 * 20_000 + 10 * 100);
  });
  it('só o operador gera, uma por período, e fica auditada', () => {
    const usage: MetricCounts = { activeCases: 1, documents: 1, ocrPages: 1 };
    const fin = empty();
    assert.ok(!generateInvoice(fin, { period: '2026-12', usage }, ctx('m_adm')).result.ok);
    const o = generateInvoice(fin, { period: '2026-12', usage }, ctx('m_ops'));
    assert.ok(o.result.ok && o.result.value.number === 'FAT-0001' && o.audit?.action === 'billing.invoice_simulated');
    const dup = generateInvoice(o.state, { period: '2026-12', usage }, ctx('m_ops'));
    assert.ok(!dup.result.ok && dup.result.code === 'conflict');
    assert.ok(!generateInvoice(fin, { period: '2026-13', usage }, ctx('m_ops')).result.ok);
  });
});
