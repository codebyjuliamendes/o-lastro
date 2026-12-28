-- 0067_case_readiness.sql
-- RI-6 (ADR-019, doc 03 §9.6, doc 04 §15.1/REQ-DAT-013, T2-015, EP-CAS-013): Índice de Preparação Processual por caso.
-- Cálculo determinístico em SQL, SEM IA e sem juízo de mérito; fórmula versionada (formula_version); recalculado no banco por gatilho
-- quando os insumos mudam (itens de solicitação, fatos extraídos, versões de minuta, inclusive pela aprovação que muda review_state).
-- Fórmula v1 = PROPOSTA (PEND-B06 aberta; divergência doc x front registrada em PEND-V-101):
--   documentos: itens obrigatórios não dispensados aprovados / itens obrigatórios não dispensados;
--   fatos: fatos confirmados ou corrigidos / fatos não rejeitados;
--   dossiê: 1 se alguma minuta do caso tem a ÚLTIMA versão em 'approved' (aprovação vigente, RI-3) / 1.
--   pct = round(100 * concluídos / contados, 2); 0 contados => 0.
-- Escrita do índice só pelo papel NOLOGIN readiness_writer (dono das funções SECURITY DEFINER); API lê, worker/IA não lê nem escreve (RI-1).
set lock_timeout = '3s';
set statement_timeout = '60s';

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'readiness_writer') then create role readiness_writer nologin noinherit nosuperuser nobypassrls; end if;
end $$;

-- ===================== Tabelas =====================
create table app.case_readiness (
  case_id          uuid primary key,
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  pct              numeric(5,2) not null check (pct between 0 and 100),
  steps_counted    integer not null check (steps_counted >= 0),
  steps_completed  integer not null check (steps_completed between 0 and steps_counted),
  formula_version  smallint not null check (formula_version > 0),
  computed_at      timestamptz not null default clock_timestamp(),
  unique (tenant_id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);

create table app.case_readiness_history (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  pct              numeric(5,2) not null check (pct between 0 and 100),
  steps_counted    integer not null check (steps_counted >= 0),
  steps_completed  integer not null check (steps_completed between 0 and steps_counted),
  formula_version  smallint not null check (formula_version > 0),
  reason           text not null check (length(btrim(reason)) > 0),
  computed_at      timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);
create index case_readiness_history_case_idx on app.case_readiness_history (tenant_id, case_id, computed_at desc);
-- RI-5: histórico append-only
create trigger case_readiness_history_immutable before update or delete on app.case_readiness_history
  for each row execute function app.forbid_mutation();

-- ===================== Fórmula v1 (pura, direitos do chamador) =====================
create function app.compute_case_readiness(p_tenant uuid, p_case uuid)
returns table (pct numeric(5,2), steps_counted integer, steps_completed integer, formula_version smallint,
               docs_completed integer, docs_counted integer, facts_completed integer, facts_counted integer,
               dossier_completed integer, dossier_counted integer)
language sql stable set search_path = pg_catalog, pg_temp as $$
  with d as (
    select count(*) filter (where i.status = 'approved')::int as done, count(*)::int as total
      from app.document_request_items i
     where i.tenant_id = p_tenant and i.case_id = p_case and i.is_required and i.status <> 'waived'
  ), f as (
    select count(*) filter (where x.status in ('confirmed','corrected'))::int as done, count(*)::int as total
      from app.extracted_facts x
     where x.tenant_id = p_tenant and x.case_id = p_case and x.status <> 'rejected'
  ), a as (
    select (exists (
      select 1 from app.draft_versions v
       where v.tenant_id = p_tenant and v.case_id = p_case and v.review_state = 'approved'
         and v.version_no = (select max(v2.version_no) from app.draft_versions v2 where v2.tenant_id = v.tenant_id and v2.draft_id = v.draft_id)
    ))::int as done
  )
  select case when d.total + f.total + 1 = 0 then 0::numeric(5,2)
              else round(100.0 * (d.done + f.done + a.done) / (d.total + f.total + 1), 2)::numeric(5,2) end,
         d.total + f.total + 1, d.done + f.done + a.done, 1::smallint,
         d.done, d.total, f.done, f.total, a.done, 1
    from d, f, a
$$;
-- o dossiê conta sempre 1 etapa (há ou não minuta aprovada vigente), logo o denominador nunca é 0 na v1; o ramo 0 fica por robustez.
revoke execute on function app.compute_case_readiness(uuid, uuid) from public;
grant execute on function app.compute_case_readiness(uuid, uuid) to app_backend, readiness_writer;

-- ===================== Recálculo (definer: readiness_writer) =====================
create function app.refresh_case_readiness(p_tenant uuid, p_case uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare r record; cur record;
begin
  -- sem contexto de requisição (manutenção por superusuário/migrador): não recalcula; o índice fica defasado até o próximo evento
  -- com contexto, e a leitura (EP-CAS-013) mostra computedAt. Contexto de OUTRO tenant: recusa (fail-closed).
  if app.tenant_id() is null then
    raise notice 'case_readiness: recálculo ignorado sem contexto de tenant (caso %)', p_case;
    return;
  end if;
  if p_tenant is null or p_tenant is distinct from app.tenant_id() then
    raise exception 'recálculo do índice fora do tenant do contexto' using errcode = 'P0403';
  end if;
  -- serializa recálculos do mesmo caso: depois da trava, a leitura vê o que a outra transação já gravou (READ COMMITTED)
  perform pg_advisory_xact_lock(hashtextextended('case_readiness:' || p_case::text, 0));
  select * into r from app.compute_case_readiness(p_tenant, p_case);
  select c.pct, c.steps_counted, c.steps_completed, c.formula_version into cur
    from app.case_readiness c where c.tenant_id = p_tenant and c.case_id = p_case;
  if found and cur.pct = r.pct and cur.steps_counted = r.steps_counted and cur.steps_completed = r.steps_completed
     and cur.formula_version = r.formula_version then
    return;  -- nada mudou: sem linha nova no histórico
  end if;
  insert into app.case_readiness as c (case_id, tenant_id, pct, steps_counted, steps_completed, formula_version, computed_at)
  values (p_case, p_tenant, r.pct, r.steps_counted, r.steps_completed, r.formula_version, clock_timestamp())
  on conflict (case_id) do update
    set pct = excluded.pct, steps_counted = excluded.steps_counted, steps_completed = excluded.steps_completed,
        formula_version = excluded.formula_version, computed_at = excluded.computed_at;
  insert into app.case_readiness_history (tenant_id, case_id, pct, steps_counted, steps_completed, formula_version, reason)
  values (p_tenant, p_case, r.pct, r.steps_counted, r.steps_completed, r.formula_version, coalesce(nullif(btrim(p_reason), ''), 'recálculo'));
end $$;
revoke execute on function app.refresh_case_readiness(uuid, uuid, text) from public;

create function app.case_readiness_on_input() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_row record;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  perform app.refresh_case_readiness(v_row.tenant_id, v_row.case_id, tg_table_name || ':' || lower(tg_op));
  return null;
end $$;
revoke execute on function app.case_readiness_on_input() from public;

create trigger case_readiness_items after insert or delete or update of status, is_required on app.document_request_items
  for each row execute function app.case_readiness_on_input();
create trigger case_readiness_facts after insert or delete or update of status on app.extracted_facts
  for each row execute function app.case_readiness_on_input();
create trigger case_readiness_drafts after insert or delete or update of review_state on app.draft_versions
  for each row execute function app.case_readiness_on_input();
-- ENV-TRG-001: gatilhos de invariante valem também sob session_replication_role = replica
alter table app.case_readiness_history enable always trigger case_readiness_history_immutable;
alter table app.document_request_items enable always trigger case_readiness_items;
alter table app.extracted_facts        enable always trigger case_readiness_facts;
alter table app.draft_versions         enable always trigger case_readiness_drafts;

-- ===================== Papel readiness_writer: privilégio mínimo =====================
grant usage on schema app to readiness_writer;
-- as políticas PERMISSIVE `to public` dos insumos são avaliadas também para este papel: ele precisa poder executá-las (sem contexto, negam)
grant execute on function app.tenant_id(), app.ctx(text), app.jwt_claims(), app.is_server_session(), app.actor_kind(), app.ctx_actor_type(),
  app.has_permission(text), app.membership_id(), app.ctx_role(), app.can_access_case(uuid) to readiness_writer;
grant select on app.tenant_role_permissions, app.default_role_permissions to readiness_writer;
grant select (tenant_id, case_id, is_required, status) on app.document_request_items to readiness_writer;
grant select (tenant_id, case_id, status) on app.extracted_facts to readiness_writer;
grant select (tenant_id, case_id, draft_id, version_no, review_state) on app.draft_versions to readiness_writer;
grant select, insert, update (pct, steps_counted, steps_completed, formula_version, computed_at) on app.case_readiness to readiness_writer;
grant insert on app.case_readiness_history to readiness_writer;

create policy doc_req_items_readiness_select on app.document_request_items for select to readiness_writer
  using (tenant_id = (select app.tenant_id()));
create policy extracted_facts_readiness_select on app.extracted_facts for select to readiness_writer
  using (tenant_id = (select app.tenant_id()));
create policy draft_versions_readiness_select on app.draft_versions for select to readiness_writer
  using (tenant_id = (select app.tenant_id()));

grant create on schema app to readiness_writer;
alter function app.refresh_case_readiness(uuid, uuid, text) owner to readiness_writer;
alter function app.case_readiness_on_input() owner to readiness_writer;
revoke create on schema app from readiness_writer;

-- ===================== RLS =====================
alter table app.case_readiness         enable row level security; alter table app.case_readiness         force row level security;
alter table app.case_readiness_history enable row level security; alter table app.case_readiness_history force row level security;

create policy case_readiness_select on app.case_readiness for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy case_readiness_writer_select on app.case_readiness for select to readiness_writer
  using (tenant_id = (select app.tenant_id()));
create policy case_readiness_writer_insert on app.case_readiness for insert to readiness_writer
  with check (tenant_id = (select app.tenant_id()));
create policy case_readiness_writer_update on app.case_readiness for update to readiness_writer
  using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy case_readiness_history_select on app.case_readiness_history for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy case_readiness_history_writer_insert on app.case_readiness_history for insert to readiness_writer
  with check (tenant_id = (select app.tenant_id()));

revoke all on app.case_readiness, app.case_readiness_history from public;
grant select on app.case_readiness, app.case_readiness_history to app_backend;
