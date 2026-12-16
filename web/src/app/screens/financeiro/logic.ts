import { fail, ok, type Result } from '../../domain/rules';
import type { AppState, Member } from '../../domain/types';

/**
 * Lógica PURA do financeiro (honorários do escritório + plano/uso da plataforma). MOCK: nenhum pagamento real,
 * sem provedor, sem dado de cartão. Valores SEMPRE em centavos inteiros (nunca float). Datas de vencimento 'YYYY-MM-DD'.
 * Regras `(fin, input) => Outcome`: só gravam se `result.ok`; o recibo só existe depois do ok (a UI o exibe a partir do valor retornado).
 * Escritório (adm, adv) vê honorários. Operador (ops) vê SÓ plano, contagens de uso e faturas: nunca caso, cliente ou valor de honorário.
 */

// ---------- tipos ----------

export type PayMethod = 'pix' | 'transferencia' | 'boleto' | 'dinheiro';
export const PAY_METHODS: PayMethod[] = ['pix', 'transferencia', 'boleto', 'dinheiro'];
export const METHOD_LABEL: Record<PayMethod, string> = { pix: 'Pix', transferencia: 'Transferência', boleto: 'Boleto', dinheiro: 'Dinheiro' };

export interface Installment {
  id: string;
  number: number;
  dueDate: string;
  amountCents: number;
}

export interface FeeContract {
  id: string;
  caseId: string;
  contractedCents: number;
  installments: Installment[];
  createdAt: string;
  createdById: string;
}

/** Lançamento append-only. Estorno é um novo lançamento que aponta o original (nada é apagado). Valor sempre positivo. */
export interface Entry {
  id: string;
  caseId: string;
  installmentId: string;
  kind: 'payment' | 'reversal';
  amountCents: number;
  /** Instante do registro. */
  at: string;
  /** Data efetiva do recebimento/estorno, 'YYYY-MM-DD'. */
  date: string;
  method?: PayMethod;
  receiptNo?: string;
  reverses?: string;
  reason?: string;
  byId: string;
}

export type Metric = 'activeCases' | 'documents' | 'ocrPages';
export type MetricCounts = Record<Metric, number>;
export const METRICS: Metric[] = ['activeCases', 'documents', 'ocrPages'];
export const METRIC_LABEL: Record<Metric, string> = { activeCases: 'Casos ativos', documents: 'Documentos processados', ocrPages: 'Páginas de OCR' };

export interface PlanDef {
  /** Texto sintético do plano (sem preço de mercado presumido). */
  name: string;
  description: string;
  monthlyCents: number;
  limits: MetricCounts;
  /** Excedente por unidade acima do limite, em centavos. */
  overageCents: MetricCounts;
}

export interface InvoiceLine {
  label: string;
  quantity: number;
  unitCents: number;
  amountCents: number;
}

export interface Invoice {
  id: string;
  number: string;
  /** 'YYYY-MM' */
  period: string;
  lines: InvoiceLine[];
  totalCents: number;
  usage: MetricCounts;
  status: 'simulada';
  createdAt: string;
  createdById: string;
}

export interface FinState {
  contracts: FeeContract[];
  entries: Entry[];
  invoices: Invoice[];
  plan: PlanDef;
  seq: number;
}

export interface AuditInfo {
  action: string;
  objectType: string;
  objectId: string;
  summary: string;
}

export interface FinOutcome<T = void> {
  state: FinState;
  result: Result<T>;
  audit?: AuditInfo;
}

const same = <T>(state: FinState, result: Result<T>): FinOutcome<T> => ({ state, result });

// ---------- dinheiro (centavos inteiros, pt-BR) ----------

const isCents = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/** 123456 -> "R$ 1.234,56". Só aritmética inteira. */
export function fmtBRL(cents: number): string {
  if (!isCents(cents)) return 'R$ —';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const reais = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cc = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}R$ ${reais},${cc}`;
}

/** "1.234,56" | "1234,5" | "1234" -> centavos. Aceita só formato pt-BR; ponto decimal ("12.50") é recusado (ambíguo). */
export function parseBRL(input: string): number | null {
  const t = input.trim().replace(/^R\$\s*/, '');
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(t)) return null;
  const [int = '', dec = ''] = t.split(',');
  const reais = Number(int.replace(/\./g, ''));
  const cents = reais * 100 + Number(dec.padEnd(2, '0') || '0');
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Percentual a partir de pontos-base inteiros: 3333 -> "33,33%". */
export function fmtBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(Math.abs(bp % 100)).padStart(2, '0');
  return `${whole},${frac}%`;
}

const bpOf = (part: number, whole: number): number => (whole <= 0 ? 0 : Math.round((part * 10000) / whole));

/** Divide em n parcelas inteiras; o resto (centavos) vai uma a uma para as primeiras parcelas. A soma fecha exatamente. */
export function splitCents(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const rest = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

// ---------- datas ----------

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const toUtc = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};

export const daysBetween = (fromIso: string, toIso: string): number => Math.round((toUtc(toIso) - toUtc(fromIso)) / 86_400_000);

/** Soma meses mantendo o dia, limitado ao último dia do mês (31/jan + 1 mês = 28/fev). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const idx = m - 1 + months;
  const ny = y + Math.floor(idx / 12);
  const nm = ((idx % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export const todayOf = (at: string): string => at.slice(0, 10);
export const fmtDay = (iso: string): string => iso.split('-').reverse().join('/');

// ---------- permissões ----------

const active = (m: Member | undefined): m is Member => !!m && m.active;
/** Honorários: só advogado e administração. Apoio e operador não. IA nunca (não é Member). */
export const canManageFees = (m: Member | undefined): boolean => active(m) && (m.role === 'adm' || m.role === 'adv');
/** Estorno é mais sensível: só administração. */
export const canReverse = (m: Member | undefined): boolean => active(m) && m.role === 'adm';
export const canBilling = (m: Member | undefined): boolean => active(m) && m.role === 'ops';

// ---------- derivados ----------

export type InstallmentStatus = 'paid' | 'partial' | 'open' | 'overdue';
export const INSTALLMENT_LABEL: Record<InstallmentStatus, string> = { paid: 'Paga', partial: 'Paga em parte', open: 'A vencer', overdue: 'Em atraso' };

export interface InstallmentView extends Installment {
  paidCents: number;
  openCents: number;
  status: InstallmentStatus;
  daysOverdue: number;
}

export function paidOf(entries: Entry[], installmentId: string): number {
  let n = 0;
  for (const e of entries) if (e.installmentId === installmentId) n += e.kind === 'payment' ? e.amountCents : -e.amountCents;
  return n;
}

export function reversedIds(entries: Entry[]): Set<string> {
  return new Set(entries.filter((e) => e.kind === 'reversal' && e.reverses).map((e) => e.reverses!));
}

export function installmentView(entries: Entry[], inst: Installment, today: string): InstallmentView {
  const paid = paidOf(entries, inst.id);
  const open = Math.max(0, inst.amountCents - paid);
  const late = open > 0 && inst.dueDate < today;
  const status: InstallmentStatus = open === 0 ? 'paid' : late ? 'overdue' : paid > 0 ? 'partial' : 'open';
  return { ...inst, paidCents: paid, openCents: open, status, daysOverdue: late ? daysBetween(inst.dueDate, today) : 0 };
}

export interface CaseFinance {
  caseId: string;
  contractId: string;
  contractedCents: number;
  receivedCents: number;
  openCents: number;
  overdueCents: number;
  maxDaysOverdue: number;
  nextDue?: string;
  installments: InstallmentView[];
}

export function caseFinance(fin: FinState, caseId: string, today: string): CaseFinance | null {
  const c = fin.contracts.find((x) => x.caseId === caseId);
  if (!c) return null;
  const installments = c.installments.map((i) => installmentView(fin.entries, i, today));
  const received = installments.reduce((n, i) => n + i.paidCents, 0);
  const open = installments.reduce((n, i) => n + i.openCents, 0);
  const overdue = installments.filter((i) => i.status === 'overdue').reduce((n, i) => n + i.openCents, 0);
  const upcoming = installments.filter((i) => i.openCents > 0 && i.dueDate >= today).map((i) => i.dueDate).sort()[0];
  return {
    caseId,
    contractId: c.id,
    contractedCents: c.contractedCents,
    receivedCents: received,
    openCents: open,
    overdueCents: overdue,
    maxDaysOverdue: installments.reduce((n, i) => Math.max(n, i.daysOverdue), 0),
    nextDue: upcoming,
    installments,
  };
}

export type AgingBucket = '1-30' | '31-60' | '61-90' | '90+';
export const AGING_ORDER: AgingBucket[] = ['1-30', '31-60', '61-90', '90+'];
export const AGING_LABEL: Record<AgingBucket, string> = { '1-30': '1 a 30 dias', '31-60': '31 a 60 dias', '61-90': '61 a 90 dias', '90+': 'Mais de 90 dias' };
export const bucketOf = (days: number): AgingBucket => (days <= 30 ? '1-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+');

export interface Portfolio {
  rows: CaseFinance[];
  contractedCents: number;
  receivedCents: number;
  openCents: number;
  overdueCents: number;
  overdueCases: number;
  /** vencido ÷ saldo em aberto, em pontos-base (inteiro). */
  overdueRateBp: number;
  aging: { bucket: AgingBucket; label: string; cents: number; installments: number }[];
}

/** Carteira: só casos que existem (`caseIds`) e têm contrato. Ordenada por vencido (maior primeiro), depois por saldo. */
export function portfolio(fin: FinState, caseIds: string[], today: string): Portfolio {
  const known = new Set(caseIds);
  const rows = fin.contracts
    .filter((c) => known.has(c.caseId))
    .map((c) => caseFinance(fin, c.caseId, today)!)
    .sort((a, b) => b.overdueCents - a.overdueCents || b.openCents - a.openCents);
  const sum = (f: (r: CaseFinance) => number) => rows.reduce((n, r) => n + f(r), 0);
  const aging = AGING_ORDER.map((bucket) => ({ bucket, label: AGING_LABEL[bucket], cents: 0, installments: 0 }));
  for (const r of rows)
    for (const i of r.installments)
      if (i.status === 'overdue') {
        const slot = aging.find((a) => a.bucket === bucketOf(i.daysOverdue))!;
        slot.cents += i.openCents;
        slot.installments += 1;
      }
  const open = sum((r) => r.openCents);
  const overdue = sum((r) => r.overdueCents);
  return {
    rows,
    contractedCents: sum((r) => r.contractedCents),
    receivedCents: sum((r) => r.receivedCents),
    openCents: open,
    overdueCents: overdue,
    overdueCases: rows.filter((r) => r.overdueCents > 0).length,
    overdueRateBp: bpOf(overdue, open),
    aging,
  };
}

// ---------- honorários: regras ----------

export interface Ctx {
  actor: Member | undefined;
  at: string;
  /** Casos que existem no escritório (lidos do appStore, somente leitura). */
  knownCaseIds: string[];
}

export interface CreateContractInput {
  caseId: string;
  contractedCents: number;
  installments: number;
  /** Vencimento da 1ª parcela. */
  firstDue: string;
}

export function createContract(fin: FinState, input: CreateContractInput, ctx: Ctx): FinOutcome<FeeContract> {
  if (!canManageFees(ctx.actor)) return same(fin, fail('forbidden', 'Só advogado ou administração registra honorários.'));
  if (!ctx.knownCaseIds.includes(input.caseId)) return same(fin, fail('not_found', 'Caso não encontrado.'));
  if (fin.contracts.some((c) => c.caseId === input.caseId)) return same(fin, fail('conflict', 'Este caso já tem contrato de honorários.'));
  if (!isCents(input.contractedCents) || input.contractedCents <= 0) return same(fin, fail('invalid', 'Informe um valor contratado maior que zero.'));
  if (!Number.isInteger(input.installments) || input.installments < 1 || input.installments > 60) return same(fin, fail('invalid', 'O número de parcelas deve ficar entre 1 e 60.'));
  if (input.contractedCents < input.installments) return same(fin, fail('invalid', 'O valor não pode ser menor que 1 centavo por parcela.'));
  if (!isIsoDate(input.firstDue)) return same(fin, fail('invalid', 'Informe uma data de primeiro vencimento válida.'));
  const seq = fin.seq + 1;
  const amounts = splitCents(input.contractedCents, input.installments);
  const contract: FeeContract = {
    id: `hon_${seq}`,
    caseId: input.caseId,
    contractedCents: input.contractedCents,
    installments: amounts.map((amountCents, i) => ({ id: `hon_${seq}_p${i + 1}`, number: i + 1, dueDate: addMonths(input.firstDue, i), amountCents })),
    createdAt: ctx.at,
    createdById: ctx.actor!.id,
  };
  return {
    state: { ...fin, seq, contracts: [...fin.contracts, contract] },
    result: ok(contract),
    audit: { action: 'fin.contract_created', objectType: 'case', objectId: input.caseId, summary: `Honorários contratados: ${fmtBRL(input.contractedCents)} em ${input.installments}x` },
  };
}

export interface PaymentInput {
  caseId: string;
  installmentId: string;
  amountCents: number;
  /** Data do recebimento 'YYYY-MM-DD'. */
  date: string;
  method: PayMethod;
}

export interface Receipt {
  receiptNo: string;
  entryId: string;
  caseId: string;
  installmentNumber: number;
  amountCents: number;
  date: string;
  method: PayMethod;
  byId: string;
  /** Saldo em aberto da parcela depois deste recebimento. */
  installmentOpenAfterCents: number;
  /** Aviso fixo: recibo de demonstração, sem valor fiscal. */
  notice: string;
}

export const RECEIPT_NOTICE = 'Recibo sintético de demonstração. Sem valor fiscal e sem movimentação real de dinheiro.';

export function registerPayment(fin: FinState, input: PaymentInput, ctx: Ctx): FinOutcome<Receipt> {
  if (!canManageFees(ctx.actor)) return same(fin, fail('forbidden', 'Só advogado ou administração registra recebimentos.'));
  const contract = fin.contracts.find((c) => c.caseId === input.caseId);
  if (!contract) return same(fin, fail('not_found', 'Este caso não tem contrato de honorários.'));
  const inst = contract.installments.find((i) => i.id === input.installmentId);
  if (!inst) return same(fin, fail('not_found', 'Parcela não encontrada neste contrato.'));
  if (!isCents(input.amountCents) || input.amountCents <= 0) return same(fin, fail('invalid', 'Informe um valor maior que zero.'));
  if (!PAY_METHODS.includes(input.method)) return same(fin, fail('invalid', 'Forma de pagamento inválida.'));
  if (!isIsoDate(input.date)) return same(fin, fail('invalid', 'Informe uma data de recebimento válida.'));
  if (input.date > todayOf(ctx.at)) return same(fin, fail('invalid', 'A data do recebimento não pode ser futura.'));
  const open = inst.amountCents - paidOf(fin.entries, inst.id);
  if (open <= 0) return same(fin, fail('conflict', 'Esta parcela já está quitada.'));
  if (input.amountCents > open) return same(fin, fail('invalid', `O valor excede o saldo da parcela (${fmtBRL(open)}).`));
  const seq = fin.seq + 1;
  const receiptNo = `REC-${String(fin.entries.filter((e) => e.kind === 'payment').length + 1).padStart(4, '0')}`;
  const entry: Entry = { id: `lan_${seq}`, caseId: input.caseId, installmentId: inst.id, kind: 'payment', amountCents: input.amountCents, at: ctx.at, date: input.date, method: input.method, receiptNo, byId: ctx.actor!.id };
  const receipt: Receipt = {
    receiptNo,
    entryId: entry.id,
    caseId: input.caseId,
    installmentNumber: inst.number,
    amountCents: input.amountCents,
    date: input.date,
    method: input.method,
    byId: entry.byId,
    installmentOpenAfterCents: open - input.amountCents,
    notice: RECEIPT_NOTICE,
  };
  return {
    state: { ...fin, seq, entries: [...fin.entries, entry] },
    result: ok(receipt),
    audit: { action: 'fin.payment_registered', objectType: 'case', objectId: input.caseId, summary: `Recebimento ${receiptNo}: ${fmtBRL(input.amountCents)} na parcela ${inst.number} (${METHOD_LABEL[input.method]})` },
  };
}

export const MIN_REVERSAL_REASON = 10;

export function reverseEntry(fin: FinState, input: { entryId: string; reason: string }, ctx: Ctx): FinOutcome {
  if (!canReverse(ctx.actor)) return same(fin, fail('forbidden', 'Só a administração estorna lançamentos.'));
  const e = fin.entries.find((x) => x.id === input.entryId);
  if (!e) return same(fin, fail('not_found', 'Lançamento não encontrado.'));
  if (e.kind !== 'payment') return same(fin, fail('invalid', 'Só um recebimento pode ser estornado.'));
  if (reversedIds(fin.entries).has(e.id)) return same(fin, fail('conflict', 'Este lançamento já foi estornado.'));
  const reason = input.reason.trim();
  if (reason.length < MIN_REVERSAL_REASON) return same(fin, fail('invalid', `Explique o motivo do estorno (mínimo ${MIN_REVERSAL_REASON} caracteres).`));
  const seq = fin.seq + 1;
  const rev: Entry = { id: `lan_${seq}`, caseId: e.caseId, installmentId: e.installmentId, kind: 'reversal', amountCents: e.amountCents, at: ctx.at, date: todayOf(ctx.at), reverses: e.id, reason, byId: ctx.actor!.id };
  return {
    state: { ...fin, seq, entries: [...fin.entries, rev] },
    result: ok(undefined),
    audit: { action: 'fin.payment_reversed', objectType: 'case', objectId: e.caseId, summary: `Estorno de ${e.receiptNo ?? e.id}: ${fmtBRL(e.amountCents)}` },
  };
}

/** Texto de formulário -> entrada da regra. Os campos chegam como string da UI; a regra revalida tudo. */
export function paymentFromForm(f: { caseId: string; installmentId: string; amount: string; date: string; method: string }): Result<PaymentInput> {
  const cents = parseBRL(f.amount);
  if (cents === null) return fail('invalid', 'Valor inválido. Use o formato 1.234,56.');
  if (!f.installmentId) return fail('invalid', 'Escolha a parcela.');
  if (!PAY_METHODS.includes(f.method as PayMethod)) return fail('invalid', 'Escolha a forma de pagamento.');
  return ok({ caseId: f.caseId, installmentId: f.installmentId, amountCents: cents, date: f.date, method: f.method as PayMethod });
}

export function contractFromForm(f: { caseId: string; amount: string; installments: string; firstDue: string }): Result<CreateContractInput> {
  const cents = parseBRL(f.amount);
  if (cents === null) return fail('invalid', 'Valor inválido. Use o formato 1.234,56.');
  if (!/^\d+$/.test(f.installments.trim())) return fail('invalid', 'Número de parcelas inválido.');
  return ok({ caseId: f.caseId, contractedCents: cents, installments: Number(f.installments), firstDue: f.firstDue });
}

/** Lançamentos de um caso (ou todos), mais recentes primeiro, com marca de estornado. */
export function ledger(fin: FinState, caseIds: string[], caseId?: string): (Entry & { reversed: boolean })[] {
  const known = new Set(caseIds);
  const rev = reversedIds(fin.entries);
  return fin.entries
    .filter((e) => known.has(e.caseId) && (!caseId || e.caseId === caseId))
    .map((e) => ({ ...e, reversed: rev.has(e.id) }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id.localeCompare(a.id)));
}

// ---------- plano, uso e fatura simulada (plataforma) ----------

/** Só CONTAGENS. É a única coisa do escritório que o operador enxerga. */
export function usageOf(app: AppState): MetricCounts {
  const docs = app.documents.filter((d) => !d.flaggedHiddenText);
  return { activeCases: app.cases.filter((c) => c.stage !== 'closed').length, documents: docs.length, ocrPages: docs.reduce((n, d) => n + d.pages.length, 0) };
}

export type UsageLevel = 'ok' | 'warn' | 'full';
export const LEVEL_LABEL: Record<UsageLevel, string> = { ok: 'Dentro do limite', warn: 'Perto do limite (80%)', full: 'Limite atingido' };

/** 80% e 100% por aritmética inteira (sem float). Limite 0 conta como atingido. */
export function usageLevel(used: number, limit: number): UsageLevel {
  if (limit <= 0) return 'full';
  if (used * 100 >= limit * 100) return 'full';
  if (used * 100 >= limit * 80) return 'warn';
  return 'ok';
}

export const usagePct = (used: number, limit: number): number => (limit <= 0 ? 100 : Math.floor((used * 100) / limit));

export interface UsageRow {
  metric: Metric;
  label: string;
  used: number;
  limit: number;
  pct: number;
  level: UsageLevel;
  over: number;
}

export function usageRows(plan: PlanDef, usage: MetricCounts): UsageRow[] {
  return METRICS.map((metric) => ({ metric, label: METRIC_LABEL[metric], used: usage[metric], limit: plan.limits[metric], pct: usagePct(usage[metric], plan.limits[metric]), level: usageLevel(usage[metric], plan.limits[metric]), over: Math.max(0, usage[metric] - plan.limits[metric]) }));
}

/** Política ao exceder (REQ-PAG-004): nada é interrompido nem perdido; o excedente entra na fatura. */
export const OVERAGE_POLICY = 'Ao passar do limite, o processamento continua e nenhum documento recebido é perdido. O excedente entra na fatura do período.';

export function buildInvoiceLines(plan: PlanDef, usage: MetricCounts): { lines: InvoiceLine[]; totalCents: number } {
  const lines: InvoiceLine[] = [{ label: `Mensalidade do plano (${plan.name})`, quantity: 1, unitCents: plan.monthlyCents, amountCents: plan.monthlyCents }];
  for (const m of METRICS) {
    const over = Math.max(0, usage[m] - plan.limits[m]);
    if (over > 0) lines.push({ label: `Excedente: ${METRIC_LABEL[m].toLowerCase()}`, quantity: over, unitCents: plan.overageCents[m], amountCents: over * plan.overageCents[m] });
  }
  return { lines, totalCents: lines.reduce((n, l) => n + l.amountCents, 0) };
}

export function generateInvoice(fin: FinState, input: { period: string; usage: MetricCounts }, ctx: Pick<Ctx, 'actor' | 'at'>): FinOutcome<Invoice> {
  if (!canBilling(ctx.actor)) return same(fin, fail('forbidden', 'Só a plataforma gera a fatura simulada.'));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)) return same(fin, fail('invalid', 'Período inválido. Use AAAA-MM.'));
  if (fin.invoices.some((i) => i.period === input.period)) return same(fin, fail('conflict', 'Já existe fatura simulada para este período.'));
  const seq = fin.seq + 1;
  const { lines, totalCents } = buildInvoiceLines(fin.plan, input.usage);
  const invoice: Invoice = { id: `fat_${seq}`, number: `FAT-${String(fin.invoices.length + 1).padStart(4, '0')}`, period: input.period, lines, totalCents, usage: { ...input.usage }, status: 'simulada', createdAt: ctx.at, createdById: ctx.actor!.id };
  return {
    state: { ...fin, seq, invoices: [...fin.invoices, invoice] },
    result: ok(invoice),
    audit: { action: 'billing.invoice_simulated', objectType: 'invoice', objectId: invoice.id, summary: `Fatura simulada ${invoice.number} (${input.period}): ${fmtBRL(totalCents)}` },
  };
}

export const fmtPeriod = (p: string): string => `${p.slice(5, 7)}/${p.slice(0, 4)}`;

export const DEMO_LABEL = 'Demonstração';
export const NO_PAYMENT_NOTE = 'Demonstração: nenhum pagamento real é feito, não há provedor de cobrança e nenhum dado de cartão é pedido ou guardado.';
export const FEES_SCOPE_NOTE = 'Controle interno do escritório. A plataforma não recebe, não repassa e não custodia valores de honorários.';
export const LICENSE_NOTE = 'Licença de software com preço fixo. Implantação e serviço jurídico são contratados à parte.';

/** Plano de demonstração (texto e valores sintéticos; não é preço de mercado nem proposta comercial). */
export function seedPlan(): PlanDef {
  return {
    name: 'Plano de demonstração',
    description: 'Texto sintético para a demonstração. Valores e franquias são exemplos configuráveis, não oferta.',
    monthlyCents: 100_000,
    limits: { activeCases: 5, documents: 12, ocrPages: 30 },
    overageCents: { activeCases: 20_000, documents: 500, ocrPages: 100 },
  };
}
