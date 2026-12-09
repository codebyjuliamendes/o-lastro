-- migrate:no-transaction
-- 0040_phase3_metering_indexes.sql: índice da FK ai_runs.requested_by sem bloquear escrita.
set lock_timeout = '3s';
set statement_timeout = '0';
create index concurrently if not exists ai_runs_requested_by_idx on app.ai_runs (tenant_id, requested_by) where requested_by is not null;
