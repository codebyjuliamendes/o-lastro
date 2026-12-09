# SPK-05 (T0-034): fila, justiça entre tenants, retry/DLQ/reaper

Status: PARCIAL; justiça entre tenants CORRIGIDA em 0007/0008 (ADR-028) e re-medida abaixo; Portão A segue aberto (pgmq/Supabase não testados). Testado o plano B do ADR-005 (tabela `ops.outbox_events` + `FOR UPDATE SKIP LOCKED`); `pgmq` NÃO testado (extensão indisponível no ambiente: `pg_available_extensions` só lista `pgcrypto`). Dados sintéticos.
Reproduzir: `npm run build && eval "$(scripts/db-local.sh env)" && node dist/tests/spikes/spk05-queue.js`. Fonte: doc 03 §15 (SPK-05), ADR-005, ARQ-JOB-*, ARQ-DLQ-*.

## Ambiente
PostgreSQL 16.15 nativo, socket local, 3 consumers no mesmo processo Node (`worker_login`), lote 100, lease 30 s (1 s no teste de morte). Handler sem trabalho real: mede a fila, não o domínio.

## Resultados medidos
| # | Cenário | Resultado |
|---|---|---|
| 1 | 6.000 eventos, 3 consumers concorrentes, mesmo grupo | 2.677 ev/s antes; 2.435 a 2.685 ev/s depois (3 execuções); efeitos = 6.000; duplicados = 0; pendentes = 0 |
| 2 | Worker "morto" (100 reivindicados sem concluir, lease 1 s) | após a lease, 200/200 processados; perdidos = 0 |
| 3 | Veneno (tipo sem handler) + 5 eventos válidos | 5 ok; 1 falha permanente; 1 linha em `ops.dead_letters`; a fila seguiu |
| 4 | Justiça: tenant A com 5.000 eventos, tenant B com 20 publicados DEPOIS | ANTES (0005, FIFO global): B concluiu em p50 = 4.277 ms (máx 4.284 ms), junto com o fim do backlog de A (total 4.286 ms). DEPOIS (0008, cota por tenant): B concluiu em p50 = 41 a 66 ms, máx 46 a 75 ms (3 execuções); A total 3.847 a 5.057 ms |
| 5 | Consulta de usuário (p95) durante o consumo | 0,35 ms sem fila; 0,38 ms com consumo ativo (sobreposição não verificada; indício fraco) |

Testes automatizados correspondentes (rodam no `verify`): `tests/integration/jobs.spec.ts` (rollback descarta evento, idempotência, tenant_mismatch, backoff e DLQ, concorrência sem duplicidade) e `tests/db/ops.spec.ts` (lease, reaper, veneno, guard de transações abertas).

## Critério pré-registrado x resultado
- Sem perda; duplicatas absorvidas pela idempotência; DLQ funcional: ATENDIDO (1, 2, 3), repetido após a 0008 (efeitos = 6.000, duplicados = 0, perdidos = 0, veneno em `ops.dead_letters`).
- "Tenant leve NÃO degrada além do limiar com tenant pesado ativo": ATENDIDO. Espera do tenant leve caiu de ~4,3 s para ~0,05 s (cerca de 80 vezes menos), com vazão agregada equivalente. Orçamento PROPOSTO (PEND-V-48): tenant leve com backlog alheio concluir em até 500 ms (limite de regressão no CI: 2.000 ms) e `claim_outbox(100)` p50 até 100 ms (CI: 400 ms); valores em `tests/support/budgets.ts`, teste `tests/db/budgets.spec.ts`.
- Impacto em consulta de usuário: p95 0,31 a 0,45 ms sem fila e 0,39 a 0,56 ms com consumo ativo (sobreposição não verificada; indício, não prova).
- Custo da reivindicação: com 1 tenant e 230.000 pendentes, `claim_outbox(100)` p50 ~40 ms (FIFO anterior ~25 ms); com 41 tenants (1 com 150.000 e 40 com 2.000), o 1º lote trouxe 82 eventos de 41 tenants (cota 2 cada).

## Limites
Um processo, uma máquina, sem rede, handlers vazios; `pgmq` e fila externa não avaliados; não há medição de CPU/IO do banco; limiares de idade da mensagem não calibrados (ARQ-DLQ-003 é PROPOSTA). Justiça por contagem de eventos (não por custo de execução); sem prioridade por plano (decisão de produto). A varredura do reaper da 0005 é O(pendentes) (PEND-V-56).

## Decisão
Cota igual por tenant ativo (ADR-028, PROPOSTO). Não fecha o Portão A (PEND-V-49/53).
