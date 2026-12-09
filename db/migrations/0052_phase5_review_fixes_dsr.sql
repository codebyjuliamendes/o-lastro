-- 0052_phase5_review_fixes_dsr.sql
-- Achados dos revisores independentes sobre 0050/0051 (schema-reviewer e security-reviewer; PEND-V-95). Forward-only; 0001-0051 intactas.
-- A1 impedimentos de retenção recalculados no BANCO sem escopo de caso (DEFINER, dono dsr_checker; devolve só códigos), A2 "cumprido" exige busca,
-- M1 política do veredito exige ator system, M2 login do verificador só declara system/system, M3 approvalPolicy.fourEyes só booleano,
-- M4 carimbos de identidade/recebimento pelo banco + teto do prazo, M5 colunas de carimbo fora do GRANT de UPDATE, M6 FK composta de case_id + entity_id validado,
-- M7 linha do tempo gerada por gatilho (forjar é impossível), M8 verificação de identidade com método+evidência e quatro olhos; propagação só de item confirmado.
-- ATENÇÃO (operação): o bloco M2 da 0050 e o ENABLE ALWAYS abaixo tomam lock curto de tabela; rode em janela calma. VALIDATE em 0053; índice CONCURRENTLY em 0054.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== M2: login do verificador só declara ator system/system =====================
create or replace function app.begin_request(
  p_tenant uuid, p_membership uuid, p_role text, p_actor_kind text,
  p_actor_type text, p_user uuid, p_contact uuid, p_request_id uuid, p_ip inet
) returns void language plpgsql as $$
begin
  if coalesce(p_actor_kind, '') not in ('staff','client','system') then
    raise exception 'actor_kind inválido: %', coalesce(p_actor_kind, '<nulo>') using errcode = '22023';
  end if;
  if coalesce(p_actor_type, '') not in ('user','client','system','ai','integration') then
    raise exception 'actor_type inválido: %', coalesce(p_actor_type, '<nulo>') using errcode = '22023';
  end if;
  if not ((p_actor_kind = 'staff'  and p_actor_type in ('user','integration'))
       or (p_actor_kind = 'client' and p_actor_type = 'client')
       or (p_actor_kind = 'system' and p_actor_type in ('system','ai'))) then
    raise exception 'combinação actor_kind/actor_type inválida: %/%', p_actor_kind, p_actor_type using errcode = '22023';
  end if;
  if p_role is not null and p_role not in ('owner','admin','lawyer','paralegal','finance','viewer') then
    raise exception 'papel inválido: %', p_role using errcode = '22023';
  end if;
  if pg_has_role(session_user, 'app_worker', 'member') and not pg_has_role(session_user, 'app_backend', 'member')
     and not (p_actor_kind = 'system' and p_actor_type in ('system','ai')) then
    raise exception 'worker não pode assumir ator %/% (RI-1)', p_actor_kind, p_actor_type using errcode = 'P0403';
  end if;
  -- M2: o login do verificador de citações é de SERVIÇO: só system/system (nunca humano, cliente nem ai)
  if pg_has_role(session_user, 'citation_verifier', 'member') and not pg_has_role(session_user, 'app_backend', 'member')
     and not (p_actor_kind = 'system' and p_actor_type = 'system') then
    raise exception 'verificador de citações só opera como system/system (RI-1/RI-2)' using errcode = 'P0403';
  end if;
  if nullif(current_setting('app.tenant_id', true), '') is not null
     or nullif(current_setting('app.actor_type', true), '') is not null then
    raise exception 'contexto de requisição já definido nesta transação' using errcode = 'P0403';
  end if;
  perform set_config('app.tenant_id',     coalesce(p_tenant::text, ''), true);
  perform set_config('app.membership_id', coalesce(p_membership::text, ''), true);
  perform set_config('app.member_role',   coalesce(p_role, ''), true);
  perform set_config('app.actor_kind',    p_actor_kind, true);
  perform set_config('app.actor_type',    p_actor_type, true);
  perform set_config('app.user_id',       coalesce(p_user::text, ''), true);
  perform set_config('app.contact_id',    coalesce(p_contact::text, ''), true);
  perform set_config('app.request_id',    coalesce(p_request_id::text, ''), true);
  perform set_config('app.client_ip',     coalesce(host(p_ip), ''), true);
end $$;

-- ===================== M1: política do veredito exige actor_type system; legado sem proveniência comprovada =====================
drop policy citation_verdicts_insert on app.citation_verdicts;
create policy citation_verdicts_insert on app.citation_verdicts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system');
comment on column app.citation_verdicts.recorded_actor_type is
  'system por construção desde a 0050. Linhas anteriores à 0050 (0049) receberam o default sem prova do actor_type: proveniência NÃO comprovada.';
-- baixo: o gravador não precisa LER a trilha inteira
revoke select on audit.events from citation_recorder;

-- ===================== M3: approvalPolicy.fourEyes só booleano (fail-closed); mudança já é auditada por tenants_audit =====================
alter table app.tenants add constraint tenants_four_eyes_boolean
  check ((settings #> '{approvalPolicy,fourEyes}') is null or jsonb_typeof(settings #> '{approvalPolicy,fourEyes}') = 'boolean') not valid;

-- ===================== Solicitações: carimbos, teto de prazo, identidade com método+evidência =====================
alter table app.data_subject_requests
  add column identity_method text check (identity_method is null or identity_method in ('document_check','video_call','in_person','authenticated_channel','other')),
  add column identity_evidence_ref text check (identity_evidence_ref is null or (length(btrim(identity_evidence_ref)) between 3 and 200 and identity_evidence_ref !~ '[0-9]{11}'));
alter table app.data_subject_requests
  add constraint dsr_due_ceiling check (due_at <= received_at + interval '30 days') not valid,
  add constraint dsr_identity_evidence check ((identity_verified_at is null) = (identity_method is null) and (identity_method is null) = (identity_evidence_ref is null)) not valid,
  add constraint dsr_subject_hmac_len check (subject_document_hmac is null or octet_length(subject_document_hmac) = 32) not valid,
  add constraint dsr_last4_needs_hmac check (subject_document_last4 is null or subject_document_hmac is not null) not valid;

-- M5: carimbos nunca vêm do cliente: saem do GRANT (o gatilho os grava)
revoke update on app.data_subject_requests from app_backend;
grant update (status, identity_verified_by, identity_verified_at, identity_method, identity_evidence_ref, outcome, response_summary) on app.data_subject_requests to app_backend;
revoke update on app.data_subject_request_items from app_backend;
grant update (disposition, justification) on app.data_subject_request_items to app_backend;

-- ===================== A1: impedimentos de retenção calculados SEM a RLS do ator (só códigos; dono não superusuário) =====================
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'dsr_checker') then create role dsr_checker nologin noinherit nosuperuser nobypassrls; end if;
end $$;
grant usage on schema app to dsr_checker;
grant execute on function app.tenant_id(), app.ctx(text), app.jwt_claims(), app.is_server_session() to dsr_checker;
grant select on app.cases, app.case_parties, app.documents, app.client_contacts to dsr_checker;
create policy cases_dsr_checker on app.cases for select to dsr_checker using (tenant_id = (select app.tenant_id()));
create policy case_parties_dsr_checker on app.case_parties for select to dsr_checker using (tenant_id = (select app.tenant_id()));
create policy documents_dsr_checker on app.documents for select to dsr_checker using (tenant_id = (select app.tenant_id()));
create policy client_contacts_dsr_checker on app.client_contacts for select to dsr_checker using (tenant_id = (select app.tenant_id()));

create function app.dsr_impediments(p_type text, p_id uuid) returns text[]
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_t uuid := app.tenant_id(); v_active boolean := false; v_hold boolean := false;
begin
  if p_type = 'client' then
    v_active := exists (select 1 from app.cases k where k.tenant_id = v_t and k.client_id = p_id and k.status::text in ('active','on_hold'));
  elsif p_type = 'client_contact' then
    v_active := exists (select 1 from app.client_contacts c join app.cases k on k.tenant_id = c.tenant_id and k.client_id = c.client_id
                         where c.tenant_id = v_t and c.id = p_id and k.status::text in ('active','on_hold'));
  elsif p_type = 'party' then
    v_active := exists (select 1 from app.case_parties cp join app.cases k on k.tenant_id = cp.tenant_id and k.id = cp.case_id
                         where cp.tenant_id = v_t and cp.party_id = p_id and k.status::text in ('active','on_hold'));
  elsif p_type = 'case' then
    v_active := exists (select 1 from app.cases k where k.tenant_id = v_t and k.id = p_id and k.status::text in ('active','on_hold'));
    v_hold := exists (select 1 from app.documents d where d.tenant_id = v_t and d.case_id = p_id and d.legal_hold);
  elsif p_type = 'document' then
    select d.legal_hold, exists (select 1 from app.cases k where k.tenant_id = d.tenant_id and k.id = d.case_id and k.status::text in ('active','on_hold'))
      into v_hold, v_active from app.documents d where d.tenant_id = v_t and d.id = p_id;
  end if;
  return array_remove(array[case when v_active then 'active_case' end, case when v_hold then 'legal_hold' end], null)::text[];
end $$;
grant create on schema app to dsr_checker;
alter function app.dsr_impediments(text, uuid) owner to dsr_checker;
revoke create on schema app from dsr_checker;
revoke execute on function app.dsr_impediments(text, uuid) from public;
grant execute on function app.dsr_impediments(text, uuid) to app_backend;

-- ===================== Itens: FK de caso, entity_id validado, impedimentos recalculados, propagação =====================
alter table app.data_subject_request_items
  add constraint dsr_items_case_fk foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict not valid;

create or replace trigger dsr_items_immutable before update or delete on app.data_subject_request_items
  for each row execute function app.forbid_column_change('tenant_id','request_id','entity_type','entity_id','case_id','match_basis','created_at');

create or replace function app.dsr_items_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_status app.dsr_status; v_kind app.dsr_kind; v_case uuid; v_ok boolean;
begin
  select status, kind into v_status, v_kind from app.data_subject_requests where tenant_id = new.tenant_id and id = new.request_id;
  if not found then raise exception 'solicitação inexistente ou fora do escopo' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    if v_status is distinct from 'received' and v_status is distinct from 'in_analysis' then
      raise exception 'solicitação encerrada não recebe itens' using errcode = '55000';
    end if;
    if new.disposition <> 'pending' then raise exception 'item nasce pendente (decisão é ato humano posterior)' using errcode = '55000'; end if;
    -- M6: entity_id polimórfico existe no tenant e o caso do item é o da entidade
    if new.entity_type = 'client' then select true into v_ok from app.clients where tenant_id = new.tenant_id and id = new.entity_id;
    elsif new.entity_type = 'party' then select true into v_ok from app.parties where tenant_id = new.tenant_id and id = new.entity_id;
    elsif new.entity_type = 'client_contact' then select true into v_ok from app.client_contacts where tenant_id = new.tenant_id and id = new.entity_id;
    elsif new.entity_type = 'case' then
      select true into v_ok from app.cases where tenant_id = new.tenant_id and id = new.entity_id;
      v_case := new.entity_id;
    elsif new.entity_type = 'document' then select d.case_id, true into v_case, v_ok from app.documents d where d.tenant_id = new.tenant_id and d.id = new.entity_id;
    end if;
    if v_ok is not true then raise exception 'entidade do item inexistente neste tenant' using errcode = '23503'; end if;
    if new.entity_type in ('case','document') and new.case_id is distinct from v_case then
      raise exception 'case_id do item diverge da entidade' using errcode = '23514';
    end if;
    -- A1: impedimentos calculados pelo BANCO sem a RLS do ator; o valor enviado é ignorado
    new.retention_impediments := app.dsr_impediments(new.entity_type, new.entity_id);
    return new;
  end if;
  if v_status not in ('received','in_analysis') then raise exception 'solicitação encerrada é imutável' using errcode = '55000'; end if;
  if new.disposition is distinct from old.disposition or new.justification is distinct from old.justification then
    perform app.assert_human_staff();
    if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
    -- A1: recalcula SEMPRE ao decidir (o ator pode não enxergar caso ativo/guarda legal; o banco enxerga)
    new.retention_impediments := app.dsr_impediments(new.entity_type, new.entity_id);
    if new.disposition = 'eligible_for_erasure' then
      if v_kind <> 'erasure' then raise exception 'elegibilidade à eliminação só em pedido de eliminação' using errcode = '55000'; end if;
      if cardinality(new.retention_impediments) > 0 then
        raise exception 'impedimento de retenção (%): não pode ser elegível à eliminação', array_to_string(new.retention_impediments, ', ') using errcode = '55000';
      end if;
    end if;
    new.decided_by := case when new.disposition = 'pending' then null else app.membership_id() end;
    new.decided_at := case when new.disposition = 'pending' then null else clock_timestamp() end;
    new.updated_at := now();
    new.row_version := old.row_version + 1;
  end if;
  return new;
end $$;

-- ===================== Solicitações: guarda completa (carimbos, quatro olhos, "cumprido" exige busca e itens decididos) =====================
create or replace function app.dsr_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_pending int; v_items int; v_retained int; v_located boolean;
begin
  if tg_op = 'INSERT' then
    perform app.assert_human_staff();
    if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
    if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
    if new.status <> 'received' or new.outcome is not null or new.answered_at is not null or new.identity_verified_at is not null then
      raise exception 'solicitação nasce recebida, sem resposta e sem identidade verificada' using errcode = '55000';
    end if;
    new.received_at := now(); -- M4: recebimento carimbado pelo banco (não retrodatável)
    new.created_at := now();
    return new;
  end if;
  if old.status in ('answered','rejected') then
    raise exception 'solicitação encerrada é imutável (abra nova solicitação)' using errcode = '55000';
  end if;
  perform app.assert_human_staff();
  if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
  if old.identity_verified_at is not null
     and (new.identity_verified_at is distinct from old.identity_verified_at or new.identity_method is distinct from old.identity_method
          or new.identity_evidence_ref is distinct from old.identity_evidence_ref or new.identity_verified_by is distinct from old.identity_verified_by) then
    raise exception 'identidade já verificada' using errcode = '55000';
  end if;
  if old.identity_verified_at is null and new.identity_verified_at is not null then
    -- M4/M8: carimbo do banco (quem e quando), método e evidência obrigatórios; quatro olhos em pedidos de efeito sobre o titular
    if new.identity_method is null or new.identity_evidence_ref is null then
      raise exception 'verificação de identidade exige método e referência da evidência' using errcode = '55000';
    end if;
    if new.kind in ('access','portability','erasure','anonymization') and old.created_by = app.membership_id() then
      raise exception 'quatro olhos: quem registrou o pedido não verifica a identidade do titular' using errcode = 'P0403';
    end if;
    new.identity_verified_by := app.membership_id();
    new.identity_verified_at := clock_timestamp();
  end if;
  if new.status = old.status and new.outcome is not distinct from old.outcome then return new; end if;
  if not ((old.status = 'received' and new.status in ('in_analysis','answered','rejected'))
       or (old.status = 'in_analysis' and new.status in ('answered','rejected'))) then
    raise exception 'transição de % para % não permitida', old.status, new.status using errcode = '55000';
  end if;
  if new.status in ('answered','rejected') then
    new.answered_by := app.membership_id();
    new.answered_at := clock_timestamp();
    if new.outcome in ('fulfilled','partially_fulfilled') then
      if new.identity_verified_at is null then raise exception 'cumprir o pedido exige identidade verificada por pessoa' using errcode = '55000'; end if;
      select count(*), count(*) filter (where disposition = 'pending') into v_items, v_pending
        from app.data_subject_request_items where tenant_id = new.tenant_id and request_id = new.id;
      if v_pending > 0 then raise exception '% item(ns) sem decisão humana', v_pending using errcode = '55000'; end if;
      -- A2: "cumprido" exige localização feita DEPOIS da verificação e ao menos um item decidido
      v_located := exists (select 1 from app.data_subject_request_events e where e.tenant_id = new.tenant_id and e.request_id = new.id
                            and e.event_type = 'located' and e.created_at >= new.identity_verified_at);
      if v_items = 0 or not v_located then
        raise exception 'cumprir o pedido exige localização após a verificação e ao menos um item decidido' using errcode = '55000';
      end if;
    end if;
    if new.outcome = 'denied_retention' then
      select count(*) into v_retained from app.data_subject_request_items where tenant_id = new.tenant_id and request_id = new.id and disposition = 'retained';
      if v_retained = 0 then raise exception 'negativa por retenção exige ao menos um item retido com justificativa' using errcode = '55000'; end if;
    end if;
  end if;
  return new;
end $$;

-- ===================== M7: linha do tempo gerada por gatilho; evento forjado/retrodatado/incoerente é recusado =====================
alter table app.data_subject_request_events
  add constraint dsr_events_detail_keys check (detail - array['kind','channel','added','total','itemId','entityType','disposition','outcome']::text[] = '{}'::jsonb) not valid;

create function app.dsr_events_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_status app.dsr_status; v_verified timestamptz;
begin
  select status, identity_verified_at into v_status, v_verified from app.data_subject_requests where tenant_id = new.tenant_id and id = new.request_id;
  if not found then raise exception 'solicitação inexistente ou fora do escopo' using errcode = '42501'; end if;
  -- só o evento `located` vem da aplicação; os demais nascem dos gatilhos de estado (profundidade >= 2)
  if new.event_type <> 'located' and pg_trigger_depth() < 2 then
    raise exception 'evento % só é gerado pelo banco a partir da mudança de estado', new.event_type using errcode = '55000';
  end if;
  if v_status in ('answered','rejected') and new.event_type not in ('answered','rejected') then
    raise exception 'solicitação encerrada não recebe eventos' using errcode = '55000';
  end if;
  if (new.event_type = 'answered' and v_status <> 'answered') or (new.event_type = 'rejected' and v_status <> 'rejected')
     or (new.event_type = 'identity_verified' and v_verified is null) then
    raise exception 'evento % incoerente com o estado da solicitação', new.event_type using errcode = '55000';
  end if;
  new.actor_membership_id := app.membership_id();
  new.created_at := clock_timestamp();
  return new;
end $$;
create trigger dsr_events_guard before insert on app.data_subject_request_events for each row execute function app.dsr_events_guard();

create function app.dsr_emit_events() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail)
    values (new.tenant_id, new.id, 'created', app.membership_id(), jsonb_build_object('kind', new.kind::text, 'channel', new.channel));
    return null;
  end if;
  if old.identity_verified_at is null and new.identity_verified_at is not null then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id) values (new.tenant_id, new.id, 'identity_verified', app.membership_id());
  end if;
  if new.status <> old.status and new.status in ('answered','rejected') then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail)
    values (new.tenant_id, new.id, new.status::text, app.membership_id(), jsonb_build_object('outcome', new.outcome::text));
  end if;
  return null;
end $$;
create trigger dsr_emit_events after insert or update on app.data_subject_requests for each row execute function app.dsr_emit_events();

create function app.dsr_items_emit() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.disposition is distinct from old.disposition then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail)
    values (new.tenant_id, new.request_id, 'item_decided', app.membership_id(),
            jsonb_build_object('itemId', new.id::text, 'entityType', new.entity_type, 'disposition', new.disposition::text));
  end if;
  return null;
end $$;
create trigger dsr_items_emit after update on app.data_subject_request_items for each row execute function app.dsr_items_emit();

-- ===================== Baixos: TRUNCATE barrado; ENABLE ALWAYS (qualificado por schema) =====================
create trigger dsr_no_truncate before truncate on app.data_subject_requests for each statement execute function app.forbid_mutation();
create trigger dsr_items_no_truncate before truncate on app.data_subject_request_items for each statement execute function app.forbid_mutation();
create trigger dsr_events_no_truncate before truncate on app.data_subject_request_events for each statement execute function app.forbid_mutation();
do $$
declare r record;
begin
  for r in
    select format('%I.%I', n.nspname, c.relname) as tbl, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'app' and c.relname in ('data_subject_requests','data_subject_request_items','data_subject_request_events') and not t.tgisinternal and t.tgenabled <> 'A'
  loop
    execute format('alter table %s enable always trigger %I', r.tbl, r.tgname);
  end loop;
end $$;
