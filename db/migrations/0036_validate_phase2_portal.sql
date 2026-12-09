-- 0036: VALIDATE das constraints NOT VALID de 0034 (arquivo separado).
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.documents         validate constraint documents_received_contact_fk;
alter table app.document_versions validate constraint document_versions_contact_fk;
alter table app.document_uploads  validate constraint document_uploads_contact_fk;
alter table app.document_uploads  validate constraint document_uploads_item_fk;
alter table app.document_uploads  validate constraint document_uploads_creator_chk;
