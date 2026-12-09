-- 0045_phase4_review_fixes.sql
-- Achados do schema-reviewer independente sobre 0038-0043 (PEND-V-88). Corrige em migração NOVA (0001-0044 intactas).
-- Itens: 2 (fonte só de fato conferido), 3/16/15 (carimbos e hash no approvals_guard), 4 (variável em aberto), 5 (leitura canônica da vigência),
-- 6 (finding.resolve no piso técnico), 8 (itens do resumo só na transação do resumo), 9 (divergência = documentos distintos), 10/11 (versão humana carimbada;
-- created_txid do banco), 12/13 (metering só por função DEFINER de dono sem privilégio; plano só pelo operador), 14 (sem vigência sobreposta),
-- 17/18 (replay de devolução; state_changed_at fora do grant), 19 (estado morto), 20 (ENABLE ALWAYS), 24 (par corpo/hash), 25 (search_path), 1 (verificador em lista fechada).
-- Dependentes de índice: 0046 (CONCURRENTLY) -> 0047 (constraints/FKs NOT VALID) -> 0048 (VALIDATE).
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Papéis sem login (donos de função DEFINER; nunca BYPASSRLS, nunca superusuário) =====================
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'usage_writer') then create role usage_writer nologin nosuperuser nobypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'platform_operator') then create role platform_operator nologin nosuperuser nobypassrls; end if;
end $$;
grant usage on schema app, audit to usage_writer, platform_operator;
grant execute on function app.jwt_claims(), app.is_server_session(), app.ctx(text), app.tenant_id(), app.membership_id(), app.contact_id(), app.ctx_role(), app.actor_kind(),
  app.ctx_actor_type(), app.has_permission(text) to usage_writer, platform_operator;

-- ===================== Achado 12: metering gravável só por consume_usage (DEFINER, dono usage_writer) =====================
grant select, insert on app.usage_events to usage_writer;
grant select, insert on app.usage_rollups to usage_writer;
grant update (used, warned_at, exceeded_at, updated_at) on app.usage_rollups to usage_writer;
grant select on app.plan_entitlements to usage_writer;
grant select (id, timezone) on app.tenants to usage_writer;
create policy usage_events_writer on app.usage_events for all to usage_writer using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy usage_rollups_writer on app.usage_rollups for all to usage_writer using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy plan_entitlements_writer_select on app.plan_entitlements for select to usage_writer using (tenant_id = (select app.tenant_id()));
create policy tenants_usage_writer_select on app.tenants for select to usage_writer using (id = (select app.tenant_id()));
revoke insert on app.usage_events, app.usage_rollups from app_backend, app_worker;
revoke update (used, warned_at, exceeded_at, updated_at) on app.usage_rollups from app_backend, app_worker;

grant create on schema app to usage_writer;
alter function app.consume_usage(app.usage_metric, bigint, text, text, uuid, uuid) security definer;
alter function app.consume_usage(app.usage_metric, bigint, text, text, uuid, uuid) set search_path = pg_catalog, pg_temp;
alter function app.consume_usage(app.usage_metric, bigint, text, text, uuid, uuid) owner to usage_writer;
revoke create on schema app from usage_writer;

-- ===================== Achados 13/14: plano atribuído só pelo operador da plataforma; vigências não se sobrepõem =====================
create extension if not exists btree_gist with schema extensions;
alter table app.plan_entitlements add constraint plan_entitlements_no_overlap   -- lint:allow MIG-LOCK tabela pequena (1 linha por tenant/métrica); exclusão não admite NOT VALID
  exclude using gist (tenant_id with =, metric with =, daterange(valid_from, valid_to) with &&);

grant select, insert, update on app.plan_entitlements to platform_operator;
grant select (id) on app.tenants to platform_operator;
-- a trilha (gatilho audit.capture) roda com os privilégios do dono da função: mesmo mínimo do runtime (append-only; sem UPDATE/DELETE)
grant usage on schema extensions to platform_operator;
grant select, insert on audit.events to platform_operator;
grant execute on function audit.capture(), audit.row_digest(audit.events) to platform_operator;
create policy plan_entitlements_operator on app.plan_entitlements for all to platform_operator using (true) with check (true);
create policy tenants_operator_select on app.tenants for select to platform_operator using (true);
create function app.assign_plan_entitlement(p_tenant uuid, p_plan_key text, p_plan_name text, p_metric app.usage_metric, p_limit bigint, p_warn smallint, p_from date)
returns uuid language plpgsql security definer set search_path = pg_catalog, extensions, pg_temp as $$
declare v_live record; v_id uuid;
begin
  -- contexto de SISTEMA só para a trilha de auditoria registrar o tenant afetado (o operador não tem sessão de escritório)
  perform set_config('app.tenant_id', p_tenant::text, true);
  perform set_config('app.actor_kind', 'system', true);
  perform set_config('app.actor_type', 'integration', true);
  select * into v_live from app.plan_entitlements where tenant_id = p_tenant and metric = p_metric and valid_to is null for update;
  if found and v_live.valid_from = p_from then
    update app.plan_entitlements set plan_key = p_plan_key, plan_name = p_plan_name, period_limit = p_limit, warn_percent = p_warn where id = v_live.id returning id into v_id;
    return v_id;
  end if;
  if found then update app.plan_entitlements set valid_to = p_from where id = v_live.id; end if;
  insert into app.plan_entitlements (tenant_id, plan_key, plan_name, metric, period_limit, warn_percent, valid_from)
  values (p_tenant, p_plan_key, p_plan_name, p_metric, p_limit, p_warn, p_from) returning id into v_id;
  return v_id;
end $$;
grant create on schema app to platform_operator;
alter function app.assign_plan_entitlement(uuid, text, text, app.usage_metric, bigint, smallint, date) owner to platform_operator;
revoke create on schema app from platform_operator;
revoke execute on function app.assign_plan_entitlement(uuid, text, text, app.usage_metric, bigint, smallint, date) from public;
grant update (valid_to, plan_key, plan_name, period_limit, warn_percent) on app.plan_entitlements to platform_operator;

-- ===================== Achado 6: finding.resolve e draft.approve no piso técnico (NOT VALID; VALIDATE na 0048) =====================
alter table app.tenant_role_permissions drop constraint tenant_role_permissions_human_floor_check;
alter table app.tenant_role_permissions add constraint tenant_role_permissions_human_floor_check
  check (not (granted and permission_code in ('draft.approve','procedural_deadline.confirm','document.validate','case.classification.confirm','finding.resolve')
              and role in ('paralegal','finance','viewer'))) not valid;
alter table app.default_role_permissions drop constraint default_role_permissions_human_floor_check;
alter table app.default_role_permissions add constraint default_role_permissions_human_floor_check
  check (not (permission_code in ('draft.approve','procedural_deadline.confirm','document.validate','case.classification.confirm','finding.resolve')
              and role in ('paralegal','finance','viewer'))) not valid;

-- ===================== Achado 2/1: fonte da minuta = fato CONFERIDO; verificador de lista fechada =====================
create or replace function app.draft_refs_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_tx bigint; v_status app.fact_status;
begin
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  select created_txid into v_tx from app.draft_versions where tenant_id = new.tenant_id and id = new.draft_version_id;
  if v_tx is distinct from txid_current() then
    raise exception 'referência só pode ser gravada na transação que criou a versão' using errcode = '55000';
  end if;
  if new.fact_id is not null then
    select status into v_status from app.extracted_facts where tenant_id = new.tenant_id and id = new.fact_id;
    if v_status is null or v_status not in ('confirmed','corrected') then
      raise exception 'só fato conferido por pessoa (confirmado/corrigido) pode fundamentar a minuta (RI-2)' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
alter table app.draft_version_references add constraint draft_refs_verifier_chk check (verifier is null or verifier in ('citation-verifier@v0')) not valid;

-- ===================== Achados 10/11: versão humana carimbada; created_txid do banco =====================
create or replace function app.draft_versions_before_insert() returns trigger language plpgsql set search_path = pg_catalog, extensions, pg_temp as $$
declare v_latest record;
begin
  if new.created_by_actor = 'user' then
    perform app.assert_human_staff();
    if new.created_by is distinct from app.membership_id() then
      raise exception 'versão humana só pode ser carimbada pelo próprio usuário autenticado' using errcode = 'P0403';
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.draft_id::text, 41));      -- serializa a numeração por minuta
  select id, version_no into v_latest from app.draft_versions where tenant_id = new.tenant_id and draft_id = new.draft_id order by version_no desc limit 1;
  new.version_no := coalesce(v_latest.version_no, 0) + 1;
  new.parent_version_id := v_latest.id;
  new.content_sha256 := extensions.digest(convert_to(new.content::text, 'UTF8'), 'sha256');
  new.unfilled_variables := (select count(*)::int from jsonb_array_elements(new.content -> 'blocks') b where b ->> 'type' = 'placeholder');
  new.created_txid := txid_current();
  return new;
end $$;

-- ===================== Achados 3/4/15/16 + S1/S2: approvals_guard =====================
create or replace function app.approvals_guard() returns trigger language plpgsql set search_path = pg_catalog, extensions, pg_temp as $$
declare v record; v_latest int; v_open int; v_bad int;
begin
  perform app.assert_human_staff();
  if not app.has_permission('draft.approve') then raise exception 'sem permissão draft.approve' using errcode = 'P0403'; end if;
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if new.decided_by is distinct from app.membership_id() then raise exception 'decisão só pelo próprio usuário autenticado' using errcode = 'P0403'; end if;
  select * into v from app.draft_versions where tenant_id = new.tenant_id and id = new.draft_version_id for update;   -- serializa decisões concorrentes da versão
  if not found then raise exception 'versão inexistente ou fora do escopo' using errcode = '42501'; end if;
  if v.case_id is distinct from new.case_id then raise exception 'caso divergente da versão' using errcode = '23514'; end if;
  if v.review_state <> 'in_review' then raise exception 'versão não está em revisão (estado %)', v.review_state using errcode = '55000'; end if;
  select max(version_no) into v_latest from app.draft_versions where tenant_id = new.tenant_id and draft_id = v.draft_id;
  if v.version_no <> v_latest then raise exception 'há versão mais recente: esta aprovação não vale (RI-3)' using errcode = '55000'; end if;
  -- RI-5: carimbos vêm do BANCO/contexto, nunca do INSERT (sem retrodatar, sem hash de artefato forjado, IP e request id reais)
  new.decided_at := clock_timestamp();
  new.artifact_hashes := null;                                   -- só a exportação (T4-011) poderá preencher, e pelo servidor
  new.client_ip := nullif(current_setting('app.client_ip', true), '')::inet;
  new.request_id := nullif(current_setting('app.request_id', true), '')::uuid;
  if new.content_sha256 is not null and new.content_sha256 is distinct from v.content_sha256 then
    raise exception 'hash conferido diverge do hash da versão (RI-3)' using errcode = '23514';
  end if;
  if new.decision = 'approved' then
    if new.content_sha256 is null then raise exception 'hash conferido obrigatório para aprovar (RI-3)' using errcode = '23514'; end if;
    if v.unfilled_variables > 0 then
      raise exception 'há % variável(is) em aberto: preencha em nova versão antes de aprovar', v.unfilled_variables using errcode = '55000';
    end if;
    select count(*) into v_open from app.review_findings f
     where f.tenant_id = new.tenant_id and f.draft_version_id = v.id and f.severity = 'critical' and f.status = 'open';
    if v_open > 0 then raise exception 'há % achado(s) crítico(s) em aberto: tratar antes de aprovar', v_open using errcode = '55000'; end if;
    select count(*) into v_bad from app.draft_version_references r
     where r.tenant_id = new.tenant_id and r.draft_version_id = v.id and r.ref_kind = 'legal' and r.verification is distinct from 'verified';
    if v_bad > 0 then raise exception 'há citação jurídica sem fonte verificada (RI-2)' using errcode = '55000'; end if;
    select count(*) into v_bad from app.draft_version_references r
      join app.extracted_facts f on f.tenant_id = r.tenant_id and f.id = r.fact_id
     where r.tenant_id = new.tenant_id and r.draft_version_id = v.id and r.ref_kind = 'fact' and f.status not in ('confirmed','corrected');
    if v_bad > 0 then raise exception 'há fato referenciado que deixou de estar conferido (RI-2)' using errcode = '55000'; end if;
  end if;
  select count(*) into v_bad from unnest(new.acknowledged_findings) a
   where not exists (select 1 from app.review_findings f where f.tenant_id = new.tenant_id and f.id = a and f.draft_version_id = v.id);
  if v_bad > 0 then raise exception 'achado reconhecido não pertence à versão' using errcode = '23514'; end if;
  new.findings_report_sha256 := extensions.digest(convert_to(coalesce((select string_agg(f.id::text || ':' || f.severity::text || ':' || f.status::text, ',' order by f.id)
       from app.review_findings f where f.tenant_id = new.tenant_id and f.draft_version_id = v.id), ''), 'UTF8'), 'sha256');
  return new;
end $$;

-- Achado 18: o gatilho de estado carimba state_changed_at; o runtime não o altera por coluna.
create or replace function app.approvals_apply() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  update app.draft_versions set review_state = new.decision::text::app.draft_review_state
   where tenant_id = new.tenant_id and id = new.draft_version_id;
  return null;
end $$;
revoke update (state_changed_at) on app.draft_versions from app_backend;

-- Achado 17: decisão `changes_requested` antiga não vale para a versão reenviada à revisão.
create or replace function app.draft_versions_state_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_latest int;
begin
  if new.review_state = old.review_state then return new; end if;
  perform app.assert_human_staff();
  select max(version_no) into v_latest from app.draft_versions where tenant_id = old.tenant_id and draft_id = old.draft_id;
  if old.version_no <> v_latest then raise exception 'há versão mais recente: estado desta versão não muda' using errcode = '55000'; end if;
  if new.review_state = 'in_review' and old.review_state in ('ai_draft','sealed','changes_requested') then
    if not app.has_permission('draft.edit') then raise exception 'sem permissão draft.edit' using errcode = 'P0403'; end if;
  elsif new.review_state in ('approved','rejected','changes_requested') and old.review_state = 'in_review' then
    if not app.has_permission('draft.approve') then raise exception 'sem permissão draft.approve' using errcode = 'P0403'; end if;
    if not exists (select 1 from app.approvals a where a.tenant_id = old.tenant_id and a.draft_version_id = old.id
                      and a.decision::text = new.review_state::text and a.decided_by = app.membership_id()
                      and a.decided_at >= old.state_changed_at) then
      raise exception 'transição exige decisão registrada do próprio ator (RI-1)' using errcode = '55000';
    end if;
  else
    raise exception 'transição de % para % não permitida', old.review_state, new.review_state using errcode = '55000';
  end if;
  new.state_changed_at := clock_timestamp();
  return new;
end $$;

-- ===================== Achado 5: leitura canônica da vigência (única fonte para API e exportação) =====================
create view app.draft_current_approved with (security_invoker = true) as
  select v.tenant_id, v.draft_id, v.case_id, v.id as version_id, v.version_no, v.content_sha256, a.id as approval_id, a.decided_by, a.decided_at
    from app.draft_versions v
    join app.approvals a on a.tenant_id = v.tenant_id and a.draft_version_id = v.id and a.decision = 'approved'
   where v.review_state = 'approved'
     and not exists (select 1 from app.draft_versions n where n.tenant_id = v.tenant_id and n.draft_id = v.draft_id and n.version_no > v.version_no);
revoke all on app.draft_current_approved from public;
grant select on app.draft_current_approved to app_backend;

-- ===================== Achados 8/9: resumo imutável (itens só na transação do resumo); divergência = documentos distintos =====================
alter table app.case_summaries add column created_txid bigint;
create function app.case_summaries_before_insert() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin new.created_txid := txid_current(); return new; end $$;
create trigger case_summaries_before_insert before insert on app.case_summaries for each row execute function app.case_summaries_before_insert();
create function app.case_summary_items_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_tx bigint;
begin
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  select created_txid into v_tx from app.case_summaries where tenant_id = new.tenant_id and id = new.summary_id;
  if v_tx is distinct from txid_current() then raise exception 'item só pode ser gravado na transação que criou o resumo' using errcode = '55000'; end if;
  return new;
end $$;
create trigger case_summary_items_guard before insert on app.case_summary_items for each row execute function app.case_summary_items_guard();

create or replace function app.assert_divergence_cites_both() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.category = 'document_divergence' and (
       select count(distinct dv.document_id) from app.citations c
         join app.document_versions dv on dv.tenant_id = c.tenant_id and dv.id = c.document_version_id
        where c.tenant_id = new.tenant_id and c.finding_id = new.id) < 2 then
    raise exception 'divergência % deve citar os dois documentos (documento+página), distintos entre si', new.id using errcode = '23514';
  end if;
  return null;
end $$;

-- ===================== Achados 19/24 (NOT VALID; VALIDATE na 0048) =====================
alter table app.review_findings add constraint review_findings_no_acknowledged_chk check (status <> 'acknowledged') not valid;   -- valor de enum morto (PG não remove valor)
alter table app.outbound_messages add constraint outbound_messages_body_pair_chk check ((body_sha256 is null) = (body_ciphertext is null)) not valid;

-- ===================== Achado 25: search_path fixo nas funções de gatilho =====================
alter function app.review_findings_guard() set search_path = pg_catalog, pg_temp;
alter function app.assert_draft_sources() set search_path = pg_catalog, pg_temp;
alter function app.support_grants_guard() set search_path = pg_catalog, pg_temp;
alter function app.assert_summary_item_cited() set search_path = pg_catalog, pg_temp;
alter function app.usage_rollups_guard() set search_path = pg_catalog, pg_temp;
alter function app.outbound_messages_body_once() set search_path = pg_catalog, pg_temp;
alter function app.template_versions_before_insert() set search_path = pg_catalog, pg_temp;
alter function app.template_version_guard() set search_path = pg_catalog, pg_temp;
alter function app.template_family_current_guard() set search_path = pg_catalog, pg_temp;
alter function app.template_variables_guard() set search_path = pg_catalog, pg_temp;
alter function app.draft_templates_guard() set search_path = pg_catalog, pg_temp;

-- ===================== Achado 20: gatilhos de RI não podem ser desligados por session_replication_role =====================
do $$
declare r record;
begin
  for r in
    select c.oid::regclass::text as tbl, t.tgname
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'app' and not t.tgisinternal and t.tgenabled <> 'A'
       and c.relname in ('drafts','draft_versions','draft_version_references','approvals','review_findings','case_summaries','case_summary_items',
                         'template_families','template_versions','template_variables','draft_templates','usage_events','usage_rollups','plan_entitlements')
  loop
    execute format('alter table %s enable always trigger %I', r.tbl, r.tgname);
  end loop;
end $$;
