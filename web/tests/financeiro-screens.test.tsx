import './casos-register-css';
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSeed } from '../src/app/domain/seed';
import { ROUTES } from '../src/app/screens/routes';
import { buildFinSeed } from '../src/app/screens/financeiro/store';
import { seedPlan, usageOf, type FinState } from '../src/app/screens/financeiro/logic';
import { CaseFinanceView, PlatformBillingView, PortfolioView, ReceiptCard, type FinActions } from '../src/app/screens/financeiro/screens';
import { registerPayment } from '../src/app/screens/financeiro/logic';

const app = buildSeed();
const fin: FinState = buildFinSeed();
const TODAY = '2026-12-14';
const me = (id: string) => app.members.find((m) => m.id === id);
const actions: FinActions = { createContract: () => assert.fail('não deveria chamar'), pay: () => assert.fail('não deveria chamar'), reverse: () => assert.fail('não deveria chamar') };

function opsHtml(): string {
  return renderToStaticMarkup(<PlatformBillingView tenantName={app.tenant.name} plan={fin.plan} usage={usageOf(app)} invoices={fin.invoices} period="2026-12" canGenerate onGenerate={() => assert.fail('x')} />);
}

describe('rotas do financeiro', () => {
  const mine = ROUTES.filter((r) => r.path.startsWith('/financeiro') || r.path === '/plataforma/faturamento');
  it('registra as três rotas com os papéis certos', () => {
    assert.deepEqual(mine.map((r) => r.path).sort(), ['/financeiro', '/financeiro/casos/:caseId', '/plataforma/faturamento']);
    assert.deepEqual(mine.find((r) => r.path === '/financeiro')!.roles, ['adm', 'adv']);
    assert.deepEqual(mine.find((r) => r.path === '/plataforma/faturamento')!.roles, ['ops']);
  });
});

describe('PAP-OPS vê só agregados em /plataforma/faturamento', () => {
  const html = opsHtml();
  const secrets = [
    ...app.cases.flatMap((c) => [c.title, c.code]),
    ...app.clients.flatMap((c) => [c.name, c.email, c.phone, c.cpfMasked]),
    ...app.members.filter((m) => m.role !== 'ops').map((m) => m.name),
    ...app.documents.map((d) => d.name),
  ];
  it('não renderiza caso, cliente, equipe nem documento', () => {
    assert.ok(secrets.length > 20);
    for (const t of secrets) assert.ok(!html.includes(t), `vazou: ${t}`);
  });
  it('não renderiza nenhum valor de honorário nem recibo', () => {
    for (const c of fin.contracts) {
      assert.ok(!html.includes('Honorários'.concat('·')));
      assert.ok(!html.includes('R$ ' + (c.contractedCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })), 'valor contratado vazou');
    }
    assert.doesNotMatch(html, /REC-\d{4}|Recebimento|Inadimpl/);
  });
  it('mostra plano, contagens, aviso de demonstração e fatura', () => {
    assert.match(html, /Demonstração/);
    assert.match(html, /nenhum pagamento real/);
    assert.match(html, /Casos ativos/);
    assert.match(html, /FAT-0001/);
    assert.match(html, /80%/);
  });
  it('sem cartão e sem promessas proibidas', () => {
    assert.doesNotMatch(html, /número do cartão|cvv|zero retenção|aprovado pela OAB/i);
    assert.doesNotMatch(html, /<input/);
  });
  it('a assinatura da view não aceita AppState nem contratos: só plano, contagens e faturas', () => {
    const src = PlatformBillingView.toString();
    assert.ok(!/contracts|entries|\.cases|\.clients/.test(src));
  });
});

describe('telas do escritório', () => {
  it('carteira para advogado: totais, caso com link, aviso de escopo e sem cartão', () => {
    const html = renderToStaticMarkup(<PortfolioView app={app} fin={fin} me={me('m_adv1')} today={TODAY} actions={actions} />);
    assert.match(html, /R\$ 23\.500,01/); // contratado
    assert.match(html, /href="#\/financeiro\/casos\//);
    assert.match(html, /Em atraso há/);
    assert.match(html, /não recebe, não repassa e não custodia/);
    assert.doesNotMatch(html, /zero retenção|aprovado pela OAB|cartão/i);
  });
  it('apoio e operador não veem a carteira nem o valor', () => {
    for (const id of ['m_apo', 'm_ops']) {
      const html = renderToStaticMarkup(<PortfolioView app={app} fin={fin} me={me(id)} today={TODAY} actions={actions} />);
      assert.match(html, /Sem acesso/);
      assert.ok(!html.includes('23.500,01'));
    }
  });
  it('lançamentos: só a administração vê o botão Estornar', () => {
    const adm = renderToStaticMarkup(<PortfolioView app={app} fin={fin} me={me('m_adm')} today={TODAY} actions={actions} initialTab="lancamentos" />);
    const adv = renderToStaticMarkup(<PortfolioView app={app} fin={fin} me={me('m_adv1')} today={TODAY} actions={actions} initialTab="lancamentos" />);
    assert.match(adm, /Estornar recebimento REC-/);
    assert.doesNotMatch(adv, /Estornar recebimento/);
  });
  it('plano e uso: aviso de 80% para casos ativos e fatura rotulada como demonstração', () => {
    const html = renderToStaticMarkup(<PortfolioView app={app} fin={fin} me={me('m_adm')} today={TODAY} actions={actions} initialTab="plano" />);
    assert.match(html, /Perto do limite \(80%\)/);
    assert.match(html, /role="progressbar"/);
    assert.match(html, /Simulada · Demonstração/);
  });
  it('visão por caso: parcelas, ação de recebimento e caso sem contrato com estado vazio', () => {
    const c1 = app.cases[0]!.id;
    const html = renderToStaticMarkup(<CaseFinanceView app={app} fin={fin} me={me('m_adv1')} caseId={c1} today={TODAY} actions={actions} />);
    assert.match(html, /Registrar recebimento da parcela 3/);
    assert.doesNotMatch(html, /Registrar recebimento da parcela 1"/);
    const none = renderToStaticMarkup(<CaseFinanceView app={app} fin={{ ...fin, contracts: [], entries: [] }} me={me('m_adv1')} caseId={c1} today={TODAY} actions={actions} />);
    assert.match(none, /ainda não tem honorários/);
    assert.match(renderToStaticMarkup(<CaseFinanceView app={app} fin={fin} me={me('m_adv1')} caseId="x" today={TODAY} actions={actions} />), /Caso não encontrado/);
  });
  it('recibo só existe a partir de um ok da regra, e traz o aviso de demonstração', () => {
    const c = fin.contracts[0]!;
    const bad = registerPayment(fin, { caseId: c.caseId, installmentId: c.installments[2]!.id, amountCents: 999_999_99, date: '2026-12-01', method: 'pix' }, { actor: me('m_adv1'), at: '2026-12-14T12:00:00.000Z', knownCaseIds: app.cases.map((x) => x.id) });
    assert.ok(!bad.result.ok);
    const good = registerPayment(fin, { caseId: c.caseId, installmentId: c.installments[2]!.id, amountCents: 10_000, date: '2026-12-01', method: 'pix' }, { actor: me('m_adv1'), at: '2026-12-14T12:00:00.000Z', knownCaseIds: app.cases.map((x) => x.id) });
    assert.ok(good.result.ok);
    const html = renderToStaticMarkup(<ReceiptCard receipt={good.result.value} app={app} />);
    assert.match(html, /Recibo REC-0\d{3}/);
    assert.match(html, /Sem valor fiscal/);
  });
  it('plano padrão não promete nada proibido', () => {
    assert.doesNotMatch(JSON.stringify(seedPlan()), /zero retenção|aprovado pela OAB/i);
  });
});
