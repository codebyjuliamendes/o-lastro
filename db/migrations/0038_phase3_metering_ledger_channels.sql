-- 0038_phase3_metering_ledger_channels.sql
-- Fase 3 (T3-001/002/003/004/013; PEND-V-80): metering e franquia (usage_events/usage_rollups/plan_entitlements), ledger de IA sem conteúdo (ai_runs:
-- solicitante humano, latência, execução recusada por falta de ZDR = PRECISA_HUMANO), canais do contato (mínimo, SEM consentimento) e corpo cifrado/hash da mensagem.
-- Política (VERIFICAR, PEND-12 do doc 03): exceder a franquia NUNCA bloqueia (nada que proteja prazo processual é bloqueado, PEND-08 do doc 01): só registra e alerta.
-- Custo monetário: NÃO assumido (sem preço medido); o ledger guarda unidades (tokens, páginas, execuções). Forward-only; 0001-0037 intactas.
-- FK/CHECK novos em tabela existente entram NOT VALID aqui; VALIDATE em 0039; índice em 0040 (CONCURRENTLY).
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.usage_metric as enum ('ocr_pages','ai_runs','whatsapp_messages','storage_bytes');

insert into app.permissions (code, description, is_sensitive) values
  ('billing.read','Consultar plano e consumo de franquias do escritório', false),
  ('support.grant','Conceder e revogar acesso temporário de suporte ao escritório', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','billing.read'), ('admin','billing.read'), ('finance','billing.read'),
  ('owner','support.grant'), ('admin','support.grant')
on conflict do nothing;

-- ===================== Franquia por escritório (ajustável sem deploy; só o operador da plataforma escreve) =====================
-- Linha por (tenant, métrica): novo plano/ajuste só afeta os tenants atribuídos (T3-004). Papéis de runtime NÃO têm INSERT/UPDATE: a atribuição é do operador
-- (login privilegiado fora do runtime); o escritório só LÊ. period_limit NULL = ilimitado.
create table app.plan_entitlements (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id) on delete restrict,
  plan_key      text not null check (plan_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  plan_name     text not null check (length(btrim(plan_name)) > 0),
  metric        app.usage_metric not null,
  period_limit  bigint check (period_limit >= 0),
  warn_percent  smallint not null default 80 check (warn_percent between 1 and 100),
  valid_from    date not null default current_date,
  valid_to      date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1,
  unique (tenant_id, id),
  check (valid_to is null or valid_to > valid_from)
);
create unique index plan_entitlements_live_uq on app.plan_entitlements (tenant_id, metric) where valid_to is null;
create trigger plan_entitlements_touch before update on app.plan_entitlements for each row execute function app.touch_row();
create trigger plan_entitlements_audit after insert or update or delete on app.plan_entitlements for each row execute function audit.capture();

-- ===================== Eventos e contadores de uso (consumo atômico e idempotente) =====================
create table app.usage_events (
  id              bigint generated always as identity primary key,
  tenant_id       uuid not null references app.tenants(id) on delete restrict,
  metric          app.usage_metric not null,
  quantity        bigint not null check (quantity > 0),
  occurred_at     timestamptz not null default now(),
  source_type     text not null check (source_type ~ '^[a-z_]{3,40}$'),
  source_id       uuid,
  case_id         uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);
create index usage_events_period_idx on app.usage_events (tenant_id, metric, occurred_at);
create index usage_events_case_idx on app.usage_events (tenant_id, case_id) where case_id is not null;
create trigger usage_events_immutable before update or delete on app.usage_events for each row execute function app.forbid_mutation();

create table app.usage_rollups (
  tenant_id    uuid not null references app.tenants(id) on delete restrict,
  metric       app.usage_metric not null,
  period_start date not null,
  used         bigint not null default 0 check (used >= 0),
  warned_at    timestamptz,
  exceeded_at  timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, metric, period_start)
);
-- contador só cresce (consumo registrado não é "devolvido"); estorno = novo registro de ajuste, fora do escopo desta fase
create function app.usage_rollups_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'contador de uso não é apagado' using errcode = '55000'; end if;
  if new.used < old.used then raise exception 'contador de uso não decresce' using errcode = '55000'; end if;
  if (new.tenant_id, new.metric, new.period_start) is distinct from (old.tenant_id, old.metric, old.period_start) then
    raise exception 'identidade do contador é imutável' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger usage_rollups_guard before update or delete on app.usage_rollups for each row execute function app.usage_rollups_guard();

-- Consumo atômico e idempotente (REQ-DAT-021). INVOKER: tenant do contexto, RLS vale. NUNCA bloqueia: devolve o estado e se cruzou limiar/estouro (1x por período).
create function app.consume_usage(
  p_metric app.usage_metric, p_qty bigint, p_key text, p_source_type text, p_source_id uuid default null, p_case_id uuid default null)
returns table (o_applied boolean, o_used bigint, o_limit bigint, o_percent integer, o_crossed_warn boolean, o_crossed_exceeded boolean, o_period date, o_warn_percent integer)
language plpgsql as $$
declare
  v_tenant uuid := app.tenant_id(); v_tz text; v_today date; v_period date; v_rows integer;
  v_used bigint; v_limit bigint; v_warn integer; v_warned timestamptz; v_exceeded timestamptz; v_cw boolean := false; v_ce boolean := false; v_has boolean;
begin
  if v_tenant is null then raise exception 'consume_usage sem contexto de tenant' using errcode = 'P0403'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'quantidade deve ser positiva' using errcode = '22023'; end if;
  select t.timezone into v_tz from app.tenants t where t.id = v_tenant;
  v_today := (clock_timestamp() at time zone coalesce(v_tz, 'UTC'))::date;
  v_period := date_trunc('month', v_today)::date;
  insert into app.usage_events (tenant_id, metric, quantity, source_type, source_id, case_id, idempotency_key)
  values (v_tenant, p_metric, p_qty, p_source_type, p_source_id, p_case_id, p_key)
  on conflict (tenant_id, idempotency_key) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    insert into app.usage_rollups as r (tenant_id, metric, period_start, used) values (v_tenant, p_metric, v_period, p_qty)
    on conflict (tenant_id, metric, period_start) do update set used = r.used + excluded.used, updated_at = clock_timestamp();
  end if;
  select r.used, r.warned_at, r.exceeded_at into v_used, v_warned, v_exceeded
    from app.usage_rollups r where r.tenant_id = v_tenant and r.metric = p_metric and r.period_start = v_period;
  select true, e.period_limit, e.warn_percent into v_has, v_limit, v_warn
    from app.plan_entitlements e
   where e.tenant_id = v_tenant and e.metric = p_metric and e.valid_from <= v_today and (e.valid_to is null or e.valid_to > v_today);
  if v_rows > 0 and coalesce(v_has, false) and v_limit is not null then
    if v_exceeded is null and v_used > v_limit then
      update app.usage_rollups set exceeded_at = clock_timestamp() where tenant_id = v_tenant and metric = p_metric and period_start = v_period;
      v_ce := true;
    end if;
    if v_warned is null and v_used * 100 >= v_warn::bigint * v_limit then
      update app.usage_rollups set warned_at = clock_timestamp() where tenant_id = v_tenant and metric = p_metric and period_start = v_period;
      v_cw := true;
    end if;
  end if;
  return query select v_rows > 0, coalesce(v_used, 0), v_limit,
    case when v_limit is null then null when v_limit = 0 then (case when coalesce(v_used, 0) > 0 then 100 else 0 end)
         else least(floor(coalesce(v_used, 0) * 100.0 / v_limit), 9999)::integer end,
    v_cw, v_ce, v_period, v_warn;
end $$;
revoke execute on function app.consume_usage(app.usage_metric, bigint, text, text, uuid, uuid) from public;
grant execute on function app.consume_usage(app.usage_metric, bigint, text, text, uuid, uuid) to app_backend, app_worker;

alter table app.plan_entitlements enable row level security; alter table app.plan_entitlements force row level security;
alter table app.usage_events      enable row level security; alter table app.usage_events      force row level security;
alter table app.usage_rollups     enable row level security; alter table app.usage_rollups     force row level security;

create policy plan_entitlements_select on app.plan_entitlements for select
  using (tenant_id = (select app.tenant_id())
         and (((select app.actor_kind()) = 'system') or ((select app.actor_kind()) = 'staff' and (select app.has_permission('billing.read')))));
create policy usage_events_select on app.usage_events for select
  using (tenant_id = (select app.tenant_id())
         and (((select app.actor_kind()) = 'system') or ((select app.actor_kind()) = 'staff' and (select app.has_permission('billing.read')))));
create policy usage_events_insert on app.usage_events for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy usage_rollups_select on app.usage_rollups for select
  using (tenant_id = (select app.tenant_id())
         and (((select app.actor_kind()) = 'system') or ((select app.actor_kind()) = 'staff' and (select app.has_permission('billing.read')))));
create policy usage_rollups_insert on app.usage_rollups for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy usage_rollups_update on app.usage_rollups for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));

revoke all on app.plan_entitlements, app.usage_events, app.usage_rollups from public;
grant select on app.plan_entitlements to app_backend, app_worker;      -- só leitura: o plano é atribuído pelo operador da plataforma
grant select, insert on app.usage_events to app_backend, app_worker;
grant select, insert on app.usage_rollups to app_backend, app_worker;
grant update (used, warned_at, exceeded_at, updated_at) on app.usage_rollups to app_backend, app_worker;

-- ===================== Ledger de IA (ai_runs): solicitante humano, latência, PRECISA_HUMANO sem ZDR =====================
alter table app.ai_runs add column requested_by uuid;
alter table app.ai_runs add column latency_ms integer;
alter table app.ai_runs add constraint ai_runs_latency_chk check (latency_ms is null or latency_ms >= 0) not valid;
alter table app.ai_runs add constraint ai_runs_requested_by_fk
  foreign key (tenant_id, requested_by) references app.memberships (tenant_id, id) on delete restrict not valid;
-- T3-001 / REQ-IA-PRV-002: sem ZDR vigente a tarefa vira PRECISA_HUMANO: o provedor NÃO recebe dado; fica o registro `failed` com código needs_human_* e custo zero.
alter table app.ai_runs drop constraint ai_runs_zdr_attested_check;
alter table app.ai_runs add constraint ai_runs_zdr_or_needs_human_chk
  check (zdr_attested or (status = 'failed' and error_code like 'needs_human%' and coalesce(tokens_in, 0) = 0 and coalesce(tokens_out, 0) = 0)) not valid;
drop policy ai_runs_insert on app.ai_runs;
create policy ai_runs_insert on app.ai_runs for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system'
              and ((status = 'succeeded' and zdr_attested) or (status = 'failed' and not zdr_attested and error_code like 'needs_human%')));

-- ===================== Canais do contato (MÍNIMO: sem consentimento; consentimento segue na porta, PEND-V-68) =====================
create table app.contact_channels (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  contact_id         uuid not null,
  channel            text not null check (channel in ('whatsapp','email')),
  address_ciphertext bytea not null,
  address_hmac       bytea not null,
  is_primary         boolean not null default false,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, contact_id, channel, address_hmac),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict
);
create index contact_channels_contact_idx on app.contact_channels (tenant_id, contact_id) where is_active;
create trigger contact_channels_touch before update on app.contact_channels for each row execute function app.touch_row();
create trigger contact_channels_audit after insert or update or delete on app.contact_channels for each row execute function audit.capture('address_ciphertext','address_hmac');
alter table app.contact_channels enable row level security; alter table app.contact_channels force row level security;
create policy contact_channels_select on app.contact_channels for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.read')));
create policy contact_channels_insert on app.contact_channels for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));
create policy contact_channels_update on app.contact_channels for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));
revoke all on app.contact_channels from public;
grant select, insert on app.contact_channels to app_backend;
grant update (is_primary, is_active, updated_at, row_version) on app.contact_channels to app_backend;   -- endereço é imutável (nova linha)

-- ===================== Corpo da mensagem: hash do texto enviado + texto cifrado SEM o token do link (PEND-V-80 item 8) =====================
alter table app.outbound_messages add column body_sha256 bytea;
alter table app.outbound_messages add column body_ciphertext bytea;
alter table app.outbound_messages add constraint outbound_messages_body_sha_chk check (body_sha256 is null or octet_length(body_sha256) = 32) not valid;
create function app.outbound_messages_body_once() returns trigger language plpgsql as $$
begin
  if old.body_sha256 is not null and (new.body_sha256 is distinct from old.body_sha256 or new.body_ciphertext is distinct from old.body_ciphertext) then
    raise exception 'corpo da mensagem é gravado uma única vez' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger outbound_messages_body_once before update on app.outbound_messages for each row execute function app.outbound_messages_body_once();
grant update (body_sha256, body_ciphertext) on app.outbound_messages to app_worker;
