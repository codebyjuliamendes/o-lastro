-- 0020_phase1_tasks_fees_notifications.sql
-- Refs: T1-004 (partes do caso), T1-009 (tarefas), T1-023/T1-024 (honorários v0), T1-026 (notificações),
--       EP-PAR-*, EP-TSK-*, EP-FIN-*, EP-NOT-*; RI-1, RI-4, RI-5, RI-7; PEND-V-59 (heartbeat de lease da fila).
-- Fase 1 / EXPANDIR: tabelas novas + 1 coluna nullable em app.cases (filed_on, ato manual do advogado). Nada é removido.
-- Sem contatos/consentimentos, fluxos/workflows, especialidades, sugestões de prazo (dependem de fatos/citações) neste corte: PEND-V-66..69.
set lock_timeout = '3s';
set statement_timeout = '60s';

alter table app.cases add column filed_on date;

-- ===================== Permissões (nomes do contrato OpenAPI x-permission) =====================
insert into app.permissions (code, description, is_sensitive) values
  ('task.write',    'Criar, editar e concluir tarefas', false),
  ('finance.read',  'Ver honorários e recebimentos do escritório', true),
  ('finance.write', 'Registrar honorários, parcelas e recebimentos', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','task.write'), ('admin','task.write'), ('lawyer','task.write'), ('paralegal','task.write'),
  ('owner','finance.read'), ('admin','finance.read'), ('finance','finance.read'),
  ('owner','finance.write'), ('admin','finance.write'), ('finance','finance.write');

-- ===================== Partes do caso (papel da parte NO caso) =====================
create type app.case_party_role as enum ('client','plaintiff','defendant','third_party','witness','expert','representative','opposing_counsel','other');
create table app.case_parties (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  case_id            uuid not null,
  party_id           uuid not null,
  role               app.case_party_role not null default 'other',
  qualification_note text,
  removed_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, party_id) references app.parties (tenant_id, id) on delete restrict
);
create unique index case_parties_active_uq on app.case_parties (tenant_id, case_id, party_id) where removed_at is null;
create index case_parties_party_idx on app.case_parties (tenant_id, party_id);
create trigger case_parties_touch before update on app.case_parties for each row execute function app.touch_row();
create trigger case_parties_audit after insert or update or delete on app.case_parties for each row execute function audit.capture('qualification_note');

-- ===================== Tarefas =====================
create type app.task_status   as enum ('todo','in_progress','blocked','done','canceled');
create type app.task_priority as enum ('low','normal','high','urgent');
create type app.task_kind     as enum ('general','review_document','review_draft','request_documents','follow_up','confirm_deadline');
create type app.task_origin   as enum ('manual','automation','ai_suggested');
create table app.tasks (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references app.tenants(id) on delete restrict,
  case_id              uuid,
  title                text not null check (length(btrim(title)) > 0),
  description          text,
  kind                 app.task_kind not null default 'general',
  status               app.task_status not null default 'todo',
  priority             app.task_priority not null default 'normal',
  origin               app.task_origin not null default 'manual',
  assignee_membership_id uuid,
  due_at               timestamptz,
  started_at           timestamptz,
  completed_at         timestamptz,
  completed_by         uuid,
  created_by_actor     app.actor_type not null default 'user',
  created_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  row_version          integer not null default 1,
  unique (tenant_id, id),
  check ((status = 'done') = (completed_at is not null)),
  check ((completed_at is null) = (completed_by is null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, assignee_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, completed_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index tasks_case_idx on app.tasks (tenant_id, case_id, due_at, id);
create index tasks_assignee_idx on app.tasks (tenant_id, assignee_membership_id, due_at) where status in ('todo','in_progress','blocked');
create index tasks_completed_by_idx on app.tasks (tenant_id, completed_by);
create index tasks_created_by_idx on app.tasks (tenant_id, created_by);
create trigger tasks_touch before update on app.tasks for each row execute function app.touch_row();
-- Conclusão é ato de pessoa da equipe (carimbo do próprio usuário), como os demais carimbos humanos.
create trigger tasks_human_stamp before insert or update on app.tasks for each row execute function app.require_human_stamp('completed_by');
create trigger tasks_audit after insert or update or delete on app.tasks for each row execute function audit.capture('description');

-- ===================== Notificações no app (T1-026) =====================
create table app.notifications (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references app.tenants(id) on delete restrict,
  recipient_membership_id uuid not null,
  kind                    text not null check (kind ~ '^[a-z_.]{3,64}$'),
  severity                text not null default 'info' check (severity in ('info','warning','critical')),
  title                   text not null check (length(btrim(title)) > 0),
  body                    text,
  case_id                 uuid,
  link_path               text check (link_path is null or link_path ~ '^/[A-Za-z0-9/_-]{0,200}$'),
  read_at                 timestamptz,
  created_at              timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, recipient_membership_id) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);
create index notifications_recipient_idx on app.notifications (tenant_id, recipient_membership_id, created_at desc, id);
create index notifications_case_idx on app.notifications (tenant_id, case_id);

-- Preferência por tipo. Alerta de prazo processual NUNCA fica sem canal (RI-4; US-29-01): CHECK no banco, não só na aplicação.
create table app.notification_preferences (
  tenant_id     uuid not null references app.tenants(id) on delete restrict,
  membership_id uuid not null,
  kind          text not null check (kind ~ '^[a-z_.]{3,64}$'),
  in_app        boolean not null default true,
  email         boolean not null default true,
  updated_at    timestamptz not null default now(),
  primary key (tenant_id, membership_id, kind),
  check (kind <> 'procedural_deadline.due' or in_app or email),
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id) on delete restrict
);

-- ===================== Honorários manuais v0 (T1-023/T1-024) =====================
-- SALVAGUARDA (T1-024, Res. OAB-RJ 616/2026 por notícias: VERIFICAR): estas tabelas são do escritório e NUNCA alimentam a cobrança da Plataforma
-- (nenhuma FK, view ou job cruza com billing/metering; teste de catálogo em tests/governance/fees-segregation.spec.ts).
create type app.fee_kind          as enum ('fixed','hourly','contingency','retainer','mixed');
create type app.receivable_status as enum ('open','partially_paid','paid','overdue','canceled','written_off');
create type app.payment_method    as enum ('pix','boleto','card','transfer','cash','other');
create table app.fee_agreements (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid,
  client_id        uuid not null,
  kind             app.fee_kind not null,
  description      text,
  total_amount     numeric(14,2) check (total_amount is null or total_amount >= 0),
  hourly_rate      numeric(14,2) check (hourly_rate is null or hourly_rate >= 0),
  contingency_pct  numeric(5,2)  check (contingency_pct is null or (contingency_pct >= 0 and contingency_pct <= 100)),
  retainer_amount  numeric(14,2) check (retainer_amount is null or retainer_amount >= 0),
  billing_day      smallint check (billing_day is null or billing_day between 1 and 28),
  starts_on        date not null,
  ends_on          date,
  status           text not null default 'active' check (status in ('draft','active','completed','canceled')),
  terms_document_id uuid,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, terms_document_id) references app.documents (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index fee_agreements_case_idx on app.fee_agreements (tenant_id, case_id);
create index fee_agreements_client_idx on app.fee_agreements (tenant_id, client_id);
create index fee_agreements_terms_idx on app.fee_agreements (tenant_id, terms_document_id);
create index fee_agreements_created_by_idx on app.fee_agreements (tenant_id, created_by);
create table app.receivables (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references app.tenants(id) on delete restrict,
  agreement_id   uuid,
  case_id        uuid,
  client_id      uuid not null,
  description    text not null check (length(btrim(description)) > 0),
  installment_no integer check (installment_no is null or installment_no > 0),
  issued_on      date not null default current_date,
  due_on         date not null,
  amount         numeric(14,2) not null check (amount > 0),
  status         app.receivable_status not null default 'open',
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  row_version    integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, agreement_id) references app.fee_agreements (tenant_id, id) on delete restrict,
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index receivables_agreement_no_uq on app.receivables (tenant_id, agreement_id, installment_no) where agreement_id is not null and installment_no is not null;
create index receivables_case_idx on app.receivables (tenant_id, case_id, due_on);
create index receivables_client_idx on app.receivables (tenant_id, client_id);
create index receivables_created_by_idx on app.receivables (tenant_id, created_by);
-- Recebimentos: somente acréscimo (RI-5). Estorno = novo registro com valor negativo que referencia o original.
create table app.payments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  receivable_id       uuid not null,
  amount              numeric(14,2) not null check (amount <> 0),
  paid_on             date not null,
  method              app.payment_method not null,
  reference           text,
  reverses_payment_id uuid,
  recorded_by         uuid,
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  check ((reverses_payment_id is not null) = (amount < 0)),
  foreign key (tenant_id, receivable_id) references app.receivables (tenant_id, id) on delete restrict,
  foreign key (tenant_id, reverses_payment_id) references app.payments (tenant_id, id) on delete restrict,
  foreign key (tenant_id, recorded_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index payments_reversal_uq on app.payments (tenant_id, reverses_payment_id) where reverses_payment_id is not null;
create index payments_receivable_idx on app.payments (tenant_id, receivable_id);
create index payments_recorded_by_idx on app.payments (tenant_id, recorded_by);
create trigger payments_append_only before update or delete on app.payments for each row execute function app.forbid_mutation();
create trigger fee_agreements_touch before update on app.fee_agreements for each row execute function app.touch_row();
create trigger receivables_touch    before update on app.receivables    for each row execute function app.touch_row();
create trigger fee_agreements_audit after insert or update or delete on app.fee_agreements for each row execute function audit.capture();
create trigger receivables_audit    after insert or update or delete on app.receivables    for each row execute function audit.capture();
create trigger payments_audit       after insert on app.payments                            for each row execute function audit.capture('reference');

-- ===================== RLS =====================
alter table app.case_parties              enable row level security; alter table app.case_parties              force row level security;
alter table app.tasks                     enable row level security; alter table app.tasks                     force row level security;
alter table app.notifications             enable row level security; alter table app.notifications             force row level security;
alter table app.notification_preferences  enable row level security; alter table app.notification_preferences  force row level security;
alter table app.fee_agreements            enable row level security; alter table app.fee_agreements            force row level security;
alter table app.receivables               enable row level security; alter table app.receivables               force row level security;
alter table app.payments                  enable row level security; alter table app.payments                  force row level security;

create policy case_parties_select on app.case_parties for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy case_parties_insert on app.case_parties for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')) and app.can_access_case(case_id));
create policy case_parties_update on app.case_parties for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')));

-- Tarefa de caso herda o escopo do caso; tarefa avulsa (sem caso) só é vista por quem criou ou a recebeu.
create policy tasks_select on app.tasks for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('case.read'))
         and ((case_id is not null and app.can_access_case(case_id))
              or (case_id is null and ((select app.membership_id()) in (assignee_membership_id, created_by)))));
create policy tasks_insert on app.tasks for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('task.write'))
              and (case_id is null or app.can_access_case(case_id)));
create policy tasks_update on app.tasks for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('task.write'))
         and ((case_id is not null and app.can_access_case(case_id)) or (case_id is null and ((select app.membership_id()) in (assignee_membership_id, created_by)))))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('task.write')));

-- Notificação é do destinatário. Quem cria: equipe (ex.: atribuição); ninguém lê a de outro. Criação por job: PEND-V-67.
create policy notifications_select on app.notifications for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and recipient_membership_id = (select app.membership_id()));
create policy notifications_insert on app.notifications for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff');
create policy notifications_update on app.notifications for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and recipient_membership_id = (select app.membership_id()))
  with check (tenant_id = (select app.tenant_id()) and recipient_membership_id = (select app.membership_id()));

create policy notif_prefs_select on app.notification_preferences for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and membership_id = (select app.membership_id()));
create policy notif_prefs_insert on app.notification_preferences for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and membership_id = (select app.membership_id()));
create policy notif_prefs_update on app.notification_preferences for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and membership_id = (select app.membership_id()))
  with check (tenant_id = (select app.tenant_id()) and membership_id = (select app.membership_id()));

create policy fee_agreements_select on app.fee_agreements for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.read')) and (case_id is null or app.can_access_case(case_id)));
create policy fee_agreements_insert on app.fee_agreements for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)));
create policy fee_agreements_update on app.fee_agreements for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')));
create policy receivables_select on app.receivables for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.read')) and (case_id is null or app.can_access_case(case_id)));
create policy receivables_insert on app.receivables for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)));
create policy receivables_update on app.receivables for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')));
create policy payments_select on app.payments for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.read')));
create policy payments_insert on app.payments for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')));

-- ===================== Privilégios mínimos =====================
revoke all on app.case_parties, app.tasks, app.notifications, app.notification_preferences, app.fee_agreements, app.receivables, app.payments from public;
grant select, insert, update on app.case_parties, app.tasks, app.fee_agreements, app.notification_preferences to app_backend;
grant select, insert on app.receivables, app.payments to app_backend;
grant update (status, updated_at, row_version) on app.receivables to app_backend;     -- recebível: só o ESTADO muda; valor/vencimento só por novo registro (auditável)
grant select, insert on app.notifications to app_backend;
grant update (read_at) on app.notifications to app_backend;
grant select on app.case_parties to app_worker;
-- Worker SEM privilégio em notificações: a allowlist de escrita do worker (RI-1) só admite prazo interno por decisão explícita; criar
-- notificação a partir de job é pendência (PEND-V-67) e exigiria nova entrada na allowlist aprovada pela fundadora.

-- ===================== Heartbeat de lease da fila (PEND-V-59 "fila com timeout/heartbeat") =====================
-- Handler longo estende a lease do PRÓPRIO evento enquanto roda, sem reivindicação duplicada. Confere tenant quando há contexto.
create function ops.extend_lease(p_event_id uuid, p_lease interval default '30 seconds') returns boolean
language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  if p_lease is null or p_lease < interval '100 milliseconds' or p_lease > interval '10 minutes' then
    raise exception 'p_lease fora de 100ms..10min' using errcode = '22023';
  end if;
  update ops.outbox_events set next_attempt_at = now() + p_lease
   where event_id = p_event_id and status in ('pending','failed') and attempts > 0
     and (app.tenant_id() is null or tenant_id = app.tenant_id());
  get diagnostics n = row_count;
  return n = 1;
end $$;
grant create on schema ops to ops_owner;
alter function ops.extend_lease(uuid, interval) owner to ops_owner;
revoke create on schema ops from ops_owner;
revoke execute on function ops.extend_lease(uuid, interval) from public;
grant execute on function ops.extend_lease(uuid, interval) to app_worker;
