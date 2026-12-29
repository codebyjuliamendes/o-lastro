import type { AppState } from '../../domain/types';
import { countBySeverity } from './logic';
import { isStale, latestReview, pendingFindings, type ReviewerState } from './store';

/** Linha da fila do revisor. Puro: lê AppState + slice, não muda nada. */
export type QueueStatus = 'not_run' | 'stale' | 'pending' | 'clear';

export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = {
  not_run: 'Revisor não executado',
  stale: 'Minuta mudou depois da revisão',
  pending: 'Achados sem destino',
  clear: 'Todos os achados com destino',
};

export interface QueueRow {
  draftId: string;
  caseLabel: string;
  versionNo: number;
  reviewedAt?: string;
  status: QueueStatus;
  high: number;
  medium: number;
  low: number;
  pending: number;
}

const OPEN = new Set(['draft', 'in_review']);
/** Ordem de trabalho: o que pede ação primeiro. */
const ORDER: Record<QueueStatus, number> = { pending: 0, stale: 1, not_run: 2, clear: 3 };

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function queueRows(state: AppState, slice: ReviewerState, query = ''): QueueRow[] {
  const q = fold(query.trim());
  const rows = state.drafts
    .filter((d) => OPEN.has(d.status))
    .map((d): QueueRow => {
      const c = state.cases.find((x) => x.id === d.caseId);
      const r = latestReview(slice, d.id);
      const pend = pendingFindings(slice, d.id);
      const n = countBySeverity(pend);
      const status: QueueStatus = !r ? 'not_run' : isStale(r, state) ? 'stale' : pend.length > 0 ? 'pending' : 'clear';
      return { draftId: d.id, caseLabel: c ? `${c.code} · ${c.title}` : d.caseId, versionNo: d.versionNo, reviewedAt: r?.at, status, high: n.high, medium: n.medium, low: n.low, pending: pend.length };
    })
    .filter((r) => !q || fold(r.caseLabel).includes(q));
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.high - a.high || b.pending - a.pending || a.caseLabel.localeCompare(b.caseLabel, 'pt-BR'));
}

export const clampIndex = (i: number, len: number): number => (len === 0 ? -1 : Math.max(0, Math.min(len - 1, i)));
