-- migrate:no-transaction
-- 0054_phase5_dsr_items_case_idx.sql: índice da FK composta (tenant_id, case_id) dos itens de titular (M6), sem bloquear escrita.
set lock_timeout = '3s';
set statement_timeout = '0';
create index concurrently if not exists dsr_items_case_idx on app.data_subject_request_items (tenant_id, case_id) where case_id is not null;
