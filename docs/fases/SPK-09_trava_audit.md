# SPK-09 (T0-038): trava de aprovação e audit encadeado sob tentativa de contorno

Status: PARCIAL. Executado só o que depende de código local; a corrida edição x aprovação não existe na Fase 0 (sem `approvals`). Dados sintéticos.
Reproduzir: `npm run build && eval "$(scripts/db-local.sh env)" && node dist/tests/spikes/spk09-audit.js`. Fonte: doc 03 §15 (SPK-09), RI-1, RI-5, ARQ-CI-011..013, ADR-009/010.

## Resultados medidos
Tentativas de `UPDATE`, `DELETE` e `TRUNCATE` em `audit.events`:
| Quem | Resultado |
|---|---|
| `api_login` (app_backend) | bloqueado: 42501 (sem privilégio) nas 3 operações |
| `worker_login` (app_worker) | bloqueado: 42501 nas 3 |
| superusuário | bloqueado: 55000 (gatilho `ENABLE ALWAYS`) nas 3 |
| superusuário + `session_replication_role = replica` | bloqueado: 55000 nas 3 (gatilho `ENABLE ALWAYS` não é desligado por `replica`) |

Contenção de escrita da trilha por tenant (N sessões escrevendo `audit.log` no MESMO tenant, 200 tx cada):
| Concorrência | tx/s | p95 |
|---|---|---|
| 1 | 1.015 | 1,73 ms |
| 4 | 3.279 | 2,34 ms |
| 8 | 4.938 | 2,50 ms |
| 16 | 5.415 | 5,17 ms |

Selagem concorrente (3 sessões `audit_sealer`, mesmo tenant): as 3 concluíram em 14 ms; cadeia verificável depois (selos = 2, inválidos = 0; a concorrência não duplicou selo).

Cobertura já automatizada no `verify`: `tests/db/audit.spec.ts` (hash de linha, UPDATE/DELETE/TRUNCATE bloqueados, adulteração detectada por `verify_tenant`, selos encadeados, âncora externa) e `tests/integration/jobs.spec.ts` (login de worker não assume ator humano; ator `ai` reprovado em `app.assert_human_staff`).

## Critério pré-registrado x resultado
- ARQ-CI-011 (IA/worker sem aprovar): ATENDIDO na parte existente (RI-1 no banco e na política). ARQ-CI-012/013 sobre aprovação: NÃO EXERCITADOS (dependem de `approvals`, Fase 1+).
- Cadeia verificável: ATENDIDO. Contenção dentro de limiar: orçamento PROPOSTO (PEND-V-48, a confirmar): p95 por transação <= 20 ms com 8 sessões no mesmo tenant (CI: 50 ms; `tests/db/budgets.spec.ts`; medido 2,5 ms); a escrita de eventos NÃO serializa em um "head" (o encadeamento é por selo, assíncrono), então não há gargalo por tenant até 16 sessões.

## Limites
Escrita medida com `audit.log` (sem a carga dos gatilhos de auditoria de negócio); um nó, sem rede; superusuário local pode, por `DROP TRIGGER`, remover a proteção: o que protege é a verificação posterior (selos + âncora externa), não impossibilidade física. A âncora externa real não foi testada (sem provedor).

## Decisão sugerida
Manter o desenho (hash por linha + selo por tenant). Repetir a carga com gatilhos de negócio ligados em staging. ADR-009/010 seguem provisórios (PEND-F-09).

## Achado posterior (revisão adversarial, migrações 0009 e 0010)
A revisão própria das migrações 0001..0008 achou, fora deste spike, dois defeitos corrigidos por migração nova: (1) `audit.capture` descartava UPDATE e zerava before/after em tabelas sem coluna redigida (`tenants`, `tenant_role_permissions`), porque `TG_ARGV` é NULL sem argumentos (0010; teste em `tests/db/audit.spec.ts`); (2) o ramo por claim `sub` da política `user_profiles_select` valia em sessão de servidor e permitia ler perfil de outro tenant forjando o GUC `request.jwt.claims` (0009; teste em `tests/db/context.spec.ts`). O que ocorreu em `tenants`/`tenant_role_permissions` antes da 0010 não é reconstituível pela trilha (eventos imutáveis).
