import type { AppState, Fact, WorkflowTemplate } from '../../domain/types';
import { verifyEvidence } from '../../domain/rules';

/**
 * Lógica PURA da área "modelos" (testável sem DOM): variáveis {{campo}}, mesclagem com fatos CONFERIDOS, validação e
 * diff por palavra. Nenhuma regra de negócio do domínio é alterada; só leitura do AppState.
 */

export { DOSSIER_WARNING } from '../dossie/logic';
export const MISSING_LABEL = 'FALTA CONFERIR';

// ---------- variáveis ----------

const VAR_SOURCE = '\\{\\{([^{}]*)\\}\\}';

/** Nomes de variáveis do texto, sem repetição, na ordem em que aparecem. Nome vazio ('{{}}') também é devolvido (é erro). */
export function extractVars(text: string): string[] {
  const seen: string[] = [];
  for (const m of text.matchAll(new RegExp(VAR_SOURCE, 'g'))) {
    const name = (m[1] ?? '').trim();
    if (!seen.includes(name)) seen.push(name);
  }
  return seen;
}

/** Campos que o produto conhece = campos esperados dos checklists dos tipos de caso (tipo de caso é DADO). */
export function knownFields(templates: WorkflowTemplate[], templateId?: string): string[] {
  const set = new Set<string>();
  for (const t of templates) {
    if (templateId && t.id !== templateId) continue;
    for (const c of t.checklist) for (const f of c.expectedFields) set.add(f);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export interface ModelBlockLike {
  id: string;
  heading: string;
  body: string;
}

export interface Issue {
  blockId: string;
  variable?: string;
  message: string;
}

/** Variável desconhecida e cabeçalho vazio são erros VISÍVEIS (nunca ignorados em silêncio). */
export function validateBlocks(blocks: ModelBlockLike[], known: readonly string[]): Issue[] {
  const issues: Issue[] = [];
  for (const b of blocks) {
    if (b.heading.trim() === '') issues.push({ blockId: b.id, message: 'Seção sem título.' });
    for (const v of extractVars(b.body)) {
      if (v === '') issues.push({ blockId: b.id, variable: v, message: `Variável vazia "{{}}" em "${b.heading || 'seção sem título'}".` });
      else if (!known.includes(v)) issues.push({ blockId: b.id, variable: v, message: `Variável desconhecida "{{${v}}}" em "${b.heading || 'seção sem título'}".` });
    }
  }
  return issues;
}

// ---------- mesclagem ----------

/** Só vale fato conferido (confirmed/corrected), com evidência que existe literalmente na página citada (RI-2). */
export function resolveField(state: AppState, caseId: string, field: string): Fact | undefined {
  const candidates = state.facts.filter((f) => f.caseId === caseId && f.field === field && (f.status === 'confirmed' || f.status === 'corrected') && f.evidence && f.value.trim() !== '');
  for (let i = candidates.length - 1; i >= 0; i--) {
    const f = candidates[i]!;
    const doc = state.documents.find((d) => d.id === f.evidence!.documentId);
    if (doc && !doc.flaggedHiddenText && verifyEvidence(doc, f.evidence)) return f;
  }
  return undefined;
}

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'value'; field: string; text: string; factId: string }
  | { kind: 'missing'; field: string; text: string }
  | { kind: 'unknown'; field: string; text: string };

export function mergeText(text: string, known: readonly string[], resolver: (field: string) => Fact | undefined): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(VAR_SOURCE, 'g'))) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ kind: 'text', text: text.slice(last, idx) });
    const name = (m[1] ?? '').trim();
    if (name === '' || !known.includes(name)) out.push({ kind: 'unknown', field: name, text: `[ERRO: variável desconhecida {{${name}}}]` });
    else {
      const f = resolver(name);
      out.push(f ? { kind: 'value', field: name, text: f.value, factId: f.id } : { kind: 'missing', field: name, text: `[${MISSING_LABEL}: ${name}]` });
    }
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

export const segmentsToText = (segs: Segment[]): string => segs.map((s) => s.text).join('');

export interface MergedBlock {
  id: string;
  heading: string;
  segments: Segment[];
}

export interface MergeSummary {
  blocks: MergedBlock[];
  filled: number;
  missing: string[];
  unknown: string[];
}

export function mergeModel(state: AppState, blocks: ModelBlockLike[], caseId: string, known: readonly string[]): MergeSummary {
  const resolver = (field: string) => resolveField(state, caseId, field);
  const merged = blocks.map((b) => ({ id: b.id, heading: b.heading, segments: mergeText(b.body, known, resolver) }));
  const all = merged.flatMap((b) => b.segments);
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    blocks: merged,
    filled: all.filter((s) => s.kind === 'value').length,
    missing: uniq(all.filter((s) => s.kind === 'missing').map((s) => (s as { field: string }).field)),
    unknown: uniq(all.filter((s) => s.kind === 'unknown').map((s) => (s as { field: string }).field)),
  };
}

// ---------- diff por palavra ----------

export type DiffKind = 'equal' | 'add' | 'del';
export interface DiffOp {
  kind: DiffKind;
  text: string;
}

/** Palavra = `\S+` com o espaço que a segue (o espaço inicial vai na primeira). Compara só o `trim()`: espaço não é mudança. */
function tokenize(s: string): string[] {
  const lead = /^\s*/.exec(s)?.[0] ?? '';
  const toks = s.match(/\S+\s*/g) ?? [];
  if (toks.length > 0) toks[0] = lead + toks[0];
  return toks;
}

const MAX_CELLS = 4_000_000;

function push(ops: DiffOp[], kind: DiffKind, text: string): void {
  const last = ops[ops.length - 1];
  if (last && last.kind === kind) last.text += text;
  else ops.push({ kind, text });
}

/** LCS clássico (O(n·m)); acima de MAX_CELLS cai no diff grosso (tudo removido + tudo incluído) em vez de travar a aba. */
export function diffWords(before: string, after: string): DiffOp[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const ops: DiffOp[] = [];
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo]!.trim() === b[lo]!.trim()) lo++;
  let ea = a.length;
  let eb = b.length;
  while (ea > lo && eb > lo && a[ea - 1]!.trim() === b[eb - 1]!.trim()) {
    ea--;
    eb--;
  }
  for (let i = 0; i < lo; i++) push(ops, 'equal', b[i]!);
  const n = ea - lo;
  const m = eb - lo;
  if (n * m > MAX_CELLS) {
    if (n > 0) push(ops, 'del', a.slice(lo, ea).join(''));
    if (m > 0) push(ops, 'add', b.slice(lo, eb).join(''));
  } else {
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = a[lo + i]!.trim() === b[lo + j]!.trim() ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[lo + i]!.trim() === b[lo + j]!.trim()) {
        push(ops, 'equal', b[lo + j]!);
        i++;
        j++;
      } else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) {
        push(ops, 'del', a[lo + i]!);
        i++;
      } else {
        push(ops, 'add', b[lo + j]!);
        j++;
      }
    }
    while (i < n) push(ops, 'del', a[lo + i++]!);
    while (j < m) push(ops, 'add', b[lo + j++]!);
  }
  for (let k = eb; k < b.length; k++) push(ops, 'equal', b[k]!);
  return ops;
}

export const countWords = (s: string): number => s.split(/\s+/).filter(Boolean).length;

export function diffStats(ops: DiffOp[]): { added: number; removed: number } {
  return {
    added: ops.filter((o) => o.kind === 'add').reduce((n, o) => n + countWords(o.text), 0),
    removed: ops.filter((o) => o.kind === 'del').reduce((n, o) => n + countWords(o.text), 0),
  };
}

/** Lado esquerdo = o que existia (igual + removido); lado direito = o que ficou (igual + incluído). */
export const sideOps = (ops: DiffOp[], side: 'before' | 'after'): DiffOp[] => ops.filter((o) => o.kind === 'equal' || o.kind === (side === 'before' ? 'del' : 'add'));

// ---------- diff por bloco ----------

export interface CmpBlock {
  id: string;
  heading: string;
  text: string;
}

export type BlockKind = 'equal' | 'changed' | 'added' | 'removed';
export interface BlockDiff {
  heading: string;
  kind: BlockKind;
  ops: DiffOp[];
}

export const BLOCK_LABEL: Record<BlockKind, string> = { equal: 'Sem alteração', changed: 'Alterado', added: 'Incluído', removed: 'Removido' };
export const BLOCK_SIGN: Record<BlockKind, string> = { equal: '=', changed: '±', added: '+', removed: '−' };

/** Pareia blocos por id e, na falta, por título (versões geradas do zero têm ids novos). Ordem = a da versão nova, removidos ao fim. */
export function diffBlocks(from: CmpBlock[], to: CmpBlock[]): BlockDiff[] {
  const used = new Set<string>();
  const out: BlockDiff[] = [];
  for (const b of to) {
    const a = from.find((x) => !used.has(x.id) && x.id === b.id) ?? from.find((x) => !used.has(x.id) && x.heading === b.heading);
    if (!a) {
      out.push({ heading: b.heading, kind: 'added', ops: b.text ? [{ kind: 'add', text: b.text }] : [] });
      continue;
    }
    used.add(a.id);
    const ops = diffWords(a.text, b.text);
    const changed = ops.some((o) => o.kind !== 'equal') || a.heading !== b.heading;
    out.push({ heading: a.heading === b.heading ? b.heading : `${a.heading} → ${b.heading}`, kind: changed ? 'changed' : 'equal', ops });
  }
  for (const a of from) if (!used.has(a.id)) out.push({ heading: a.heading, kind: 'removed', ops: a.text ? [{ kind: 'del', text: a.text }] : [] });
  return out;
}

export function blockSummary(diffs: BlockDiff[]): { changed: number; added: number; removed: number; equal: number } {
  const n = (k: BlockKind) => diffs.filter((d) => d.kind === k).length;
  return { changed: n('changed'), added: n('added'), removed: n('removed'), equal: n('equal') };
}
