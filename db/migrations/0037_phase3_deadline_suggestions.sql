-- 0037_phase3_deadline_suggestions.sql
-- Fase 3 (T3-024; EP-DLN-008..010; RI-1, RI-2, RI-4; PEND-12 do doc 03 aberta): SUGESTÃO de prazo processual proposta pela IA a partir de fato citado.
-- A sugestão NÃO é prazo: não gera alerta nem agenda. O worker só INSERE (status proposed, sem carimbo). Aceitar = pessoa com
-- procedural_deadline.confirm cria o prazo processual confirmado (RI-4; carimbo do banco) e a sugestão vira accepted; descartar exige motivo.
-- Forward-only; 0001-0036 intactas.
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.deadline_suggestion_status as enum ('proposed', 'accepted', 'dismissed');

create table app.procedural_deadline_suggestions (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references app.tenants(id) on delete restrict,
  case_id              uuid not null,
  fact_id              uuid not null,
  hint_text            text not null check (length(btrim(hint_text)) > 0 and length(hint_text) <= 1000),
  ai_run_id            uuid not null,
  status               app.deadline_suggestion_status not null default 'proposed',
  decided_by           uuid,
  decided_at           timestamptz,
  dismiss_reason       text,
  accepted_deadline_id uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  row_version          integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, fact_id),
  check ((status = 'proposed') = (decided_by is null and decided_at is null)),
  check (status <> 'accepted' or accepted_deadline_id is not null),
  check (status <> 'dismissed' or length(btrim(coalesce(dismiss_reason, ''))) >= 3),
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, accepted_deadline_id) references app.procedural_deadlines (tenant_id, id) on delete restrict
);
create index pd_suggestions_case_idx on app.procedural_deadline_suggestions (tenant_id, case_id, created_at, id);
create index pd_suggestions_run_idx on app.procedural_deadline_suggestions (tenant_id, ai_run_id);
create index pd_suggestions_decided_by_idx on app.procedural_deadline_suggestions (tenant_id, decided_by);
create index pd_suggestions_deadline_idx on app.procedural_deadline_suggestions (tenant_id, accepted_deadline_id);

-- RI-1/RI-4: decisão só de PESSOA da equipe; aceitar exige procedural_deadline.confirm; proveniência imutável; decide-se uma única vez.
create function app.pd_suggestions_guard() returns trigger language plpgsql as $$
begin
  if (new.tenant_id, new.case_id, new.fact_id, new.hint_text, new.ai_run_id, new.created_at)
     is distinct from (old.tenant_id, old.case_id, old.fact_id, old.hint_text, old.ai_run_id, old.created_at) then
    raise exception 'campos de proveniência da sugestão são imutáveis' using errcode = '55000';
  end if;
  perform app.assert_human_staff();
  if not app.has_permission('procedural_deadline.write') then
    raise exception 'sem permissão procedural_deadline.write' using errcode = 'P0403';
  end if;
  if old.status <> 'proposed' then
    raise exception 'sugestão já decidida por pessoa' using errcode = '55000';
  end if;
  if new.status = 'proposed' then
    raise exception 'sugestão só muda por decisão (aceitar ou descartar)' using errcode = '55000';
  end if;
  if new.status = 'accepted' then
    if not app.has_permission('procedural_deadline.confirm') then
      raise exception 'aceitar sugestão exige procedural_deadline.confirm' using errcode = 'P0403';
    end if;
    if not exists (select 1 from app.procedural_deadlines d
                    where d.tenant_id = new.tenant_id and d.id = new.accepted_deadline_id and d.case_id = new.case_id
                      and d.status = 'confirmed' and d.confirmed_by = app.membership_id()) then
      raise exception 'prazo aceito deve ser prazo processual confirmado pelo próprio ator, no mesmo caso' using errcode = '23514';
    end if;
  elsif new.accepted_deadline_id is not null then
    raise exception 'descartar não vincula prazo' using errcode = '23514';
  end if;
  new.decided_by := app.membership_id();
  new.decided_at := clock_timestamp();
  return new;
end $$;
create trigger pd_suggestions_guard before update on app.procedural_deadline_suggestions for each row execute function app.pd_suggestions_guard();
create trigger pd_suggestions_human_stamp before update on app.procedural_deadline_suggestions for each row execute function app.require_human_stamp('decided_by');
create trigger pd_suggestions_touch before update on app.procedural_deadline_suggestions for each row execute function app.touch_row();
create trigger pd_suggestions_audit after insert or update on app.procedural_deadline_suggestions for each row execute function audit.capture('hint_text', 'dismiss_reason');

alter table app.procedural_deadline_suggestions enable row level security;
alter table app.procedural_deadline_suggestions force row level security;
create policy pd_suggestions_select on app.procedural_deadline_suggestions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy pd_suggestions_insert on app.procedural_deadline_suggestions for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and status = 'proposed'
              and decided_by is null and decided_at is null and accepted_deadline_id is null and dismiss_reason is null and app.can_access_case(case_id));
create policy pd_suggestions_update on app.procedural_deadline_suggestions for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('procedural_deadline.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('procedural_deadline.write')) and app.can_access_case(case_id));

revoke all on app.procedural_deadline_suggestions from public;
grant select on app.procedural_deadline_suggestions to app_backend;
grant update (status, decided_by, decided_at, dismiss_reason, accepted_deadline_id, updated_at, row_version) on app.procedural_deadline_suggestions to app_backend;
grant select, insert on app.procedural_deadline_suggestions to app_worker;   -- só PROPÕE (RLS exige proposed); nenhum privilégio sobre app.procedural_deadlines
