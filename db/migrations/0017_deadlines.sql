-- 0017_deadlines.sql
-- Refs: doc 04 §6.3 (prazos), EP-06, T1-011..015, RI-4 (prazo processual SEMPRE confirmado por humano), ARQ-CI-014, MET-G-05, RI-1.
-- Segregação: prazo INTERNO (automatizável, worker pode escrever) x prazo PROCESSUAL (somente humano; worker só LÊ).
-- Fora deste corte (PENDENCIAS): procedural_deadline_suggestions/extracted_facts (Fase 2), deadline_reminders, vínculos a workflow/tasks/solicitações.
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.internal_deadline_status   as enum ('open','done','missed','canceled');
create type app.procedural_deadline_status as enum ('pending_confirmation','confirmed','fulfilled','missed','canceled','dismissed');

-- Carimbo humano genérico: colunas em TG_ARGV só podem ser preenchidas/alteradas por pessoa autenticada da equipe, e só com o próprio membership.
create function app.require_human_stamp() returns trigger language plpgsql as $$
declare c text; nv uuid; ov uuid;
begin
  foreach c in array tg_argv loop
    nv := (to_jsonb(new) ->> c)::uuid;
    ov := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> c)::uuid else null end;
    if nv is not null and nv is distinct from ov then
      perform app.assert_human_staff();
      if nv is distinct from app.membership_id() then
        raise exception 'coluna % só pode ser carimbada pelo próprio usuário autenticado', c using errcode = 'P0403';
      end if;
    end if;
  end loop;
  return new;
end $$;

-- ===================== Prazos INTERNOS =====================
create table app.internal_deadlines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  kind             text not null check (kind in ('client_document_submission','internal_review','team_task','custom')),
  title            text not null check (length(btrim(title)) > 0),
  due_at           timestamptz not null,
  status           app.internal_deadline_status not null default 'open',
  source           text not null default 'manual' check (source in ('rule','manual')),
  responsible_membership_id uuid,
  reminder_offsets interval[] not null default array['3 days'::interval, '1 day'::interval],
  completed_at     timestamptz,
  created_by_actor app.actor_type not null default 'user',
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check ((status = 'done') = (completed_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index int_deadlines_due_idx on app.internal_deadlines (due_at) where status = 'open';
create index int_deadlines_case_idx on app.internal_deadlines (tenant_id, case_id, due_at, id);
create index int_deadlines_resp_idx on app.internal_deadlines (tenant_id, responsible_membership_id, due_at) where status = 'open';
create index int_deadlines_created_by_idx on app.internal_deadlines (tenant_id, created_by);

-- ===================== Prazos PROCESSUAIS (somente humanos) =====================
-- Trava técnica (RI-4): worker/IA sem INSERT/UPDATE; carimbo de confirmação NOT NULL com contexto humano; sem cálculo automático de contagem.
create table app.procedural_deadlines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  proceeding_id    uuid,
  title            text not null check (length(btrim(title)) > 0),
  act_type         text,
  trigger_event_date date,
  due_date         date not null,
  is_fatal         boolean not null default true,
  counting_notes   text not null,
  legal_basis      text,
  status           app.procedural_deadline_status not null default 'confirmed',
  responsible_membership_id uuid not null,
  confirmed_by     uuid not null,
  confirmed_at     timestamptz not null default now(),
  reminder_offsets interval[] not null default array['7 days'::interval, '3 days'::interval, '1 day'::interval],
  fulfilled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (status not in ('pending_confirmation','dismissed')),   -- sem sugestões neste corte: todo registro nasce confirmado por pessoa
  check ((status = 'fulfilled') = (fulfilled_at is not null)),
  check (length(btrim(counting_notes)) >= 3),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, proceeding_id) references app.proceedings (tenant_id, id) on delete restrict,
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, confirmed_by) references app.memberships (tenant_id, id) on delete restrict
);
create index proc_deadlines_due_idx on app.procedural_deadlines (due_date) where status = 'confirmed';
create index proc_deadlines_case_idx on app.procedural_deadlines (tenant_id, case_id, due_date, id);
create index proc_deadlines_proceeding_idx on app.procedural_deadlines (tenant_id, proceeding_id);
create index proc_deadlines_resp_idx on app.procedural_deadlines (tenant_id, responsible_membership_id, due_date) where status = 'confirmed';
create index proc_deadlines_confirmed_by_idx on app.procedural_deadlines (tenant_id, confirmed_by);

-- Guarda RI-4: QUALQUER insert/update exige ator humano da equipe (não IA/integração/sistema); o carimbo é sempre do próprio ator e
-- é renovado quando o conteúdo do prazo muda (data, contagem, base legal, fatalidade): editar = reconfirmar.
create function app.procedural_deadlines_guard() returns trigger language plpgsql as $$
begin
  perform app.assert_human_staff();
  if tg_op = 'INSERT' then
    new.confirmed_by := app.membership_id();
    new.confirmed_at := now();
  elsif (new.due_date, new.counting_notes, new.is_fatal, new.legal_basis, new.trigger_event_date, new.act_type)
        is distinct from (old.due_date, old.counting_notes, old.is_fatal, old.legal_basis, old.trigger_event_date, old.act_type) then
    new.confirmed_by := app.membership_id();
    new.confirmed_at := now();
  end if;
  return new;
end $$;
create trigger proc_deadlines_guard  before insert or update on app.procedural_deadlines for each row execute function app.procedural_deadlines_guard();
create trigger proc_deadlines_human_stamp before insert or update on app.procedural_deadlines for each row execute function app.require_human_stamp('confirmed_by');

-- "Protocolado" no caso é ato manual de pessoa (REQ-DAT-006): carimbo humano obrigatório + permissão.
create function app.cases_filed_guard() returns trigger language plpgsql as $$
begin
  if new.filed_marked_by is distinct from old.filed_marked_by or new.filed_marked_at is distinct from old.filed_marked_at then
    if not app.has_permission('case.mark_filed') then
      raise exception 'sem permissão case.mark_filed' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger cases_filed_guard before update on app.cases for each row execute function app.cases_filed_guard();
create trigger cases_filed_stamp before update on app.cases for each row execute function app.require_human_stamp('filed_marked_by','classification_confirmed_by');

-- ===================== Carimbo técnico e auditoria =====================
create trigger internal_deadlines_touch   before update on app.internal_deadlines   for each row execute function app.touch_row();
create trigger procedural_deadlines_touch before update on app.procedural_deadlines for each row execute function app.touch_row();
create trigger internal_deadlines_audit   after insert or update or delete on app.internal_deadlines   for each row execute function audit.capture();
create trigger procedural_deadlines_audit after insert or update or delete on app.procedural_deadlines for each row execute function audit.capture('counting_notes');

-- ===================== RLS =====================
alter table app.internal_deadlines   enable row level security;  alter table app.internal_deadlines   force row level security;
alter table app.procedural_deadlines enable row level security;  alter table app.procedural_deadlines force row level security;

create policy int_deadlines_select on app.internal_deadlines for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy int_deadlines_insert on app.internal_deadlines for insert
  with check (tenant_id = (select app.tenant_id()) and app.can_access_case(case_id)
              and (((select app.actor_kind()) = 'staff' and (select app.has_permission('deadline.internal.write')))
                   or ((select app.actor_kind()) = 'system' and created_by_actor in ('system','ai') and source = 'rule')));
create policy int_deadlines_update on app.internal_deadlines for update
  using (tenant_id = (select app.tenant_id()) and app.can_access_case(case_id)
         and (((select app.actor_kind()) = 'staff' and (select app.has_permission('deadline.internal.write'))) or (select app.actor_kind()) = 'system'))
  with check (tenant_id = (select app.tenant_id())
              and (((select app.actor_kind()) = 'staff' and (select app.has_permission('deadline.internal.write'))) or (select app.actor_kind()) = 'system'));

-- Processual: leitura pela equipe (e worker, só para lembrar a equipe); escrita SOMENTE staff humano com permissão.
create policy proc_deadlines_select on app.procedural_deadlines for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy proc_deadlines_insert on app.procedural_deadlines for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('procedural_deadline.write')) and app.can_access_case(case_id));
create policy proc_deadlines_update on app.procedural_deadlines for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('procedural_deadline.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('procedural_deadline.write')));

-- ===================== Privilégios mínimos =====================
revoke all on app.internal_deadlines, app.procedural_deadlines from public;
grant select, insert, update on app.internal_deadlines to app_backend, app_worker;
grant select, insert, update on app.procedural_deadlines to app_backend;
grant select on app.procedural_deadlines to app_worker;     -- ARQ-CI-014: worker/cron LÊ, nunca escreve prazo processual
