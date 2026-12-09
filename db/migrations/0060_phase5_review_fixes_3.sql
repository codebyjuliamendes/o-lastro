-- 0060_phase5_review_fixes_3.sql
-- 3ª rodada dos revisores independentes sobre 0057-0059 e audit-verify (PEND-V-98). Forward-only; 0001-0059 intactas. VALIDATE em 0062; índice CONCURRENTLY em 0061.
-- B1: índice único do audit_verify deixado INVALID por CREATE INDEX CONCURRENTLY interrompido (0059) é descartado aqui; a 0061 o recria (if not exists).
-- M1: gatilho UPDATE de audit_verify e audit.verify_chain_current exigem ator system (actor_kind E actor_type), nunca ai (precedente record_citation_verdict).
-- A1/M2: verificação particionada por selos (p_max_seals), sem SET statement_timeout na função (não afeta o statement em curso: o timeout é do chamador), com cobertura
--        (complete, tailUnsealedEvents, sealsTotal); reaper de verificação presa (enumeração DEFINER restrita + fechamento por tenant só por ator system).
-- M4: permissão dedicada do escopo "todos os membros" da produtividade. B2: DSR com identidade+encerramento no mesmo UPDATE. B3: regra de CPF na evidência afinada.
-- ATENÇÃO (operação): DROP/ADD CONSTRAINT e DROP INDEX tomam lock curto (lock_timeout 3s); tabelas do DSR sem dados reais; operations: lock breve.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== B1: índice INVALID da 0059 =====================
do $$ begin
  if exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'app' and c.relname = 'operations_audit_verify_inflight_uq' and not i.indisvalid) then
    drop index app.operations_audit_verify_inflight_uq;
  end if;
end $$;

-- ===================== Papel do reaper (enumeração de tenants com verificação presa) =====================
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'operation_reaper') then create role operation_reaper nologin noinherit nosuperuser nobypassrls; end if;
end $$;
grant usage on schema app to operation_reaper;
grant execute on function app.tenant_id(), app.ctx(text), app.jwt_claims(), app.is_server_session(), app.actor_kind(), app.ctx_actor_type() to operation_reaper;
-- as políticas PERMISSIVE de leitura de operations (todas `to public`) avaliam has_permission/membership_id para qualquer papel: o reaper precisa poder executá-las (sem contexto, negam)
grant execute on function app.has_permission(text), app.membership_id(), app.ctx_role() to operation_reaper;
grant select on app.tenant_role_permissions, app.default_role_permissions to operation_reaper;
grant select (tenant_id, type, status, created_at, created_by) on app.operations to operation_reaper;
create policy operations_reaper_select on app.operations for select to operation_reaper using (type = 'audit_verify' and status in ('queued','running'));
-- a guarda RESTRICTIVE de leitura (0057) passa a valer só para os papéis de runtime (app_backend/app_worker, os únicos com GRANT em operations);
-- o papel do reaper fica sob a própria política PERMISSIVE (só audit_verify em voo, sem contexto de tenant)
drop policy operations_select_audit_verify_guard on app.operations;
create policy operations_select_audit_verify_guard on app.operations as restrictive for select to app_backend, app_worker
  using (tenant_id = (select app.tenant_id()) and (type <> 'audit_verify' or (select app.actor_kind()) = 'system' or (select app.has_permission('audit.read'))));

create function app.stuck_audit_verify_tenants(p_max_age interval) returns setof uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'enumeração de verificações presas é do worker (ator system)' using errcode = 'P0403';
  end if;
  if p_max_age is null or p_max_age < interval '1 minute' then raise exception 'parâmetros inválidos: limite mínimo de 1 minuto' using errcode = '22023'; end if;
  return query select distinct o.tenant_id from app.operations o
    where o.type = 'audit_verify' and o.status in ('queued','running') and o.created_at < clock_timestamp() - p_max_age;
end $$;
revoke execute on function app.stuck_audit_verify_tenants(interval) from public;
grant execute on function app.stuck_audit_verify_tenants(interval) to app_worker;
grant create on schema app to operation_reaper;
alter function app.stuck_audit_verify_tenants(interval) owner to operation_reaper;
revoke create on schema app from operation_reaper;

-- Fecha, no tenant do contexto, a(s) verificação(ões) queued/running mais antigas que o limite (failed/timeout). Direitos do chamador: só o worker (system) atualiza `operations`.
create function app.reap_stuck_audit_verify(p_max_age interval) returns integer
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_n integer;
begin
  if app.tenant_id() is null or app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'o reaper é do worker (ator system, com tenant no contexto)' using errcode = 'P0403';
  end if;
  if p_max_age is null or p_max_age < interval '1 minute' then raise exception 'parâmetros inválidos: limite mínimo de 1 minuto' using errcode = '22023'; end if;
  update app.operations set status = 'failed', error_code = 'timeout', finished_at = clock_timestamp()
   where tenant_id = app.tenant_id() and type = 'audit_verify' and status in ('queued','running') and created_at < clock_timestamp() - p_max_age;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function app.reap_stuck_audit_verify(interval) from public;
grant execute on function app.reap_stuck_audit_verify(interval) to app_worker;

-- ===================== M1: gatilho de audit_verify exige ator system (não só actor_kind) =====================
create or replace function app.operations_audit_verify_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.type <> 'audit_verify' then return new; end if;
    if (select app.actor_kind()) is distinct from 'staff' or not app.has_permission('audit.read') then
      raise exception 'audit_verify exige audit.read' using errcode = 'P0403';
    end if;
    new.status := 'queued'; new.result := null; new.error_code := null; new.finished_at := null; new.case_id := null;
    new.resource_type := 'audit'; new.resource_id := new.tenant_id;
    new.progress := jsonb_build_object('stage', 'audit_verify', 'done', 0, 'total', 1);
    return new;
  end if;
  if old.type = 'audit_verify' or new.type = 'audit_verify' then
    if new.type is distinct from old.type or new.tenant_id is distinct from old.tenant_id or new.created_by is distinct from old.created_by then
      raise exception 'tipo/tenant/autor da operação audit_verify são imutáveis' using errcode = '55000';
    end if;
    if (select app.actor_kind()) is distinct from 'system' or (select app.ctx_actor_type()) is distinct from 'system' then
      raise exception 'só o worker (ator system) conclui a verificação da cadeia' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;

-- ===================== A1/M2: verificação em lotes de selos, sem SET statement_timeout, com cobertura =====================
drop function audit.verify_chain_current(bigint, integer);
create function audit.verify_chain_current(p_from bigint default 0, p_max_broken integer default 50, p_max_seals integer default 1000) returns jsonb
language plpgsql security definer set search_path = audit, app, extensions, pg_temp as $$
declare
  t uuid := app.tenant_id(); s audit.seals; prev audit.seals; lastseal audit.seals; v_hash bytea; v_cnt bigint; v_bad bigint; v_reason text;
  v_from bigint := coalesce(p_from, 0); v_checked bigint := 0; v_last bigint; v_nbroken int := 0; v_broken jsonb := '[]'::jsonb;
  v_complete boolean; v_tail bigint; v_total bigint;
begin
  if t is null or app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'verificação da cadeia é do worker (ator system)' using errcode = 'P0403';
  end if;
  if v_from < 0 or coalesce(p_max_broken, 0) not between 1 and 200 or coalesce(p_max_seals, 0) not between 1 and 100000 then
    raise exception 'parâmetros inválidos' using errcode = '22023';
  end if;
  -- o limite de tempo é do CHAMADOR (statement_timeout do statement em curso); aqui só se limita o trabalho por lote (p_max_seals)
  if v_from > 0 then
    select * into prev from audit.seals where tenant_id = t and seal_no = v_from;
    if not found then v_from := 0; prev := null; end if; -- selo de partida ausente: refaz a cadeia inteira (nunca confia no ponteiro)
  end if;
  v_last := v_from;
  for s in select * from audit.seals where tenant_id = t and seal_no > v_from order by seal_no limit p_max_seals loop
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
  v_complete := not exists (select 1 from audit.seals where tenant_id = t and seal_no > v_last);
  select * into lastseal from audit.seals where tenant_id = t order by seal_no desc limit 1;
  select count(*) into v_total from audit.seals where tenant_id = t;
  -- cobertura: eventos DEPOIS do último selo (cauda não selada) não são cobertos por nenhuma verificação até o próximo selo
  select count(*) into v_tail from audit.events e
   where e.tenant_id = t and (lastseal.seal_no is null or (e.txid, e.id) > (lastseal.last_txid, lastseal.last_id));
  return jsonb_build_object('kind', 'chain_verification', 'scope', 'internal', 'verified', v_nbroken = 0, 'sealsChecked', v_checked,
                            'fromSeal', v_from, 'lastSeal', v_last, 'complete', v_complete, 'sealsTotal', v_total, 'tailUnsealedEvents', v_tail,
                            'brokenTotal', v_nbroken, 'broken', v_broken, 'brokenTruncated', v_nbroken > p_max_broken);
end $$;
grant create on schema audit to audit_sealer;
alter function audit.verify_chain_current(bigint, integer, integer) owner to audit_sealer;
revoke create on schema audit from audit_sealer;
revoke execute on function audit.verify_chain_current(bigint, integer, integer) from public;
grant execute on function audit.verify_chain_current(bigint, integer, integer) to app_worker;

-- ===================== M4: escopo "todos os membros" da produtividade por permissão dedicada =====================
insert into app.permissions (code, description, is_sensitive) values
  ('indicator.productivity_all', 'Ver a produtividade de TODOS os membros (sem ela, só a própria linha; EP-IND-004; sem ranking nem avaliação individual)', true);
insert into app.default_role_permissions (role, permission_code) values ('owner','indicator.productivity_all'), ('admin','indicator.productivity_all')
on conflict do nothing;

-- ===================== B2: identidade informada E encerramento no mesmo UPDATE =====================
-- O evento identity_verified é emitido (pelo banco) junto do encerramento: a guarda aceita-o com a solicitação já encerrada, na ordem identity_verified -> answered|rejected.
create or replace function app.dsr_events_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_status app.dsr_status; v_verified timestamptz;
begin
  select status, identity_verified_at into v_status, v_verified from app.data_subject_requests where tenant_id = new.tenant_id and id = new.request_id;
  if not found then raise exception 'solicitação inexistente ou fora do escopo' using errcode = '42501'; end if;
  if new.event_type <> 'located' and pg_trigger_depth() < 2 then
    raise exception 'evento % só é gerado pelo banco a partir da mudança de estado', new.event_type using errcode = '55000';
  end if;
  if v_status in ('answered','rejected') and new.event_type not in ('answered','rejected','identity_verified') then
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

-- ===================== B3: evidência sem CPF (formatado ou 11 dígitos isolados), mas aceita nº CNJ e protocolos longos =====================
alter table app.data_subject_requests drop constraint dsr_evidence_no_cpf;
alter table app.data_subject_requests add constraint dsr_evidence_no_cpf
  check (identity_evidence_ref is null or (length(btrim(identity_evidence_ref)) between 3 and 200
         and identity_evidence_ref !~ '(^|\D)\d{3}[. ]?\d{3}[. ]?\d{3}[-. ]?\d{2}(\D|$)')) not valid;
