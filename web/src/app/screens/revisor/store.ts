import { SliceStore, auditVia } from '../../domain/slice';
import { appStore } from '../../domain/store';
import { can, fail, getMember, ok, type Result } from '../../domain/rules';
import type { AppState } from '../../domain/types';
import { countBySeverity, draftHash, reviewDraft, type Finding } from './logic';

/** Estado PRÓPRIO do revisor (fora do AppState). Nada aqui altera minuta, fato ou aprovação. */
export interface Review {
  id: string;
  draftId: string;
  caseId: string;
  versionNo: number;
  at: string;
  /** Hash do conteúdo da minuta revisada. Se a minuta muda depois, a revisão fica "desatualizada". */
  draftHash: string;
  findings: Finding[];
}

export type DispositionStatus = 'treated' | 'justified' | 'dismissed';
export const DISPOSITION_LABEL: Record<DispositionStatus, string> = { treated: 'Tratado', justified: 'Justificado', dismissed: 'Dispensado' };

export interface Disposition {
  draftId: string;
  findingKey: string;
  status: DispositionStatus;
  note: string;
  byId: string;
  at: string;
}

export interface ReviewerState {
  seq: number;
  reviews: Review[];
  dispositions: Disposition[];
}

export const REVISOR_KEY = 'lastro.mock.revisor.v1';
export const emptyReviewerState = (): ReviewerState => ({ seq: 0, reviews: [], dispositions: [] });
export const revisorStore = new SliceStore<ReviewerState>(REVISOR_KEY, emptyReviewerState);

// ---------- regras puras (slice, app, input) => Result ----------

export function runReview(slice: ReviewerState, app: AppState, input: { draftId: string; byId: string; at: string }): { slice: ReviewerState; result: Result<Review> } {
  const by = getMember(app, input.byId);
  if (!can(by, 'work_case')) return { slice, result: fail('forbidden', 'Seu perfil não pede revisão de minuta.') };
  const draft = app.drafts.find((d) => d.id === input.draftId);
  const findings = reviewDraft(app, input.draftId);
  if (!draft || !findings) return { slice, result: fail('not_found', 'Minuta não encontrada.') };
  const seq = slice.seq + 1;
  const review: Review = { id: `rev_${seq}`, draftId: draft.id, caseId: draft.caseId, versionNo: draft.versionNo, at: input.at, draftHash: draftHash(draft), findings };
  return { slice: { ...slice, seq, reviews: [...slice.reviews, review] }, result: ok(review) };
}

export function latestReview(slice: ReviewerState, draftId: string): Review | undefined {
  return [...slice.reviews].reverse().find((r) => r.draftId === draftId);
}

/** Revisão desatualizada: a minuta mudou depois dela. */
export function isStale(review: Review, app: AppState): boolean {
  const d = app.drafts.find((x) => x.id === review.draftId);
  return !d || draftHash(d) !== review.draftHash;
}

export function dispositionOf(slice: ReviewerState, draftId: string, findingKey: string): Disposition | undefined {
  return [...slice.dispositions].reverse().find((d) => d.draftId === draftId && d.findingKey === findingKey);
}

/** Pendentes = achados da última revisão sem disposição humana. Alimenta o resumo no dossiê (EST-MIN-003). */
export function pendingFindings(slice: ReviewerState, draftId: string): Finding[] {
  const r = latestReview(slice, draftId);
  return r ? r.findings.filter((f) => !dispositionOf(slice, draftId, f.key)) : [];
}

export function setDisposition(
  slice: ReviewerState,
  app: AppState,
  input: { draftId: string; findingKey: string; status: DispositionStatus; note: string; byId: string; at: string },
): { slice: ReviewerState; result: Result<Disposition> } {
  const by = getMember(app, input.byId);
  if (!can(by, 'work_case')) return { slice, result: fail('forbidden', 'Seu perfil não trata achados do revisor.') };
  const r = latestReview(slice, input.draftId);
  if (!r || !r.findings.some((f) => f.key === input.findingKey)) return { slice, result: fail('not_found', 'Achado não encontrado na última revisão.') };
  if (input.status !== 'treated' && !input.note.trim()) return { slice, result: fail('invalid', 'Justificar ou dispensar um achado exige uma nota.') };
  const d: Disposition = { draftId: input.draftId, findingKey: input.findingKey, status: input.status, note: input.note.trim(), byId: input.byId, at: input.at };
  return { slice: { ...slice, dispositions: [...slice.dispositions, d] }, result: ok(d) };
}

// ---------- ações com efeito colateral (store + trilha) ----------

/** Pedido humano; o EXECUTOR registrado na trilha é a IA ('ai'), com o nome de quem pediu no resumo. */
export function requestReview(draftId: string, store: SliceStore<ReviewerState> = revisorStore): Result<Review> {
  const app = appStore.getState();
  const at = new Date().toISOString();
  const o = runReview(store.getState(), app, { draftId, byId: app.currentUserId, at });
  if (!o.result.ok) return o.result;
  store.set(o.slice);
  const n = countBySeverity(o.result.value.findings);
  const who = getMember(app, app.currentUserId)?.name ?? app.currentUserId;
  auditVia({
    actorId: 'ai',
    at,
    action: 'review.assistive_run',
    objectType: 'draft',
    objectId: draftId,
    summary: `Revisor assistivo (IA) listou ${o.result.value.findings.length} achados na v${o.result.value.versionNo} (${n.high} altos, ${n.medium} médios, ${n.low} baixos); pedido de ${who}. Nada foi alterado na minuta.`,
  });
  return o.result;
}

export function recordDisposition(draftId: string, findingKey: string, status: DispositionStatus, note: string, store: SliceStore<ReviewerState> = revisorStore): Result<Disposition> {
  const app = appStore.getState();
  const at = new Date().toISOString();
  const o = setDisposition(store.getState(), app, { draftId, findingKey, status, note, byId: app.currentUserId, at });
  if (!o.result.ok) return o.result;
  store.set(o.slice);
  auditVia({ action: 'review.finding_disposed', objectType: 'draft', objectId: draftId, at, summary: `Achado do revisor marcado como ${DISPOSITION_LABEL[status].toLowerCase()} por pessoa (${findingKey}).` });
  return o.result;
}
