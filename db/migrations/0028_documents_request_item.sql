-- 0028_documents_request_item.sql: vínculo documento -> item de solicitação (Fase 2). FK NOT VALID (coluna nova, tudo NULL); VALIDATE em 0029.
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.documents add column request_item_id uuid;
alter table app.documents add constraint documents_request_item_fk
  foreign key (tenant_id, request_item_id) references app.document_request_items (tenant_id, id) on delete restrict not valid;
