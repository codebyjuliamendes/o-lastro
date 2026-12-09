-- migrate:no-transaction
-- 0046_phase4_review_fixes_indexes.sql: índices únicos que sustentam FKs compostas (achados 7/8) e índices de canais (achado 23), sem bloquear escrita.
set lock_timeout = '3s';
set statement_timeout = '0';
create unique index concurrently if not exists case_summaries_tid_case_uq on app.case_summaries (tenant_id, id, case_id);
create unique index concurrently if not exists case_summary_items_tid_case_uq on app.case_summary_items (tenant_id, id, case_id);
create unique index concurrently if not exists review_findings_tid_case_uq on app.review_findings (tenant_id, id, case_id);
create index concurrently if not exists contact_channels_contact_all_idx on app.contact_channels (tenant_id, contact_id);
create unique index concurrently if not exists contact_channels_one_primary_uq on app.contact_channels (tenant_id, contact_id, channel) where is_primary and is_active;
drop index concurrently if exists app.contact_channels_contact_idx;
