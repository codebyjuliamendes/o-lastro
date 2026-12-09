-- migrate:no-transaction
-- 0059_phase5_audit_verify_inflight_idx.sql: no máximo UMA verificação de cadeia em voo por tenant (backstop do pré-teste do serviço), sem bloquear escrita.
-- Pré-condição operacional: nenhuma linha duplicada em voo (a 0055 criou audit_verify; se houver duas queued/running do mesmo tenant, concluir/falhar uma antes).
set lock_timeout = '3s';
set statement_timeout = '0';
create unique index concurrently if not exists operations_audit_verify_inflight_uq on app.operations (tenant_id) where type = 'audit_verify' and status in ('queued','running');
