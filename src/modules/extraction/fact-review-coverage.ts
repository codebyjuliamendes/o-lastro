import { Tx } from '../../shared/database';

/**
 * T3-019 (US-11-03, RI-2): proporção de dados CONFERIDOS por pessoa num conjunto de fatos (ex.: os fatos citados por uma versão de minuta).
 * Conferido = confirmado ou corrigido por humano (carimbo reviewed_by/reviewed_at do banco). Pendente = ainda `proposed`; rejeitado vem à parte.
 * Leitura pura (sem efeito). A exibição no diálogo de aprovação é da Fase 4 (T4-*; contrato a definir: PEND-V-102).
 */
export interface FactReviewCoverage {
  total: number;
  verified: number;
  pending: Array<{ factId: string; label: string }>;
  rejected: Array<{ factId: string; label: string }>;
}

export async function factReviewCoverage(tx: Tx, tenantId: string, factIds: readonly string[]): Promise<FactReviewCoverage> {
  const ids = [...new Set(factIds)];
  if (ids.length === 0) return { total: 0, verified: 0, pending: [], rejected: [] };
  const rows = (
    await tx.query<{ id: string; label: string; status: string }>(
      `select id, label, status::text as status from app.extracted_facts where tenant_id = $1 and id = any($2::uuid[]) order by created_at, id`,
      [tenantId, ids],
    )
  ).rows;
  const pick = (s: string) => rows.filter((r) => r.status === s).map((r) => ({ factId: r.id, label: r.label }));
  return {
    total: rows.length,
    verified: rows.filter((r) => r.status === 'confirmed' || r.status === 'corrected').length,
    pending: pick('proposed'),
    rejected: pick('rejected'),
  };
}

/** Atalho: fatos referenciados por uma versão de minuta (draft_version_references, ref_kind = 'fact'). */
export async function draftVersionReviewCoverage(tx: Tx, tenantId: string, draftVersionId: string): Promise<FactReviewCoverage> {
  const ids = (
    await tx.query<{ fact_id: string }>(
      `select distinct fact_id from app.draft_version_references where tenant_id = $1 and draft_version_id = $2 and fact_id is not null`,
      [tenantId, draftVersionId],
    )
  ).rows.map((r) => r.fact_id);
  return factReviewCoverage(tx, tenantId, ids);
}
