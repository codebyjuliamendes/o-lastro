-- 0057_phase5_review_fixes_2.sql
-- 2ª rodada dos revisores independentes sobre 0052-0056 (PEND-V-97). Forward-only; 0001-0056 intactas. VALIDATE em 0058; índice CONCURRENTLY em 0059.
-- S-B1: verificado por teste (dsr_checker já executa as funções das policies PUBLIC: EXECUTE de função nasce em PUBLIC); nada a conceder.
-- S-B2: as constraints NOT VALID de 0052 não são refazíveis aqui (0053 é imutável): ver PEND-V-97 (saneamento prévio operacional) e o teste de 0057/0058.
-- S-B3: operação audit_verify forjável: gatilho de INSERT/UPDATE, policies RESTRICTIVE, verificação calculada por função do banco (audit.verify_chain_current).
-- SHOULD-FIX DSR: dsr_impediments só por gatilho e falha fechada; legal_hold via documentos dos casos; carimbo de identidade pela chegada de método+evidência;
-- linha do tempo ganha `in_analysis`; evidência sem CPF formatado; permissão indicator.productivity.
-- ATENÇÃO (operação): ENABLE ALWAYS e os DROP/ADD CONSTRAINT tomam lock curto de tabela (tabelas do DSR sem dados reais; operations: lock breve).
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== DSR: dsr_checker enxerga também clients/parties (para o item "entidade inexistente") =====================
grant select on app.clients, app.parties to dsr_checker;
create policy clients_dsr_checker on app.clients for select to dsr_checker using (tenant_id = (select app.tenant_id()));
create policy parties_dsr_checker on app.parties for select to dsr_checker using (tenant_id = (select app.tenant_id()));

-- ===================== dsr_impediments: só por gatilho, falha fechada, legal_hold propagado =====================
create or replace function app.dsr_impediments(p_type text, p_id uuid) returns text[]
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_t uuid := app.tenant_id(); v_active boolean := false; v_hold boolean := false; v_found boolean := false;
begin
  -- sem autorização própria: só os gatilhos do DSR a usam (a sonda direta de active_case/legal_hold de qualquer UUID do tenant é recusada)
  if pg_trigger_depth() = 0 then raise exception 'app.dsr_impediments é de uso restrito a gatilhos' using errcode = 'P0403'; end if;
  if v_t is null then raise exception 'contexto de tenant ausente' using errcode = 'P0403'; end if;
  if p_id is null or p_type is null then raise exception 'tipo e id da entidade são obrigatórios' using errcode = '22023'; end if;
  if p_type = 'client' then
    select exists (select 1 from app.clients x where x.tenant_id = v_t and x.id = p_id) into v_found;
    v_active := exists (select 1 from app.cases k where k.tenant_id = v_t and k.client_id = p_id and k.status::text in ('active','on_hold'));
    v_hold := exists (select 1 from app.cases k join app.documents d on d.tenant_id = k.tenant_id and d.case_id = k.id where k.tenant_id = v_t and k.client_id = p_id and d.legal_hold);
  elsif p_type = 'client_contact' then
    select exists (select 1 from app.client_contacts x where x.tenant_id = v_t and x.id = p_id) into v_found;
    v_active := exists (select 1 from app.client_contacts c join app.cases k on k.tenant_id = c.tenant_id and k.client_id = c.client_id
                         where c.tenant_id = v_t and c.id = p_id and k.status::text in ('active','on_hold'));
    v_hold := exists (select 1 from app.client_contacts c join app.cases k on k.tenant_id = c.tenant_id and k.client_id = c.client_id
                       join app.documents d on d.tenant_id = k.tenant_id and d.case_id = k.id where c.tenant_id = v_t and c.id = p_id and d.legal_hold);
  elsif p_type = 'party' then
    select exists (select 1 from app.parties x where x.tenant_id = v_t and x.id = p_id) into v_found;
    v_active := exists (select 1 from app.case_parties cp join app.cases k on k.tenant_id = cp.tenant_id and k.id = cp.case_id
                         where cp.tenant_id = v_t and cp.party_id = p_id and k.status::text in ('active','on_hold'));
    v_hold := exists (select 1 from app.case_parties cp join app.documents d on d.tenant_id = cp.tenant_id and d.case_id = cp.case_id
                       where cp.tenant_id = v_t and cp.party_id = p_id and d.legal_hold);
  elsif p_type = 'case' then
    select exists (select 1 from app.cases x where x.tenant_id = v_t and x.id = p_id) into v_found;
    v_active := exists (select 1 from app.cases k where k.tenant_id = v_t and k.id = p_id and k.status::text in ('active','on_hold'));
    v_hold := exists (select 1 from app.documents d where d.tenant_id = v_t and d.case_id = p_id and d.legal_hold);
  elsif p_type = 'document' then
    select true, d.legal_hold, exists (select 1 from app.cases k where k.tenant_id = d.tenant_id and k.id = d.case_id and k.status::text in ('active','on_hold'))
      into v_found, v_hold, v_active from app.documents d where d.tenant_id = v_t and d.id = p_id;
  else
    raise exception 'tipo de entidade inválido: %', p_type using errcode = '22023';
  end if;
  if v_found is not true then raise exception 'entidade inexistente neste tenant' using errcode = '23503'; end if;
  return array_remove(array[case when v_active then 'active_case' end, case when v_hold then 'legal_hold' end], null)::text[];
end $$;

revoke execute on function app.dsr_impediments(text, uuid) from public;
grant execute on function app.dsr_impediments(text, uuid) to app_backend; -- só os gatilhos a chamam (pg_trigger_depth); o EXECUTE do papel vale para o invoker do gatilho

-- ===================== Identidade: carimbo pela chegada de método+evidência; colunas de carimbo fora do GRANT =====================
revoke update on app.data_subject_requests from app_backend;
grant update (status, identity_method, identity_evidence_ref, outcome, response_summary) on app.data_subject_requests to app_backend;

alter table app.data_subject_requests add constraint dsr_identity_by_at check ((identity_verified_by is null) = (identity_verified_at is null)) not valid;
-- referência de evidência sem CPF nem formatado (dígitos de toda a string, sem separadores): substitui a CHECK inline da 0052
alter table app.data_subject_requests drop constraint data_subject_requests_identity_evidence_ref_check;
alter table app.data_subject_requests add constraint dsr_evidence_no_cpf
  check (identity_evidence_ref is null or (length(btrim(identity_evidence_ref)) between 3 and 200 and regexp_replace(identity_evidence_ref, '\D', '', 'g') !~ '[0-9]{11}')) not valid;
-- linha do tempo ganha a análise
alter table app.data_subject_request_events drop constraint data_subject_request_events_event_type_check;
alter table app.data_subject_request_events add constraint dsr_events_type
  check (event_type in ('created','located','identity_verified','in_analysis','item_decided','answered','rejected')) not valid;

create or replace function app.dsr_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_pending int; v_items int; v_retained int; v_located boolean;
begin
  if tg_op = 'INSERT' then
    perform app.assert_human_staff();
    if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
    if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
    if new.status <> 'received' or new.outcome is not null or new.answered_at is not null or new.identity_verified_at is not null
       or new.identity_verified_by is not null or new.identity_method is not null or new.identity_evidence_ref is not null then
      raise exception 'solicitação nasce recebida, sem resposta e sem identidade verificada' using errcode = '55000';
    end if;
    new.received_at := now();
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
  if old.identity_verified_at is null and (new.identity_method is not null or new.identity_evidence_ref is not null) then
    -- carimbo (quem e quando) pelo BANCO na chegada de método+evidência; o app não tem UPDATE nas colunas de carimbo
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

create or replace function app.dsr_events_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_status app.dsr_status; v_verified timestamptz;
begin
  select status, identity_verified_at into v_status, v_verified from app.data_subject_requests where tenant_id = new.tenant_id and id = new.request_id;
  if not found then raise exception 'solicitação inexistente ou fora do escopo' using errcode = '42501'; end if;
  if new.event_type <> 'located' and pg_trigger_depth() < 2 then
    raise exception 'evento % só é gerado pelo banco a partir da mudança de estado', new.event_type using errcode = '55000';
  end if;
  if v_status in ('answered','rejected') and new.event_type not in ('answered','rejected') then
    raise exception 'solicitação encerrada não recebe eventos' using errcode = '55000';
  end if;
  if (new.event_type = 'answered' and v_status <> 'answered') or (new.event_type = 'rejected' and v_status <> 'rejected')
     or (new.event_type = 'in_analysis' and v_status <> 'in_analysis')
     or (new.event_type = 'identity_verified' and v_verified is null) then
    raise exception 'evento % incoerente com o estado da solicitação', new.event_type using errcode = '55000';
  end if;
  new.actor_membership_id := app.membership_id();
  new.created_at := clock_timestamp();
  return new;
end $$;

create or replace function app.dsr_emit_events() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail)
    values (new.tenant_id, new.id, 'created', app.membership_id(), jsonb_build_object('kind', new.kind::text, 'channel', new.channel));
    return null;
  end if;
  if old.identity_verified_at is null and new.identity_verified_at is not null then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id) values (new.tenant_id, new.id, 'identity_verified', app.membership_id());
  end if;
  if new.status <> old.status and new.status = 'in_analysis' then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id) values (new.tenant_id, new.id, 'in_analysis', app.membership_id());
  end if;
  if new.status <> old.status and new.status in ('answered','rejected') then
    insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail)
    values (new.tenant_id, new.id, new.status::text, app.membership_id(), jsonb_build_object('outcome', new.outcome::text));
  end if;
  return null;
end $$;

-- ===================== Permissão separada: produtividade por membro (EP-IND-004) =====================
insert into app.permissions (code, description, is_sensitive) values
  ('indicator.productivity', 'Ler produtividade por membro (EP-IND-004; sem ranking nem avaliação individual)', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','indicator.productivity'), ('admin','indicator.productivity'), ('lawyer','indicator.productivity')
on conflict do nothing;

-- ===================== S-B3: audit_verify não forjável =====================
-- Quem insere precisa de audit.read (RESTRICTIVE: o OR com ai.run da operations_insert não basta) e só lê o resultado quem tem audit.read ou é o worker.
create policy operations_insert_audit_verify_guard on app.operations as restrictive for insert
  with check (tenant_id = (select app.tenant_id()) and (type <> 'audit_verify' or (select app.has_permission('audit.read'))));
create policy operations_select_audit_verify_guard on app.operations as restrictive for select
  using (tenant_id = (select app.tenant_id()) and (type <> 'audit_verify' or (select app.actor_kind()) = 'system' or (select app.has_permission('audit.read'))));

create function app.operations_audit_verify_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.type <> 'audit_verify' then return new; end if;
    if (select app.actor_kind()) is distinct from 'staff' or not app.has_permission('audit.read') then
      raise exception 'audit_verify exige audit.read' using errcode = 'P0403';
    end if;
    -- nada vem do cliente: a operação nasce na fila, sem resultado; quem calcula é o worker (função audit.verify_chain_current)
    new.status := 'queued'; new.result := null; new.error_code := null; new.finished_at := null; new.case_id := null;
    new.resource_type := 'audit'; new.resource_id := new.tenant_id;
    new.progress := jsonb_build_object('stage', 'audit_verify', 'done', 0, 'total', 1);
    return new;
  end if;
  if old.type = 'audit_verify' or new.type = 'audit_verify' then
    if new.type is distinct from old.type or new.tenant_id is distinct from old.tenant_id or new.created_by is distinct from old.created_by then
      raise exception 'tipo/tenant/autor da operação audit_verify são imutáveis' using errcode = '55000';
    end if;
    if (select app.actor_kind()) is distinct from 'system' then
      raise exception 'só o worker conclui a verificação da cadeia' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger operations_audit_verify_guard before insert or update on app.operations for each row execute function app.operations_audit_verify_guard();
alter table app.operations enable always trigger operations_audit_verify_guard;
-- ciclo de vida da verificação na trilha (só o tipo audit_verify; `result` redigido: números de selo, nunca conteúdo)
create trigger operations_audit after insert or update on app.operations for each row when (new.type = 'audit_verify') execute function audit.capture('result');
alter table app.operations enable always trigger operations_audit;

-- Verificação calculada NO BANCO para o tenant do contexto (só ator system), a partir de um selo (incremental) ou do início (p_from = 0); `broken` limitado.
create function audit.verify_chain_current(p_from bigint default 0, p_max_broken integer default 50) returns jsonb
language plpgsql security definer set search_path = audit, app, extensions, pg_temp set statement_timeout = '120s' as $$
declare
  t uuid := app.tenant_id(); s audit.seals; prev audit.seals; v_hash bytea; v_cnt bigint; v_bad bigint; v_reason text;
  v_from bigint := coalesce(p_from, 0); v_checked bigint := 0; v_last bigint; v_nbroken int := 0; v_broken jsonb := '[]'::jsonb;
begin
  if t is null or app.actor_kind() is distinct from 'system' then raise exception 'verificação da cadeia é do worker (ator system)' using errcode = 'P0403'; end if;
  if v_from < 0 or coalesce(p_max_broken, 0) not between 1 and 200 then raise exception 'parâmetros inválidos' using errcode = '22023'; end if;
  if v_from > 0 then
    select * into prev from audit.seals where tenant_id = t and seal_no = v_from;
    if not found then v_from := 0; prev := null; end if; -- selo de partida ausente: refaz a cadeia inteira (nunca confia no ponteiro)
  end if;
  v_last := v_from;
  for s in select * from audit.seals where tenant_id = t and seal_no > v_from order by seal_no loop
    select count(*) into v_bad from audit.events e
     where e.tenant_id = t and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id))
       and e.row_hash is distinct from audit.row_digest(e);
    select count(*), digest(string_agg(encode(row_hash, 'hex'), '' order by txid, id), 'sha256') into v_cnt, v_hash
      from audit.events e where e.tenant_id = t and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id));
    v_reason := null;
    if v_bad > 0 then v_reason := v_bad || ' linha(s) com hash divergente';
    elsif v_cnt <> s.rows_count or v_hash is distinct from s.rows_hash then v_reason := 'conjunto de linhas divergente do selo (remoção/inclusão)';
    elsif s.chain_hash is distinct from digest(coalesce(prev.chain_hash, ''::bytea) || s.rows_hash || convert_to(t::text || ':' || s.seal_no, 'UTF8'), 'sha256')
      then v_reason := 'encadeamento quebrado';
    end if;
    v_checked := v_checked + 1; v_last := s.seal_no;
    if v_reason is not null then
      v_nbroken := v_nbroken + 1;
      if v_nbroken <= p_max_broken then v_broken := v_broken || jsonb_build_array(jsonb_build_object('sealNo', s.seal_no, 'reason', v_reason)); end if;
    end if;
    prev := s;
  end loop;
  return jsonb_build_object('kind', 'chain_verification', 'scope', 'internal', 'verified', v_nbroken = 0, 'sealsChecked', v_checked,
                            'fromSeal', v_from, 'lastSeal', v_last, 'brokenTotal', v_nbroken, 'broken', v_broken, 'brokenTruncated', v_nbroken > p_max_broken);
end $$;
grant create on schema audit to audit_sealer;
alter function audit.verify_chain_current(bigint, integer) owner to audit_sealer;
revoke create on schema audit from audit_sealer;
revoke execute on function audit.verify_chain_current(bigint, integer) from public;
grant execute on function audit.verify_chain_current(bigint, integer) to app_worker;
