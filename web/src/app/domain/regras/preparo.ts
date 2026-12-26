import type { AppState } from '../types';

// ---------- seletores ----------

export interface ReadinessPart {
  label: string;
  done: number;
  total: number;
}

/** Índice de Preparação (RI-6): contagem determinística de etapas operacionais. Sem IA, sem juízo de mérito. */
export function readiness(state: AppState, caseId: string): { score: number; parts: ReadinessPart[] } {
  const req = state.requests.filter((r) => r.caseId === caseId).flatMap((r) => r.items).filter((i) => i.isRequired);
  const facts = state.facts.filter((f) => f.caseId === caseId && f.status !== 'rejected');
  const drafts = state.drafts.filter((d) => d.caseId === caseId);
  const parts: ReadinessPart[] = [
    { label: 'Documentos obrigatórios conferidos', done: req.filter((i) => i.status === 'approved').length, total: req.length },
    { label: 'Campos extraídos conferidos', done: facts.filter((f) => f.status === 'confirmed' || f.status === 'corrected').length, total: facts.length },
    { label: 'Dossiê aprovado', done: drafts.some((d) => d.status === 'approved') ? 1 : 0, total: 1 },
  ];
  const done = parts.reduce((a, p) => a + p.done, 0);
  const total = parts.reduce((a, p) => a + p.total, 0);
  return { score: total === 0 ? 0 : Math.round((done / total) * 100), parts };
}
