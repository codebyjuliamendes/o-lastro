import { useMemo, useState, type ReactNode } from 'react';
import { Button, StatusBadge, type StatusTone } from '../../../components';
import { currentMember, type Result } from '../../domain/rules';
import { useSlice } from '../../domain/slice';
import { useApp } from '../../domain/store';
import type { AppState, Case, Member } from '../../domain/types';
import { Link } from '../../router';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, Tabs } from '../../../components';
import {
  DEMO_LABEL,
  FEES_SCOPE_NOTE,
  INSTALLMENT_LABEL,
  LEVEL_LABEL,
  LICENSE_NOTE,
  METHOD_LABEL,
  MIN_REVERSAL_REASON,
  NO_PAYMENT_NOTE,
  OVERAGE_POLICY,
  PAY_METHODS,
  addMonths,
  buildInvoiceLines,
  canBilling,
  canManageFees,
  canReverse,
  caseFinance,
  contractFromForm,
  createContract,
  generateInvoice,
  registerPayment,
  reverseEntry,
  fmtBRL,
  fmtBp,
  fmtDay,
  fmtPeriod,
  ledger,
  paymentFromForm,
  portfolio,
  splitCents,
  todayOf,
  usageOf,
  usageRows,
  parseBRL,
  type CaseFinance,
  type CreateContractInput,
  type Entry,
  type FeeContract,
  type FinState,
  type InstallmentStatus,
  type InstallmentView,
  type Invoice,
  type MetricCounts,
  type PayMethod,
  type PaymentInput,
  type PlanDef,
  type Receipt,
  type UsageLevel,
} from './logic';
import { finAct, finStore } from './store';

/** Telas do financeiro. Views recebem dados e ações por props (testáveis sem DOM); os conectores no fim ligam ao estado. */

export interface FinActions {
  createContract(input: CreateContractInput): Result<FeeContract>;
  pay(input: PaymentInput): Result<Receipt>;
  reverse(entryId: string, reason: string): Result;
}

export const realActions: FinActions = {
  createContract: (input) => finAct((fin, ctx) => createContract(fin, input, ctx)),
  pay: (input) => finAct((fin, ctx) => registerPayment(fin, input, ctx)),
  reverse: (entryId, reason) => finAct((fin, ctx) => reverseEntry(fin, { entryId, reason }, ctx)),
};

const STATUS_TONE: Record<InstallmentStatus, StatusTone> = { paid: 'success', partial: 'info', open: 'neutral', overdue: 'danger' };
const LEVEL_TONE: Record<UsageLevel, StatusTone> = { ok: 'success', warn: 'warning', full: 'danger' };

const memberName = (app: AppState, id: string): string => app.members.find((m) => m.id === id)?.name ?? 'Sistema';
const caseOf = (app: AppState, id: string): Case | undefined => app.cases.find((c) => c.id === id);
const clientName = (app: AppState, c: Case | undefined): string => app.clients.find((x) => x.id === c?.clientId)?.name ?? '—';

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'danger' | 'success' }) {
  return (
    <div className="fin-kpi">
      <span className="app-sub">{label}</span>
      <span className={['fin-kpi__value', tone && `fin-kpi__value--${tone}`].filter(Boolean).join(' ')}>{value}</span>
      {hint && <span className="app-hint">{hint}</span>}
    </div>
  );
}

function How({ children, label = 'Como funciona' }: { children: ReactNode; label?: string }) {
  return (
    <details className="fin-how">
      <summary>{label}</summary>
      <div className="fin-how__body">{children}</div>
    </details>
  );
}

function Money({ cents, strong }: { cents: number; strong?: boolean }) {
  return <span className={['fin-num', strong && 'fin-num--strong'].filter(Boolean).join(' ')}>{fmtBRL(cents)}</span>;
}

/** Barra empilhada recebido / a vencer / vencido, com alternativa textual (a tabela ao lado traz os mesmos números). */
function SplitBar({ f }: { f: CaseFinance }) {
  const total = f.contractedCents || 1;
  const pct = (n: number) => `${Math.floor((n * 10000) / total) / 100}%`;
  const notDue = f.openCents - f.overdueCents;
  return (
    <div className="fin-split" role="img" aria-label={`Recebido ${fmtBRL(f.receivedCents)}, a vencer ${fmtBRL(notDue)}, vencido ${fmtBRL(f.overdueCents)}`}>
      <span className="fin-split__ok" style={{ width: pct(f.receivedCents) }} />
      <span className="fin-split__open" style={{ width: pct(notDue) }} />
      <span className="fin-split__late" style={{ width: pct(f.overdueCents) }} />
    </div>
  );
}

function CaseStatus({ f }: { f: CaseFinance }) {
  if (f.overdueCents > 0) return <StatusBadge tone="danger">Em atraso há {f.maxDaysOverdue} {f.maxDaysOverdue === 1 ? 'dia' : 'dias'}</StatusBadge>;
  if (f.openCents === 0) return <StatusBadge tone="success">Quitado</StatusBadge>;
  return <StatusBadge tone="info">Em dia</StatusBadge>;
}

// ---------- diálogos de dinheiro (confirmação + recibo só após ok) ----------

export function ReceiptCard({ receipt, app }: { receipt: Receipt; app: AppState }) {
  const c = caseOf(app, receipt.caseId);
  return (
    <section className="fin-receipt" aria-label={`Recibo ${receipt.receiptNo}`}>
      <p className="fin-receipt__tag">{DEMO_LABEL} · recibo sintético</p>
      <h3 className="app-h2">Recibo {receipt.receiptNo}</h3>
      <dl className="fin-dl">
        <dt>Caso</dt>
        <dd>{c ? `${c.code} · ${c.title}` : receipt.caseId}</dd>
        <dt>Parcela</dt>
        <dd>{receipt.installmentNumber}</dd>
        <dt>Valor recebido</dt>
        <dd><Money cents={receipt.amountCents} strong /></dd>
        <dt>Data</dt>
        <dd>{fmtDay(receipt.date)}</dd>
        <dt>Forma</dt>
        <dd>{METHOD_LABEL[receipt.method]}</dd>
        <dt>Saldo da parcela</dt>
        <dd><Money cents={receipt.installmentOpenAfterCents} /></dd>
        <dt>Registrado por</dt>
        <dd>{memberName(app, receipt.byId)}</dd>
      </dl>
      <p className="app-hint">{receipt.notice}</p>
    </section>
  );
}

export function PaymentDialog({ app, caseId, installments, initialInstallmentId, today, actions, onClose }: { app: AppState; caseId: string; installments: InstallmentView[]; initialInstallmentId?: string; today: string; actions: FinActions; onClose: () => void }) {
  const payable = installments.filter((i) => i.openCents > 0);
  const first = payable.find((i) => i.id === initialInstallmentId) ?? payable[0];
  const [installmentId, setInstallmentId] = useState(first?.id ?? '');
  const [amount, setAmount] = useState(first ? fmtBRL(first.openCents).slice(3) : '');
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<PayMethod>('pix');
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const chosen = payable.find((i) => i.id === installmentId);
  const parsed = parseBRL(amount);

  const pick = (id: string) => {
    setInstallmentId(id);
    const i = payable.find((x) => x.id === id);
    if (i) setAmount(fmtBRL(i.openCents).slice(3));
    setError(null);
  };
  const confirm = () => {
    const form = paymentFromForm({ caseId, installmentId, amount, date, method });
    if (!form.ok) return setError(form.message);
    const r = actions.pay(form.value);
    if (!r.ok) return setError(r.message);
    setError(null);
    setReceipt(r.value);
  };

  return (
    <Dialog
      open
      title={receipt ? 'Recebimento registrado' : 'Registrar recebimento'}
      onClose={onClose}
      footer={receipt ? <Button onClick={onClose}>Fechar</Button> : <ConfirmFooter onCancel={onClose} onConfirm={confirm} confirmLabel="Confirmar recebimento" disabled={!chosen} />}
    >
      {receipt ? (
        <div role="status">
          <ReceiptCard receipt={receipt} app={app} />
        </div>
      ) : payable.length === 0 ? (
        <Notice tone="info">Todas as parcelas deste caso estão quitadas.</Notice>
      ) : (
        <div className="app-stack">
          <Notice tone="warning">Ato com consequência: o recebimento entra na carteira, gera recibo e fica na trilha. Para desfazer, só por estorno da administração.</Notice>
          <Field label="Parcela">
            {(id) => (
              <select id={id} className="app-select" value={installmentId} onChange={(e) => pick(e.target.value)}>
                {payable.map((i) => (
                  <option key={i.id} value={i.id}>
                    {`Parcela ${i.number} · vence ${fmtDay(i.dueDate)} · saldo ${fmtBRL(i.openCents)}`}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Valor recebido (R$)" hint={chosen ? `Saldo da parcela: ${fmtBRL(chosen.openCents)}. Pode ser pagamento parcial.` : undefined} error={error && /valor|Valor/.test(error) ? error : undefined}>
            {(id) => <input id={id} className="app-input" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <div className="app-row">
            <Field label="Data do recebimento">{(id) => <input id={id} className="app-input" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            <Field label="Forma">
              {(id) => (
                <select id={id} className="app-select" value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
                  {PAY_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {parsed !== null && chosen && <p className="app-sub">Você vai registrar {fmtBRL(parsed)} na parcela {chosen.number}.</p>}
          {error && !/valor|Valor/.test(error) && <Notice tone="danger" live>{error}</Notice>}
        </div>
      )}
    </Dialog>
  );
}

export function ReverseDialog({ entry, app, actions, onClose }: { entry: Entry; app: AppState; actions: FinActions; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const confirm = () => {
    const r = actions.reverse(entry.id, reason);
    if (!r.ok) return setError(r.message);
    setDone(true);
  };
  return (
    <Dialog open title={done ? 'Estorno registrado' : 'Estornar recebimento'} onClose={onClose} footer={done ? <Button onClick={onClose}>Fechar</Button> : <ConfirmFooter onCancel={onClose} onConfirm={confirm} confirmLabel="Confirmar estorno" />}>
      {done ? (
        <div role="status">
          <Notice tone="success">Estorno de {entry.receiptNo} registrado. O recebimento original continua na trilha; a parcela voltou a ter saldo.</Notice>
        </div>
      ) : (
        <div className="app-stack">
          <Notice tone="warning">
            Estorno de {entry.receiptNo} ({fmtBRL(entry.amountCents)}, {fmtDay(entry.date)}, caso {caseOf(app, entry.caseId)?.code ?? entry.caseId}). O lançamento original não é apagado.
          </Notice>
          <Field label="Motivo do estorno" hint={`Mínimo ${MIN_REVERSAL_REASON} caracteres.`} error={error ?? undefined}>
            {(id) => <textarea id={id} className="app-textarea" value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </div>
      )}
    </Dialog>
  );
}

export function ContractDialog({ cases, fixedCaseId, app, today, actions, onClose }: { cases: Case[]; fixedCaseId?: string; app: AppState; today: string; actions: FinActions; onClose: () => void }) {
  const [caseId, setCaseId] = useState(fixedCaseId ?? cases[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [n, setN] = useState('3');
  const [firstDue, setFirstDue] = useState(addMonths(today, 1));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<FeeContract | null>(null);
  const cents = parseBRL(amount);
  const count = /^\d+$/.test(n) ? Number(n) : 0;
  const preview = cents !== null && count >= 1 && count <= 60 && cents >= count ? splitCents(cents, count) : null;
  const confirm = () => {
    const f = contractFromForm({ caseId, amount, installments: n, firstDue });
    if (!f.ok) return setError(f.message);
    const r = actions.createContract(f.value);
    if (!r.ok) return setError(r.message);
    setDone(r.value);
  };
  return (
    <Dialog open title={done ? 'Honorários registrados' : 'Registrar honorários do caso'} onClose={onClose} footer={done ? <Button onClick={onClose}>Fechar</Button> : <ConfirmFooter onCancel={onClose} onConfirm={confirm} confirmLabel="Registrar honorários" disabled={cases.length === 0} />}>
      {done ? (
        <div role="status">
          <Notice tone="success">
            {fmtBRL(done.contractedCents)} em {done.installments.length}x registrados para o caso {caseOf(app, done.caseId)?.code}.
          </Notice>
        </div>
      ) : (
        <div className="app-stack">
          <Notice tone="info">{FEES_SCOPE_NOTE}</Notice>
          {!fixedCaseId && (
            <Field label="Caso">
              {(id) => (
                <select id={id} className="app-select" value={caseId} onChange={(e) => setCaseId(e.target.value)}>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>{`${c.code} · ${c.title}`}</option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <Field label="Valor contratado (R$)" hint="Formato 1.234,56">
            {(id) => <input id={id} className="app-input" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <div className="app-row">
            <Field label="Parcelas (1 a 60)">{(id) => <input id={id} className="app-input" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} />}</Field>
            <Field label="Primeiro vencimento">{(id) => <input id={id} className="app-input" type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />}</Field>
          </div>
          {preview && (
            <p className="app-sub">
              {preview.length}x de {fmtBRL(preview[preview.length - 1]!)}
              {preview[0] !== preview[preview.length - 1] ? ` (a diferença de centavos fica nas primeiras parcelas: ${fmtBRL(preview[0]!)})` : ''}
            </p>
          )}
          {error && <Notice tone="danger" live>{error}</Notice>}
        </div>
      )}
    </Dialog>
  );
}

// ---------- tabelas ----------

function InstallmentsTable({ rows, canPay, onPay }: { rows: InstallmentView[]; canPay: boolean; onPay: (i: InstallmentView) => void }) {
  return (
    <div className="fin-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
      <table className="app-table">
        <caption className="fin-sr">Parcelas do contrato de honorários</caption>
        <thead>
          <tr>
            <th scope="col">Parcela</th>
            <th scope="col">Vencimento</th>
            <th scope="col" className="fin-r">Valor</th>
            <th scope="col">Situação</th>
            {canPay && <th scope="col"><span className="fin-sr">Ação</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((i) => (
            <tr key={i.id}>
              <td>{i.number}</td>
              <td>{fmtDay(i.dueDate)}</td>
              <td className="fin-r">
                <Money cents={i.amountCents} strong />
                <div className="app-hint">Recebido <Money cents={i.paidCents} /> · saldo <Money cents={i.openCents} /></div>
              </td>
              <td><StatusBadge tone={STATUS_TONE[i.status]}>{i.status === 'overdue' ? `${INSTALLMENT_LABEL.overdue} (${i.daysOverdue} d)` : INSTALLMENT_LABEL[i.status]}</StatusBadge></td>
              {canPay && (
                <td>
                  {i.openCents > 0 && (
                    <Button variant="secondary" onClick={() => onPay(i)} aria-label={`Registrar recebimento da parcela ${i.number}`}>
                      Receber
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LedgerTable({ app, entries, onReverse }: { app: AppState; entries: (Entry & { reversed: boolean })[]; onReverse?: (e: Entry) => void }) {
  if (entries.length === 0) return <EmptyState title="Nenhum lançamento ainda" hint="Recebimentos e estornos aparecem aqui." />;
  return (
    <div className="fin-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
      <table className="app-table">
        <caption className="fin-sr">Lançamentos de honorários</caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Caso</th>
            <th scope="col">Lançamento</th>
            <th scope="col" className="fin-r">Valor</th>
            <th scope="col">Situação</th>
            {onReverse && <th scope="col"><span className="fin-sr">Ação</span></th>}
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>
                {fmtDay(e.date)}
                <div className="app-hint">{e.receiptNo ?? '—'}</div>
              </td>
              <td>{caseOf(app, e.caseId)?.code ?? e.caseId}</td>
              <td>
                {e.kind === 'payment' ? 'Recebimento' : 'Estorno'}
                <div className="app-hint">{e.method ? METHOD_LABEL[e.method] : '—'} · por {memberName(app, e.byId)}</div>
              </td>
              <td className="fin-r">{e.kind === 'reversal' ? '−' : ''}<Money cents={e.amountCents} /></td>
              <td>{e.reversed ? <StatusBadge tone="warning">Estornado</StatusBadge> : e.kind === 'reversal' ? <span title={e.reason}>{e.reason}</span> : <StatusBadge tone="success">Válido</StatusBadge>}</td>
              {onReverse && (
                <td>
                  {e.kind === 'payment' && !e.reversed && (
                    <Button variant="ghost" onClick={() => onReverse(e)} aria-label={`Estornar recebimento ${e.receiptNo}`}>
                      Estornar
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- plano e uso ----------

export function UsagePanel({ plan, usage }: { plan: PlanDef; usage: MetricCounts }) {
  const rows = usageRows(plan, usage);
  const worst = rows.filter((r) => r.level === 'full');
  return (
    <div className="app-stack">
      {worst.map((r) => (
        <Notice key={r.metric} tone="danger" live>
          {`${r.label}: limite do plano atingido (${r.used} de ${r.limit}). ${OVERAGE_POLICY}`}
        </Notice>
      ))}
      <ul className="fin-usage">
        {rows.map((r) => (
          <li key={r.metric} className="fin-usage__row">
            <div className="app-row fin-usage__head">
              <strong>{r.label}</strong>
              <span className="fin-num">{r.used} de {r.limit} ({r.pct}%)</span>
              <StatusBadge tone={LEVEL_TONE[r.level]}>{LEVEL_LABEL[r.level]}</StatusBadge>
            </div>
            <div className={`app-meter fin-meter fin-meter--${r.level}`} role="progressbar" aria-label={r.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, r.pct)} aria-valuetext={`${r.used} de ${r.limit}`}>
              <span style={{ width: `${Math.min(100, r.pct)}%` }} />
            </div>
            {r.over > 0 && <span className="app-hint">{r.over} acima do limite · {fmtBRL(r.over * plan.overageCents[r.metric])} de excedente estimado</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PlanCard({ plan }: { plan: PlanDef }) {
  return (
    <Card title={`${plan.name} · ${DEMO_LABEL}`}>
      <p className="app-sub">{plan.description} Mensalidade de referência: {fmtBRL(plan.monthlyCents)}.</p>
      <How label="Sobre a licença">
        <p className="app-sub">{LICENSE_NOTE}</p>
      </How>
    </Card>
  );
}

export function InvoiceTable({ invoices }: { invoices: Invoice[] }) {
  if (invoices.length === 0) return <EmptyState title="Nenhuma fatura simulada" hint="Faturas de demonstração aparecem aqui." />;
  return (
    <div className="fin-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
      <table className="app-table">
        <caption className="fin-sr">Faturas simuladas</caption>
        <thead>
          <tr>
            <th scope="col">Fatura</th>
            <th scope="col">Itens</th>
            <th scope="col" className="fin-r">Total</th>
            <th scope="col">Situação</th>
          </tr>
        </thead>
        <tbody>
          {[...invoices].reverse().map((i) => (
            <tr key={i.id}>
              <td>
                {i.number}
                <div className="app-hint">{fmtPeriod(i.period)}</div>
              </td>
              <td>
                <details className="fin-inline">
                  <summary>{i.lines.length} {i.lines.length === 1 ? 'item' : 'itens'}</summary>
                  <ul className="fin-lines">
                    {i.lines.map((l) => (
                      <li key={l.label}>{l.quantity > 1 ? `${l.quantity} × ` : ''}{l.label}: {fmtBRL(l.amountCents)}</li>
                    ))}
                  </ul>
                </details>
              </td>
              <td className="fin-r"><Money cents={i.totalCents} strong /></td>
              <td><StatusBadge tone="info">Simulada · {DEMO_LABEL}</StatusBadge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- /financeiro: carteira ----------

type Tab = 'carteira' | 'lancamentos' | 'plano';

export interface PortfolioViewProps {
  app: AppState;
  fin: FinState;
  me: Member | undefined;
  today: string;
  actions: FinActions;
  initialTab?: Tab;
}

export function PortfolioView({ app, fin, me, today, actions, initialTab = 'carteira' }: PortfolioViewProps) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [contractOpen, setContractOpen] = useState(false);
  const [reversing, setReversing] = useState<Entry | null>(null);
  const caseIds = app.cases.map((c) => c.id);
  const p = useMemo(() => portfolio(fin, caseIds, today), [fin, app.cases, today]);
  const withContract = new Set(p.rows.map((r) => r.caseId));
  const without = app.cases.filter((c) => !withContract.has(c.id));
  const manage = canManageFees(me);
  const entries = ledger(fin, caseIds);
  const usage = usageOf(app);

  if (!manage) return <EmptyState title="Sem acesso ao financeiro" hint="Honorários são vistos só por advogados e pela administração do escritório." />;

  return (
    <>
      <PageHeader
        title="Financeiro"
        subtitle="Honorários por caso e carteira do escritório."
        actions={
          without.length > 0 ? (
            <Button onClick={() => setContractOpen(true)}>Registrar honorários</Button>
          ) : undefined
        }
      />
      <How>
        <p className="app-sub">{FEES_SCOPE_NOTE}</p>
      </How>
      <div className="fin-kpis">
        <Kpi label="Contratado" value={fmtBRL(p.contractedCents)} hint={`${p.rows.length} ${p.rows.length === 1 ? 'caso' : 'casos'}`} />
        <Kpi label="Recebido" value={fmtBRL(p.receivedCents)} tone="success" />
        <Kpi label="Em aberto" value={fmtBRL(p.openCents)} />
        <Kpi label="Vencido" value={fmtBRL(p.overdueCents)} tone={p.overdueCents > 0 ? 'danger' : undefined} hint={p.openCents > 0 ? `${fmtBp(p.overdueRateBp)} do em aberto · ${p.overdueCases} ${p.overdueCases === 1 ? 'caso' : 'casos'}` : 'Sem saldo em aberto'} />
      </div>
      <Tabs<Tab>
        label="Áreas do financeiro"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'carteira', label: 'Carteira', badge: p.rows.length },
          { id: 'lancamentos', label: 'Lançamentos', badge: entries.length },
          { id: 'plano', label: 'Plano e uso' },
        ]}
      />
      {tab === 'carteira' && (
        <div role="tabpanel" aria-label="Carteira" className="app-stack">
          {p.rows.length === 0 ? (
            <EmptyState title="Nenhum honorário registrado" hint="Registre o valor e as parcelas de um caso." action={without.length > 0 ? <Button onClick={() => setContractOpen(true)}>Registrar honorários</Button> : undefined} />
          ) : (
            <>
              <div className="fin-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
                <table className="app-table">
                  <caption className="fin-sr">Honorários por caso, mais atrasados primeiro</caption>
                  <thead>
                    <tr>
                      <th scope="col">Caso</th>
                      <th scope="col">Recebimento</th>
                      <th scope="col" className="fin-r">Em aberto</th>
                      <th scope="col">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map((r) => {
                      const c = caseOf(app, r.caseId);
                      return (
                        <tr key={r.caseId}>
                          <td>
                            <Link to={`/financeiro/casos/${r.caseId}`}>{c?.code ?? r.caseId}</Link>
                            <div className="app-hint">{c?.title} · {clientName(app, c)}</div>
                          </td>
                          <td className="fin-bar">
                            <SplitBar f={r} />
                            <div className="app-hint">de <Money cents={r.contractedCents} /></div>
                          </td>
                          <td className="fin-r">
                            <Money cents={r.openCents} strong />
                            {r.nextDue && <div className="app-hint">vence {fmtDay(r.nextDue)}</div>}
                          </td>
                          <td><CaseStatus f={r} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="app-hint fin-legend">
                <span className="fin-dot fin-dot--ok" /> Recebido <span className="fin-dot fin-dot--open" /> A vencer <span className="fin-dot fin-dot--late" /> Vencido
              </p>
              {p.overdueCents > 0 && (
                <How label="Inadimplência por tempo de atraso">
                  <table className="app-table">
                    <caption className="fin-sr">Saldo vencido por faixa de atraso</caption>
                    <thead>
                      <tr>
                        <th scope="col">Faixa</th>
                        <th scope="col" className="fin-r">Parcelas</th>
                        <th scope="col" className="fin-r">Saldo vencido</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.aging.map((a) => (
                        <tr key={a.bucket}>
                          <td>{a.label}</td>
                          <td className="fin-r">{a.installments}</td>
                          <td className="fin-r"><Money cents={a.cents} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </How>
              )}
            </>
          )}
          {without.length > 0 && (
            <How label={`Casos sem honorários registrados (${without.length})`}>
              <ul className="fin-plain">
                {without.map((c) => (
                  <li key={c.id}>{c.code} · {c.title}</li>
                ))}
              </ul>
            </How>
          )}
        </div>
      )}
      {tab === 'lancamentos' && (
        <div role="tabpanel" aria-label="Lançamentos">
          <LedgerTable app={app} entries={entries} onReverse={canReverse(me) ? setReversing : undefined} />
        </div>
      )}
      {tab === 'plano' && (
        <div role="tabpanel" aria-label="Plano e uso" className="app-stack">
          <PlanCard plan={fin.plan} />
          <Card title="Uso do plano">
            <UsagePanel plan={fin.plan} usage={usage} />
          </Card>
          <Card title="Faturas simuladas">
            <InvoiceTable invoices={fin.invoices} />
          </Card>
          <p className="app-hint">{NO_PAYMENT_NOTE}</p>
        </div>
      )}
      {contractOpen && <ContractDialog cases={without} app={app} today={today} actions={actions} onClose={() => setContractOpen(false)} />}
      {reversing && <ReverseDialog entry={reversing} app={app} actions={actions} onClose={() => setReversing(null)} />}
    </>
  );
}

// ---------- /financeiro/casos/:caseId ----------

export function CaseFinanceView({ app, fin, me, caseId, today, actions }: { app: AppState; fin: FinState; me: Member | undefined; caseId: string; today: string; actions: FinActions }) {
  const [pay, setPay] = useState<{ installmentId?: string } | null>(null);
  const [contractOpen, setContractOpen] = useState(false);
  const [reversing, setReversing] = useState<Entry | null>(null);
  const c = caseOf(app, caseId);
  if (!canManageFees(me)) return <EmptyState title="Sem acesso ao financeiro" hint="Honorários são vistos só por advogados e pela administração do escritório." />;
  if (!c) return <EmptyState title="Caso não encontrado" action={<Link to="/financeiro">Voltar ao financeiro</Link>} />;
  const f = caseFinance(fin, caseId, today);
  const entries = ledger(fin, [caseId], caseId);
  return (
    <>
      <PageHeader
        title={`Honorários · ${c.code}`}
        subtitle={
          <>
            {c.title} · {clientName(app, c)} · <Link to="/financeiro">Carteira</Link> · <Link to={`/casos/${c.id}`}>Abrir caso</Link>
          </>
        }
        actions={f && f.openCents > 0 ? <Button onClick={() => setPay({})}>Registrar recebimento</Button> : undefined}
      />
      {!f ? (
        <EmptyState title="Este caso ainda não tem honorários registrados" hint="Registre o valor contratado e as parcelas para acompanhar o recebimento." action={<Button onClick={() => setContractOpen(true)}>Registrar honorários</Button>} />
      ) : (
        <>
          <div className="fin-kpis">
            <Kpi label="Contratado" value={fmtBRL(f.contractedCents)} />
            <Kpi label="Recebido" value={fmtBRL(f.receivedCents)} tone="success" />
            <Kpi label="Em aberto" value={fmtBRL(f.openCents)} />
            <Kpi label="Vencido" value={fmtBRL(f.overdueCents)} tone={f.overdueCents > 0 ? 'danger' : undefined} hint={f.overdueCents > 0 ? `${f.maxDaysOverdue} dias na parcela mais antiga` : undefined} />
          </div>
          <Card title="Parcelas">
            <InstallmentsTable rows={f.installments} canPay onPay={(i) => setPay({ installmentId: i.id })} />
          </Card>
          <How label={`Lançamentos do caso (${entries.length})`}>
            <LedgerTable app={app} entries={entries} onReverse={canReverse(me) ? setReversing : undefined} />
          </How>
        </>
      )}
      {pay && f && <PaymentDialog app={app} caseId={caseId} installments={f.installments} initialInstallmentId={pay.installmentId} today={today} actions={actions} onClose={() => setPay(null)} />}
      {contractOpen && <ContractDialog cases={[c]} fixedCaseId={c.id} app={app} today={today} actions={actions} onClose={() => setContractOpen(false)} />}
      {reversing && <ReverseDialog entry={reversing} app={app} actions={actions} onClose={() => setReversing(null)} />}
    </>
  );
}

// ---------- /plataforma/faturamento (ops: SÓ plano, contagens e faturas) ----------

/**
 * Recebe APENAS plano, contagens e faturas. Não recebe AppState nem contratos de honorários: o operador não vê conteúdo
 * (caso, cliente, documento, valor de honorário). A estrutura das props é a primeira trava; o teste a confirma na saída.
 */
export function PlatformBillingView({ tenantName, plan, usage, invoices, period, canGenerate, onGenerate }: { tenantName: string; plan: PlanDef; usage: MetricCounts; invoices: Invoice[]; period: string; canGenerate: boolean; onGenerate: (period: string) => Result<Invoice> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Invoice | null>(null);
  const preview = buildInvoiceLines(plan, usage);
  const exists = invoices.some((i) => i.period === period);
  const close = () => {
    setOpen(false);
    setError(null);
    setMade(null);
  };
  const confirm = () => {
    const r = onGenerate(period);
    if (!r.ok) return setError(r.message);
    setMade(r.value);
  };
  return (
    <>
      <PageHeader title="Faturamento do escritório" subtitle={`Escritório: ${tenantName} · ${DEMO_LABEL}`} actions={canGenerate ? <Button onClick={() => setOpen(true)} disabled={exists} aria-describedby={exists ? 'fin-exists' : undefined}>Gerar fatura simulada</Button> : undefined} />
      {exists && <span id="fin-exists" className="app-hint">Já existe fatura simulada para {fmtPeriod(period)}.</span>}
      <How>
        <p className="app-sub">Esta área mostra apenas plano, contagens de uso e faturas simuladas. Casos, clientes, documentos e honorários do escritório não aparecem aqui.</p>
        <p className="app-sub">{NO_PAYMENT_NOTE}</p>
      </How>
      <PlanCard plan={plan} />
      <Card title="Uso no período (contagens)">
        <UsagePanel plan={plan} usage={usage} />
      </Card>
      <Card title={`Prévia da fatura de ${fmtPeriod(period)} (simulada)`}>
        <p><strong>Total: <Money cents={preview.totalCents} strong /></strong></p>
        <How label="Ver itens da prévia">
          <ul className="fin-lines">
            {preview.lines.map((l) => (
              <li key={l.label}>{l.quantity > 1 ? `${l.quantity} × ` : ''}{l.label}: {fmtBRL(l.amountCents)}</li>
            ))}
          </ul>
        </How>
      </Card>
      <Card title="Faturas simuladas">
        <InvoiceTable invoices={invoices} />
      </Card>
      {open && (
        <Dialog open title={made ? 'Fatura simulada gerada' : 'Gerar fatura simulada'} onClose={close} footer={made ? <Button onClick={close}>Fechar</Button> : <ConfirmFooter onCancel={close} onConfirm={confirm} confirmLabel="Gerar fatura simulada" />}>
          {made ? (
            <div role="status" className="app-stack">
              <Notice tone="success">Fatura {made.number} de {fmtPeriod(made.period)} gerada: {fmtBRL(made.totalCents)}.</Notice>
              <p className="app-hint">{NO_PAYMENT_NOTE}</p>
            </div>
          ) : (
            <div className="app-stack">
              <Notice tone="warning">{NO_PAYMENT_NOTE}</Notice>
              <p>Gerar a fatura de {fmtPeriod(period)} no total de <strong>{fmtBRL(preview.totalCents)}</strong>? O uso do período é congelado nela e o ato fica na trilha.</p>
              {error && <Notice tone="danger" live>{error}</Notice>}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

// ---------- conectores ----------

const nowIso = (): string => new Date().toISOString();

function Gate({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  if (!allowed) return <EmptyState title="Sem acesso" hint="Esta área não está disponível para o seu papel." />;
  return <>{children}</>;
}

export function FinanceiroScreen() {
  const { state: app } = useApp();
  const fin = useSlice(finStore);
  const me = currentMember(app);
  return (
    <Gate allowed={canManageFees(me)}>
      <PortfolioView app={app} fin={fin} me={me} today={todayOf(nowIso())} actions={realActions} />
    </Gate>
  );
}

export function FinanceiroCasoScreen({ caseId }: { caseId: string }) {
  const { state: app } = useApp();
  const fin = useSlice(finStore);
  const me = currentMember(app);
  return (
    <Gate allowed={canManageFees(me)}>
      <CaseFinanceView app={app} fin={fin} me={me} caseId={caseId} today={todayOf(nowIso())} actions={realActions} />
    </Gate>
  );
}

export function FaturamentoPlataformaScreen() {
  const { state: app } = useApp();
  const fin = useSlice(finStore);
  const me = currentMember(app);
  const usage = usageOf(app);
  const period = nowIso().slice(0, 7);
  return (
    <Gate allowed={canBilling(me)}>
      <PlatformBillingView
        tenantName={app.tenant.name}
        plan={fin.plan}
        usage={usage}
        invoices={fin.invoices}
        period={period}
        canGenerate
        onGenerate={(p) => finAct((f, ctx) => generateInvoice(f, { period: p, usage }, ctx))}
      />
    </Gate>
  );
}
