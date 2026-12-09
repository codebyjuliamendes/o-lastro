-- 0053_validate_phase5_review_fixes.sql: VALIDATE das constraints NOT VALID da 0052 (arquivo separado: ENV-020..030).
set lock_timeout = '3s';
set statement_timeout = '120s';
alter table app.tenants validate constraint tenants_four_eyes_boolean;
alter table app.data_subject_requests validate constraint dsr_due_ceiling;
alter table app.data_subject_requests validate constraint dsr_identity_evidence;
alter table app.data_subject_requests validate constraint dsr_subject_hmac_len;
alter table app.data_subject_requests validate constraint dsr_last4_needs_hmac;
alter table app.data_subject_request_items validate constraint dsr_items_case_fk;
alter table app.data_subject_request_events validate constraint dsr_events_detail_keys;
