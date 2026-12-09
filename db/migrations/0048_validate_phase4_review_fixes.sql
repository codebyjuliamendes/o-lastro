-- 0048_validate_phase4_review_fixes.sql: valida as constraints NOT VALID das 0045/0047 (arquivo separado).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.tenant_role_permissions validate constraint tenant_role_permissions_human_floor_check;
alter table app.default_role_permissions validate constraint default_role_permissions_human_floor_check;
alter table app.draft_version_references validate constraint draft_refs_verifier_chk;
alter table app.review_findings validate constraint review_findings_no_acknowledged_chk;
alter table app.outbound_messages validate constraint outbound_messages_body_pair_chk;
alter table app.case_summary_items validate constraint case_summary_items_summary_case_fk;
alter table app.citations validate constraint citations_summary_item_case_fk;
alter table app.citations validate constraint citations_finding_case_fk;
