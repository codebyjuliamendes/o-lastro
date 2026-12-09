-- 0023_review_fixes_phase1.sql
-- Refs: achados 1-19 do schema-reviewer independente sobre 0019-0022 (PEND-V-74), RI-1, RI-4, RI-5, RI-7, DAT-FK-001.
-- EXPANDIR/endurecer (forward-only): gatilhos, políticas, privilégios e CHECKs NOT VALID (VALIDATE em 0024). 0001-0022 intactas.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== (1)(2)(3)(16)(15) document_versions: decisão humana só por UPDATE, com carimbo único =====================
create function app.document_versions_insert_guard() returns trigger language plpgsql as $$
begin
  if new.validation_status <> 'pending' or new.validated_by is not null or new.validated_at is not null then
    raise exception 'versão nasce pendente: decisão de validação só por UPDATE humano com document.validate' using errcode = 'P0403';
  end if;
  return new;
end $$;
create trigger document_versions_insert_guard before insert on app.document_versions for each row execute function app.document_versions_insert_guard();

-- Gatilho único (substitui validated_stamp, que disparava antes e virava no-op): decisão é final (RI-5: correção = nova versão do documento).
drop trigger document_versions_validated_stamp on app.document_versions;
create or replace function app.document_versions_validation_guard() returns trigger language plpgsql as $$
begin
  if new.validation_status is distinct from old.validation_status then
    if old.validation_status in ('approved','rejected','resubmission_requested') then
      raise exception 'decisão de validação é final; envie nova versão' using errcode = 'P0403';
    end if;
    if new.validation_status in ('approved','rejected','resubmission_requested') then
      perform app.assert_human_staff();
      if not app.has_permission('document.validate') then
        raise exception 'sem permissão document.validate' using errcode = 'P0403';
      end if;
      new.validated_by := app.membership_id();
      new.validated_at := clock_timestamp();
      return new;
    end if;
  end if;
  if new.validated_by is distinct from old.validated_by or new.validated_at is distinct from old.validated_at then
    raise exception 'validated_by/validated_at só são carimbados pela decisão humana' using errcode = 'P0403';
  end if;
  return new;
end $$;
revoke update (validated_by, validated_at) on app.document_versions from app_backend;
alter table app.document_versions
  add constraint document_versions_decided_stamp_check
  check (validation_status not in ('approved','rejected','resubmission_requested') or (validated_by is not null and validated_at is not null)) not valid,
  add constraint document_versions_stamp_pair_check check ((validated_by is null) = (validated_at is null)) not valid;

-- ===================== (4)(19) cases: nada nasce já "confirmado/protocolado"; filed_on é ato humano =====================
create function app.cases_insert_guard() returns trigger language plpgsql as $$
begin
  if new.classification_confirmed_by is not null or new.classification_confirmed_at is not null
     or new.filed_marked_by is not null or new.filed_marked_at is not null or new.filed_on is not null then
    raise exception 'caso nasce sem confirmação de classificação nem protocolo (atos humanos por UPDATE com permissão)' using errcode = 'P0403';
  end if;
  return new;
end $$;
create trigger cases_insert_guard before insert on app.cases for each row execute function app.cases_insert_guard();

create or replace function app.cases_filed_guard() returns trigger language plpgsql as $$
begin
  if new.filed_marked_by is distinct from old.filed_marked_by or new.filed_marked_at is distinct from old.filed_marked_at
     or new.filed_on is distinct from old.filed_on then
    if not app.has_permission('case.mark_filed') then
      raise exception 'sem permissão case.mark_filed' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;

-- ===================== (6) piso técnico também no catálogo padrão =====================
alter table app.default_role_permissions
  add constraint default_role_permissions_human_floor_check
  check (not (permission_code in ('draft.approve','procedural_deadline.confirm','document.validate','case.classification.confirm')
              and role in ('paralegal','finance','viewer'))) not valid;

-- ===================== (8)(11)(13) financeiro =====================
alter table app.payments add constraint payments_tenant_id_receivable_uq unique (tenant_id, id, receivable_id);
alter table app.payments add constraint payments_reversal_same_receivable_fkey
  foreign key (tenant_id, reverses_payment_id, receivable_id) references app.payments (tenant_id, id, receivable_id) on delete restrict not valid;

create function app.payments_rules() returns trigger language plpgsql as $$
declare r_amount numeric(14,2); s numeric(14,2); o numeric(14,2);
begin
  select amount into r_amount from app.receivables where tenant_id = new.tenant_id and id = new.receivable_id for update;
  if r_amount is null then raise exception 'recebível inexistente ou fora do escopo' using errcode = '42501'; end if;
  if new.reverses_payment_id is not null then
    select amount into o from app.payments where tenant_id = new.tenant_id and id = new.reverses_payment_id;
    if o is null or o <= 0 or new.amount <> -o then
      raise exception 'estorno deve ter o valor oposto ao do recebimento original' using errcode = '23514';
    end if;
  end if;
  select coalesce(sum(amount), 0) + new.amount into s from app.payments where tenant_id = new.tenant_id and receivable_id = new.receivable_id;
  if s < 0 or s > r_amount then
    raise exception 'soma dos lançamentos fora de 0..valor da parcela' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_rules before insert on app.payments for each row execute function app.payments_rules();

-- Estado do recebível é DERIVADO dos lançamentos (cancelar/baixar continuam manuais).
create function app.receivables_status_guard() returns trigger language plpgsql as $$
declare s numeric(14,2); d app.receivable_status;
begin
  if new.status is distinct from old.status and new.status in ('open','partially_paid','paid','overdue') then
    select coalesce(sum(amount), 0) into s from app.payments where tenant_id = new.tenant_id and receivable_id = new.id;
    d := case when s >= new.amount then 'paid' when s > 0 then 'partially_paid' when new.due_on < current_date then 'overdue' else 'open' end;
    if new.status <> d then
      raise exception 'status do recebível é derivado dos lançamentos (esperado %)', d using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger receivables_status_guard before update on app.receivables for each row execute function app.receivables_status_guard();

drop policy payments_select on app.payments;
create policy payments_select on app.payments for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.read'))
         and exists (select 1 from app.receivables r where r.tenant_id = payments.tenant_id and r.id = payments.receivable_id));

alter table app.fee_agreements
  add constraint fee_agreements_kind_hourly_rate_check check (kind <> 'hourly' or hourly_rate is not null) not valid,
  add constraint fee_agreements_kind_contingency_pct_check check (kind <> 'contingency' or contingency_pct is not null) not valid;

-- ===================== (9) notificações =====================
drop policy notifications_insert on app.notifications;
create policy notifications_insert on app.notifications for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
              and kind <> 'procedural_deadline.due' and (case_id is null or app.can_access_case(case_id)));

-- ===================== (10) WITH CHECK dos UPDATE herda o escopo do caso =====================
drop policy case_parties_update on app.case_parties;
create policy case_parties_update on app.case_parties for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('party.write')) and app.can_access_case(case_id));
drop policy tasks_update on app.tasks;
create policy tasks_update on app.tasks for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('task.write'))
         and ((case_id is not null and app.can_access_case(case_id)) or (case_id is null and ((select app.membership_id()) in (assignee_membership_id, created_by)))))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('task.write'))
              and (case_id is null or app.can_access_case(case_id)));
drop policy fee_agreements_update on app.fee_agreements;
create policy fee_agreements_update on app.fee_agreements for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)));
drop policy receivables_update on app.receivables;
create policy receivables_update on app.receivables for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finance.write')) and (case_id is null or app.can_access_case(case_id)));

-- ===================== (12) UPDATE por coluna (sem id/tenant_id/created_*) =====================
revoke update on app.case_parties, app.tasks, app.fee_agreements, app.notification_preferences from app_backend;
grant update (role, qualification_note, removed_at, updated_at) on app.case_parties to app_backend;
grant update (title, description, kind, status, priority, assignee_membership_id, due_at, started_at, completed_at, completed_by, updated_at) on app.tasks to app_backend;
grant update (description, total_amount, hourly_rate, retainer_amount, billing_day, starts_on, ends_on, terms_document_id, status, updated_at) on app.fee_agreements to app_backend;
grant update (in_app, email, updated_at) on app.notification_preferences to app_backend;

-- ===================== (14) extend_lease não reanima lease expirada =====================
create or replace function ops.extend_lease(p_event_id uuid, p_lease interval default '30 seconds') returns boolean
language plpgsql security definer set search_path = ops, pg_temp as $$
declare n int;
begin
  if p_lease is null or p_lease < interval '100 milliseconds' or p_lease > interval '10 minutes' then
    raise exception 'p_lease fora de 100ms..10min' using errcode = '22023';
  end if;
  update ops.outbox_events set next_attempt_at = now() + p_lease
   where event_id = p_event_id and status in ('pending','failed') and attempts > 0 and next_attempt_at > now()
     and (app.tenant_id() is null or tenant_id = app.tenant_id());
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke execute on function ops.extend_lease(uuid, interval) from public;

-- ===================== (18) worker sem leitura de partes do caso (qualification_note) =====================
revoke select on app.case_parties from app_worker;
