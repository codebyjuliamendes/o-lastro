-- 0047_phase4_review_fixes_constraints.sql: constraints sobre os índices da 0046 e FKs compostas com case_id (achados 7/8). NOT VALID; VALIDATE na 0048.
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.case_summaries add constraint case_summaries_tid_case_key unique using index case_summaries_tid_case_uq;
alter table app.case_summary_items add constraint case_summary_items_tid_case_key unique using index case_summary_items_tid_case_uq;
alter table app.review_findings add constraint review_findings_tid_case_key unique using index review_findings_tid_case_uq;

alter table app.case_summary_items add constraint case_summary_items_summary_case_fk
  foreign key (tenant_id, summary_id, case_id) references app.case_summaries (tenant_id, id, case_id) on delete restrict not valid;
alter table app.citations drop constraint citations_summary_item_fk;
alter table app.citations add constraint citations_summary_item_case_fk
  foreign key (tenant_id, summary_item_id, case_id) references app.case_summary_items (tenant_id, id, case_id) on delete restrict not valid;
alter table app.citations drop constraint citations_finding_fk;
alter table app.citations add constraint citations_finding_case_fk
  foreign key (tenant_id, finding_id, case_id) references app.review_findings (tenant_id, id, case_id) on delete restrict not valid;
