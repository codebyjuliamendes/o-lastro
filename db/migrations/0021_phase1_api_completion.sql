-- 0021_phase1_api_completion.sql
-- Refs: EP-CAS-007 (confirmação humana da classificação), EP-DOC-012/013 (validação humana de documento), RI-1, RI-5, T1-003/T1-018..022, PEND-V-67.
-- Fase 1 / EXPANDIR (forward-only): permissão nova, colunas NULLABLE em app.document_versions, gatilhos de guarda. Nada é removido ou reescrito.
-- Autoria única; 0001-0020 permanecem imutáveis. Piso técnico: confirmar classificação é ato de habilitação profissional (como document.validate).
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== (1) Permissão case.classification.confirm (RI-1: IA nunca confirma) =====================
insert into app.permissions (code, description, is_sensitive) values
  ('case.classification.confirm', 'Confirmar a classificação do caso (ato humano de advogado)', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner', 'case.classification.confirm'), ('lawyer', 'case.classification.confirm');

-- Piso técnico por papel (0002): a nova permissão também nunca vai a paralegal/finance/viewer, nem por matriz do tenant.
alter table app.tenant_role_permissions drop constraint tenant_role_permissions_check;
alter table app.tenant_role_permissions add constraint tenant_role_permissions_human_floor_check
  check (not (granted and permission_code in ('draft.approve','procedural_deadline.confirm','document.validate','case.classification.confirm')
              and role in ('paralegal','finance','viewer'))) not valid;
alter table app.tenant_role_permissions validate constraint tenant_role_permissions_human_floor_check;

-- Guarda no banco: carimbar a confirmação exige a permissão (o carimbo humano do próprio usuário já é imposto por cases_filed_stamp, 0017).
create function app.cases_classification_guard() returns trigger language plpgsql as $$
begin
  if (new.classification_confirmed_by is distinct from old.classification_confirmed_by
      or new.classification_confirmed_at is distinct from old.classification_confirmed_at)
     and (new.classification_confirmed_by is not null or new.classification_confirmed_at is not null) then
    if not app.has_permission('case.classification.confirm') then
      raise exception 'sem permissão case.classification.confirm' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger cases_classification_guard before update on app.cases for each row execute function app.cases_classification_guard();

-- ===================== (2) Validação humana de documento (RI-1) =====================
alter table app.document_versions
  add column validated_by uuid,
  add column validated_at timestamptz;
alter table app.document_versions add constraint document_versions_validated_by_fkey
  foreign key (tenant_id, validated_by) references app.memberships (tenant_id, id) on delete restrict not valid;
alter table app.document_versions validate constraint document_versions_validated_by_fkey;

-- approved/rejected/resubmission_requested só por pessoa da equipe com document.validate; o carimbo é sempre do próprio usuário.
create function app.document_versions_validation_guard() returns trigger language plpgsql as $$
begin
  if new.validation_status is distinct from old.validation_status
     and new.validation_status in ('approved','rejected','resubmission_requested') then
    perform app.assert_human_staff();
    if not app.has_permission('document.validate') then
      raise exception 'sem permissão document.validate' using errcode = 'P0403';
    end if;
    new.validated_by := app.membership_id();
    new.validated_at := now();
  end if;
  return new;
end $$;
create trigger document_versions_validation_guard before update on app.document_versions for each row execute function app.document_versions_validation_guard();
create trigger document_versions_validated_stamp before update on app.document_versions for each row execute function app.require_human_stamp('validated_by');

-- Só o backend decide validação; o worker segue limitado a scan/páginas (allowlist RI-1 inalterada).
grant update (validation_status, rejection_reason, validated_by, validated_at) on app.document_versions to app_backend;
