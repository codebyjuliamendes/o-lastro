# ADR-028: justiça entre tenants na reivindicação da fila

Status: PROPOSTO (provisório; depende da aceitação da fundadora, PEND-F-09). Não altera ADR-001..026; especializa ADR-005 (filas) para o adaptador Postgres. Origem: PEND-V-50; SPK-05 cenário 4.

## Contexto
`ops.claim_outbox` (0005) reivindicava em FIFO global por `seq`. Medido em SPK-05: tenant leve com 20 eventos, publicados depois de um backlog de 5.000 de outro tenant, concluiu somente após ~4,3 s (junto com o fim do backlog). Critério pré-registrado (tenant leve não degrada com tenant pesado ativo) não atendido.

## Opções
| Opção | Avaliação |
|---|---|
| A. Round-robin com cota igual por tenant ativo em cada lote | Escolhida: um único SQL, sem estado novo, sem coluna nova, sem tabela de cursor; vazão preservada com 1 tenant ativo |
| B. Teto fixo de N eventos por tenant por lote | Reduz a vazão de um tenant isolado (lote curto) e exige calibrar N |
| C. Fila por tenant (partições ou `pgmq` por tenant) | Complexidade operacional; `pgmq` indisponível no ambiente (PEND-V-49); sem ganho para o volume da Fase 0 |
| D. Peso/prioridade por plano | Decisão de produto (fundadora); não necessária para provar justiça |

## Decisão
Opção A, na migração 0008 (índice de apoio na 0007, `CREATE INDEX CONCURRENTLY` em arquivo próprio):
- Tenants ativos = tenants com evento elegível (`pending`/`failed`, `next_attempt_at <= now()`, `txid < xmin`), obtidos por varredura "skip scan" recursiva em `outbox_tenant_pending_idx (tenant_id, seq)` parcial. Não lê `app.tenants` (evita depender de RLS/dono da função).
- Cota por tenant = `floor(p_batch / tenants_ativos)`, mínimo 1; dentro do tenant, ordem por `seq`. Com 1 tenant ativo a cota é o lote inteiro.
- `FOR UPDATE SKIP LOCKED` dentro da leitura de cada tenant: workers concorrentes recebem conjuntos disjuntos.
- Assinatura, lease, backoff, reaper e DLQ da 0005 inalterados; N-1 (chamada com 2 argumentos) segue válida.

## Consequências
- Um tenant leve entra no primeiro lote; um tenant pesado não ocupa mais que a sua cota por lote enquanto houver outros ativos. Não há prioridade entre tenants (decisão D fica com a fundadora).
- Custo: com 1 tenant e 230.000 pendentes, `claim_outbox(100)` p50 ~40 ms contra ~25 ms da versão FIFO (mesma máquina, SPK-05). A maior parte (~23 ms) é a varredura do reaper por tentativas esgotadas, herdada da 0005 (PEND-V-56).
- Ordem total por `seq` deixa de valer entre tenants (já não era garantia contratual); vale dentro do tenant.
- Provado em `tests/db/ops.spec.ts` (justiça, vazão, não-inanição, ordem por tenant, sem perda/duplicata) e no cenário 4 do SPK-05.
- Limites: sem `pgmq`; um nó; handlers vazios; justiça por contagem de eventos, não por custo de execução.
