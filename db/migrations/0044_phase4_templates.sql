-- 0044_phase4_templates.sql
-- Fase 4 (T4-001/T4-003/T4-005; EP-TPL-001..006): modelos .docx com campos variáveis, versão imutável, homologação HUMANA e vínculo minuta -> versão homologada.
-- RI-1: homologar é ato humano (gatilho + permissão `template.homologate`); worker/IA nunca homologa, nunca escreve modelo (só LÊ versão homologada para preencher).
-- RI-3: arquivo, hash e relatório de leitura da versão são imutáveis; variáveis só mudam enquanto a versão é rascunho.
-- RI-5: trilha de auditoria nas 4 tabelas. RI-7: tenant_id + RLS ENABLE/FORCE + FKs compostas.
-- Minuta de modelo NÃO homologado é recusada NO BANCO (`draft_templates_guard`). Tabelas das 0041-0043 NÃO são alteradas: o vínculo é tabela própria (draft_templates).
-- `specialty_id` do doc 04 fica fora (não existe `app.specialties`; PEND-V-88). Forward-only; 0001-0043 intactas. VALIDATE: nada pendente; índices próprios já nascem com a tabela vazia.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Permissões =====================
insert into app.permissions (code, description, is_sensitive) values
  ('template.manage',     'Cadastrar modelos .docx, enviar nova versão e aposentar versão', false),
  ('template.homologate', 'Homologar versão de modelo para uso (ato humano)', true)
on conflict do nothing;
insert into app.default_role_permissions (role, permission_code) values
  ('owner','template.manage'), ('admin','template.manage'),
  ('owner','template.homologate'), ('admin','template.homologate')
on conflict do nothing;

-- ===================== Tipos =====================
create type app.template_status as enum ('draft','homologated','retired');
create type app.variable_type   as enum ('text','date','money','number','party','list','ai_block');

-- ===================== Famílias =====================
create table app.template_families (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  name               text not null check (length(btrim(name)) between 1 and 200),
  doc_kind           text not null check (length(btrim(doc_kind)) between 1 and 100),
  demand_type        text check (demand_type is null or length(btrim(demand_type)) between 1 and 100),
  is_active          boolean not null default true,
  current_version_id uuid,
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index template_families_created_by_idx on app.template_families (tenant_id, created_by);
create index template_families_list_idx on app.template_families (tenant_id, created_at, id);
create index template_families_current_idx on app.template_families (tenant_id, current_version_id) where current_version_id is not null;
create trigger template_families_touch before update on app.template_families for each row execute function app.touch_row();
create trigger template_families_human_stamp before insert on app.template_families for each row execute function app.require_human_stamp('created_by');
create trigger template_families_immutable before update or delete on app.template_families
  for each row execute function app.forbid_column_change('tenant_id','name','doc_kind','demand_type','created_by','created_at');

-- ===================== Versões (imutáveis; só o ESTADO muda) =====================
create table app.template_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  family_id        uuid not null,
  version_no       integer not null check (version_no > 0),
  status           app.template_status not null default 'draft',
  storage_path     text not null,
  sha256           bytea not null check (octet_length(sha256) = 32),
  size_bytes       bigint not null check (size_bytes > 0),
  parse_report     jsonb not null default '{}'::jsonb check (jsonb_typeof(parse_report) = 'object'),   -- variáveis, esqueleto de parágrafos, facetas de fidelidade (T4-002)
  homologated_by   uuid,
  homologated_at   timestamptz,
  retired_by       uuid,
  retired_at       timestamptz,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, family_id, version_no),
  unique (tenant_id, storage_path),
  check (storage_path like tenant_id::text || '/templates/%'),
  check (status = 'draft' or (homologated_by is not null and homologated_at is not null)),
  check ((retired_at is null) = (retired_by is null)),
  check ((status = 'retired') = (retired_at is not null)),
  foreign key (tenant_id, family_id) references app.template_families (tenant_id, id) on delete restrict,
  foreign key (tenant_id, homologated_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, retired_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index template_versions_family_idx on app.template_versions (tenant_id, family_id, version_no);
create index template_versions_homol_idx on app.template_versions (tenant_id, homologated_by) where homologated_by is not null;
create index template_versions_retired_idx on app.template_versions (tenant_id, retired_by) where retired_by is not null;
create index template_versions_created_by_idx on app.template_versions (tenant_id, created_by);
create trigger template_versions_immutable before update or delete on app.template_versions
  for each row execute function app.forbid_column_change('tenant_id','family_id','version_no','storage_path','sha256','size_bytes','parse_report','created_by','created_at');
create trigger template_versions_human_stamp before insert on app.template_versions for each row execute function app.require_human_stamp('created_by');

create function app.template_versions_before_insert() returns trigger language plpgsql as $$
declare v_last int;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.family_id::text, 44));      -- serializa a numeração por família
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if new.status <> 'draft' or new.homologated_by is not null or new.homologated_at is not null or new.retired_at is not null then
    raise exception 'versão de modelo nasce rascunho (homologar é ato posterior e humano)' using errcode = '55000';
  end if;
  select coalesce(max(version_no), 0) into v_last from app.template_versions where tenant_id = new.tenant_id and family_id = new.family_id;
  new.version_no := v_last + 1;
  return new;
end $$;
create trigger template_versions_before_insert before insert on app.template_versions for each row execute function app.template_versions_before_insert();

-- RI-1: transição de estado só por pessoa da equipe com a permissão certa; o carimbo é do PRÓPRIO ator (não vem do corpo).
create function app.template_version_guard() returns trigger language plpgsql as $$
begin
  if new.status = old.status then
    if (new.homologated_by, new.homologated_at, new.retired_by, new.retired_at) is distinct from (old.homologated_by, old.homologated_at, old.retired_by, old.retired_at) then
      raise exception 'carimbo de homologação/aposentadoria não muda sem transição de estado' using errcode = '55000';
    end if;
    return new;
  end if;
  perform app.assert_human_staff();
  if old.status = 'draft' and new.status = 'homologated' then
    if not app.has_permission('template.homologate') then raise exception 'sem permissão template.homologate' using errcode = 'P0403'; end if;
    new.homologated_by := app.membership_id();
    new.homologated_at := clock_timestamp();
    new.retired_by := null; new.retired_at := null;
  elsif old.status = 'homologated' and new.status = 'retired' then
    if not app.has_permission('template.manage') then raise exception 'sem permissão template.manage' using errcode = 'P0403'; end if;
    new.retired_by := app.membership_id();
    new.retired_at := clock_timestamp();
  else
    raise exception 'transição de % para % não permitida (aposentada é terminal; homologada não volta a rascunho)', old.status, new.status using errcode = '55000';
  end if;
  return new;
end $$;
create trigger template_versions_state before update on app.template_versions for each row execute function app.template_version_guard();

alter table app.template_families
  add constraint template_families_current_fk foreign key (tenant_id, current_version_id) references app.template_versions (tenant_id, id)
  on delete restrict deferrable initially deferred;

-- A versão vigente da família é SEMPRE uma versão homologada da própria família (nunca rascunho nem de outra família).
create function app.template_family_current_guard() returns trigger language plpgsql as $$
declare v record;
begin
  if new.current_version_id is not distinct from old.current_version_id then return new; end if;
  perform app.assert_human_staff();
  if new.current_version_id is not null then
    select family_id, status into v from app.template_versions where tenant_id = new.tenant_id and id = new.current_version_id;
    if not found or v.family_id <> new.id or v.status <> 'homologated' then
      raise exception 'versão vigente deve ser homologada e da própria família' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger template_families_current_guard before update on app.template_families for each row execute function app.template_family_current_guard();

-- ===================== Variáveis (lista validada por versão) =====================
create table app.template_variables (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  template_version_id uuid not null,
  key                 text not null check (key ~ '^[a-z][a-z0-9_.]{0,60}$'),
  label               text not null check (length(btrim(label)) between 1 and 200),
  type                app.variable_type not null,
  is_required         boolean not null default true,
  source_fact_type    app.fact_type,                       -- dica de preenchimento automático (só a partir de fato CONFERIDO com citação)
  default_value       jsonb,
  validation          jsonb,
  ai_instruction      text,
  position            smallint not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, template_version_id, key),
  check (type <> 'ai_block' or ai_instruction is not null),
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id) on delete restrict
);
create index template_variables_ver_idx on app.template_variables (tenant_id, template_version_id, position);
create function app.template_variables_guard() returns trigger language plpgsql as $$
declare v_status app.template_status; v_id uuid;
begin
  v_id := coalesce(new.template_version_id, old.template_version_id);
  select status into v_status from app.template_versions where id = v_id;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'variáveis de modelo homologado são imutáveis' using errcode = '55000';
  end if;
  return coalesce(new, old);
end $$;
create trigger template_variables_guard before insert or update or delete on app.template_variables for each row execute function app.template_variables_guard();

-- ===================== Vínculo minuta -> versão de modelo HOMOLOGADA =====================
create table app.draft_templates (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  draft_id            uuid not null,
  template_version_id uuid not null,
  linked_by           uuid not null,
  linked_at           timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  unique (tenant_id, draft_id),
  foreign key (tenant_id, draft_id) references app.drafts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, linked_by) references app.memberships (tenant_id, id) on delete restrict
);
create index draft_templates_version_idx on app.draft_templates (tenant_id, template_version_id);
create index draft_templates_linked_by_idx on app.draft_templates (tenant_id, linked_by);
create trigger draft_templates_immutable before update or delete on app.draft_templates for each row execute function app.forbid_mutation();
create trigger draft_templates_human_stamp before insert on app.draft_templates for each row execute function app.require_human_stamp('linked_by');
-- RI-1/REQ-GOV-001 (US-13-03): modelo não homologado (rascunho ou aposentado) NÃO gera peça: recusado no banco.
create function app.draft_templates_guard() returns trigger language plpgsql as $$
declare v_status app.template_status;
begin
  perform app.assert_human_staff();
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if not app.has_permission('draft.create') then raise exception 'sem permissão draft.create' using errcode = 'P0403'; end if;
  select status into v_status from app.template_versions where tenant_id = new.tenant_id and id = new.template_version_id;
  if v_status is distinct from 'homologated' then
    raise exception 'modelo não homologado não gera peça (estado %)', coalesce(v_status::text, 'inexistente') using errcode = '55000';
  end if;
  return new;
end $$;
create trigger draft_templates_guard before insert on app.draft_templates for each row execute function app.draft_templates_guard();

-- ===================== Trilha de auditoria (RI-5) =====================
create trigger template_families_audit after insert or update or delete on app.template_families for each row execute function audit.capture();
create trigger template_versions_audit after insert or update or delete on app.template_versions for each row execute function audit.capture('parse_report');
create trigger template_variables_audit after insert or update or delete on app.template_variables for each row execute function audit.capture();
create trigger draft_templates_audit after insert or update or delete on app.draft_templates for each row execute function audit.capture();

-- ===================== RLS =====================
alter table app.template_families  enable row level security; alter table app.template_families  force row level security;
alter table app.template_versions  enable row level security; alter table app.template_versions  force row level security;
alter table app.template_variables enable row level security; alter table app.template_variables force row level security;
alter table app.draft_templates    enable row level security; alter table app.draft_templates    force row level security;

create policy template_families_select on app.template_families for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy template_families_insert on app.template_families for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('template.manage')));
create policy template_families_update on app.template_families for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('template.manage')) or (select app.has_permission('template.homologate'))))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('template.manage')) or (select app.has_permission('template.homologate'))));

create policy template_versions_select on app.template_versions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy template_versions_insert on app.template_versions for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('template.manage')) and status = 'draft');
create policy template_versions_update on app.template_versions for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('template.manage')) or (select app.has_permission('template.homologate'))))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('template.manage')) or (select app.has_permission('template.homologate'))));

create policy template_variables_select on app.template_variables for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy template_variables_insert on app.template_variables for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('template.manage')));

create policy draft_templates_select on app.draft_templates for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy draft_templates_insert on app.draft_templates for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('draft.create')));

-- ===================== Privilégios mínimos =====================
revoke all on app.template_families, app.template_versions, app.template_variables, app.draft_templates from public;
grant select, insert on app.template_families, app.template_versions, app.template_variables, app.draft_templates to app_backend;
grant update (current_version_id, updated_at, row_version) on app.template_families to app_backend;
grant update (status, homologated_by, homologated_at, retired_by, retired_at) on app.template_versions to app_backend;
-- Worker (RI-1): SOMENTE LEITURA, para preencher a minuta a partir da versão homologada. Sem INSERT/UPDATE/DELETE em modelo.
grant select on app.template_families, app.template_versions, app.template_variables, app.draft_templates to app_worker;
