-- migrate:no-transaction
-- 0025_document_versions_validated_by_partial_idx.sql
-- Refs: PEND-V-74 item 7. Substitui o índice de 0022 (possivelmente INVALID após falha) por parcial (a maioria das versões não é validada).
set lock_timeout = '3s';
set statement_timeout = '0';
drop index concurrently if exists app.document_versions_validated_by_idx;
create index concurrently document_versions_validated_by_idx on app.document_versions (tenant_id, validated_by) where validated_by is not null;
