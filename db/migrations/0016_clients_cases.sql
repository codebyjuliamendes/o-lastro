-- 0016_clients_cases.sql
-- Refs: doc 04 §6.2/6.3 (subconjunto Fase 1), EP-03/EP-04, T1-001..008, REQ-DAT-*, ARQ-TEN-*, RI-1, RI-4 (marcação manual de protocolo).
-- Fase 1 / EXPANDIR: só tabelas novas (sem tocar tabela existente além de seeds de permissão). Cliente, partes, casos, processos, escopo de caso.
-- Fora deste corte (registrado em PENDENCIAS): especialidades, contatos/consentimento/portal (EP-CLI 004+), unaccent/pg_trgm.
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.party_kind        as enum ('individual','company');
create type app.document_id_kind  as enum ('cpf','cnpj','other');
create type app.case_status       as enum ('active','on_hold','closed','archived');
create type app.case_stage        as enum ('intake','awaiting_documents','document_analysis','legal_analysis','drafting','professional_review','ready_to_file','filed','monitoring','closed');
create type app.case_access_level as enum ('owner','collaborator','viewer');

-- ===================== Permissões e matriz padrão (doc 04 §seeds) =====================
insert into app.permissions (code, description, is_sensitive) values
  ('client.read','Ver clientes', false), ('client.write','Criar/editar clientes e contatos', false),
  ('case.read','Ver casos no escopo', false), ('case.create','Criar casos', false), ('case.update','Editar casos', false),
  ('case.assign','Atribuir/redistribuir responsável e membros do caso', false),
  ('case.mark_filed','Marcar caso como protocolado (ato manual)', true),
  ('party.write','Gerir partes do caso', false),
  ('deadline.internal.write','Gerir prazos internos', false),
  ('procedural_deadline.write','Cadastrar prazos processuais', true), ('procedural_deadline.confirm','Confirmar prazos processuais', true),
  ('document.read','Ver documentos', false), ('document.upload','Enviar documentos', false), ('document.download','Baixar documentos', true),
  ('document.validate','Aprovar/rejeitar documentos recebidos', true);
insert into app.default_role_permissions (role, permission_code)
select r::app.member_role, p from (values
  ('owner', array(select code from app.permissions where code in ('client.read','client.write','case.read','case.create','case.update','case.assign','case.mark_filed','party.write',
            'deadline.internal.write','procedural_deadline.write','procedural_deadline.confirm','document.read','document.upload','document.download','document.validate'))),
  ('admin', array['client.read','client.write','case.read','case.create','case.update','case.assign','party.write','deadline.internal.write','procedural_deadline.write',
                  'document.read','document.upload','document.download']),
  ('lawyer', array['client.read','client.write','case.read','case.create','case.update','case.assign','case.mark_filed','party.write','deadline.internal.write',
                   'procedural_deadline.write','procedural_deadline.confirm','document.read','document.upload','document.download','document.validate']),
  ('paralegal', array['client.read','client.write','case.read','case.create','case.update','party.write','deadline.internal.write','document.read','document.upload','document.download']),
  ('finance', array['client.read','case.read']),
  ('viewer', array['client.read','case.read','document.read'])
) as t(r, perms), unnest(perms) as p
on conflict do nothing;

-- ===================== Clientes =====================
-- Documento NUNCA em claro: cifra de envelope no app + HMAC (pepper por tenant) para busca/unicidade (REQ-DAT-*).
create table app.clients (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  kind               app.party_kind not null,
  name               text not null check (length(btrim(name)) > 0),
  legal_name         text,
  document_kind      app.document_id_kind,
  document_ciphertext bytea,
  document_hmac      bytea,
  document_last4     text check (document_last4 ~ '^[0-9A-Za-z]{1,4}$'),
  birth_date         date,
  address            jsonb check (address is null or jsonb_typeof(address) = 'object'),
  notes              text,
  responsible_membership_id uuid,
  archived_at        timestamptz,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  check ((document_kind is null) = (document_hmac is null)),
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index clients_document_uq on app.clients (tenant_id, document_kind, document_hmac) where document_hmac is not null;
create index clients_name_idx on app.clients (tenant_id, lower(name), id);
create index clients_page_idx on app.clients (tenant_id, id);
create index clients_responsible_idx on app.clients (tenant_id, responsible_membership_id);
create index clients_created_by_idx on app.clients (tenant_id, created_by);

-- ===================== Partes (adversas, terceiros) =====================
create table app.parties (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  kind             app.party_kind not null,
  name             text not null check (length(btrim(name)) > 0),
  document_kind    app.document_id_kind,
  document_ciphertext bytea,
  document_hmac    bytea,
  document_last4   text,
  linked_client_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check ((document_kind is null) = (document_hmac is null)),
  foreign key (tenant_id, linked_client_id) references app.clients (tenant_id, id) on delete restrict
);
create index parties_document_idx on app.parties (tenant_id, document_hmac) where document_hmac is not null;
create index parties_client_idx on app.parties (tenant_id, linked_client_id);

-- ===================== Contador por tenant (código legível do caso; reversão pode deixar lacuna) =====================
create table app.tenant_counters (
  tenant_id uuid not null references app.tenants(id) on delete restrict,
  key       text not null,
  value     bigint not null default 0,
  primary key (tenant_id, key)
);
create function app.next_counter(p_tenant uuid, p_key text) returns bigint language sql as $$
  insert into app.tenant_counters (tenant_id, key, value) values (p_tenant, p_key, 1)
  on conflict (tenant_id, key) do update set value = app.tenant_counters.value + 1
  returning value
$$;

-- ===================== Casos =====================
create table app.cases (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references app.tenants(id) on delete restrict,
  client_id                  uuid not null,
  code                       text not null,
  title                      text not null check (length(btrim(title)) > 0),
  demand_type                text,
  status                     app.case_status not null default 'active',
  stage                      app.case_stage not null default 'intake',
  responsible_membership_id  uuid,
  visibility                 app.case_visibility not null default 'team',
  claim_value                numeric(14,2) check (claim_value is null or claim_value >= 0),
  opened_at                  timestamptz not null default now(),
  closed_at                  timestamptz,
  -- a IA apenas SUGERE (jsonb); a classificação oficial só entra com confirmação humana (fase 2)
  ai_classification          jsonb check (ai_classification is null or jsonb_typeof(ai_classification) = 'object'),
  classification_confirmed_by uuid,
  classification_confirmed_at timestamptz,
  -- "protocolado" é marcação MANUAL do advogado; a plataforma nunca protocola (REQ-DAT-006)
  filed_marked_at            timestamptz,
  filed_marked_by            uuid,
  created_by                 uuid,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  row_version                integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, code),
  check ((status in ('closed','archived')) = (closed_at is not null) or status = 'archived'),
  check ((filed_marked_at is null) = (filed_marked_by is null)),
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, classification_confirmed_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, filed_marked_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index cases_client_idx on app.cases (tenant_id, client_id);
create index cases_responsible_idx on app.cases (tenant_id, responsible_membership_id) where status = 'active';
create index cases_stage_idx on app.cases (tenant_id, status, stage);
create index cases_opened_idx on app.cases (tenant_id, opened_at desc);
create index cases_page_idx on app.cases (tenant_id, id);
create index cases_created_by_idx on app.cases (tenant_id, created_by);
create index cases_classif_by_idx on app.cases (tenant_id, classification_confirmed_by);
create index cases_filed_by_idx on app.cases (tenant_id, filed_marked_by);

create table app.proceedings (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id) on delete restrict,
  case_id       uuid not null,
  cnj_number    text check (cnj_number ~ '^[0-9]{7}-[0-9]{2}\.[0-9]{4}\.[0-9]\.[0-9]{2}\.[0-9]{4}$'),
  court         text,
  instance_label text,
  forum         text,
  distributed_on date,
  is_primary    boolean not null default false,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);
create unique index proceedings_cnj_uq on app.proceedings (tenant_id, cnj_number) where cnj_number is not null;
create unique index proceedings_primary_uq on app.proceedings (tenant_id, case_id) where is_primary;
create index proceedings_case_idx on app.proceedings (tenant_id, case_id);

-- Escopo de caso: quem, além de owner/admin e responsável, enxerga um caso 'restricted'.
create table app.case_members (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id) on delete restrict,
  case_id       uuid not null,
  membership_id uuid not null,
  access        app.case_access_level not null default 'collaborator',
  granted_by    uuid,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index case_members_active_uq on app.case_members (tenant_id, case_id, membership_id) where revoked_at is null;
create index case_members_membership_idx on app.case_members (tenant_id, membership_id) where revoked_at is null;
create index case_members_granted_by_idx on app.case_members (tenant_id, granted_by);

-- ===================== Carimbo técnico e auditoria (PII redigida) =====================
create trigger clients_touch     before update on app.clients     for each row execute function app.touch_row();
create trigger parties_touch     before update on app.parties     for each row execute function app.touch_row();
create trigger cases_touch       before update on app.cases       for each row execute function app.touch_row();
create trigger proceedings_touch before update on app.proceedings for each row execute function app.touch_row();
create trigger clients_audit      after insert or update or delete on app.clients      for each row execute function audit.capture('document_ciphertext','document_hmac','document_last4','birth_date','address','notes');
create trigger parties_audit      after insert or update or delete on app.parties      for each row execute function audit.capture('document_ciphertext','document_hmac','document_last4');
create trigger cases_audit        after insert or update or delete on app.cases        for each row execute function audit.capture('ai_classification');
create trigger proceedings_audit  after insert or update or delete on app.proceedings  for each row execute function audit.capture();
create trigger case_members_audit after insert or update or delete on app.case_members for each row execute function audit.capture();

-- ===================== RLS =====================
alter table app.clients          enable row level security;  alter table app.clients          force row level security;
alter table app.parties          enable row level security;  alter table app.parties          force row level security;
alter table app.tenant_counters  enable row level security;  alter table app.tenant_counters  force row level security;
alter table app.cases            enable row level security;  alter table app.cases            force row level security;
alter table app.proceedings      enable row level security;  alter table app.proceedings      force row level security;
alter table app.case_members     enable row level security;  alter table app.case_members     force row level security;

-- Escopo de caso: team = toda a equipe com case.read; restricted = owner/admin, responsável ou membro ativo do caso.
-- (SECURITY INVOKER: lê case_members sob a RLS do chamador; política de case_members não consulta cases => sem recursão.)
create function app.case_in_scope(p_visibility app.case_visibility, p_responsible uuid, p_case uuid) returns boolean language sql stable as $$
  select p_visibility = 'team'
      or app.ctx_role() in ('owner','admin')
      or p_responsible = app.membership_id()
      or exists (select 1 from app.case_members m where m.case_id = p_case and m.membership_id = app.membership_id() and m.revoked_at is null)
$$;
-- A política de app.cases é a única fonte do escopo; tabelas filhas herdam por aqui.
create function app.can_access_case(p_case uuid) returns boolean language sql stable as $$
  select exists (select 1 from app.cases c where c.id = p_case)
$$;
revoke execute on function app.next_counter(uuid, text), app.case_in_scope(app.case_visibility, uuid, uuid), app.can_access_case(uuid) from public;
grant execute on function app.next_counter(uuid, text), app.case_in_scope(app.case_visibility, uuid, uuid), app.can_access_case(uuid) to app_backend, app_worker;

-- Leitura: equipe com a permissão, ou worker/IA (kind system; só enxerga, nunca decide).
create policy clients_select on app.clients for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('client.read'))));
create policy clients_insert on app.clients for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));
create policy clients_update on app.clients for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));

create policy parties_select on app.parties for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or (select app.has_permission('case.read'))));
create policy parties_insert on app.parties for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')));
create policy parties_update on app.parties for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')));

create policy counters_select on app.tenant_counters for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff');
create policy counters_insert on app.tenant_counters for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.create')));
create policy counters_update on app.tenant_counters for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.create')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.create')));

create policy cases_select on app.cases for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
         and ((select app.actor_kind()) = 'system' or ((select app.has_permission('case.read')) and app.case_in_scope(visibility, responsible_membership_id, id))));
create policy cases_insert on app.cases for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.create')));
create policy cases_update on app.cases for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update'))
         and app.case_in_scope(visibility, responsible_membership_id, id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')));

create policy proceedings_select on app.proceedings for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy proceedings_insert on app.proceedings for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id));
create policy proceedings_update on app.proceedings for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.update')) and app.can_access_case(case_id));

-- case_members: visível à equipe do tenant (evita recursão com app.cases); escrita exige case.assign.
create policy case_members_select on app.case_members for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy case_members_insert on app.case_members for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.assign')));
create policy case_members_update on app.case_members for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.assign')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.assign')));

-- ===================== Privilégios mínimos (sem DELETE: exclusão lógica; purge legal é fase própria) =====================
revoke all on app.clients, app.parties, app.tenant_counters, app.cases, app.proceedings, app.case_members from public;
grant select, insert, update on app.clients, app.parties, app.tenant_counters, app.cases, app.proceedings, app.case_members to app_backend;
grant select on app.clients, app.parties, app.cases, app.proceedings, app.case_members to app_worker;
