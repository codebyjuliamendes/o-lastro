-- 0031_block1_hardening.sql
-- Refs: PEND-V-74 (itens 13/14/17), PEND-V-75 (S1, S5), RI-1, RI-5, RI-7, DAT-FK-001. Forward-only; 0001-0030 intactas.
-- EXPANDIR/endurecer: novas funções com token de posse de lease (as antigas ficam para N-1), removed_by, enum de status de honorário,
-- flag de humano em memberships, CHECK de last4 NOT VALID (VALIDATE em 0033). Índice CONCURRENTLY em 0032.
-- lint:allow MIG-REWRITE app.fee_agreements.status: text->enum em tabela pré-lançamento (sem dado real); cópia 1:1 dos valores, CHECK antiga removida.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== (14) token de posse da lease: o token é o nº da tentativa devolvido por claim_outbox (attempts) =====================
-- Quem perdeu a posse (lease expirou e outro worker reivindicou, attempts+1) não estende, não conclui e não falha o evento.
create function ops.extend_lease(p_event_id uuid, p_lease interval, p_token int) returns boolean
language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  if p_lease is null or p_lease < interval '100 milliseconds' or p_lease > interval '10 minutes' then
    raise exception 'p_lease fora de 100ms..10min' using errcode = '22023';
  end if;
  update ops.outbox_events set next_attempt_at = now() + p_lease
   where event_id = p_event_id and status in ('pending','failed') and attempts = p_token and next_attempt_at > now()
     and (app.tenant_id() is null or tenant_id = app.tenant_id());
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function ops.extend_lease(uuid, interval, int) from public;
grant execute on function ops.extend_lease(uuid, interval, int) to app_worker;

create function ops.complete_event(p_event_id uuid, p_token int) returns boolean
language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  update ops.outbox_events set status = 'published', published_at = clock_timestamp(), last_error = null
   where event_id = p_event_id and status in ('pending','failed') and attempts = p_token
     and (app.tenant_id() is null or tenant_id = app.tenant_id());
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function ops.complete_event(uuid, int) from public;
grant execute on function ops.complete_event(uuid, int) to app_worker;

create function ops.fail_event(p_event_id uuid, p_error text, p_permanent boolean, p_max_attempts int, p_base interval, p_token int)
returns ops.event_status language plpgsql security definer set search_path = ops, pg_temp as $$
declare e ops.outbox_events; v_err text := case when p_error ~ '^[a-z][a-z0-9_]{0,63}$' then p_error else 'handler_error' end;
begin
  select * into e from ops.outbox_events where event_id = p_event_id for update;
  if not found or (app.tenant_id() is not null and e.tenant_id <> app.tenant_id()) then raise exception 'evento inexistente' using errcode = 'P0002'; end if;
  if e.status in ('published','dead') then return e.status; end if;
  if e.attempts is distinct from p_token then return e.status; end if;   -- posse perdida: nada muda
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
revoke execute on function ops.fail_event(uuid, text, boolean, int, interval, int) from public;
grant execute on function ops.fail_event(uuid, text, boolean, int, interval, int) to app_worker;

grant create on schema ops to ops_owner;
alter function ops.extend_lease(uuid, interval, int) owner to ops_owner;
alter function ops.complete_event(uuid, int) owner to ops_owner;
alter function ops.fail_event(uuid, text, boolean, int, interval, int) owner to ops_owner;
revoke create on schema ops from ops_owner;

-- ===================== (17) case_parties.removed_by (carimbo de quem removeu) =====================
alter table app.case_parties add column removed_by uuid;
alter table app.case_parties
  add constraint case_parties_removed_by_fkey foreign key (tenant_id, removed_by) references app.memberships (tenant_id, id) on delete restrict not valid;
create function app.case_parties_removed_stamp() returns trigger language plpgsql as $$
begin
  if new.removed_at is not null and old.removed_at is null then
    new.removed_by := app.membership_id();
  elsif new.removed_by is distinct from old.removed_by then
    raise exception 'removed_by só é carimbado pela remoção' using errcode = 'P0403';
  end if;
  return new;
end $$;
create trigger case_parties_removed_stamp before update on app.case_parties for each row execute function app.case_parties_removed_stamp();

-- ===================== (13) fee_agreements.status: enum =====================
create type app.fee_status as enum ('draft','active','completed','canceled');
alter table app.fee_agreements drop constraint fee_agreements_status_check;
alter table app.fee_agreements alter column status drop default;
alter table app.fee_agreements alter column status type app.fee_status using status::app.fee_status;
alter table app.fee_agreements alter column status set default 'active';

-- ===================== (S1) flag de humano em memberships =====================
alter table app.memberships add column is_human boolean not null default true;
create function app.memberships_is_human_guard() returns trigger language plpgsql as $$
begin
  if not (select rolsuper from pg_roles where rolname = session_user) then
    if (tg_op = 'INSERT' and new.is_human is not true) or (tg_op = 'UPDATE' and new.is_human is distinct from old.is_human) then
      raise exception 'is_human só é definido por provisionamento administrativo (S1)' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger memberships_is_human_guard before insert or update on app.memberships for each row execute function app.memberships_is_human_guard();

create or replace function app.assert_human_staff() returns void language plpgsql stable as $$
begin
  if app.ctx_actor_type() is distinct from 'user' or app.actor_kind() is distinct from 'staff'
     or app.membership_id() is null then
    raise exception 'ação reservada a usuário humano da equipe (ator=%, tipo=%)',
      coalesce(app.ctx_actor_type(), '?'), coalesce(app.actor_kind(), '?') using errcode = 'P0403';
  end if;
  if not exists (select 1 from app.memberships m where m.tenant_id = app.tenant_id() and m.id = app.membership_id() and m.is_human) then
    raise exception 'principal não humano (is_human=false) não pratica ato humano (RI-1)' using errcode = 'P0403';
  end if;
end $$;

-- ===================== (S5) last4 só para CPF/CNPJ =====================
update app.clients set document_last4 = null where document_kind = 'other' and document_last4 is not null;
update app.parties set document_last4 = null where document_kind = 'other' and document_last4 is not null;
alter table app.clients add constraint clients_last4_kind_check check (document_last4 is null or document_kind in ('cpf','cnpj')) not valid;
alter table app.parties add constraint parties_last4_kind_check check (document_last4 is null or document_kind in ('cpf','cnpj')) not valid;
