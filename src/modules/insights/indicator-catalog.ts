// MOD-22 insights (T5-009/010/011; RI-6): catálogo VERSIONADO de indicadores administrativos. Só CONTAGENS determinísticas (SQL fixo, sem IA, sem juízo de mérito).
// NÃO contém fórmula do Índice de Preparação (PEND-B06) nem "tempo entre etapas" (não há histórico de etapa: PEND-V-96).
// Todas as consultas rodam sob a RLS do chamador: o número bate com o que o papel PODE ver. $1 = tenant, $2 = filtro opcional de responsável (uuid|null).
export const CATALOG_VERSION = 'ind-catalog-v1';
export const WINDOW_DAYS = 30;

export interface IndicatorDef {
  code: string;
  name: string;
  /** o que é medido (T5-010: transparência) */
  description: string;
  measures: string;
  unit: 'cases' | 'tasks' | 'draft_versions' | 'requests';
  /** valor atual (contagem); consultas de janela usam WINDOW_DAYS */
  sql: string;
  /** série temporal: coluna de data da contagem (só estas aceitam janela/granularidade) */
  series?: { sql: string };
}

const CASE_FILTER = `($2::uuid is null or c.responsible_membership_id = $2)`;
export const INDICATORS: readonly IndicatorDef[] = [
  {
    code: 'active_cases',
    name: 'Casos ativos',
    description: 'Quantidade de casos com situação "ativo" no seu escopo de acesso.',
    measures: 'Contagem de casos com status ativo.',
    unit: 'cases',
    sql: `select count(*)::int as n from app.cases c where c.tenant_id = $1 and c.status = 'active' and ${CASE_FILTER}`,
  },
  {
    code: 'new_cases',
    name: 'Casos novos (30 dias)',
    description: `Casos criados nos últimos ${WINDOW_DAYS} dias, no seu escopo de acesso.`,
    measures: 'Contagem de casos por data de criação.',
    unit: 'cases',
    sql: `select count(*)::int as n from app.cases c where c.tenant_id = $1 and c.created_at >= now() - interval '${WINDOW_DAYS} days' and ${CASE_FILTER}`,
    series: {
      sql: `select to_char(date_trunc($4, c.created_at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as start, count(*)::int as value from app.cases c
             where c.tenant_id = $1 and c.created_at >= $2::timestamptz and c.created_at < $3::timestamptz group by 1 order by 1`,
    },
  },
  {
    code: 'cases_without_responsible',
    name: 'Casos ativos sem responsável',
    description: 'Casos ativos sem advogado responsável definido.',
    measures: 'Contagem de casos ativos com responsável nulo.',
    unit: 'cases',
    sql: `select count(*)::int as n from app.cases c where c.tenant_id = $1 and c.status = 'active' and c.responsible_membership_id is null and ${CASE_FILTER}`,
  },
  {
    code: 'cases_awaiting_documents',
    name: 'Casos aguardando documentos',
    description: 'Casos ativos cuja etapa atual é "aguardando documentos".',
    measures: 'Contagem de casos ativos na etapa awaiting_documents.',
    unit: 'cases',
    sql: `select count(*)::int as n from app.cases c where c.tenant_id = $1 and c.status = 'active' and c.stage = 'awaiting_documents' and ${CASE_FILTER}`,
  },
  {
    code: 'cases_in_analysis',
    name: 'Casos em análise',
    description: 'Casos ativos nas etapas de análise documental ou jurídica.',
    measures: 'Contagem de casos ativos nas etapas document_analysis e legal_analysis.',
    unit: 'cases',
    sql: `select count(*)::int as n from app.cases c where c.tenant_id = $1 and c.status = 'active' and c.stage in ('document_analysis','legal_analysis') and ${CASE_FILTER}`,
  },
  {
    code: 'drafts_awaiting_approval',
    name: 'Minutas aguardando aprovação',
    description: 'Versões mais recentes de minuta enviadas à revisão e ainda sem decisão de pessoa habilitada.',
    measures: 'Contagem de versões em revisão que são a mais recente da minuta.',
    unit: 'draft_versions',
    sql: `select count(*)::int as n from app.draft_versions v join app.cases c on c.tenant_id = v.tenant_id and c.id = v.case_id
           where v.tenant_id = $1 and v.review_state = 'in_review' and ${CASE_FILTER}
             and not exists (select 1 from app.draft_versions n where n.tenant_id = v.tenant_id and n.draft_id = v.draft_id and n.version_no > v.version_no)`,
  },
  {
    code: 'overdue_tasks',
    name: 'Tarefas atrasadas',
    description: 'Tarefas abertas com data limite vencida (o filtro de responsável usa o responsável da TAREFA).',
    measures: 'Contagem de tarefas fora de concluída/cancelada com vencimento anterior a agora.',
    unit: 'tasks',
    sql: `select count(*)::int as n from app.tasks t where t.tenant_id = $1 and t.status not in ('done','canceled') and t.due_at < now() and ($2::uuid is null or t.assignee_membership_id = $2)`,
  },
  {
    code: 'completed_tasks',
    name: 'Tarefas concluídas (30 dias)',
    description: `Tarefas concluídas nos últimos ${WINDOW_DAYS} dias. Volume de trabalho, não avaliação de qualidade.`,
    measures: 'Contagem de tarefas por data de conclusão.',
    unit: 'tasks',
    sql: `select count(*)::int as n from app.tasks t where t.tenant_id = $1 and t.status = 'done' and t.completed_at >= now() - interval '${WINDOW_DAYS} days' and ($2::uuid is null or t.assignee_membership_id = $2)`,
    series: {
      sql: `select to_char(date_trunc($4, t.completed_at at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as start, count(*)::int as value from app.tasks t
             where t.tenant_id = $1 and t.status = 'done' and t.completed_at >= $2::timestamptz and t.completed_at < $3::timestamptz group by 1 order by 1`,
    },
  },
  {
    code: 'requests_due_soon',
    name: 'Solicitações a vencer (7 dias)',
    description: 'Solicitações de documentos enviadas, ainda não concluídas, com prazo de resposta nos próximos 7 dias.',
    measures: 'Contagem de solicitações enviadas/parciais com vencimento entre agora e 7 dias.',
    unit: 'requests',
    sql: `select count(*)::int as n from app.document_requests r join app.cases c on c.tenant_id = r.tenant_id and c.id = r.case_id
           where r.tenant_id = $1 and r.status in ('sent','partial') and r.due_at >= now() and r.due_at < now() + interval '7 days' and ${CASE_FILTER}`,
  },
];
export const NOTICE =
  'Contagens de volume de trabalho no seu escopo de acesso. Não medem qualidade nem desempenho individual e não substituem a avaliação humana.';
