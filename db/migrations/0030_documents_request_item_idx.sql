-- migrate:no-transaction
-- 0030_documents_request_item_idx.sql: índice da FK sem bloquear escrita.
set lock_timeout = '3s';
set statement_timeout = '0';
create index concurrently if not exists documents_request_item_idx on app.documents (tenant_id, request_item_id) where request_item_id is not null;
