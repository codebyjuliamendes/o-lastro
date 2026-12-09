-- 0034_phase2_portal_messaging_operations.sql
-- Fase 2 (PEND-V-77): mecanismo do portal MOD-20 (EP-AUTH-004/005, EP-POR-001..007), envio ao cliente (EP-REQ-006), operações assíncronas (EP-OPS-001, EP-AIX-001, EP-DOC-011).
-- SEM consentimento/base legal (PEND-V-68): o portão de mensageria consulta uma PORTA (ConsentPort) cujo único adaptador é um double com negação por padrão.
-- Forward-only; 0001-0033 intactas. Índices das FKs novas em 0035 (CONCURRENTLY) e VALIDATE em 0036.
-- Resgate do código de uso único: funções SECURITY DEFINER cujo DONO é portal_owner (NOSUPERUSER, NOBYPASSRLS), com políticas `to portal_owner using (true)` SOMENTE
-- nas tabelas do portal (links/sessões); nenhum papel de runtime tem privilégio direto em portal_links/portal_sessions.
set lock_timeout = '3s';
set statement_timeout = '60s';

insert into app.permissions (code, description, is_sensitive) values
  ('message.send','Enviar mensagens ao cliente (portão de mensageria)', false),
  ('ai.run','Disparar processamento por IA (extração e reprocesso)', false);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','message.send'), ('admin','message.send'), ('lawyer','message.send'), ('paralegal','message.send'),
  ('owner','ai.run'), ('admin','ai.run'), ('lawyer','ai.run'), ('paralegal','ai.run')
on conflict do nothing;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'portal_owner') then
    create role portal_owner nologin noinherit nosuperuser nobypassrls;
  end if;
end $$;
do $$ begin execute format('grant portal_owner to %I', current_user); end $$;

-- ===================== Autorização do cliente por caso =====================
create table app.case_client_access (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  case_id            uuid not null,
  contact_id         uuid not null,
  can_view_documents boolean not null default false,
  can_view_updates   boolean not null default true,
  can_upload         boolean not null default true,
  granted_by         uuid not null,
  granted_at         timestamptz not null default now(),
  revoked_at         timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index case_client_access_active_uq on app.case_client_access (tenant_id, case_id, contact_id) where revoked_at is null;
create index case_client_access_contact_idx on app.case_client_access (tenant_id, contact_id) where revoked_at is null;
create index case_client_access_case_idx on app.case_client_access (tenant_id, case_id);
create index case_client_access_granted_by_idx on app.case_client_access (tenant_id, granted_by);
create trigger case_client_access_audit after insert or update or delete on app.case_client_access for each row execute function audit.capture();

-- ===================== Links do portal (só o hash do token; REQ-DAT-028) =====================
create table app.portal_links (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  contact_id          uuid not null,
  token_hash          bytea not null unique check (octet_length(token_hash) = 32),
  purpose             text not null check (purpose in ('portal_access','document_request')),
  document_request_id uuid,
  expires_at          timestamptz not null,
  max_uses            smallint not null default 1 check (max_uses between 1 and 100),
  used_count          smallint not null default 0 check (used_count >= 0),
  failed_attempts     smallint not null default 0 check (failed_attempts >= 0),
  locked_until        timestamptz,
  revoked_at          timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  check (expires_at > created_at),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index portal_links_contact_idx on app.portal_links (tenant_id, contact_id);
create index portal_links_request_idx on app.portal_links (tenant_id, document_request_id);
create index portal_links_created_by_idx on app.portal_links (tenant_id, created_by);
create index portal_links_expiry_idx on app.portal_links (expires_at) where revoked_at is null;

-- ===================== Sessões do portal (token opaco; só o hash) =====================
create table app.portal_sessions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references app.tenants(id) on delete restrict,
  contact_id   uuid not null,
  link_id      uuid not null,
  token_hash   bytea not null unique check (octet_length(token_hash) = 32),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  client_ip    inet,
  unique (tenant_id, id),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, link_id) references app.portal_links (tenant_id, id) on delete restrict
);
create index portal_sessions_contact_idx on app.portal_sessions (tenant_id, contact_id);
create index portal_sessions_link_idx on app.portal_sessions (tenant_id, link_id);

-- ===================== Mensagens ao cliente (envio por worker; provedor por porta) =====================
create table app.outbound_messages (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  case_id             uuid not null,
  document_request_id uuid,
  contact_id          uuid not null,
  channel             text not null check (channel in ('whatsapp','email')),
  purpose             text not null check (purpose in ('document_request','document_reminder','document_rejected','portal_access','case_update','generic_utility')),
  status              text not null default 'queued' check (status in ('queued','sent','failed','blocked')),
  blocked_reason      text check (blocked_reason in ('no_consent','opted_out','quiet_hours','frequency_cap','template_not_approved','account_not_connected','no_channel')),
  link_id             uuid,
  provider_message_id text,
  attempts            integer not null default 0 check (attempts >= 0),
  error_code          text,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  updated_at          timestamptz not null default now(),
  row_version         integer not null default 1,
  unique (tenant_id, id),
  check ((status = 'blocked') = (blocked_reason is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id) on delete restrict,
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, link_id) references app.portal_links (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index outbound_messages_case_idx on app.outbound_messages (tenant_id, case_id, created_at);
create index outbound_messages_request_idx on app.outbound_messages (tenant_id, document_request_id);
create index outbound_messages_contact_idx on app.outbound_messages (tenant_id, contact_id, created_at);
create index outbound_messages_link_idx on app.outbound_messages (tenant_id, link_id);
create index outbound_messages_created_by_idx on app.outbound_messages (tenant_id, created_by);
create trigger outbound_messages_touch before update on app.outbound_messages for each row execute function app.touch_row();
create trigger outbound_messages_audit after insert or update or delete on app.outbound_messages for each row execute function audit.capture();

-- ===================== Operações assíncronas (EP-OPS-001; 202 + /v1/operations/{id}) =====================
create table app.operations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id) on delete restrict,
  case_id       uuid,
  type          text not null check (type in ('extraction','reprocess')),
  status        text not null default 'queued' check (status in ('queued','running','succeeded','failed','canceled')),
  resource_type text not null,
  resource_id   uuid not null,
  progress      jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object'),
  result        jsonb check (result is null or jsonb_typeof(result) = 'object'),
  error_code    text,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz,
  row_version   integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index operations_case_idx on app.operations (tenant_id, case_id, created_at);
create index operations_created_by_idx on app.operations (tenant_id, created_by);
create trigger operations_touch before update on app.operations for each row execute function app.touch_row();

-- ===================== Colunas do upload pelo portal (expand; NOT VALID/índices em 0035/0036) =====================
alter table app.documents          add column received_from_contact_id uuid;
alter table app.document_versions  add column uploaded_by_contact_id uuid;
alter table app.document_uploads   alter column created_by drop not null;   -- lint:allow MIG-REWRITE metadado apenas (DROP NOT NULL não reescreve)
alter table app.document_uploads   add column created_by_contact_id uuid;
alter table app.document_uploads   add column request_item_id uuid;
alter table app.documents          add constraint documents_received_contact_fk foreign key (tenant_id, received_from_contact_id) references app.client_contacts (tenant_id, id) on delete restrict not valid;
alter table app.document_versions  add constraint document_versions_contact_fk foreign key (tenant_id, uploaded_by_contact_id) references app.client_contacts (tenant_id, id) on delete restrict not valid;
alter table app.document_uploads   add constraint document_uploads_contact_fk foreign key (tenant_id, created_by_contact_id) references app.client_contacts (tenant_id, id) on delete restrict not valid;
alter table app.document_uploads   add constraint document_uploads_item_fk foreign key (tenant_id, request_item_id) references app.document_request_items (tenant_id, id) on delete restrict not valid;
alter table app.document_uploads   add constraint document_uploads_creator_chk check (created_by is not null or created_by_contact_id is not null) not valid;
-- o carimbo de quem enviou é imutável também para o contato (gatilho adicional; o original de 0018 permanece)
create trigger document_versions_immutable_contact before update or delete on app.document_versions
  for each row execute function app.forbid_column_change('uploaded_by_contact_id');

-- ===================== Funções de apoio de política =====================
create function app.client_can_case(p_case uuid, p_need_upload boolean default false) returns boolean language sql stable as $$
  select (select app.actor_kind()) = 'client' and exists (
    select 1 from app.case_client_access a
     where a.tenant_id = (select app.tenant_id()) and a.case_id = p_case and a.contact_id = (select app.contact_id())
       and a.revoked_at is null and (not p_need_upload or a.can_upload))
$$;
revoke execute on function app.client_can_case(uuid, boolean) from public;
grant execute on function app.client_can_case(uuid, boolean) to app_backend, app_worker;

-- Item: cliente só marca recebimento (status/last_document_id); qualquer outra coluna é imutável para ele.
create function app.request_items_client_guard() returns trigger language plpgsql as $$
begin
  if app.actor_kind() = 'client' then
    if new.status is distinct from 'received' or old.status not in ('pending','rejected','received') then
      raise exception 'cliente só marca item como recebido' using errcode = 'P0403';
    end if;
    if (new.tenant_id, new.request_id, new.case_id, new.doc_type, new.name, new.instructions, new.is_required, new.due_at,
        new.rejection_reason, new.decided_by, new.decided_at, new.position)
       is distinct from (old.tenant_id, old.request_id, old.case_id, old.doc_type, old.name, old.instructions, old.is_required, old.due_at,
        old.rejection_reason, old.decided_by, old.decided_at, old.position) then
      raise exception 'cliente não altera campos do item' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger request_items_client_guard before update on app.document_request_items for each row execute function app.request_items_client_guard();

-- Documento: cliente só aponta a versão corrente do próprio documento (qualquer outra coluna é imutável para ele).
create function app.documents_client_guard() returns trigger language plpgsql as $$
begin
  if app.actor_kind() = 'client' then
    if (new.tenant_id, new.case_id, new.title, new.doc_type, new.origin, new.visible_to_client, new.legal_hold, new.deleted_at, new.created_by_actor, new.created_by,
        new.received_from_contact_id, new.request_item_id)
       is distinct from (old.tenant_id, old.case_id, old.title, old.doc_type, old.origin, old.visible_to_client, old.legal_hold, old.deleted_at, old.created_by_actor, old.created_by,
        old.received_from_contact_id, old.request_item_id) then
      raise exception 'cliente só altera a versão corrente do próprio documento' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger documents_client_guard before update on app.documents for each row execute function app.documents_client_guard();

-- Mensagem: worker só atualiza o resultado do envio; identidade imutável.
create trigger outbound_messages_immutable before update or delete on app.outbound_messages
  for each row execute function app.forbid_column_change('tenant_id','case_id','document_request_id','contact_id','channel','purpose','link_id','created_by','created_at');
create function app.outbound_messages_guard() returns trigger language plpgsql as $$
begin
  if app.actor_kind() = 'system' and tg_op = 'UPDATE' and old.status <> 'queued' then
    raise exception 'mensagem já processada' using errcode = '55000';
  end if;
  if app.actor_kind() = 'system' and new.status = 'queued' and tg_op = 'UPDATE' then
    raise exception 'worker não recoloca mensagem na fila' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger outbound_messages_guard before update on app.outbound_messages for each row execute function app.outbound_messages_guard();

-- ===================== RLS =====================
alter table app.case_client_access enable row level security; alter table app.case_client_access force row level security;
alter table app.portal_links       enable row level security; alter table app.portal_links       force row level security;
alter table app.portal_sessions    enable row level security; alter table app.portal_sessions    force row level security;
alter table app.outbound_messages  enable row level security; alter table app.outbound_messages  force row level security;
alter table app.operations         enable row level security; alter table app.operations         force row level security;

create policy case_client_access_select on app.case_client_access for select
  using (tenant_id = (select app.tenant_id())
         and (((select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id))
              or ((select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()) and revoked_at is null)));
create policy case_client_access_insert on app.case_client_access for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id));
create policy case_client_access_update on app.case_client_access for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')));

-- Links: equipe cria/lê (só hash); worker lê para recalcular o token (REQ-DAT-028); resgate/uso só pelo DEFINER do portal_owner.
create policy portal_links_select on app.portal_links for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('message.send'))));
create policy portal_links_insert on app.portal_links for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('message.send')));
create policy portal_links_update on app.portal_links for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('message.send')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('message.send')));
create policy portal_links_owner_all on app.portal_links to portal_owner using (true) with check (true);
create policy portal_sessions_owner_all on app.portal_sessions to portal_owner using (true) with check (true);
-- o contato enxerga a PRÓPRIA linha (o portal confere is_active a cada requisição; portal_owner NÃO lê client_contacts)
create policy client_contacts_self_select on app.client_contacts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and id = (select app.contact_id()));

create policy outbound_messages_select on app.outbound_messages for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or ((select app.has_permission('message.send')) and app.can_access_case(case_id))));
create policy outbound_messages_insert on app.outbound_messages for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('message.send'))
              and app.can_access_case(case_id) and created_by = (select app.membership_id()));
-- worker: só registra o resultado do envio (queued -> sent|failed|blocked), RI-1: nenhuma decisão.
create policy outbound_messages_update on app.outbound_messages for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system')
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and status in ('sent','failed','blocked'));

create policy outbound_messages_client_select on app.outbound_messages for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()) and status = 'sent'
         and app.client_can_case(case_id));

create policy operations_select on app.operations for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('ai.run')) or created_by = (select app.membership_id())));
create policy operations_insert on app.operations for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('ai.run'))
              and (case_id is null or app.can_access_case(case_id)) and created_by = (select app.membership_id()));
create policy operations_update on app.operations for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system')
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system');

-- Políticas do cliente nas tabelas existentes (aditivas; staff/system intocados).
create policy cases_client_select on app.cases for select
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(id));
create policy doc_requests_client_select on app.document_requests for select
  using (tenant_id = (select app.tenant_id()) and status in ('sent','partial','complete','overdue') and app.client_can_case(case_id)
         and contact_id = (select app.contact_id()));
create policy doc_req_items_client_select on app.document_request_items for select
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id)
         and exists (select 1 from app.document_requests r where r.tenant_id = tenant_id and r.id = request_id
                     and r.contact_id = (select app.contact_id()) and r.status in ('sent','partial','complete','overdue')));
create policy doc_req_items_client_update on app.document_request_items for update
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and status in ('pending','rejected','received')
         and exists (select 1 from app.document_requests r where r.tenant_id = tenant_id and r.id = request_id
                     and r.contact_id = (select app.contact_id()) and r.status in ('sent','partial','overdue')))
  with check (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and status = 'received');
create policy documents_client_select on app.documents for select
  using (tenant_id = (select app.tenant_id()) and deleted_at is null and app.client_can_case(case_id)
         and (received_from_contact_id = (select app.contact_id())));
create policy documents_client_insert on app.documents for insert
  with check (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and origin = 'client_portal'
              and received_from_contact_id = (select app.contact_id()) and created_by is null and created_by_actor = 'client' and visible_to_client = false);
create policy documents_client_update on app.documents for update
  using (tenant_id = (select app.tenant_id()) and deleted_at is null and app.client_can_case(case_id, true) and received_from_contact_id = (select app.contact_id()))
  with check (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and received_from_contact_id = (select app.contact_id()));
create policy document_versions_client_select on app.document_versions for select
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id) and uploaded_by_contact_id = (select app.contact_id()));
create policy document_versions_client_insert on app.document_versions for insert
  with check (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and uploaded_by_actor = 'client'
              and uploaded_by is null and uploaded_by_contact_id = (select app.contact_id()) and validation_status = 'pending');
create policy document_uploads_client_select on app.document_uploads for select
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id) and created_by_contact_id = (select app.contact_id()));
create policy document_uploads_client_insert on app.document_uploads for insert
  with check (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and created_by is null
              and created_by_contact_id = (select app.contact_id()));
create policy document_uploads_client_update on app.document_uploads for update
  using (tenant_id = (select app.tenant_id()) and app.client_can_case(case_id, true) and created_by_contact_id = (select app.contact_id()))
  with check (tenant_id = (select app.tenant_id()) and created_by_contact_id = (select app.contact_id()));

-- ===================== Privilégios =====================
revoke all on app.case_client_access, app.portal_links, app.portal_sessions, app.outbound_messages, app.operations from public;
grant select, insert, update on app.case_client_access, app.portal_links to app_backend;
grant select on app.portal_links to app_worker;
grant select, insert on app.outbound_messages, app.operations to app_backend;
grant select on app.outbound_messages, app.operations to app_worker;
grant update (status, blocked_reason, provider_message_id, attempts, error_code, sent_at, updated_at, row_version) on app.outbound_messages to app_worker;
grant update (status, progress, result, error_code, finished_at, updated_at, row_version) on app.operations to app_worker;
grant select, update on app.document_request_items to app_backend;
-- portal_owner: só as tabelas do portal
grant usage on schema app to portal_owner;
grant select, insert, update on app.portal_links, app.portal_sessions to portal_owner;

-- ===================== Funções SECURITY DEFINER do portal (dono: portal_owner) =====================
-- Resgate: link de uso limitado (hash SHA-256), expira, bloqueia após falhas; cria sessão opaca (hash). Falha = nenhuma linha (404 link_invalid).
create function app.portal_redeem(p_token_hash bytea, p_session_hash bytea, p_ip inet, p_ttl interval)
returns table (tenant_id uuid, contact_id uuid, session_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, app as $$
declare l app.portal_links%rowtype; sid uuid; exp timestamptz;
begin
  if octet_length(p_token_hash) <> 32 or octet_length(p_session_hash) <> 32 or p_ttl <= interval '0' or p_ttl > interval '12 hours' then
    return;
  end if;
  select * into l from app.portal_links pl where pl.token_hash = p_token_hash for update;
  if not found then return; end if;
  if l.revoked_at is not null or l.expires_at <= now() or l.used_count >= l.max_uses
     or (l.locked_until is not null and l.locked_until > now()) then
    update app.portal_links set failed_attempts = least(failed_attempts + 1, 32000),
           locked_until = case when failed_attempts + 1 >= 10 then now() + interval '15 minutes' else locked_until end
     where id = l.id;
    return;
  end if;
  exp := least(now() + p_ttl, l.expires_at + interval '12 hours');
  insert into app.portal_sessions (tenant_id, contact_id, link_id, token_hash, expires_at, client_ip)
    values (l.tenant_id, l.contact_id, l.id, p_session_hash, exp, p_ip) returning id into sid;
  update app.portal_links set used_count = used_count + 1 where id = l.id;
  return query select l.tenant_id, l.contact_id, sid, exp;
end $$;

create function app.portal_session_resolve(p_session_hash bytea)
returns table (tenant_id uuid, contact_id uuid, session_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, app as $$
begin
  return query
    update app.portal_sessions s set last_seen_at = now()
     where s.token_hash = p_session_hash and s.revoked_at is null and s.expires_at > now()
    returning s.tenant_id, s.contact_id, s.id, s.expires_at;
end $$;

create function app.portal_session_revoke(p_session_hash bytea) returns boolean
language plpgsql security definer set search_path = pg_catalog, app as $$
declare n int;
begin
  update app.portal_sessions set revoked_at = now() where token_hash = p_session_hash and revoked_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

grant create on schema app to portal_owner;
alter function app.portal_redeem(bytea, bytea, inet, interval) owner to portal_owner;
alter function app.portal_session_resolve(bytea) owner to portal_owner;
alter function app.portal_session_revoke(bytea) owner to portal_owner;
revoke create on schema app from portal_owner;
revoke execute on function app.portal_redeem(bytea, bytea, inet, interval) from public;
revoke execute on function app.portal_session_resolve(bytea) from public;
revoke execute on function app.portal_session_revoke(bytea) from public;
grant execute on function app.portal_redeem(bytea, bytea, inet, interval), app.portal_session_resolve(bytea), app.portal_session_revoke(bytea) to app_backend;
