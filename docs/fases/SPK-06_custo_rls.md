# SPK-06 (T0-035): custo da RLS sob papel de runtime com contexto por transação

Status: PARCIAL (parte local executada; pooler real e dados reais fora do escopo). Autor: agente de back, Fase 0. Dados 100% sintéticos.
Reproduzir: `npm run build && eval "$(scripts/db-local.sh env)" && node dist/tests/spikes/spk06-rls.js`. Fonte do roteiro: doc 03 §15 (SPK-06), ADR-003, ARQ-TEN-004.

## Ambiente
PostgreSQL 16.15 nativo, socket local (sem rede), login `api_login` (membro de `app_backend`, sem BYPASSRLS), `app.begin_request` por transação. 200.000 linhas, 50 tenants (4.000 por tenant), índices `(tenant_id, created_at desc)` e `(tenant_id, status)`, 400 iterações por consulta.

## Resultado medido
| Consulta | Política direta `app.tenant_id()` p50/p95 | Política `(select app.tenant_id())` p50/p95 | Sem RLS (superusuário) p50/p95 |
|---|---|---|---|
| Lista paginada (50 mais recentes) | 0,34 / 0,76 ms | 0,39 / 0,48 ms | 0,16 / 0,25 ms |
| Contagem por status | 0,80 / 1,29 ms | 0,75 / 0,96 ms | n/a |
| Lista sem filtro explícito (só RLS) | 0,37 / 0,48 ms | 0,26 / 0,52 ms | n/a |

Cada medida inclui `begin`, `app.begin_request`, a consulta e `rollback` (custo do contexto incluído nas colunas com RLS).
- Plano: com `(select ...)` aparece `InitPlan` (avaliado uma vez); com a forma direta a função SQL é expandida na condição do índice e o plano continua `Index Scan`. Nos dois casos o acesso por índice foi mantido. A expansão direta só é segura enquanto a função for inlinável; por isso a convenção `(select ...)` fica mantida (ARQ-TEN-004).
- Vazamento de contexto: conexão única reaproveitada; na transação seguinte sem `begin_request`, `app.tenant_id()` = null e 0 linhas visíveis (contexto é `set_config(..., true)`, escopo da transação).

## Critério pré-registrado (T0-035)
- "Contexto nunca vaza entre requisições (reuso de conexão)": ATENDIDO no teste acima e nos testes `tests/db/context.spec.ts`.
- "Latência p95 dentro de orçamento (a fixar)": orçamento PROPOSTO (PEND-V-48, a confirmar): p95 <= 5 ms para a consulta-chave (begin + begin_request + consulta + rollback) em staging; limite de regressão no CI 15 ms, mais verificação determinística de plano (Index Scan, sem Seq Scan) em `tests/db/budgets.spec.ts`. Resultado medido: p95 abaixo de 1,3 ms em todos os casos.

## Limites (não concluir além disto)
- Escala pequena (200 mil linhas, uma tabela) e sem rede: não representa produção; refazer em staging com volume e consultas reais (junções, `case_id`).
- Pooler (Supavisor/PgBouncer em modo transação) NÃO testado: não há pooler no ambiente. O desenho (contexto local à transação) é compatível por construção, mas está por provar. `SET LOCAL ROLE` não foi usado (login por papel, ADR-003).
- Políticas com junção/`exists` (ex.: `user_profiles`) não medidas em volume.

## Decisão sugerida
Manter política `(select app.tenant_id())` e contexto por transação. Provar pooler e orçamento antes do Portão A (PEND-V-48, PEND-V-49). Não substitui o ADR-003 (aceito só provisoriamente, PEND-F-09).
