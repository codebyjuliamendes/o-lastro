-- 0056_validate_phase5_indicators_audit_verify.sql: valida a constraint NOT VALID da 0055 (arquivo separado, sem bloqueio longo).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.operations validate constraint operations_type_check;
