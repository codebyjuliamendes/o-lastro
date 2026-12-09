-- 0029_validate_documents_request_item.sql
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.documents validate constraint documents_request_item_fk;
