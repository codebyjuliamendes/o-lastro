import type { AppState, Case, CaseDocument, DocPage, DocValidation, Fact, FactStatus, RequestItem } from '../../domain/types';
import { verifyEvidence } from '../../domain/rules';
import type { StatusTone } from '../../../components';

/** Lógica pura da área "documentos" (sem React, sem store): testável em node. */

// ---------- rótulos (glossário do doc 09 §15.1: sugerido, conferido, aprovado têm sentidos distintos) ----------

export const VALIDATION_LABEL: Record<DocValidation, { text: string; tone: StatusTone }> = {
  pending: { text: 'Aguardando conferência', tone: 'warning' },
  under_review: { text: 'Em conferência', tone: 'info' },
  approved: { text: 'Documento conferido', tone: 'success' },
  rejected: { text: 'Documento recusado', tone: 'danger' },
  resubmission_requested: { text: 'Reenvio pedido ao cliente', tone: 'danger' },
};

export const FACT_STATUS_LABEL: Record<FactStatus, { text: string; tone: StatusTone }> = {
  suggested: { text: 'Sugerido, não conferido', tone: 'warning' },
  confirmed: { text: 'Conferido', tone: 'success' },
  corrected: { text: 'Corrigido por pessoa', tone: 'success' },
  rejected: { text: 'Rejeitado', tone: 'danger' },
};

export const AI_SEAL = 'Sugestão da IA: confira antes de usar';
export const SOURCE_HELP = 'Esta marcação mostra de qual página do documento a informação foi lida. Ela não garante que o dado esteja correto nem atual. Confira sempre no documento.';

// ---------- fonte (RI-2) ----------

/** Fonte só existe com evidência VERIFICADA em código contra a página citada. */
export function hasVerifiedSource(doc: CaseDocument | undefined, fact: Fact): boolean {
  return verifyEvidence(doc, fact.evidence);
}

/** Rótulo do chip: "Documento · p. N". Sem evidência verificada devolve undefined (o chip vira "Sem fonte"). */
export function sourceLabel(doc: CaseDocument | undefined, fact: Fact): string | undefined {
  if (!doc || !fact.evidence || !hasVerifiedSource(doc, fact)) return undefined;
  return `${doc.name} · p. ${fact.evidence.page}`;
}

/** Campos que ainda esperam conferência humana (apenas "sugerido"). */
export function countAwaitingReview(facts: Fact[]): number {
  return facts.filter((f) => f.status === 'suggested').length;
}

// ---------- inconsistências entre documentos ----------

export interface InconsistencyEntry {
  fact: Fact;
  docName: string;
}
export interface Inconsistency {
  field: string;
  entries: InconsistencyEntry[];
}

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Mesmo campo, em documentos distintos, com valores distintos. Campos rejeitados ou vazios não entram. */
export function findInconsistencies(facts: Fact[], documents: CaseDocument[]): Inconsistency[] {
  const groups = new Map<string, Fact[]>();
  for (const f of facts) {
    if (f.status === 'rejected' || !norm(f.value)) continue;
    const key = norm(f.field);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const out: Inconsistency[] = [];
  for (const list of groups.values()) {
    const docs = new Set(list.map((f) => f.documentId));
    const values = new Set(list.map((f) => norm(f.value)));
    if (docs.size < 2 || values.size < 2) continue;
    out.push({
      field: list[0]!.field,
      entries: list.map((fact) => ({ fact, docName: documents.find((d) => d.id === fact.documentId)?.name ?? 'Documento removido' })),
    });
  }
  return out.sort((a, b) => a.field.localeCompare(b.field, 'pt-BR'));
}

// ---------- visualizador ----------

export interface CitedLine {
  page: DocPage;
  lineIndex: number;
  text: string;
}

/** Localiza a linha citada; undefined se a página ou a linha não existem (nunca inventa trecho). */
export function locateCitedLine(doc: CaseDocument, pageNumber: number, lineIndex: number): CitedLine | undefined {
  const page = doc.pages.find((p) => p.number === pageNumber);
  const text = page?.lines[lineIndex];
  if (!page || text === undefined) return undefined;
  return { page, lineIndex, text };
}

const toInt = (v: string | null): number | null => {
  if (v === null || !/^\d+$/.test(v.trim())) return null;
  return Number(v);
};

export interface ViewerPosition {
  page: number;
  line: number | null;
}

/** ?pagina=N&linha=M. Valores inválidos caem na primeira página, sem destaque (nunca destaca linha que não existe). */
export function parseViewerQuery(params: URLSearchParams, doc: CaseDocument): ViewerPosition {
  const first = doc.pages[0]?.number ?? 1;
  const asked = toInt(params.get('pagina'));
  const page = asked !== null && doc.pages.some((p) => p.number === asked) ? asked : first;
  const line = toInt(params.get('linha'));
  return { page, line: line !== null && locateCitedLine(doc, page, line) ? line : null };
}

export function viewerPath(caseId: string, docId: string, page?: number, line?: number): string {
  const base = `/casos/${caseId}/documentos/${docId}`;
  if (page === undefined) return base;
  return line === undefined ? `${base}?pagina=${page}` : `${base}?pagina=${page}&linha=${line}`;
}

// ---------- fila de conferência (TLA-ADV-005, parte documentos) ----------

export interface QueueItem {
  doc: CaseDocument;
  caseRef: Case;
  clientName: string;
  responsibleName: string;
  daysWaiting: number;
}

export const daysBetween = (fromIso: string, nowIso: string): number => Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(fromIso)) / 86_400_000));

/** Documentos com validação pendente de todos os casos, do mais antigo para o mais novo. */
export function buildQueue(state: AppState, nowIso: string): QueueItem[] {
  const items: QueueItem[] = [];
  for (const doc of state.documents) {
    if (doc.validation !== 'pending' && doc.validation !== 'under_review') continue;
    const caseRef = state.cases.find((c) => c.id === doc.caseId);
    if (!caseRef) continue;
    items.push({
      doc,
      caseRef,
      clientName: state.clients.find((c) => c.id === caseRef.clientId)?.name ?? 'Cliente não encontrado',
      responsibleName: state.members.find((m) => m.id === caseRef.responsibleId)?.name ?? 'Sem responsável',
      daysWaiting: daysBetween(doc.receivedAt, nowIso),
    });
  }
  return items.sort((a, b) => Date.parse(a.doc.receivedAt) - Date.parse(b.doc.receivedAt) || a.doc.id.localeCompare(b.doc.id));
}

// ---------- simulação do envio do cliente (demonstração) ----------

export interface UploadTarget {
  requestId: string;
  item: RequestItem;
  expectedFields: string[];
}

/** Itens do checklist ainda sem documento (pendente ou com reenvio pedido) em solicitações já enviadas. */
export function uploadTargets(state: AppState, caseId: string): UploadTarget[] {
  const c = state.cases.find((x) => x.id === caseId);
  const tpl = c ? state.templates.find((t) => t.id === c.templateId) : undefined;
  const out: UploadTarget[] = [];
  for (const r of state.requests) {
    if (r.caseId !== caseId || !(r.status === 'sent' || r.status === 'partial' || r.status === 'overdue')) continue;
    for (const item of r.items) {
      if (item.status !== 'pending' && item.status !== 'rejected') continue;
      out.push({ requestId: r.id, item, expectedFields: tpl?.checklist.find((k) => k.id === item.checklistItemId)?.expectedFields ?? [] });
    }
  }
  return out;
}

const SAMPLE: Record<string, string> = {
  nome: 'Pessoa Exemplo Sintética',
  cpf: '000.000.099-00',
  'data de nascimento': '01/01/1970',
  nit: '100.00000.99-9',
  endereco: 'Rua Exemplo, 1, Bairro Exemplo, São Luís/MA',
  empregador: 'Empresa Exemplo Ltda',
  'ultimo empregador': 'Empresa Exemplo Ltda',
  'data de admissao': '01/03/2020',
  'data de demissao': '30/06/2026',
  'motivo da rescisao': 'dispensa sem justa causa',
  'valor liquido': 'R$ 1.000,00',
  'tempo de contribuicao': '10 anos 2 meses',
};
const sampleValue = (field: string): string => SAMPLE[field.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()] ?? `Valor sintético de ${field}`;

/** Documento sintético para a demonstração: uma linha "Campo: valor" por campo esperado (a extração do mock lê esse formato). */
export function buildSyntheticPages(itemName: string, expectedFields: string[]): DocPage[] {
  return [{ number: 1, lines: ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', `${itemName} (envio simulado do cliente)`, ...expectedFields.map((f) => `${f}: ${sampleValue(f)}`)] }];
}

export function syntheticFileName(itemName: string): string {
  const slug = itemName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'documento'}-simulado.pdf`;
}

// ---------- filtros e contagens dos campos (conferência) ----------

export type FactFilter = 'todos' | 'a_conferir' | 'conferidos' | 'rejeitados' | 'sem_fonte' | 'baixa_confianca';

export const FACT_FILTER_LABEL: Record<FactFilter, string> = {
  todos: 'Todos',
  a_conferir: 'A conferir',
  conferidos: 'Conferidos por pessoa',
  rejeitados: 'Rejeitados',
  sem_fonte: 'Sem fonte verificada',
  baixa_confianca: 'Baixa confiança',
};

/** Filtro de um campo. `docOf` resolve o documento (para checar a fonte verificada, RI-2). */
export function matchesFilter(f: Fact, filter: FactFilter, doc: CaseDocument | undefined): boolean {
  switch (filter) {
    case 'todos':
      return true;
    case 'a_conferir':
      return f.status === 'suggested';
    case 'conferidos':
      return f.status === 'confirmed' || f.status === 'corrected';
    case 'rejeitados':
      return f.status === 'rejected';
    case 'sem_fonte':
      return !hasVerifiedSource(doc, f);
    case 'baixa_confianca':
      return f.confidence === 'low';
  }
}

export function countByFilter(facts: Fact[], docOf: (f: Fact) => CaseDocument | undefined): Record<FactFilter, number> {
  const out = { todos: 0, a_conferir: 0, conferidos: 0, rejeitados: 0, sem_fonte: 0, baixa_confianca: 0 } as Record<FactFilter, number>;
  for (const f of facts) for (const k of Object.keys(out) as FactFilter[]) if (matchesFilter(f, k, docOf(f))) out[k] += 1;
  return out;
}

/** Próximo (dir=1) ou anterior (dir=-1) campo da lista, circular. Sem atual: o primeiro (ou último). */
export function stepFact(facts: Fact[], currentId: string | null, dir: 1 | -1): Fact | undefined {
  if (facts.length === 0) return undefined;
  const i = facts.findIndex((f) => f.id === currentId);
  if (i < 0) return dir === 1 ? facts[0] : facts[facts.length - 1];
  return facts[(i + dir + facts.length) % facts.length];
}

/** Próximo campo que ainda espera conferência, depois do atual (circular), excluindo o atual. */
export function nextPending(facts: Fact[], currentId: string | null): Fact | undefined {
  const i = facts.findIndex((f) => f.id === currentId);
  for (let k = 1; k <= facts.length; k++) {
    const f = facts[(i + k + facts.length) % facts.length]!;
    if (f.status === 'suggested' && f.id !== currentId) return f;
  }
  return undefined;
}

// ---------- atalhos de teclado da conferência ----------

export type ReviewCommand = 'proximo' | 'anterior' | 'proximo_pendente' | 'confirmar' | 'corrigir' | 'rejeitar' | 'ajuda';

export const SHORTCUTS: { keys: string; command: ReviewCommand; text: string }[] = [
  { keys: 'J', command: 'proximo', text: 'Próximo campo' },
  { keys: 'K', command: 'anterior', text: 'Campo anterior' },
  { keys: 'N', command: 'proximo_pendente', text: 'Próximo campo a conferir' },
  { keys: 'C', command: 'confirmar', text: 'Confirmar o campo aberto (só com fonte verificada). Enter também confirma.' },
  { keys: 'E', command: 'corrigir', text: 'Corrigir o campo aberto' },
  { keys: 'R', command: 'rejeitar', text: 'Rejeitar o campo aberto' },
  { keys: '?', command: 'ajuda', text: 'Mostrar ou esconder os atalhos' },
];

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}

const isTyping = (t: EventTarget | null | undefined): boolean => {
  const el = t as { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null | undefined;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  return typeof el.closest === 'function' && el.closest('[role="dialog"]') !== null;
};

/** Tecla -> comando. Ignora teclas com Ctrl/Cmd/Alt (reservadas ao navegador) e digitação em campos ou diálogos. */
export function commandForKey(e: KeyLike): ReviewCommand | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return undefined;
  if (e.key === '?') return 'ajuda';
  // Enter confirma só fora de controles (num botão ou link, Enter continua ativando o próprio controle).
  if (e.key === 'Enter') {
    const tag = (e.target as { tagName?: string } | null | undefined)?.tagName ?? '';
    return /^(BUTTON|A|SUMMARY)$/.test(tag) ? undefined : 'confirmar';
  }
  return SHORTCUTS.find((s) => s.keys.toLowerCase() === e.key.toLowerCase())?.command;
}
