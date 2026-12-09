-- 0005_ops_outbox_idempotency.sql
-- Refs: MOD-04, ADR-005, ADR-008, ARQ-JOB-001..005, ARQ-DLQ-001..006, ARQ-TEN-005, QLT-IDP-001/004/005/006/011, SPK-05, doc 04 §6.9 (ops).
-- Outbox transacional (fonte de verdade), consumo idempotente, retry com backoff, DLQ de aplicação e idempotência HTTP.
-- Transporte: este adaptador é Postgres puro (reivindicação por lease com SKIP LOCKED = ADR-005 opção D). pgmq NÃO está
-- disponível no ambiente local (PEND-V): a porta JobPublisher/JobConsumer isola a troca (ARQ-JOB-002).
set lock_timeout = '3s';
set statement_timeout = '60s';

create type ops.event_status as enum ('pending','published','failed','dead');

create table ops.outbox_events (
  seq             bigint generated always as identity primary key,
  event_id        uuid not null default gen_random_uuid() unique,
  tenant_id       uuid not null references app.tenants(id),
  aggregate_type  text not null,
  aggregate_id    uuid not null,
  event_type      text not null check (event_type ~ '^[a-z_]+(\.[a-z_]+)+$'),
  event_version   smallint not null default 1,
  payload         jsonb not null check (jsonb_typeof(payload) = 'object' and length(payload::text) <= 4096),  -- ponteiros, nunca conteúdo
  actor_type      app.actor_type not null,
  actor_id        uuid,
  correlation_id  uuid,
  causation_id    uuid,
  occurred_at     timestamptz not null default clock_timestamp(),
  txid            xid8 not null default pg_current_xact_id(),
  status          ops.event_status not null default 'pending',
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  published_at    timestamptz,
  last_error      text
);
create index outbox_pending_idx   on ops.outbox_events (next_attempt_at, seq) where status in ('pending','failed');
create index outbox_aggregate_idx on ops.outbox_events (tenant_id, aggregate_type, aggregate_id, seq);

create table ops.processed_events (
  consumer     text not null,
  event_id     uuid not null,
  processed_at timestamptz not null default now(),
  primary key (consumer, event_id)
);

create table ops.dead_letters (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,
  event_id    uuid,
  tenant_id   uuid,
  payload     jsonb not null,
  error       text not null,
  failed_at   timestamptz not null default now(),
  replayed_at timestamptz
);
create index dead_letters_open_idx on ops.dead_letters (failed_at) where replayed_at is null;

-- Emissão: o tenant é SEMPRE o do contexto (impossível forjar evento de outro tenant). Chamar na MESMA transação da mudança de estado.
create function ops.emit_event(p_aggregate_type text, p_aggregate_id uuid, p_event_type text, p_payload jsonb, p_event_version smallint default 1)
returns uuid language plpgsql security definer set search_path = ops, app, pg_temp as $$
declare v_id uuid;
begin
  if app.tenant_id() is null then raise exception 'emit_event sem contexto de tenant' using errcode = 'P0403'; end if;
  insert into ops.outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, event_version, payload, actor_type, actor_id, correlation_id)
  values (app.tenant_id(), p_aggregate_type, p_aggregate_id, p_event_type, p_event_version, p_payload,
          coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          coalesce(app.membership_id(), app.contact_id()), nullif(app.ctx('request_id'), '')::uuid)
  returning event_id into v_id;
  return v_id;
end $$;

-- Reivindicação com lease: só eventos de transações já encerradas (preserva ordem); lease expirada = reaper (worker morto).
-- Evento reivindicado p_max_attempts vezes sem concluir é veneno: vai a dead + dead_letters (ARQ-DLQ-002).
create function ops.claim_outbox(p_batch int default 100, p_max_attempts int default 5, p_lease interval default '30 seconds')
returns setof ops.outbox_events language plpgsql security definer set search_path = ops, pg_temp as $$
begin
  with dead as (
    update ops.outbox_events set status = 'dead', last_error = coalesce(last_error, 'tentativas esgotadas sem conclusão (lease expirada)')
     where status in ('pending','failed') and attempts >= p_max_attempts and next_attempt_at <= now()
       and txid < pg_snapshot_xmin(pg_current_snapshot())
    returning event_id, tenant_id, payload, last_error)
  insert into ops.dead_letters (source, event_id, tenant_id, payload, error)
  select 'outbox', event_id, tenant_id, payload, last_error from dead;

  return query
  update ops.outbox_events o set attempts = o.attempts + 1, next_attempt_at = now() + p_lease
   where o.seq in (
     select seq from ops.outbox_events
      where status in ('pending','failed') and next_attempt_at <= now()
        and txid < pg_snapshot_xmin(pg_current_snapshot())
      order by seq limit p_batch for update skip locked)
  returning o.*;
end $$;

create function ops.complete_event(p_event_id uuid) returns void language sql security definer set search_path = ops, pg_temp as $$
  update ops.outbox_events set status = 'published', published_at = clock_timestamp(), last_error = null
   where event_id = p_event_id and status in ('pending','failed')
$$;

-- Falha: transitória (backoff exponencial com jitter) ou permanente (DLQ imediata). p_error = CÓDIGO/classe, sem conteúdo (OBS-003).
create function ops.fail_event(p_event_id uuid, p_error text, p_permanent boolean, p_max_attempts int default 5, p_base interval default '5 seconds')
returns ops.event_status language plpgsql security definer set search_path = ops, pg_temp as $$
declare e ops.outbox_events;
begin
  select * into e from ops.outbox_events where event_id = p_event_id for update;
  if not found then raise exception 'evento inexistente' using errcode = 'P0002'; end if;
  if e.status in ('published','dead') then return e.status; end if;       -- idempotente
  if p_permanent or e.attempts >= p_max_attempts then
    update ops.outbox_events set status = 'dead', last_error = left(p_error, 200) where event_id = p_event_id;
    insert into ops.dead_letters (source, event_id, tenant_id, payload, error) values ('outbox', e.event_id, e.tenant_id, e.payload, left(p_error, 200));
    return 'dead';
  end if;
  update ops.outbox_events
     set status = 'failed', last_error = left(p_error, 200),
         next_attempt_at = now() + p_base * power(2, greatest(e.attempts - 1, 0)) * (0.5 + random())
   where event_id = p_event_id;
  return 'failed';
end $$;

-- Consumidor idempotente por (consumer, event_id): true = primeira vez (executar efeito); false = duplicata (no-op).
-- Chamar na MESMA transação do efeito (ARQ-JOB-003/005).
create function ops.mark_processed(p_consumer text, p_event_id uuid) returns boolean language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  insert into ops.processed_events (consumer, event_id) values (p_consumer, p_event_id) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Idempotência HTTP (doc 05 §idempotência): mesma chave + hash diferente => 422 na aplicação.
create table ops.idempotency_keys (
  tenant_id       uuid not null references app.tenants(id),
  key             text not null check (length(key) between 8 and 128),
  scope           text not null,
  request_hash    bytea not null,
  state           text not null default 'in_progress' check (state in ('in_progress','completed')),
  response_status integer,
  response_body   jsonb,
  locked_until    timestamptz not null default now() + interval '60 seconds',
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '24 hours',
  primary key (tenant_id, key)
);
create index idempotency_expiry_idx on ops.idempotency_keys (expires_at);
alter table ops.idempotency_keys enable row level security;
alter table ops.idempotency_keys force row level security;
create policy idem_select on ops.idempotency_keys for select using (tenant_id = (select app.tenant_id()));
create policy idem_insert on ops.idempotency_keys for insert with check (tenant_id = (select app.tenant_id()));
create policy idem_update on ops.idempotency_keys for update using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy idem_delete on ops.idempotency_keys for delete using (tenant_id = (select app.tenant_id()));

-- ===================== Privilégios: sem acesso direto às tabelas de fila (ops.* só por função definer) =====================
revoke all on all tables in schema ops from public;
grant select, insert, update, delete on ops.idempotency_keys to app_backend;
grant execute on function ops.emit_event(text, uuid, text, jsonb, smallint) to app_backend, app_worker;
grant execute on function ops.claim_outbox(int, int, interval), ops.complete_event(uuid),
  ops.fail_event(uuid, text, boolean, int, interval), ops.mark_processed(text, uuid) to app_worker;
