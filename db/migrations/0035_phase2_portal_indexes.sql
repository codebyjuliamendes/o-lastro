-- migrate:no-transaction
-- 0035: índices das FKs de 0034 (CONCURRENTLY, arquivo separado).
set lock_timeout = '3s';
set statement_timeout = '60s';
create index concurrently if not exists documents_received_contact_idx on app.documents (tenant_id, received_from_contact_id);
create index concurrently if not exists document_versions_contact_idx on app.document_versions (tenant_id, uploaded_by_contact_id);
create index concurrently if not exists document_uploads_contact_idx on app.document_uploads (tenant_id, created_by_contact_id);
create index concurrently if not exists document_uploads_item_idx on app.document_uploads (tenant_id, request_item_id);
