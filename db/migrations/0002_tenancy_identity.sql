-- 0002_tenancy_identity.sql
-- Refs: MOD-01, MOD-02, EP-01, US-01-01/02, ARQ-TEN-001/002/006, ADR-003, doc 04 §6.2 (subconjunto), RI-7.
-- Tenants, perfis, memberships, catálogo de permissões e matriz por papel. RLS ENABLE+FORCE, política por operação.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Tenants (raiz: a PK é o próprio tenant) =====================
create table app.tenants (
  id                       uuid primary key default gen_random_uuid(),
  slug                     text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  legal_name               text not null check (length(btrim(legal_name)) > 0),
  display_name             text not null check (length(btrim(display_name)) > 0),
  cnpj                     text check (cnpj ~ '^[0-9]{14}$'),
  status                   app.tenant_status not null default 'onboarding',
  timezone                 text not null default 'America/Sao_Paulo',
  settings                 jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  row_version              integer not null default 1
);

-- ===================== Perfil global (sem tenant_id: allowlist de tabelas globais) =====================
create table app.user_profiles (
  user_id     uuid primary key references auth.users(id) on delete restrict,
  email       text not null check (email = lower(email) and length(btrim(email)) > 3),
  full_name   text not null check (length(btrim(full_name)) > 0),
  phone_e164  text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  locale      text not null default 'pt-BR',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1
);

create table app.memberships (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  user_id     uuid not null references app.user_profiles(user_id),
  role        app.member_role not null,
  status      app.member_status not null default 'invited',
  oab_number  text,
  oab_uf      char(2) check (oab_uf ~ '^[A-Z]{2}$'),
  invited_by  uuid,
  joined_at   timestamptz,
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, user_id),
  check ((oab_number is null) = (oab_uf is null)),
  foreign key (tenant_id, invited_by) references app.memberships (tenant_id, id)
);
create index memberships_user_idx on app.memberships (user_id);
create index memberships_invited_by_idx on app.memberships (tenant_id, invited_by);

-- ===================== Permissões (MOD-02) =====================
create table app.permissions (
  code         text primary key check (code ~ '^[a-z_]+\.[a-z_.]+$'),
  description  text not null,
  is_sensitive boolean not null default false
);
create table app.default_role_permissions (
  role            app.member_role not null,
  permission_code text not null references app.permissions(code),
  primary key (role, permission_code)
);
create table app.tenant_role_permissions (
  tenant_id       uuid not null references app.tenants(id),
  role            app.member_role not null,
  permission_code text not null references app.permissions(code),
  granted         boolean not null,
  primary key (tenant_id, role, permission_code),
  -- piso técnico: nunca concedidas a papéis sem habilitação profissional (RI-1/RI-4)
  check (not (granted and permission_code in ('draft.approve','procedural_deadline.confirm','document.validate')
              and role in ('paralegal','finance','viewer')))
);
create index default_role_permissions_code_idx on app.default_role_permissions (permission_code);
create index tenant_role_permissions_code_idx on app.tenant_role_permissions (permission_code);

create function app.has_permission(p_code text) returns boolean language sql stable as $$
  select coalesce(
    (select t.granted from app.tenant_role_permissions t
      where t.tenant_id = app.tenant_id() and t.role = app.ctx_role()::app.member_role and t.permission_code = p_code),
    exists (select 1 from app.default_role_permissions d
      where d.role = app.ctx_role()::app.member_role and d.permission_code = p_code),
    false)
$$;

-- Sementes da Fase 0 (as demais permissões entram nas migrações das fases que as usam).
insert into app.permissions (code, description, is_sensitive) values
  ('tenant.manage',     'Configurar escritório e onboarding', false),
  ('member.read',       'Listar usuários', false),
  ('member.manage',     'Convidar, alterar papel e suspender usuários', true),
  ('permission.manage', 'Editar matriz de permissões do escritório', true),
  ('audit.read',        'Consultar trilha de auditoria', true);
insert into app.default_role_permissions (role, permission_code)
select r::app.member_role, p from (values
  ('owner',     array['tenant.manage','member.read','member.manage','permission.manage','audit.read']),
  ('admin',     array['tenant.manage','member.read','member.manage','permission.manage','audit.read']),
  ('lawyer',    array['member.read']),
  ('paralegal', array['member.read']),
  ('finance',   array['member.read']),
  ('viewer',    array['member.read'])
) as t(r, perms), unnest(perms) as p;

-- ===================== Carimbo técnico =====================
create trigger tenants_touch                  before update on app.tenants                  for each row execute function app.touch_row();
create trigger user_profiles_touch            before update on app.user_profiles            for each row execute function app.touch_row();
create trigger memberships_touch              before update on app.memberships              for each row execute function app.touch_row();

-- ===================== RLS: ENABLE + FORCE em toda tabela com dado de tenant ou perfil =====================
alter table app.tenants                 enable row level security;  alter table app.tenants                 force row level security;
alter table app.user_profiles           enable row level security;  alter table app.user_profiles           force row level security;
alter table app.memberships             enable row level security;  alter table app.memberships             force row level security;
alter table app.tenant_role_permissions enable row level security;  alter table app.tenant_role_permissions force row level security;
-- permissions e default_role_permissions: catálogo global somente leitura, sem RLS (allowlist revisada; só SELECT concedido).

-- Políticas nomeadas por operação. Tenant vem do contexto do servidor, nunca de parâmetro (REQ-API-007).
create policy tenants_select on app.tenants for select
  using (id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy tenants_insert on app.tenants for insert
  with check (id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy tenants_update on app.tenants for update
  using (id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));

create policy memberships_select on app.memberships for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy memberships_insert on app.memberships for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy memberships_update on app.memberships for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));

create policy trp_select on app.tenant_role_permissions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy trp_insert on app.tenant_role_permissions for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy trp_update on app.tenant_role_permissions for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));

-- Perfil é global: visível ao próprio usuário (claim sub, sessões não-servidor) ou a quem compartilha tenant (membership visível pela RLS de memberships).
create policy user_profiles_select on app.user_profiles for select
  using (user_id = (select nullif(app.jwt_claims() ->> 'sub', '')::uuid)
         or (select app.actor_kind()) in ('staff','system') and exists (
              select 1 from app.memberships m where m.user_id = user_profiles.user_id and m.tenant_id = (select app.tenant_id())));
create policy user_profiles_insert on app.user_profiles for insert
  with check ((select app.is_server_session()) and (select app.tenant_id()) is not null and (select app.actor_kind()) in ('staff','system'));

-- ===================== Privilégios mínimos =====================
revoke all on all tables in schema app from public;
grant select, insert, update on app.tenants, app.memberships, app.tenant_role_permissions to app_backend;
grant select, insert on app.user_profiles to app_backend;
grant select on app.permissions, app.default_role_permissions to app_backend, app_worker;
grant select on app.tenants, app.memberships, app.tenant_role_permissions, app.user_profiles to app_worker;
grant execute on function app.has_permission(text) to app_backend, app_worker, audit_sealer;
grant select on app.permissions, app.default_role_permissions, app.tenant_role_permissions, app.memberships to audit_sealer;
