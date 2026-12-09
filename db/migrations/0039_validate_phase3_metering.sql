-- 0039_validate_phase3_metering.sql: valida as constraints NOT VALID da 0038 (arquivo separado, sem bloqueio longo).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.ai_runs validate constraint ai_runs_latency_chk;
alter table app.ai_runs validate constraint ai_runs_requested_by_fk;
alter table app.ai_runs validate constraint ai_runs_zdr_or_needs_human_chk;
alter table app.outbound_messages validate constraint outbound_messages_body_sha_chk;
