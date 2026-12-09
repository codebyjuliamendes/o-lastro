-- migrate:no-transaction
-- 0061_phase5_audit_verify_inflight_idx_rebuild.sql: recria o índice único do audit_verify (backstop de 1 verificação em voo por tenant) se a 0060 o descartou por estar INVALID.
-- Idempotente: com o índice válido já presente, é no-op. Sem lock de escrita (CONCURRENTLY).
-- Pré-condição operacional: nenhuma linha duplicada em voo (queued/running do mesmo tenant); o reaper (0060) fecha as presas.
set lock_timeout = '3s';
set statement_timeout = '0';
create unique index concurrently if not exists operations_audit_verify_inflight_uq on app.operations (tenant_id) where type = 'audit_verify' and status in ('queued','running');
