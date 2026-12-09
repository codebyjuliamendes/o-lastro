-- 0062_validate_phase5_review_fixes_3.sql: VALIDATE da constraint NOT VALID da 0060 (arquivo separado, ENV-020..030).
set lock_timeout = '3s';
set statement_timeout = '120s';
alter table app.data_subject_requests validate constraint dsr_evidence_no_cpf;
