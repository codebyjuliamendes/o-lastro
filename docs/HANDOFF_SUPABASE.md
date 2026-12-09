# Handoff: aplicar o banco em um projeto Supabase de desenvolvimento

## Contexto do projeto

Plataforma SaaS multi-tenant de gestão jurídica com IA para escritórios de advocacia do Brasil. Backend NestJS (monólito modular) sobre Postgres com RLS. Leia `CLAUDE.md` (regras invioláveis RI-1..RI-7) antes de qualquer ação. Todo o desenvolvimento ocorreu em Postgres 16 local; **nada foi testado em Supabase** (PEND VER-013).

## Tarefa

Aplicar `db/migrations/0001..0065` (ordem numérica) em um projeto Supabase **novo, de desenvolvimento, sem dados**, e reportar o resultado.

## Regras

1. Dados somente sintéticos. Nunca dado real de cliente.
2. Migrations existentes são imutáveis. Não editar. Se falhar no Supabase, pare, reporte o erro exato e proponha migration nova (0066+) em arquivo separado, sem aplicá-la sem revisão.
3. Aplicar com `tools/migrate.ts` (trata arquivos `-- migrate:no-transaction` e blocos `$$`). Os arquivos com `create index concurrently` não rodam dentro de transação.
4. Há papéis não-superuser dono de funções `SECURITY DEFINER` (portal_owner, citation_recorder, citation_verifier, usage_writer, platform_operator, dsr_checker, audit_sealer, operation_reaper, app_backend, app_worker, entre outros). No Supabase, `ALTER OWNER`/`SET ROLE` podem falhar (VER-013). Reporte cada falha.
5. RLS `ENABLE`+`FORCE` em toda tabela de negócio. Confirme que nenhum papel de runtime tem `BYPASSRLS` ou superuser.
6. Senhas dos papéis: gerar no painel do Supabase. Nunca em chat, repositório, log ou arquivo versionado.
7. Não habilitar Supabase Auth, Realtime, Storage nem Edge Functions. Identidade (V-52), região e hospedagem (SPK-12) são decisões da fundadora, ainda abertas.
8. Não usar `service_role` fora do que for estritamente necessário para aplicar migrations.

## Entrega esperada

- Lista de migrations aplicadas e das que falharam, com a mensagem literal do erro.
- Saída de `npm run verify` apontando para o projeto (variáveis de conexão fornecidas pela fundadora, não gravadas no repo).
- Nenhuma alteração em arquivos existentes. Qualquer correção proposta vai em arquivo novo.
