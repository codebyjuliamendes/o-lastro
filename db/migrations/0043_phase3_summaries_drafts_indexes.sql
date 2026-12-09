-- migrate:no-transaction
-- 0043_phase3_summaries_drafts_indexes.sql: índices das FKs novas de app.citations (tabela existente) sem bloquear escrita.
set lock_timeout = '3s';
set statement_timeout = '0';
create index concurrently if not exists citations_summary_item_idx on app.citations (tenant_id, summary_item_id) where summary_item_id is not null;
create index concurrently if not exists citations_finding_idx on app.citations (tenant_id, finding_id) where finding_id is not null;
