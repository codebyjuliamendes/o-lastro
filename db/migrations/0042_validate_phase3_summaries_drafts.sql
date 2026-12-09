-- 0042_validate_phase3_summaries_drafts.sql: valida as constraints NOT VALID da 0041 (arquivo separado, sem bloqueio longo).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.operations validate constraint operations_type_check;
alter table app.citations validate constraint citations_one_owner_chk;
alter table app.citations validate constraint citations_summary_item_fk;
alter table app.citations validate constraint citations_finding_fk;
