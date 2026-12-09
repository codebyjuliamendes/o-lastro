# ADR-027: ferramentas de build, teste e banco da Fase 0

Status: PROPOSTO (provisório; depende da aceitação da fundadora, PEND-F-09). Não altera ADR-001..026. Contexto: CLAUDE.md §7.5 e doc 02 §7 R0; PEND-V-46 pedia ADR de ferramentas de CI.

## Decisão
Escolha "boring" (Postgres + TypeScript + NestJS, ADR-001/002); versões FIXAS (sem `^`), verificadas com `npm view <pacote>@<versão>` em 2026-12-08 e instaladas com `npm install`.

| Peça | Escolha | Motivo / fonte |
|---|---|---|
| Runtime / pacotes | Node 22.23.5 (ambiente), npm 10.9.9, `package-lock.json` versionado | já presentes; sem gerenciador novo |
| Linguagem | TypeScript 6.0.3 | `typescript-eslint@8.75.0` declara peer `typescript >=4.8.4 <6.1.0` (`npm view typescript-eslint@8.75.0 peerDependencies`) |
| Framework | `@nestjs/common|core|platform-express` 12.6.3, `reflect-metadata` 0.2.2, `rxjs` 7.8.2 | ADR-001/002 |
| Banco / driver | PostgreSQL 16.15 nativo; `pg` 8.23.1 | driver mais usado, sem ORM (RLS e `begin_request` exigem SQL explícito, ADR-003) |
| Token | `jose` 6.3.0 | JWT/JWKS sem dependências; algoritmos fixados na verificação |
| Validação | `zod` 4.6.7 (instalado; uso entra com DTOs, PEND-V-30) | |
| Migração | migrador próprio `tools/migrate.ts` (SQL puro, checksum, uma transação por arquivo, recusa migração alterada/ausente) | evita ferramenta nova; regras ENV-020..030 testáveis |
| Teste | `node:test` + `tsc` (sem Jest) | menos dependências; banco real efêmero por arquivo; concorrência 1 (o guard de outbox usa `xmin` do cluster) |
| Lint | `eslint` 10.16.0 + `typescript-eslint` 8.75.0 + `prettier` 3.10.2 | |
| Fronteira de módulo | `dependency-cruiser` 18.9.0 (`.dependency-cruiser.cjs`) | ARQ-MOD-001/005/006, ARQ-CI-010 |
| Lint de migração | `tools/lint-migrations.ts` (estático) + `tools/catalog-lint.ts` (esquema resultante no banco) | ENV-020..026, SEC-CI-001/002/005 |

## Ambiente local
Docker: binário presente, daemon indisponível (`docker ps` falha: sem `/var/run/docker.sock`). Por isso o Postgres local sobe NATIVO (`scripts/db-local.sh`: `initdb` em `.local/`, socket, porta 54329) e `db/local/supabase_shim.sql` cria só o que o Supabase provê (`auth.users`, papéis da Data API). O shim NÃO é migração. Extensões `pgmq`, `pgvector` e `pg_cron` NÃO existem no ambiente (só `pgcrypto`): SPK-05 usou o plano B do ADR-005; SPK-10 não executável.

## Consequências
- CI precisa de Postgres 16 acessível por `PG*`; o mesmo `scripts/db-local.sh` serve de referência.
- Supabase real (Auth, pooler, Data API) NÃO foi exercitado; divergências possíveis ficam em PEND-V-49.
- Troca de ferramenta exige novo ADR; versões só mudam por PR com lockfile.
