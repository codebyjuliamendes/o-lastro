import type { AppState, Draft, DraftBlock, DraftStatus, ExportRecord, Fact, Member } from '../../domain/types';
import { can, lastApproved } from '../../domain/rules';
import type { StatusTone } from '../../../components';

/** Lógica PURA da área dossiê (testável sem DOM). Nenhuma regra de negócio nova: só apresentação sobre rules.ts. */

export const DOSSIER_WARNING = 'Este dossiê pode omitir informação relevante; confira os documentos de origem.';
export const INFERENCE_HEADING = 'Inferência da IA, não verificada';

export const STATUS_LABEL: Record<DraftStatus, string> = {
  draft: 'Rascunho',
  in_review: 'Em revisão',
  approved: 'Aprovada',
  superseded: 'Substituída',
};

export const STATUS_TONE: Record<DraftStatus, StatusTone> = {
  draft: 'neutral',
  in_review: 'info',
  approved: 'success',
  superseded: 'warning',
};

/** Bloco de inferência = sem fatos de sustentação (RI-2). */
export const isInference = (b: DraftBlock): boolean => b.factIds.length === 0;

export function splitBlocks(blocks: DraftBlock[]): { supported: DraftBlock[]; inferences: DraftBlock[] } {
  return { supported: blocks.filter((b) => !isInference(b)), inferences: blocks.filter(isInference) };
}

/** Rota do visualizador de documento (visão de fonte). */
export const sourceRoute = (caseId: string, documentId: string, page: number, line: number): string =>
  `/casos/${caseId}/documentos/${documentId}?pagina=${page}&linha=${line}`;

// ---------- permissão de aprovar ----------

/** O botão "Aprovar minuta" só existe para quem tem permissão; os demais recebem explicação (nunca botão morto). */
export const showApproveButton = (member: Member | undefined): boolean => can(member, 'approve');

export function approveExplanation(members: Member[]): string {
  const names = members.filter((m) => can(m, 'approve')).map((m) => m.name);
  const who = names.length > 0 ? ` Pessoas com essa permissão neste escritório: ${names.join(', ')}.` : ' Nenhuma pessoa ativa tem essa permissão agora; fale com a administração.';
  return `A aprovação é um ato de advogado(a) com permissão de aprovar minutas. Seu perfil não tem essa permissão.${who}`;
}

export function approvalConsequence(versionNo: number, hash: string): string {
  return `Ao aprovar, a versão v${versionNo} fica selada com o hash ${hash} e só ela poderá ser exportada. A aprovação fica registrada com seu nome, data e hora.`;
}

// ---------- exportação (RI-3, REQ-UX-024) ----------

export interface ExportInfo {
  approved: Draft | undefined;
  /** "Versão aprovada v2". Vazio quando não há aprovada. */
  label: string;
  /** Versão mais recente que NÃO é a aprovada (rascunho ou em revisão). */
  newer: Draft | undefined;
  /** Aviso explícito quando existe versão mais recente não aprovada. */
  warning: string | undefined;
}

export function exportInfo(state: AppState, caseId: string): ExportInfo {
  const approved = lastApproved(state, caseId);
  const label = approved ? `Versão aprovada v${approved.versionNo}` : '';
  const newest = state.drafts.filter((d) => d.caseId === caseId).sort((a, b) => b.versionNo - a.versionNo)[0];
  const newer = approved && newest && newest.versionNo > approved.versionNo && newest.status !== 'approved' ? newest : undefined;
  const warning =
    approved && newer
      ? `Existe a v${newer.versionNo} (${STATUS_LABEL[newer.status].toLowerCase()}), mais recente e ainda não aprovada. A exportação será da versão aprovada v${approved.versionNo}, não da v${newer.versionNo}.`
      : undefined;
  return { approved, label, newer, warning };
}

// ---------- comparador de versões ----------

export type DiffKind = 'equal' | 'changed' | 'added' | 'removed';
export interface BlockDiff {
  heading: string;
  kind: DiffKind;
  before?: string;
  after?: string;
}

/** Casa blocos por id e, na falta, por título (versões geradas do zero têm ids novos). Diferença por bloco, texto antes/depois. */
export function diffDrafts(from: Draft, to: Draft): BlockDiff[] {
  const out: BlockDiff[] = [];
  const used = new Set<string>();
  for (const b of to.blocks) {
    const a = from.blocks.find((x) => !used.has(x.id) && x.id === b.id) ?? from.blocks.find((x) => !used.has(x.id) && x.heading === b.heading);
    if (!a) {
      out.push({ heading: b.heading, kind: 'added', after: b.text });
      continue;
    }
    used.add(a.id);
    out.push(a.text === b.text ? { heading: b.heading, kind: 'equal', before: a.text, after: b.text } : { heading: b.heading, kind: 'changed', before: a.text, after: b.text });
  }
  for (const a of from.blocks) if (!used.has(a.id)) out.push({ heading: a.heading, kind: 'removed', before: a.text });
  return out;
}

export const DIFF_LABEL: Record<DiffKind, string> = { equal: 'Sem alteração', changed: 'Alterado', added: 'Incluído', removed: 'Removido' };

// ---------- divergências entre documentos ----------

export interface Divergence {
  field: string;
  items: { factId: string; value: string; documentId: string; page: number; lineIndex: number }[];
}

/** Mesmo campo conferido com valores diferentes em documentos diferentes. Mostra as duas (ou mais) fontes. */
export function divergences(facts: Fact[], caseId: string): Divergence[] {
  const byField = new Map<string, Fact[]>();
  for (const f of facts) {
    if (f.caseId !== caseId || (f.status !== 'confirmed' && f.status !== 'corrected') || !f.evidence) continue;
    byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
  }
  const out: Divergence[] = [];
  for (const [field, list] of byField) {
    const values = new Set(list.map((f) => f.value.trim().toLowerCase()));
    const docs = new Set(list.map((f) => f.documentId));
    if (values.size > 1 && docs.size > 1) {
      out.push({
        field,
        items: list.map((f) => ({ factId: f.id, value: f.value, documentId: f.documentId, page: f.evidence!.page, lineIndex: f.evidence!.lineIndex })),
      });
    }
  }
  return out;
}

// ---------- filas ----------

/** Fila de aprovações (minutas): em revisão, da mais antiga à mais recente (antiguidade). */
export function reviewQueue(state: AppState): Draft[] {
  return state.drafts.filter((d) => d.status === 'in_review').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function exportsLog(state: AppState): ExportRecord[] {
  return [...state.exports].sort((a, b) => b.at.localeCompare(a.at));
}

/** Conteúdo sintético do .txt de demonstração (o mock não gera PDF/.docx reais). */
export function demoExportText(draft: Draft, hash: string): string {
  const head = `DEMONSTRAÇÃO (arquivo sintético, não é PDF nem .docx)\nVersão aprovada v${draft.versionNo}\nHash: ${hash}\n`;
  const body = draft.blocks.map((b) => `\n## ${b.heading}\n${b.text}`).join('\n');
  return `${head}${body}\n`;
}

// ---------- trilha do ciclo (7 etapas) ----------

export type StepState = 'done' | 'current' | 'todo';
export interface CycleStep {
  key: 'solicitacao' | 'upload' | 'extracao' | 'validacao' | 'minuta' | 'aprovacao' | 'exportacao';
  label: string;
  state: StepState;
}

/** Ciclo solicitação → exportação, derivado só de contagens do estado (determinístico, sem IA). A etapa atual é a primeira não concluída. */
export function cycleSteps(state: AppState, caseId: string): CycleStep[] {
  const facts = state.facts.filter((f) => f.caseId === caseId && f.status !== 'rejected');
  const drafts = state.drafts.filter((d) => d.caseId === caseId);
  const raw: [CycleStep['key'], string, boolean][] = [
    ['solicitacao', 'Solicitação', state.requests.some((r) => r.caseId === caseId && r.status !== 'draft' && r.status !== 'canceled')],
    ['upload', 'Upload', state.documents.some((d) => d.caseId === caseId)],
    ['extracao', 'Extração', facts.length > 0],
    ['validacao', 'Validação', facts.length > 0 && facts.every((f) => f.status !== 'suggested')],
    ['minuta', 'Minuta', drafts.length > 0],
    ['aprovacao', 'Aprovação', drafts.some((d) => d.status === 'approved')],
    ['exportacao', 'Exportação', state.exports.some((e) => e.caseId === caseId)],
  ];
  const firstOpen = raw.findIndex(([, , done]) => !done);
  return raw.map(([key, label, done], i) => ({ key, label, state: done ? 'done' : i === firstOpen ? 'current' : 'todo' }));
}

// ---------- resumo do que está sendo aprovado ----------

export interface ApprovalSummary {
  blocks: number;
  withSource: number;
  inferences: number;
}

export function approvalSummary(draft: Draft): ApprovalSummary {
  const s = splitBlocks(draft.blocks);
  return { blocks: draft.blocks.length, withSource: s.supported.length, inferences: s.inferences.length };
}

export const pct = (done: number, total: number): number => (total === 0 ? 0 : Math.round((done / total) * 100));
