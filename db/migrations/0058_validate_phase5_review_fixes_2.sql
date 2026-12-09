-- 0058_validate_phase5_review_fixes_2.sql: VALIDATE das constraints NOT VALID da 0057 (arquivo separado, ENV-020..030).
set lock_timeout = '3s';
set statement_timeout = '120s';
alter table app.data_subject_requests validate constraint dsr_identity_by_at;
alter table app.data_subject_requests validate constraint dsr_evidence_no_cpf;
alter table app.data_subject_request_events validate constraint dsr_events_type;
