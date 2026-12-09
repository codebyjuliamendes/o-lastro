// Orçamentos de desempenho da Fase 0: PROPOSTA (PEND-V-48), a confirmar pela fundadora/arquitetura. Base: SPK-05/06/09 (docs/fases/SPK-*.md).
// `proposed` = alvo de produto/staging (a medir de novo em Supabase real, PEND-V-49). `ci` = limite de REGRESSÃO no CI local: ~8 a 25 vezes o medido,
// para não ser frágil em máquina lenta/compartilhada; só falha em degradação grosseira (índice perdido, serialização nova, justiça quebrada).
export const BUDGETS = {
  // SPK-06: consulta-chave sob RLS + begin_request, p95 (medido <= 1,3 ms com 200 mil linhas; aqui 40 mil)
  rlsQueryP95Ms: { measured: 1.3, proposed: 5, ci: 15 },
  // SPK-09: escrita de auditoria no MESMO tenant com 8 sessões concorrentes, p95 por transação (medido 2,5 ms)
  auditWriteP95Ms8: { measured: 2.5, proposed: 20, ci: 50 },
  // SPK-05: tempo até o último evento de um tenant leve (20 eventos) com backlog de outro tenant (medido ~50 ms com 5.000; antes da 0008: ~4.300 ms)
  lightTenantMaxMs: { measured: 75, proposed: 500, ci: 2000 },
  // SPK-05: ops.claim_outbox(100), p50 (medido ~40 ms com 230.000 pendentes, 1 tenant)
  claimP50Ms: { measured: 40, proposed: 100, ci: 400 },
} as const;
