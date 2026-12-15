import type { AppState, CaseDocument, Draft, DraftBlock, Fact } from '../../domain/types';
import { verifyEvidence, contentHash } from '../../domain/rules';
import type { StatusTone } from '../../../components';

/**
 * Revisor assistivo de minuta (EST-MIN-003). Lógica PURA e DETERMINÍSTICA: nenhuma chamada de modelo decide nada aqui.
 * O revisor SUGERE: devolve uma lista de achados. Nunca aprova, nunca edita a minuta, nunca confirma fato (RI-1, RI-2).
 * Esta camada só LÊ o AppState; não importa nenhuma regra que mude estado (testado em revisor-logic.test.ts).
 */

export type Severity = 'high' | 'medium' | 'low';
export type CheckId = 'evidence' | 'inference' | 'divergence' | 'deadline' | 'fields' | 'source_doc';

export const SEVERITY_LABEL: Record<Severity, string> = { high: 'Alta', medium: 'Média', low: 'Baixa' };
/** Ícone + texto vêm do StatusBadge (danger=x, warning=alerta, info=i). A cor só reforça. */
export const SEVERITY_TONE: Record<Severity, StatusTone> = { high: 'danger', medium: 'warning', low: 'info' };
export const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export const CHECK_LABEL: Record<CheckId, string> = {
  evidence: 'Evidência do fato',
  inference: 'Inferência sem fato',
  divergence: 'Valores divergentes',
  deadline: 'Datas e prazos',
  fields: 'Campos esperados',
  source_doc: 'Documento de origem',
};

/** Mesmo texto do dossiê (doc 09 §15.1). Duplicado de propósito: a área não depende de dossie/**; um teste pina a igualdade. */
export const INFERENCE_HEADING = 'Inferência da IA, não verificada';

export const REVIEWER_DISCLAIMER = 'O revisor assistivo só sugere. Não aprova, não edita a minuta e não confirma fatos: cada achado é tratado por uma pessoa.';

export interface FindingSource {
  label: string;
  /** Rota do visualizador de documento ou do caso. */
  route: string;
}

export interface Finding {
  /** Estável entre execuções (mesma minuta, mesmo problema = mesma chave), para a disposição humana sobreviver a nova execução. */
  key: string;
  check: CheckId;
  severity: Severity;
  blockId?: string;
  blockHeading: string;
  reason: string;
  source?: FindingSource;
}

export const sourceRoute = (caseId: string, documentId: string, page: number, line: number): string => `/casos/${caseId}/documentos/${documentId}?pagina=${page}&linha=${line}`;

const WHOLE = 'Minuta inteira';
const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
const valueKey = (s: string): string => s.toLowerCase().replace(/[\s.,/\-–]/g, '');
const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean);

interface Ctx {
  state: AppState;
  draft: Draft;
  caseId: string;
  facts: Fact[];
  docs: CaseDocument[];
  push: (f: Finding) => void;
}

const factSource = (ctx: Ctx, f: Fact): FindingSource | undefined => {
  const ev = f.evidence;
  const doc = ctx.docs.find((d) => d.id === (ev?.documentId ?? f.documentId));
  if (!doc) return undefined;
  if (!ev) return { label: doc.name, route: `/casos/${ctx.caseId}/documentos/${doc.id}` };
  return { label: `${doc.name} · p. ${ev.page}`, route: sourceRoute(ctx.caseId, doc.id, ev.page, ev.lineIndex) };
};

// ---------- (1) toda afirmação tem fato + evidência verificável ----------
function checkEvidence(ctx: Ctx, b: DraftBlock): void {
  if (b.factIds.length === 0) return;
  const cited: Fact[] = [];
  for (const fid of b.factIds) {
    const f = ctx.state.facts.find((x) => x.id === fid);
    if (!f || f.caseId !== ctx.caseId) {
      ctx.push({ key: `evidence|${b.id}|${fid}|missing`, check: 'evidence', severity: 'high', blockId: b.id, blockHeading: b.heading, reason: `O bloco cita o fato ${fid}, que não existe neste caso. Sem fato não há afirmação.` });
      continue;
    }
    cited.push(f);
    const src = factSource(ctx, f);
    if (f.status === 'rejected') {
      ctx.push({ key: `evidence|${b.id}|${f.id}|rejected`, check: 'evidence', severity: 'high', blockId: b.id, blockHeading: b.heading, reason: `O campo "${f.field}" foi rejeitado por uma pessoa e ainda sustenta este bloco.`, source: src });
      continue;
    }
    const doc = ctx.docs.find((d) => d.id === f.documentId);
    if (!verifyEvidence(doc, f.evidence)) {
      ctx.push({
        key: `evidence|${b.id}|${f.id}|unverified`,
        check: 'evidence',
        severity: 'high',
        blockId: b.id,
        blockHeading: b.heading,
        reason: `Campo "${f.field}": o trecho citado não existe na página indicada do documento, ou não há página citada (RI-2). Não é fato verificável.`,
        source: src,
      });
    } else if (f.status === 'suggested') {
      ctx.push({ key: `evidence|${b.id}|${f.id}|suggested`, check: 'evidence', severity: 'medium', blockId: b.id, blockHeading: b.heading, reason: `Campo "${f.field}" ainda é só sugestão da IA: nenhuma pessoa conferiu.`, source: src });
    }
    if (f.value.trim() && !norm(b.text).includes(norm(f.value))) {
      ctx.push({ key: `evidence|${b.id}|${f.id}|stale`, check: 'evidence', severity: 'medium', blockId: b.id, blockHeading: b.heading, reason: `O texto não contém o valor atual do campo "${f.field}" ("${f.value}"). A minuta pode estar desatualizada em relação ao fato.`, source: src });
    }
  }
  // afirmações (linhas) que nenhum fato citado sustenta
  const values = cited.map((f) => norm(f.value)).filter(Boolean);
  for (const l of lines(b.text)) {
    if (!values.some((v) => norm(l).includes(v))) {
      ctx.push({ key: `evidence|${b.id}|line|${valueKey(l).slice(0, 40)}`, check: 'evidence', severity: 'medium', blockId: b.id, blockHeading: b.heading, reason: `Afirmação sem fato correspondente: "${l.length > 90 ? `${l.slice(0, 90)}…` : l}".` });
    }
  }
}

// ---------- (2) bloco sem fatos precisa estar marcado ----------
function checkInference(ctx: Ctx, b: DraftBlock): void {
  if (b.factIds.length > 0) return;
  if (b.heading !== INFERENCE_HEADING) {
    ctx.push({ key: `inference|${b.id}|unmarked`, check: 'inference', severity: 'high', blockId: b.id, blockHeading: b.heading, reason: `Bloco sem nenhum fato de sustentação e sem a marca "${INFERENCE_HEADING}". Parece afirmação verificada e não é (RI-2).` });
  } else {
    ctx.push({ key: `inference|${b.id}|marked`, check: 'inference', severity: 'low', blockId: b.id, blockHeading: b.heading, reason: 'Bloco corretamente marcado como inferência. Confira cada linha com o documento ou remova antes de aprovar.' });
  }
}

// ---------- (3) valores divergentes entre documentos (nível de minuta) ----------
function checkDivergence(ctx: Ctx): void {
  const byField = new Map<string, Fact[]>();
  for (const f of ctx.facts) {
    if (f.status === 'rejected' || !f.value.trim()) continue;
    byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
  }
  for (const [field, list] of byField) {
    const distinct = new Set(list.map((f) => valueKey(f.value)));
    if (distinct.size < 2 || new Set(list.map((f) => f.documentId)).size < 2) continue;
    const citedIn = (f: Fact) => ctx.draft.blocks.find((b) => b.factIds.includes(f.id));
    const citedValues = new Set(list.filter((f) => citedIn(f)).map((f) => valueKey(f.value)));
    const severity: Severity = citedValues.size >= 2 ? 'high' : citedValues.size === 1 ? 'medium' : 'low';
    const first = list.find((f) => citedIn(f)) ?? list[0]!;
    const block = citedIn(first);
    const parts = list.map((f) => `"${f.value}" em ${ctx.docs.find((d) => d.id === f.documentId)?.name ?? 'documento'}${f.evidence ? ` p. ${f.evidence.page}` : ''}`);
    ctx.push({
      key: `divergence||${field}`,
      check: 'divergence',
      severity,
      blockId: block?.id,
      blockHeading: block?.heading ?? WHOLE,
      reason: `Campo "${field}" com valores diferentes entre documentos: ${parts.join('; ')}. Decida qual vale e corrija o fato.`,
      source: factSource(ctx, first),
    });
  }
}

// ---------- (4) datas e prazos do texto x prazos confirmados (RI-4) ----------
const PRAZO_CTX = /(^|[^\p{L}])(prazo|vence|vencimento|audiência|data limite|protocol\p{L}*|até|intima\p{L}*)(?![\p{L}])/iu;

export function extractDates(line: string): { iso: string; valid: boolean; raw: string }[] {
  const out: { iso: string; valid: boolean; raw: string }[] = [];
  const add = (y: number, m: number, d: number, raw: string) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const valid = dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
    out.push({ iso: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, valid, raw });
  };
  for (const m of line.matchAll(/(?<!\d)(\d{2})\/(\d{2})\/(\d{4})(?!\d)/g)) add(+m[3]!, +m[2]!, +m[1]!, m[0]);
  for (const m of line.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) add(+m[1]!, +m[2]!, +m[3]!, m[0]);
  return out;
}

function checkDeadlines(ctx: Ctx, b: DraftBlock): void {
  const deadlines = ctx.state.deadlines.filter((d) => d.caseId === ctx.caseId);
  for (const l of lines(b.text)) {
    const prazoCtx = PRAZO_CTX.test(l);
    for (const dt of extractDates(l)) {
      const where = { blockId: b.id, blockHeading: b.heading };
      if (!dt.valid) {
        ctx.push({ key: `deadline|${b.id}|${dt.raw}|invalid`, check: 'deadline', severity: 'medium', ...where, reason: `A data "${dt.raw}" não existe no calendário.` });
        continue;
      }
      const hit = deadlines.filter((d) => d.dueDate === dt.iso);
      if (hit.some((d) => d.status === 'confirmed')) continue;
      const cand = hit.find((d) => d.status === 'candidate');
      const disc = hit.find((d) => d.status === 'discarded');
      if (cand) {
        ctx.push({ key: `deadline|${b.id}|${dt.raw}|candidate`, check: 'deadline', severity: 'high', ...where, reason: `A data ${dt.raw} corresponde ao prazo "${cand.title}", que é só CANDIDATO: nenhum advogado confirmou (RI-4).`, source: { label: 'Prazos do caso', route: `/casos/${ctx.caseId}` } });
      } else if (disc) {
        ctx.push({ key: `deadline|${b.id}|${dt.raw}|discarded`, check: 'deadline', severity: 'high', ...where, reason: `A data ${dt.raw} corresponde ao prazo "${disc.title}", que foi descartado.` });
      } else if (prazoCtx) {
        ctx.push({ key: `deadline|${b.id}|${dt.raw}|unknown`, check: 'deadline', severity: 'high', ...where, reason: `A data ${dt.raw} aparece como prazo no texto, mas não há prazo confirmado com essa data neste caso (RI-4).`, source: { label: 'Prazos do caso', route: `/casos/${ctx.caseId}` } });
      }
    }
    const rel = l.match(/prazo de (\d+) dias?/i);
    if (rel) {
      ctx.push({ key: `deadline|${b.id}|rel|${rel[1]}`, check: 'deadline', severity: 'medium', blockId: b.id, blockHeading: b.heading, reason: `"${rel[0]}" não é data: a minuta traz prazo em dias sem confirmação humana do vencimento (RI-4).` });
    }
  }
}

// ---------- (5) campos esperados do tipo de caso ----------
function checkFields(ctx: Ctx): void {
  const c = ctx.state.cases.find((x) => x.id === ctx.caseId);
  const tpl = c ? ctx.state.templates.find((t) => t.id === c.templateId) : undefined;
  if (!tpl) return;
  const cited = new Set(ctx.draft.blocks.flatMap((b) => b.factIds));
  const seen = new Set<string>();
  for (const item of tpl.checklist) {
    for (const field of item.expectedFields) {
      if (seen.has(field)) continue;
      seen.add(field);
      const fs = ctx.facts.filter((f) => f.field === field);
      const good = fs.filter((f) => (f.status === 'confirmed' || f.status === 'corrected') && f.value.trim());
      const base = { check: 'fields' as const, blockHeading: WHOLE };
      if (good.length === 0) {
        const only = fs.some((f) => f.status === 'suggested');
        ctx.push({
          ...base,
          key: `fields||${field}|missing`,
          severity: item.isRequired ? 'medium' : 'low',
          reason: only ? `Campo esperado "${field}" (${item.name}) só existe como sugestão da IA, sem conferência.` : `Campo esperado "${field}" (${item.name}) não consta em nenhum fato do caso.${item.isRequired ? '' : ' Documento opcional.'}`,
        });
      } else if (!good.some((f) => cited.has(f.id))) {
        ctx.push({ ...base, key: `fields||${field}|uncited`, severity: 'low', reason: `Campo "${field}" está conferido, mas nenhum bloco da minuta o cita.`, source: factSource(ctx, good[0]!) });
      }
    }
  }
  const headings = new Set(ctx.draft.blocks.map((b) => b.heading));
  for (const section of tpl.dossierSections) {
    if (!headings.has(section)) ctx.push({ key: `fields||sec|${section}`, check: 'fields', severity: 'low', blockHeading: WHOLE, reason: `A seção "${section}" do tipo de caso não aparece na minuta.` });
  }
}

// ---------- (6) texto oculto / documento não conferido ----------
function checkSourceDocs(ctx: Ctx, b: DraftBlock): void {
  const seen = new Set<string>();
  for (const fid of b.factIds) {
    const f = ctx.state.facts.find((x) => x.id === fid);
    const doc = f ? ctx.docs.find((d) => d.id === f.documentId) : undefined;
    if (!f || !doc || seen.has(doc.id)) continue;
    seen.add(doc.id);
    const src = { label: doc.name, route: `/casos/${ctx.caseId}/documentos/${doc.id}` };
    const where = { check: 'source_doc' as const, blockId: b.id, blockHeading: b.heading, source: src };
    if (doc.flaggedHiddenText) {
      ctx.push({ ...where, key: `source_doc|${b.id}|${doc.id}|hidden`, severity: 'high', reason: `O documento "${doc.name}" foi marcado com texto oculto ou suspeito (possível injeção de instrução). Nenhum dado dele deveria alimentar a minuta.` });
    } else if (doc.validation === 'rejected' || doc.validation === 'resubmission_requested') {
      ctx.push({ ...where, key: `source_doc|${b.id}|${doc.id}|rejected`, severity: 'high', reason: `O documento "${doc.name}" foi recusado na conferência e ainda sustenta este bloco.` });
    } else if (doc.validation !== 'approved') {
      ctx.push({ ...where, key: `source_doc|${b.id}|${doc.id}|pending`, severity: 'medium', reason: `O documento "${doc.name}" ainda não foi conferido por uma pessoa.` });
    }
  }
}

function checkExcludedDocs(ctx: Ctx): void {
  const used = new Set(ctx.draft.blocks.flatMap((b) => b.factIds.map((id) => ctx.state.facts.find((f) => f.id === id)?.documentId)));
  for (const d of ctx.docs) {
    if (d.flaggedHiddenText && !used.has(d.id)) {
      ctx.push({ key: `source_doc||${d.id}|excluded`, check: 'source_doc', severity: 'low', blockHeading: WHOLE, reason: `O documento "${d.name}" tem texto oculto e ficou fora da IA. Se ele deveria sustentar a minuta, os dados faltam: confira à mão.`, source: { label: d.name, route: `/casos/${ctx.caseId}/documentos/${d.id}` } });
    }
  }
}

/** Executa as seis checagens sobre UMA minuta. Pura: mesma entrada, mesma lista (ordem estável). */
export function reviewDraft(state: AppState, draftId: string): Finding[] | undefined {
  const draft = state.drafts.find((d) => d.id === draftId);
  if (!draft) return undefined;
  const found = new Map<string, Finding>();
  const ctx: Ctx = {
    state,
    draft,
    caseId: draft.caseId,
    facts: state.facts.filter((f) => f.caseId === draft.caseId),
    docs: state.documents.filter((d) => d.caseId === draft.caseId),
    push: (f) => {
      if (!found.has(f.key)) found.set(f.key, f);
    },
  };
  for (const b of draft.blocks) {
    checkEvidence(ctx, b);
    checkInference(ctx, b);
    checkDeadlines(ctx, b);
    checkSourceDocs(ctx, b);
  }
  checkDivergence(ctx);
  checkFields(ctx);
  checkExcludedDocs(ctx);
  const order = new Map(draft.blocks.map((b, i) => [b.id, i]));
  return [...found.values()].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (order.get(a.blockId ?? '') ?? 999) - (order.get(b.blockId ?? '') ?? 999) || a.key.localeCompare(b.key));
}

export const draftHash = (d: Draft): string => contentHash(d.blocks);

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  return { high: findings.filter((f) => f.severity === 'high').length, medium: findings.filter((f) => f.severity === 'medium').length, low: findings.filter((f) => f.severity === 'low').length };
}
