-- 0012_review_findings_ri5_ops_rls.sql
-- Refs: achados das revisões independentes (schema + segurança) sobre 0001..0010; PEND-V-59/65; RI-1, RI-5, RI-7; ARQ-CI-008/012; SEC-CI-001/005.
-- (1) RI-5: proveniência de audit.events não é mais forjável por runtime: occurred_at/txid/tenant/ator/request_id/ip vêm do contexto e do relógio do servidor.
-- (2) ensure_partitions: lock_timeout local + retentativa (CREATE ... PARTITION OF toma ACCESS EXCLUSIVE no pai).
-- (4) ops.outbox_events/processed_events/dead_letters: ENABLE+FORCE RLS; nenhuma política para runtime (negação total; GRANT já inexistente); só ops_owner.
--     Decisão: processed_events permanece SEM tenant_id (chave global (consumer, event_id uuid); acesso só por ops.mark_processed, que agora confere o tenant do evento).
-- (5) REVOKE EXECUTE de PUBLIC (e anon/authenticated/service_role, se existirem) em TODA função SECURITY DEFINER.
-- (13) Funções DEFINER de ops pertencem a ops_owner (nosuperuser, nobypassrls), não ao superusuário da migração.
-- (15) Escrita em tenants/memberships/tenant_role_permissions exige staff COM permissão (ou ator system, nunca ai): ator de IA/integração não escreve por política.
-- Também: claim_outbox valida p_batch; fail_event grava só código de lista fechada em last_error.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== (1) audit.events: proveniência forçada =====================
create or replace function audit.before_insert() returns trigger language plpgsql as $$
begin
  if app.is_server_session() and not (select rolsuper from pg_roles where rolname = session_user) then
    -- Runtime (backend/worker): o chamador não decide quem, quando nem em qual tenant.
    if app.tenant_id() is null then
      raise exception 'audit.events: inserção sem contexto de tenant' using errcode = 'P0403';
    end if;
    if new.tenant_id is distinct from app.tenant_id() then
      raise exception 'audit.events: tenant divergente do contexto' using errcode = 'P0403';
    end if;
    -- occurred_at vem do DEFAULT (relógio do servidor, poucos µs antes); valor distante = forjado. Recusa explícita
    -- (sobrescrever depois do roteamento da partição falharia com erro obscuro).
    if new.occurred_at is not null and abs(extract(epoch from (clock_timestamp() - new.occurred_at))) > 5 then
      raise exception 'audit.events: occurred_at forjado' using errcode = 'P0403';
    end if;
    new.actor_type          := coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system');
    new.actor_user_id       := nullif(app.ctx('user_id'), '')::uuid;
    new.actor_membership_id := app.membership_id();
    new.actor_contact_id    := app.contact_id();
    new.request_id          := nullif(app.ctx('request_id'), '')::uuid;
    new.client_ip           := nullif(app.ctx('client_ip'), '')::inet;
    new.occurred_at         := clock_timestamp();
    new.txid                := pg_current_xact_id();
  else
    new.occurred_at := coalesce(new.occurred_at, clock_timestamp());   -- migração/superusuário (importação, reparo; pg_has_role é verdadeiro para superusuário): inalterado
  end if;
  new.row_hash := audit.row_digest(new);
  return new;
end $$;

-- ===================== (2) ensure_partitions com lock_timeout e retentativa =====================
create or replace function audit.ensure_partitions(p_months_ahead int default 3) returns int
language plpgsql security definer set search_path = audit, pg_temp as $$
declare m date; part text; v_created int := 0; v_old text := current_setting('lock_timeout');
begin
  if p_months_ahead is null or p_months_ahead < 0 or p_months_ahead > 12 then
    raise exception 'p_months_ahead fora de 0..12' using errcode = '22023';
  end if;
  perform set_config('lock_timeout', '2s', true);
  for i in 0..p_months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := format('events_y%sm%s', to_char(m, 'YYYY'), to_char(m, 'MM'));
    if to_regclass('audit.' || part) is null then
      if exists (select 1 from audit.events_default where occurred_at >= m and occurred_at < (m + interval '1 month')) then
        raise exception 'partição DEFAULT já guarda linhas de %: reparo manual necessário (criar a partição falharia)', to_char(m, 'YYYY-MM') using errcode = '55000';
      end if;
      for attempt in 1..3 loop
        begin
          execute format('create table audit.%I partition of audit.events for values from (%L) to (%L)', part, m, (m + interval '1 month')::date);
          exit;
        exception when lock_not_available then
          if attempt = 3 then raise; end if;
          perform pg_sleep(0.5 * attempt);
        end;
      end loop;
      execute format('create trigger %I before truncate on audit.%I for each statement execute function audit.forbid()', part || '_no_truncate', part);
      execute format('alter table audit.%I enable always trigger %I', part, part || '_no_truncate');
      execute format('alter table audit.%I enable always trigger events_no_mutation', part);
      execute format('alter table audit.%I enable always trigger events_hash', part);
      v_created := v_created + 1;
    end if;
  end loop;
  perform set_config('lock_timeout', v_old, true);
  return v_created;
end $$;
revoke execute on function audit.ensure_partitions(int) from public;

-- ===================== (13) ops_owner =====================
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ops_owner') then
    create role ops_owner nologin noinherit nosuperuser nobypassrls;
  end if;
end $$;
do $$ begin execute format('grant ops_owner to %I', current_user); end $$;
grant usage on schema app, ops to ops_owner;
grant execute on function app.tenant_id(), app.membership_id(), app.contact_id(), app.ctx(text), app.ctx_actor_type(), app.is_server_session(),
  app.jwt_claims() to ops_owner;
grant select, insert, update on ops.outbox_events, ops.processed_events, ops.dead_letters to ops_owner;

-- ===================== (4) RLS nas tabelas de fila: negação total ao runtime =====================
alter table ops.outbox_events    enable row level security;  alter table ops.outbox_events    force row level security;
alter table ops.processed_events enable row level security;  alter table ops.processed_events force row level security;
alter table ops.dead_letters     enable row level security;  alter table ops.dead_letters     force row level security;
create policy outbox_owner_all   on ops.outbox_events    to ops_owner using (true) with check (true);
create policy processed_owner_all on ops.processed_events to ops_owner using (true) with check (true);
create policy dead_owner_all     on ops.dead_letters     to ops_owner using (true) with check (true);

-- Funções com validação de tenant (quando há contexto) e erro de lista fechada.
create or replace function ops.claim_outbox(p_batch int default 100, p_max_attempts int default 5, p_lease interval default '30 seconds')
returns setof ops.outbox_events language plpgsql security definer set search_path = ops, pg_temp as $$
begin
  if p_batch is null or p_batch < 1 or p_batch > 1000 then raise exception 'p_batch fora de 1..1000' using errcode = '22023'; end if;
  with dead as (
    update ops.outbox_events set status = 'dead', last_error = coalesce(last_error, 'lease_exhausted')
     where status in ('pending','failed') and attempts >= p_max_attempts and next_attempt_at <= now()
       and txid < pg_snapshot_xmin(pg_current_snapshot())
    returning event_id, tenant_id, payload, last_error)
  insert into ops.dead_letters (source, event_id, tenant_id, payload, error)
  select 'outbox', event_id, tenant_id, payload, last_error from dead;

  return query
  with recursive active(tenant_id) as (
    (select o.tenant_id from ops.outbox_events o
      where o.status in ('pending','failed') and o.next_attempt_at <= now() and o.txid < pg_snapshot_xmin(pg_current_snapshot())
      order by o.tenant_id limit 1)
    union all
    select (select o.tenant_id from ops.outbox_events o
             where o.tenant_id > a.tenant_id and o.status in ('pending','failed') and o.next_attempt_at <= now()
               and o.txid < pg_snapshot_xmin(pg_current_snapshot())
             order by o.tenant_id limit 1)
      from active a where a.tenant_id is not null),
  n as (select greatest(count(tenant_id), 1) as c from active),
  picked as (
    select x.seq from active a cross join n
      cross join lateral (
        select o.seq from ops.outbox_events o
         where o.tenant_id = a.tenant_id and o.status in ('pending','failed') and o.next_attempt_at <= now()
           and o.txid < pg_snapshot_xmin(pg_current_snapshot())
         order by o.seq limit greatest(p_batch / n.c, 1) for update of o skip locked) x
     where a.tenant_id is not null
     order by x.seq limit p_batch),
  claimed as (
    update ops.outbox_events o set attempts = o.attempts + 1, next_attempt_at = now() + p_lease
     where o.seq in (select seq from picked)
    returning o.*)
  select * from claimed order by seq;
end $$;
revoke execute on function ops.claim_outbox(int, int, interval) from public;

create or replace function ops.complete_event(p_event_id uuid) returns void language plpgsql security definer set search_path = ops, pg_temp as $$
begin
  update ops.outbox_events set status = 'published', published_at = clock_timestamp(), last_error = null
   where event_id = p_event_id and status in ('pending','failed') and (app.tenant_id() is null or tenant_id = app.tenant_id());
end $$;
revoke execute on function ops.complete_event(uuid) from public;

create or replace function ops.fail_event(p_event_id uuid, p_error text, p_permanent boolean, p_max_attempts int default 5, p_base interval default '5 seconds')
returns ops.event_status language plpgsql security definer set search_path = ops, pg_temp as $$
declare e ops.outbox_events; v_err text := case when p_error ~ '^[a-z][a-z0-9_]{0,63}$' then p_error else 'handler_error' end;
begin
  select * into e from ops.outbox_events where event_id = p_event_id for update;
  if not found or (app.tenant_id() is not null and e.tenant_id <> app.tenant_id()) then raise exception 'evento inexistente' using errcode = 'P0002'; end if;
  if e.status in ('published','dead') then return e.status; end if;       -- idempotente
  if p_permanent or e.attempts >= p_max_attempts then
    update ops.outbox_events set status = 'dead', last_error = v_err where event_id = p_event_id;
    insert into ops.dead_letters (source, event_id, tenant_id, payload, error) values ('outbox', e.event_id, e.tenant_id, e.payload, v_err);
    return 'dead';
  end if;
  update ops.outbox_events
     set status = 'failed', last_error = v_err,
         next_attempt_at = now() + p_base * power(2, greatest(e.attempts - 1, 0)) * (0.5 + random())
   where event_id = p_event_id;
  return 'failed';
end $$;
revoke execute on function ops.fail_event(uuid, text, boolean, int, interval) from public;

create or replace function ops.mark_processed(p_consumer text, p_event_id uuid) returns boolean language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  if app.tenant_id() is not null and not exists (select 1 from ops.outbox_events where event_id = p_event_id and tenant_id = app.tenant_id()) then
    raise exception 'evento de outro tenant ou inexistente' using errcode = 'P0403';
  end if;
  insert into ops.processed_events (consumer, event_id) values (p_consumer, p_event_id) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function ops.mark_processed(text, uuid) from public;

-- Donos: ops_owner (limitado) em vez do superusuário da migração.
grant create on schema ops to ops_owner;
alter function ops.emit_event(text, uuid, text, jsonb, smallint) owner to ops_owner;
alter function ops.claim_outbox(int, int, interval) owner to ops_owner;
alter function ops.complete_event(uuid) owner to ops_owner;
alter function ops.fail_event(uuid, text, boolean, int, interval) owner to ops_owner;
alter function ops.mark_processed(text, uuid) owner to ops_owner;
revoke create on schema ops from ops_owner;
revoke execute on function ops.emit_event(text, uuid, text, jsonb, smallint) from public;

-- ===================== (5) REVOKE EXECUTE em toda função SECURITY DEFINER (idempotente; inclui papéis da Data API se existirem) =====================
do $$
declare f record; r text;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where p.prosecdef and n.nspname in ('app','audit','ops') loop
    execute format('revoke execute on function %s from public', f.sig);
    foreach r in array array['anon','authenticated','service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke execute on function %s from %I', f.sig, r); end if;
    end loop;
  end loop;
end $$;

-- ===================== (15) Políticas de escrita: staff COM permissão, ou ator system (nunca ai/integração) =====================
drop policy tenants_insert on app.tenants;
create policy tenants_insert on app.tenants for insert
  with check (id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system');
drop policy tenants_update on app.tenants;
create policy tenants_update on app.tenants for update
  using (id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('tenant.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'))
  with check (id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('tenant.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));

drop policy memberships_insert on app.memberships;
create policy memberships_insert on app.memberships for insert
  with check (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('member.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));
drop policy memberships_update on app.memberships;
create policy memberships_update on app.memberships for update
  using (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('member.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'))
  with check (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('member.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));

drop policy trp_insert on app.tenant_role_permissions;
create policy trp_insert on app.tenant_role_permissions for insert
  with check (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('permission.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));
drop policy trp_update on app.tenant_role_permissions;
create policy trp_update on app.tenant_role_permissions for update
  using (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('permission.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'))
  with check (tenant_id = (select app.tenant_id()) and ((select app.actor_kind()) = 'staff' and (select app.has_permission('permission.manage'))
         or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));

-- Perfil global: criação só por quem gerencia membros (ou sistema), nunca por qualquer sessão do tenant.
drop policy user_profiles_insert on app.user_profiles;
create policy user_profiles_insert on app.user_profiles for insert
  with check ((select app.is_server_session()) and (select app.tenant_id()) is not null
              and ((select app.actor_kind()) = 'staff' and (select app.has_permission('member.manage'))
                   or (select app.actor_kind()) = 'system' and (select app.ctx_actor_type()) = 'system'));
