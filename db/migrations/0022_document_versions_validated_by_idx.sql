-- migrate:no-transaction
-- 0022_document_versions_validated_by_idx.sql
-- Refs: 0021 (validated_by), DAT-FK-001 (FK com índice). Índice criado sem bloquear escrita, em arquivo próprio.
set lock_timeout = '3s';
set statement_timeout = '0';
create index concurrently document_versions_validated_by_idx on app.document_versions (tenant_id, validated_by);
