-- 0003_audit_immutable.sql
-- Refs: MOD-03, EP-02, US-02-01/02, RI-5, ADR-010, ADR-026, doc 04 §6.10/§9 (ADR-DAT-011), SPK-09, ARQ-CI-012.
-- Trilha append-only: privilégio (só INSERT/SELECT) + gatilhos ENABLE ALWAYS + hash por linha + selos encadeados por tenant.
set lock_timeout = '3s';
set statement_timeout = '60s';

create table audit.events (
  id                  bigint generated always as identity,
  tenant_id           uuid not null,                        -- sem FK: a trilha sobrevive à exclusão do tenant
  occurred_at         timestamptz not null default clock_timestamp(),
  txid                xid8 not null default pg_current_xact_id(),
  actor_type          app.actor_type not null,
  actor_user_id       uuid,
  actor_membership_id uuid,
  actor_contact_id    uuid,
  ai_run_id           uuid,
  support_grant_id    uuid,
  action              text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  entity_type         text not null,
  entity_id           uuid,
  case_id             uuid,
  changed_fields      text[],
  before_data         jsonb,                                -- sem colunas PII (lista de redação por tabela)
  after_data          jsonb,
  metadata            jsonb not null default '{}'::jsonb,
  request_id          uuid,
  client_ip           inet,
  user_agent          text,
  row_hash            bytea not null,
  primary key (occurred_at, id)
) partition by range (occurred_at);

create index audit_events_tenant_time_idx on audit.events (tenant_id, occurred_at desc);
create index audit_events_entity_idx      on audit.events (tenant_id, entity_type, entity_id, occurred_at desc);
create index audit_events_actor_idx       on audit.events (tenant_id, actor_membership_id, occurred_at desc) where actor_membership_id is not null;
create index audit_events_seal_idx        on audit.events (tenant_id, txid, id);

-- occurred_at em UTC fixo: independe do TimeZone da sessão (correção sobre o doc 04, que usava timestamptz::text).
create function audit.row_digest(e audit.events) returns bytea language sql immutable
set search_path = extensions, pg_temp as $$
  select digest(convert_to(concat_ws('|', e.tenant_id, to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), e.txid, e.actor_type, coalesce(e.actor_user_id::text,''),
    coalesce(e.actor_membership_id::text,''), coalesce(e.actor_contact_id::text,''), coalesce(e.ai_run_id::text,''),
    e.action, e.entity_type, coalesce(e.entity_id::text,''), coalesce(e.case_id::text,''),
    coalesce(e.before_data::text,''), coalesce(e.after_data::text,''), e.metadata::text,
    coalesce(e.request_id::text,''), coalesce(e.support_grant_id::text,''), coalesce(e.changed_fields::text,''),
    coalesce(e.client_ip::text,''), coalesce(e.user_agent,'')), 'UTF8'), 'sha256')
$$;

create function audit.before_insert() returns trigger language plpgsql as $$
begin
  new.occurred_at := coalesce(new.occurred_at, clock_timestamp());
  new.row_hash := audit.row_digest(new);
  return new;
end $$;
create trigger events_hash before insert on audit.events for each row execute function audit.before_insert();

create function audit.forbid() returns trigger language plpgsql as $$
begin
  raise exception 'audit.events é imutável (%)', tg_op using errcode = '55000';
end $$;
create trigger events_no_mutation before update or delete on audit.events for each row execute function audit.forbid();
create trigger events_no_truncate before truncate on audit.events for each statement execute function audit.forbid();
alter table audit.events enable always trigger events_no_mutation;
alter table audit.events enable always trigger events_no_truncate;
alter table audit.events enable always trigger events_hash;

-- Partições mensais + DEFAULT (nunca perder evento por falta de partição).
create function audit.ensure_partitions(p_months_ahead int default 3) returns void language plpgsql as $$
declare m date; part text;
begin
  for i in 0..p_months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := format('events_y%sm%s', to_char(m, 'YYYY'), to_char(m, 'MM'));
    if to_regclass('audit.' || part) is null then
      execute format('create table audit.%I partition of audit.events for values from (%L) to (%L)', part, m, (m + interval '1 month')::date);
      execute format('create trigger %I before truncate on audit.%I for each statement execute function audit.forbid()', part || '_no_truncate', part);
      execute format('alter table audit.%I enable always trigger %I', part, part || '_no_truncate');
      execute format('alter table audit.%I enable always trigger events_no_mutation', part);
      execute format('alter table audit.%I enable always trigger events_hash', part);
    end if;
  end loop;
end $$;
create table audit.events_default partition of audit.events default;
create trigger events_default_no_truncate before truncate on audit.events_default for each statement execute function audit.forbid();
alter table audit.events_default enable always trigger events_default_no_truncate;
select audit.ensure_partitions(3);

-- Registro explícito de ação sem mudança de dado (login, download, permission.denied...). Sem conteúdo de documento.
create function audit.log(p_action text, p_entity_type text, p_entity_id uuid, p_case_id uuid default null, p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql as $$
begin
  insert into audit.events (tenant_id, actor_type, actor_user_id, actor_membership_id, actor_contact_id, action, entity_type, entity_id, case_id, metadata, request_id, client_ip)
  values (app.tenant_id(), coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          nullif(app.ctx('user_id'), '')::uuid, app.membership_id(), app.contact_id(),
          p_action, p_entity_type, p_entity_id, p_case_id, p_metadata,
          nullif(app.ctx('request_id'), '')::uuid, nullif(app.ctx('client_ip'), '')::inet);
end $$;

-- Captura automática de mudanças. TG_ARGV = colunas PII a REDIGIR (nunca vão para a trilha).
create function audit.capture() returns trigger language plpgsql as $$
declare b jsonb; a jsonb; v_changed text[]; v_tenant uuid; v_row jsonb; v_id uuid;
begin
  b := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) - tg_argv end;
  a := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) - tg_argv end;
  v_row := coalesce(to_jsonb(new), to_jsonb(old));
  v_tenant := coalesce((v_row ->> 'tenant_id')::uuid, case when tg_table_name = 'tenants' then (v_row ->> 'id')::uuid end);
  v_id := nullif(v_row ->> 'id', '')::uuid;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_changed from jsonb_object_keys(a) k
     where (a -> k) is distinct from (b -> k) and k not in ('updated_at','row_version');
    if v_changed is null then return null; end if;
    b := (select jsonb_object_agg(k, b -> k) from unnest(v_changed) k);
    a := (select jsonb_object_agg(k, a -> k) from unnest(v_changed) k);
  end if;
  insert into audit.events (tenant_id, actor_type, actor_user_id, actor_membership_id, actor_contact_id, action, entity_type, entity_id, case_id,
                            changed_fields, before_data, after_data, request_id, client_ip)
  values (v_tenant, coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          nullif(app.ctx('user_id'), '')::uuid, app.membership_id(), app.contact_id(),
          tg_table_name || '.' || lower(tg_op), tg_table_name, v_id, nullif(v_row ->> 'case_id', '')::uuid,
          v_changed, b, a, nullif(app.ctx('request_id'), '')::uuid, nullif(app.ctx('client_ip'), '')::inet);
  return null;
end $$;

-- ===================== Selos encadeados (detecção de adulteração) =====================
create table audit.seals (
  tenant_id    uuid not null,
  seal_no      bigint not null,
  last_txid    xid8 not null,
  last_id      bigint not null,
  rows_count   bigint not null check (rows_count > 0),
  rows_hash    bytea not null,
  chain_hash   bytea not null,
  sealed_at    timestamptz not null default now(),
  anchored_at  timestamptz,           -- âncora externa (provedor WORM: VERIFICAR, ADR-010/PEND-02); preenchida uma única vez
  anchor_ref   text,
  primary key (tenant_id, seal_no)
);
create trigger seals_no_truncate before truncate on audit.seals for each statement execute function audit.forbid();
create function audit.seals_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'anchored_at' - 'anchor_ref') = (to_jsonb(old) - 'anchored_at' - 'anchor_ref') and old.anchored_at is null then
    return new;       -- única mutação permitida: registrar a âncora externa uma vez
  end if;
  raise exception 'audit.seals é imutável' using errcode = '55000';
end $$;
create trigger seals_guard before update on audit.seals for each row execute function audit.seals_guard();
create trigger seals_no_delete_row before delete on audit.seals for each row execute function audit.forbid();
alter table audit.seals enable always trigger seals_no_truncate;
alter table audit.seals enable always trigger seals_guard;
alter table audit.seals enable always trigger seals_no_delete_row;

-- Sela as linhas cuja transação já terminou (txid < xmin do snapshot): nenhuma linha "chega atrasada" abaixo do selo.
create function audit.seal_tenant(p_tenant uuid) returns bigint language plpgsql security definer
set search_path = audit, extensions, pg_temp as $$
declare prev audit.seals; v_xmin xid8 := pg_snapshot_xmin(pg_current_snapshot());
        v_cnt bigint; v_hash bytea; v_ltx xid8; v_lid bigint; v_no bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('audit.seal:' || p_tenant::text, 0));
  select * into prev from audit.seals where tenant_id = p_tenant order by seal_no desc limit 1;
  select count(*), digest(string_agg(encode(row_hash, 'hex'), '' order by txid, id), 'sha256'),
         (array_agg(txid order by txid desc, id desc))[1], (array_agg(id order by txid desc, id desc))[1]
    into v_cnt, v_hash, v_ltx, v_lid
    from audit.events
   where tenant_id = p_tenant and txid < v_xmin
     and (prev.seal_no is null or (txid, id) > (prev.last_txid, prev.last_id));
  if v_cnt = 0 then return null; end if;
  v_no := coalesce(prev.seal_no, 0) + 1;
  insert into audit.seals (tenant_id, seal_no, last_txid, last_id, rows_count, rows_hash, chain_hash)
  values (p_tenant, v_no, v_ltx, v_lid, v_cnt, v_hash,
          digest(coalesce(prev.chain_hash, ''::bytea) || v_hash || convert_to(p_tenant::text || ':' || v_no, 'UTF8'), 'sha256'));
  return v_no;
end $$;

create function audit.verify_tenant(p_tenant uuid) returns table (seal_no bigint, ok boolean, reason text)
language plpgsql security definer set search_path = audit, extensions, pg_temp as $$
declare s audit.seals; prev audit.seals; v_hash bytea; v_cnt bigint; v_bad bigint;
begin
  for s in select * from audit.seals where tenant_id = p_tenant order by seal_no loop
    select count(*) into v_bad from audit.events e
     where e.tenant_id = p_tenant and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id))
       and e.row_hash is distinct from audit.row_digest(e);
    select count(*), digest(string_agg(encode(row_hash, 'hex'), '' order by txid, id), 'sha256') into v_cnt, v_hash
      from audit.events e where e.tenant_id = p_tenant and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id));
    seal_no := s.seal_no;
    if v_bad > 0 then ok := false; reason := v_bad || ' linha(s) com hash divergente';
    elsif v_cnt <> s.rows_count or v_hash is distinct from s.rows_hash then ok := false; reason := 'conjunto de linhas divergente do selo (remoção/inclusão)';
    elsif s.chain_hash is distinct from digest(coalesce(prev.chain_hash, ''::bytea) || s.rows_hash || convert_to(p_tenant::text || ':' || s.seal_no, 'UTF8'), 'sha256')
      then ok := false; reason := 'encadeamento quebrado';
    else ok := true; reason := null; end if;
    return next;
    prev := s;
  end loop;
end $$;

-- Verificação pelo próprio tenant (API EP-AUD-004): sempre o tenant do contexto, exige audit.read; o parâmetro não existe.
create function audit.verify_current_tenant() returns table (seal_no bigint, ok boolean, reason text)
language plpgsql security definer set search_path = audit, app, pg_temp as $$
begin
  if app.tenant_id() is null or not app.has_permission('audit.read') then
    raise exception 'sem permissão audit.read' using errcode = 'P0403';
  end if;
  return query select * from audit.verify_tenant(app.tenant_id());
end $$;

-- Donos de função definer: papel limitado (precisa de CREATE temporário no schema para ALTER OWNER).
do $$ begin execute format('grant audit_sealer to %I', current_user); end $$;
grant create on schema audit to audit_sealer;
alter function audit.seal_tenant(uuid) owner to audit_sealer;
alter function audit.verify_tenant(uuid) owner to audit_sealer;
alter function audit.verify_current_tenant() owner to audit_sealer;
revoke create on schema audit from audit_sealer;

-- ===================== RLS =====================
alter table audit.events enable row level security;  alter table audit.events force row level security;
alter table audit.seals  enable row level security;  alter table audit.seals  force row level security;

create policy events_select on audit.events for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('audit.read')));
create policy events_insert on audit.events for insert with check (tenant_id = (select app.tenant_id()));
create policy events_select_sealer on audit.events for select to audit_sealer using (true);
create policy seals_select on audit.seals for select
  using (tenant_id = (select app.tenant_id()) and (select app.has_permission('audit.read')));
create policy seals_select_sealer on audit.seals for select to audit_sealer using (true);
create policy seals_insert_sealer on audit.seals for insert to audit_sealer with check (true);
create policy seals_update_sealer on audit.seals for update to audit_sealer using (true) with check (true);

-- ===================== Privilégios =====================
revoke all on all tables in schema audit from public;
grant select, insert on audit.events to app_backend, app_worker;     -- sem UPDATE/DELETE/TRUNCATE (RI-5)
grant select on audit.events to audit_sealer;
grant select on audit.seals to app_backend;
grant select, insert, update on audit.seals to audit_sealer;
grant execute on function audit.row_digest(audit.events) to audit_sealer, app_backend, app_worker;
grant execute on function audit.log(text, text, uuid, uuid, jsonb), audit.capture() to app_backend, app_worker;
grant execute on function audit.seal_tenant(uuid), audit.verify_tenant(uuid) to audit_sealer;
grant execute on function audit.verify_current_tenant() to app_backend;

-- ===================== Auditoria nas tabelas críticas da Fase 0 (colunas PII redigidas) =====================
create trigger tenants_audit                  after insert or update or delete on app.tenants                  for each row execute function audit.capture();
create trigger memberships_audit              after insert or update or delete on app.memberships              for each row execute function audit.capture('oab_number');
create trigger tenant_role_permissions_audit  after insert or update or delete on app.tenant_role_permissions  for each row execute function audit.capture();
