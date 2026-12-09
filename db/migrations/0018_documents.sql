-- 0018_documents.sql
-- Refs: doc 04 §6.4 (documentos), EP-07, T1-018..022, RI-5 (versões imutáveis com sha256), REQ-DAT-012, ADR-API-010 (download só por URL assinada emitida pela API).
-- Fora deste corte (PENDENCIAS): portal do cliente (received_from_contact_id/request_item_id), páginas/OCR persistidos, validação humana (document.validate), legal_hold/purge.
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.document_origin   as enum ('client_portal','client_whatsapp','staff_upload','system_generated','import');
create type app.scan_status       as enum ('pending','clean','infected','error');
create type app.validation_status as enum ('pending','under_review','approved','rejected','resubmission_requested');

create table app.documents (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  case_id             uuid not null,
  title               text not null check (length(btrim(title)) > 0),
  doc_type            text,
  origin              app.document_origin not null default 'staff_upload',
  current_version_id  uuid,
  visible_to_client   boolean not null default false,
  legal_hold          boolean not null default false,
  deleted_at          timestamptz,
  created_by_actor    app.actor_type not null default 'user',
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  row_version         integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index documents_case_idx on app.documents (tenant_id, case_id, created_at, id) where deleted_at is null;
create index documents_created_by_idx on app.documents (tenant_id, created_by);

-- Versões: bytes imutáveis (storage_path, sha256 ...). Só estado de varredura/processamento muda (RI-5).
create table app.document_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  document_id      uuid not null,
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  storage_bucket   text not null default 'documents',
  storage_path     text not null,
  sha256           bytea not null check (octet_length(sha256) = 32),
  size_bytes       bigint not null check (size_bytes > 0),
  mime_type        text not null,
  original_filename text,
  page_count       integer check (page_count > 0),
  scan_status      app.scan_status not null default 'pending',
  validation_status app.validation_status not null default 'pending',
  rejection_reason text,
  uploaded_by_actor app.actor_type not null,
  uploaded_by      uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  unique (document_id, version_no),
  unique (storage_bucket, storage_path),
  check (storage_path like tenant_id::text || '/' || case_id::text || '/%'),      -- convenção /{tenant}/{caso}/...
  check (validation_status not in ('rejected','resubmission_requested') or length(btrim(coalesce(rejection_reason,''))) >= 3),
  foreign key (tenant_id, document_id, case_id) references app.documents (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, uploaded_by) references app.memberships (tenant_id, id) on delete restrict
);
create index document_versions_case_idx on app.document_versions (tenant_id, case_id);
create index document_versions_doc_idx on app.document_versions (tenant_id, document_id, version_no);
create index document_versions_uploader_idx on app.document_versions (tenant_id, uploaded_by);
create trigger document_versions_immutable before update or delete on app.document_versions
  for each row execute function app.forbid_column_change('tenant_id','document_id','case_id','version_no','storage_bucket','storage_path','sha256','size_bytes','mime_type','original_filename','uploaded_by_actor','uploaded_by','created_at');

alter table app.documents
  add constraint documents_current_version_fk foreign key (tenant_id, current_version_id) references app.document_versions (tenant_id, id) on delete restrict deferrable initially deferred;
create index documents_current_version_idx on app.documents (tenant_id, current_version_id);

-- Sessões de upload direto (fase 1 do contrato): a API emite a URL assinada; o cliente envia os bytes ao Storage; a fase 2 confirma.
create table app.document_uploads (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references app.tenants(id) on delete restrict,
  case_id        uuid not null,
  document_id    uuid,                                   -- nulo = documento novo; preenchido = nova versão
  file_name      text not null check (length(btrim(file_name)) > 0),
  mime_type      text not null,
  size_bytes     bigint not null check (size_bytes > 0),
  sha256         bytea not null check (octet_length(sha256) = 32),
  storage_path   text not null,
  expires_at     timestamptz not null,
  completed_at   timestamptz,
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (storage_path),
  check (storage_path like tenant_id::text || '/' || case_id::text || '/%'),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_id) references app.documents (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index document_uploads_case_idx on app.document_uploads (tenant_id, case_id);
create index document_uploads_document_idx on app.document_uploads (tenant_id, document_id);
create index document_uploads_created_by_idx on app.document_uploads (tenant_id, created_by);

create trigger documents_touch        before update on app.documents        for each row execute function app.touch_row();
create trigger document_versions_touch before update on app.document_versions for each row execute function app.touch_row();
create trigger documents_audit         after insert or update or delete on app.documents         for each row execute function audit.capture();
create trigger document_versions_audit after insert or update or delete on app.document_versions for each row execute function audit.capture('original_filename');
create trigger document_uploads_audit  after insert or update or delete on app.document_uploads  for each row execute function audit.capture('file_name');

alter table app.documents         enable row level security;  alter table app.documents         force row level security;
alter table app.document_versions enable row level security;  alter table app.document_versions force row level security;
alter table app.document_uploads  enable row level security;  alter table app.document_uploads  force row level security;

create policy documents_select on app.documents for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and deleted_at is null and app.can_access_case(case_id)
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('document.read'))));
create policy documents_insert on app.documents for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id));
create policy documents_update on app.documents for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')));

create policy document_versions_select on app.document_versions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id)
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('document.read'))));
create policy document_versions_insert on app.document_versions for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id));
create policy document_versions_update on app.document_versions for update
  using (tenant_id = (select app.tenant_id()) and app.can_access_case(case_id)
         and (((select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload'))) or (select app.actor_kind()) = 'system'))
  with check (tenant_id = (select app.tenant_id())
         and (((select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload'))) or (select app.actor_kind()) = 'system'));

create policy document_uploads_select on app.document_uploads for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id));
create policy document_uploads_insert on app.document_uploads for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id));
create policy document_uploads_update on app.document_uploads for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('document.upload')));

revoke all on app.documents, app.document_versions, app.document_uploads from public;
grant select, insert, update on app.documents, app.document_uploads to app_backend;
grant select, insert on app.document_versions to app_backend;
grant update (scan_status, page_count, updated_at, row_version) on app.document_versions to app_backend, app_worker;   -- RI-5: bytes/sha256 não são atualizáveis
grant select on app.documents, app.document_versions to app_worker;
