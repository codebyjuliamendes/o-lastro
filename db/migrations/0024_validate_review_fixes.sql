-- 0024_validate_review_fixes.sql
-- Refs: PEND-V-74 itens 2, 5, 6, 8, 13. VALIDATE em arquivo próprio (lock curto; separado do NOT VALID de 0023).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.document_versions validate constraint document_versions_decided_stamp_check;
alter table app.document_versions validate constraint document_versions_stamp_pair_check;
alter table app.default_role_permissions validate constraint default_role_permissions_human_floor_check;
alter table app.payments validate constraint payments_reversal_same_receivable_fkey;
alter table app.fee_agreements validate constraint fee_agreements_kind_hourly_rate_check;
alter table app.fee_agreements validate constraint fee_agreements_kind_contingency_pct_check;
