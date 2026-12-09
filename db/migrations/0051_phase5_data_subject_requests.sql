-- 0051_phase5_data_subject_requests.sql
-- Fase 5 (T5-025; US-22-04; SEC-LGPD-018..021): fila e execução de solicitações de titulares (LGPD art. 18) com localização dos dados,
-- exceções de retenção sinalizadas e resposta registrada. Evolução do "mínimo" da Fase 2 (T2-028, que não tinha tabela nem rota).
-- RI-1: decidir item e responder são atos HUMANOS (carimbo do próprio ator + permissão `privacy.manage`); worker/IA SEM acesso (nenhum GRANT).
-- RI-5: trilha em todas as tabelas; linha do tempo (`data_subject_request_events`) é append-only. Eliminação/anonimização NÃO executa aqui:
--   o item só é marcado `eligible_for_erasure` (sem impedimento) ou `retained` (com justificativa); execução destrutiva depende de decisão
--   da fundadora (RSK-14, PEND-14 do doc 01) e do ticket T5-019. A trilha de auditoria nunca é eliminada por pedido de titular (SEC-RET-002).
-- RI-7: tenant_id + RLS ENABLE/FORCE + FKs compostas. Documento do titular só como HMAC (+ últimos 4), nunca em claro.
-- Forward-only; 0001-0049 intactas. Tabelas novas e vazias: índices nascem junto; sem VALIDATE pendente.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Permissão =====================
insert into app.permissions (code, description, is_sensitive) values
  ('privacy.manage', 'Atender solicitações de titulares (LGPD art. 18): localizar dados, decidir itens e responder', true)
on conflict do nothing;
insert into app.default_role_permissions (role, permission_code) values ('owner','privacy.manage'), ('admin','privacy.manage')
on conflict do nothing;

-- ===================== Tipos =====================
create type app.dsr_kind    as enum ('confirmation','access','correction','anonymization','portability','erasure','consent_revocation','sharing_info','objection');
create type app.dsr_status  as enum ('received','in_analysis','answered','rejected');
create type app.dsr_outcome as enum ('fulfilled','partially_fulfilled','denied_retention','denied_other','forwarded_to_controller');
create type app.dsr_disposition as enum ('pending','included_in_response','excluded_not_subject','retained','correction_applied','eligible_for_erasure');

-- ===================== Solicitações =====================
create table app.data_subject_requests (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references app.tenants(id) on delete restrict,
  kind                   app.dsr_kind not null,
  status                 app.dsr_status not null default 'received',
  subject_name           text not null check (length(btrim(subject_name)) between 1 and 200),
  subject_document_kind  app.document_id_kind,
  subject_document_hmac  bytea,
  subject_document_last4 text check (subject_document_last4 is null or subject_document_last4 ~ '^[0-9A-Za-z]{1,4}$'),
  channel                text not null check (channel in ('email','phone','in_person','portal','whatsapp','letter','other')),
  received_at            timestamptz not null default now(),
  due_at                 timestamptz not null,
  identity_verified_by   uuid,
  identity_verified_at   timestamptz,
  outcome                app.dsr_outcome,
  response_summary       text check (response_summary is null or length(btrim(response_summary)) between 1 and 4000),
  answered_by            uuid,
  answered_at            timestamptz,
  created_by             uuid not null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  row_version            integer not null default 1,
  unique (tenant_id, id),
  check ((subject_document_kind is null) = (subject_document_hmac is null)),
  check (due_at > received_at),
  check ((identity_verified_by is null) = (identity_verified_at is null)),
  check ((status in ('received','in_analysis')) = (outcome is null)),
  check ((status in ('received','in_analysis')) = (answered_at is null)),
  check ((answered_at is null) = (answered_by is null)),
  check ((answered_at is null) = (response_summary is null)),
  check (status <> 'rejected' or outcome in ('denied_retention','denied_other','forwarded_to_controller')),
  check (status <> 'answered' or outcome in ('fulfilled','partially_fulfilled')),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, identity_verified_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, answered_by) references app.memberships (tenant_id, id) on delete restrict
);
create index dsr_queue_idx on app.data_subject_requests (tenant_id, status, due_at, id);
create index dsr_created_by_idx on app.data_subject_requests (tenant_id, created_by);
create index dsr_verified_by_idx on app.data_subject_requests (tenant_id, identity_verified_by) where identity_verified_by is not null;
create index dsr_answered_by_idx on app.data_subject_requests (tenant_id, answered_by) where answered_by is not null;
create index dsr_document_idx on app.data_subject_requests (tenant_id, subject_document_hmac) where subject_document_hmac is not null;
create trigger dsr_touch before update on app.data_subject_requests for each row execute function app.touch_row();
create trigger dsr_human_stamp before insert or update on app.data_subject_requests for each row
  execute function app.require_human_stamp('created_by','identity_verified_by','answered_by');
create trigger dsr_immutable before update or delete on app.data_subject_requests
  for each row execute function app.forbid_column_change('tenant_id','kind','subject_name','subject_document_kind','subject_document_hmac','subject_document_last4','channel','received_at','due_at','created_by','created_at');

-- Estado: received -> in_analysis -> answered | rejected (terminais). Resposta é ATO HUMANO; cumprir (fulfilled/partially) exige identidade
-- verificada e nenhum item pendente; terminal não muda mais (correção = nova solicitação; a trilha guarda o histórico).
create function app.dsr_guard() returns trigger language plpgsql as $$
declare v_pending int;
begin
  if tg_op = 'INSERT' then
    perform app.assert_human_staff();
    if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
    if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
    if new.status <> 'received' or new.outcome is not null or new.answered_at is not null or new.identity_verified_at is not null then
      raise exception 'solicitação nasce recebida, sem resposta e sem identidade verificada' using errcode = '55000';
    end if;
    return new;
  end if;
  if old.status in ('answered','rejected') then
    raise exception 'solicitação encerrada é imutável (abra nova solicitação)' using errcode = '55000';
  end if;
  perform app.assert_human_staff();
  if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
  if old.identity_verified_at is not null and new.identity_verified_at is distinct from old.identity_verified_at then
    raise exception 'identidade já verificada' using errcode = '55000';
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
      select count(*) into v_pending from app.data_subject_request_items where tenant_id = new.tenant_id and request_id = new.id and disposition = 'pending';
      if v_pending > 0 then raise exception '% item(ns) sem decisão humana', v_pending using errcode = '55000'; end if;
    end if;
  end if;
  return new;
end $$;

-- ===================== Itens localizados (referências, sem cópia de dado pessoal) =====================
create table app.data_subject_request_items (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references app.tenants(id) on delete restrict,
  request_id            uuid not null,
  entity_type           text not null check (entity_type in ('client','party','client_contact','case','document')),
  entity_id             uuid not null,
  case_id               uuid,
  match_basis           text not null check (match_basis in ('document','name','linked')),
  retention_impediments text[] not null default '{}'::text[] check (retention_impediments <@ array['active_case','legal_hold']::text[]),
  disposition           app.dsr_disposition not null default 'pending',
  justification         text check (justification is null or length(btrim(justification)) between 1 and 2000),
  decided_by            uuid,
  decided_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  row_version           integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, request_id, entity_type, entity_id),
  check ((disposition = 'pending') = (decided_at is null)),
  check ((decided_at is null) = (decided_by is null)),
  -- exceção de retenção nunca é ignorada: item com impedimento não vira elegível à eliminação (RSK-14; SEC-LGPD-019)
  check (disposition <> 'eligible_for_erasure' or cardinality(retention_impediments) = 0),
  check (disposition not in ('retained','excluded_not_subject') or justification is not null),
  foreign key (tenant_id, request_id) references app.data_subject_requests (tenant_id, id) on delete restrict,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id) on delete restrict
);
create index dsr_items_request_idx on app.data_subject_request_items (tenant_id, request_id, entity_type, id);
create index dsr_items_decided_by_idx on app.data_subject_request_items (tenant_id, decided_by) where decided_by is not null;
create index dsr_items_entity_idx on app.data_subject_request_items (tenant_id, entity_type, entity_id);
create trigger dsr_items_human_stamp before update on app.data_subject_request_items for each row execute function app.require_human_stamp('decided_by');
create trigger dsr_items_immutable before update or delete on app.data_subject_request_items
  for each row execute function app.forbid_column_change('tenant_id','request_id','entity_type','entity_id','case_id','match_basis','retention_impediments','created_at');

create function app.dsr_items_guard() returns trigger language plpgsql as $$
declare v_status app.dsr_status;
begin
  select status into v_status from app.data_subject_requests where tenant_id = new.tenant_id and id = new.request_id;
  if not found then raise exception 'solicitação inexistente ou fora do escopo' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    if v_status is distinct from 'received' and v_status is distinct from 'in_analysis' then
      raise exception 'solicitação encerrada não recebe itens' using errcode = '55000';
    end if;
    if new.disposition <> 'pending' then raise exception 'item nasce pendente (decisão é ato humano posterior)' using errcode = '55000'; end if;
    return new;
  end if;
  if v_status not in ('received','in_analysis') then raise exception 'solicitação encerrada é imutável' using errcode = '55000'; end if;
  if new.disposition is distinct from old.disposition or new.justification is distinct from old.justification then
    perform app.assert_human_staff();
    if not app.has_permission('privacy.manage') then raise exception 'sem permissão privacy.manage' using errcode = 'P0403'; end if;
    new.decided_by := case when new.disposition = 'pending' then null else app.membership_id() end;
    new.decided_at := case when new.disposition = 'pending' then null else clock_timestamp() end;
    new.updated_at := now();
    new.row_version := old.row_version + 1;
  end if;
  return new;
end $$;
create trigger dsr_items_guard before insert or update on app.data_subject_request_items for each row execute function app.dsr_items_guard();
create trigger dsr_guard before insert or update on app.data_subject_requests for each row execute function app.dsr_guard();

-- ===================== Linha do tempo (append-only; sem dado pessoal: só códigos e contagens) =====================
create table app.data_subject_request_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references app.tenants(id) on delete restrict,
  request_id uuid not null,
  event_type text not null check (event_type in ('created','located','identity_verified','item_decided','answered','rejected')),
  actor_membership_id uuid not null,
  detail     jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  foreign key (tenant_id, request_id) references app.data_subject_requests (tenant_id, id) on delete restrict,
  foreign key (tenant_id, actor_membership_id) references app.memberships (tenant_id, id) on delete restrict
);
create index dsr_events_request_idx on app.data_subject_request_events (tenant_id, request_id, created_at, id);
create index dsr_events_actor_idx on app.data_subject_request_events (tenant_id, actor_membership_id);
create trigger dsr_events_immutable before update or delete on app.data_subject_request_events for each row execute function app.forbid_mutation();
create trigger dsr_events_human_stamp before insert on app.data_subject_request_events for each row execute function app.require_human_stamp('actor_membership_id');

-- ===================== Trilha de auditoria (RI-5) =====================
create trigger dsr_audit after insert or update or delete on app.data_subject_requests for each row execute function audit.capture('subject_document_hmac','subject_document_last4','subject_name','response_summary');
create trigger dsr_items_audit after insert or update or delete on app.data_subject_request_items for each row execute function audit.capture('justification');
create trigger dsr_events_audit after insert on app.data_subject_request_events for each row execute function audit.capture('detail');

-- ===================== RLS: só equipe humana com privacy.manage (dado de titular é sensível) =====================
alter table app.data_subject_requests      enable row level security; alter table app.data_subject_requests      force row level security;
alter table app.data_subject_request_items enable row level security; alter table app.data_subject_request_items force row level security;
alter table app.data_subject_request_events enable row level security; alter table app.data_subject_request_events force row level security;

create policy dsr_select on app.data_subject_requests for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));
create policy dsr_insert on app.data_subject_requests for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));
create policy dsr_update on app.data_subject_requests for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));

create policy dsr_items_select on app.data_subject_request_items for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));
create policy dsr_items_insert on app.data_subject_request_items for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));
create policy dsr_items_update on app.data_subject_request_items for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));

create policy dsr_events_select on app.data_subject_request_events for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));
create policy dsr_events_insert on app.data_subject_request_events for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('privacy.manage')));

-- ===================== Privilégios mínimos =====================
revoke all on app.data_subject_requests, app.data_subject_request_items, app.data_subject_request_events from public;
grant select, insert on app.data_subject_requests, app.data_subject_request_items, app.data_subject_request_events to app_backend;
grant update (status, identity_verified_by, identity_verified_at, outcome, response_summary, answered_by, answered_at, updated_at, row_version) on app.data_subject_requests to app_backend;
grant update (disposition, justification, decided_by, decided_at, updated_at, row_version) on app.data_subject_request_items to app_backend;
-- app_worker/IA (RI-1): nenhum privilégio. Pedido de titular nunca passa por worker.

-- RI-5/M2: gatilhos de integridade desta migração não podem ser desligados por session_replication_role
do $$
declare r record;
begin
  for r in
    select c.oid::regclass::text as tbl, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where c.relname in ('data_subject_requests','data_subject_request_items','data_subject_request_events') and not t.tgisinternal and t.tgenabled <> 'A'
  loop
    execute format('alter table %s enable always trigger %I', r.tbl, r.tgname);
  end loop;
end $$;
