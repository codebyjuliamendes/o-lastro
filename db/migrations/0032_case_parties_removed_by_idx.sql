-- migrate:no-transaction
-- 0032_case_parties_removed_by_idx.sql: índice da FK removed_by (CONCURRENTLY em arquivo separado). Refs: PEND-V-74 item 17, DAT-FK-001.
set lock_timeout = '3s';
set statement_timeout = '60s';
create index concurrently if not exists case_parties_removed_by_idx on app.case_parties (tenant_id, removed_by);
