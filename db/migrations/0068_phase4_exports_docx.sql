-- 0068_phase4_exports_docx.sql
-- Refs: T4-011 (US-15-04; REQ-GOV-003/004), EP-APR-005/006/007, ADR-009, ADR-012, ADR-015, doc 03 §9.1 DEF-03 e §9.3; RI-1, RI-3, RI-5, RI-7.
-- Registro IMUTÁVEL de exportação: uma linha por (aprovação, formato). O banco só aceita exportar a ÚLTIMA versão aprovada
-- (app.draft_current_approved), com o hash do conteúdo IGUAL ao gravado na aprovação E ao recalculado do conteúdo selado (RI-3); ato de pessoa da
-- equipe com `export.create` (owner/lawyer), carimbado pelo próprio membro. Worker/IA: nenhum privilégio (RI-1). Auditoria por captura (RI-5).
-- "Idêntico" (PEND-B01, definição PROPOSTA a confirmar pela fundadora): artefato .docx gerado de forma determinística do snapshot selado; o SHA-256 do
-- arquivo é gravado aqui e conferido no Storage antes de cada URL de download (409 se divergir).
-- Lock: tabela nova + linhas novas em catálogo de permissões; sem reescrita. ROLLBACK (sem dado de exportação real): drop table app.exports;
--   delete from app.default_role_permissions where permission_code = 'export.create'; delete from app.permissions where code = 'export.create'.
set lock_timeout = '3s';
set statement_timeout = '60s';

insert into app.permissions (code, description, is_sensitive) values
  ('export.create', 'Exportar a última versão aprovada da minuta e emitir URL de download do artefato (RI-3)', true);
insert into app.default_role_permissions (role, permission_code) values ('owner','export.create'), ('lawyer','export.create')
on conflict do nothing;

create table app.exports (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  case_id             uuid not null,
  draft_id            uuid not null,
  draft_version_id    uuid not null,
  approval_id         uuid not null,
  format              text not null check (format in ('docx','pdf')),
  content_sha256      bytea not null check (octet_length(content_sha256) = 32),   -- hash do snapshot selado aprovado (copiado pelo gatilho)
  artifact_sha256     bytea not null check (octet_length(artifact_sha256) = 32),  -- hash do ARQUIVO gerado (conferido no download)
  size_bytes          bigint not null check (size_bytes > 0),
  storage_path        text not null,
  template_version_id uuid,                                                        -- modelo do escritório usado (null = pacote mínimo)
  renderer            text not null check (renderer ~ '^[a-z0-9-]+@[0-9]+$'),
  exported_by         uuid not null,
  exported_at         timestamptz not null default clock_timestamp(),
  request_id          uuid,
  unique (tenant_id, id),
  unique (tenant_id, approval_id, format),
  unique (tenant_id, storage_path),
  check (storage_path like tenant_id::text || '/' || case_id::text || '/exports/%'),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, approval_id) references app.approvals (tenant_id, id) on delete restrict,
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exported_by) references app.memberships (tenant_id, id) on delete restrict
);
create index exports_draft_idx on app.exports (tenant_id, draft_id, exported_at, id);
create index exports_version_idx on app.exports (tenant_id, draft_version_id, case_id);
create index exports_template_idx on app.exports (tenant_id, template_version_id) where template_version_id is not null;
create index exports_exported_by_idx on app.exports (tenant_id, exported_by);

-- RI-3 no banco (segunda barreira além da API): só a ÚLTIMA versão aprovada, aprovação vigente dela, hash conferido; ato humano com export.create.
create function app.exports_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v record;
begin
  perform app.assert_human_staff();
  if not app.has_permission('export.create') then raise exception 'sem permissão export.create' using errcode = 'P0403'; end if;
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if new.exported_by is distinct from app.membership_id() then raise exception 'exportação só pelo próprio usuário autenticado' using errcode = 'P0403'; end if;
  select c.version_id, c.approval_id, c.draft_id, c.case_id, c.content_sha256 as vhash, a.content_sha256 as ahash,
         extensions.digest(convert_to(dv.content::text, 'UTF8'), 'sha256') as rehash
    into v
    from app.draft_current_approved c
    join app.approvals a on a.tenant_id = c.tenant_id and a.id = c.approval_id
    join app.draft_versions dv on dv.tenant_id = c.tenant_id and dv.id = c.version_id
   where c.tenant_id = new.tenant_id and c.draft_id = new.draft_id;
  if not found or v.version_id is distinct from new.draft_version_id or v.approval_id is distinct from new.approval_id then
    raise exception 'exportação só da ÚLTIMA versão aprovada da minuta (RI-3)' using errcode = '55000';
  end if;
  if v.case_id is distinct from new.case_id then raise exception 'caso divergente da versão' using errcode = '23514'; end if;
  if v.vhash is distinct from v.ahash or v.rehash is distinct from v.vhash then
    raise exception 'hash do snapshot selado diverge do aprovado (RI-3)' using errcode = '23514';
  end if;
  new.content_sha256 := v.vhash;
  new.exported_at := clock_timestamp();
  return new;
end $$;
create trigger exports_guard before insert on app.exports for each row execute function app.exports_guard();
create trigger exports_human_stamp before insert on app.exports for each row execute function app.require_human_stamp('exported_by');
create trigger exports_immutable before update or delete on app.exports for each row execute function app.forbid_mutation();
create trigger exports_audit after insert or update or delete on app.exports for each row execute function audit.capture();
alter table app.exports enable always trigger exports_guard;
alter table app.exports enable always trigger exports_human_stamp;
alter table app.exports enable always trigger exports_immutable;
alter table app.exports enable always trigger exports_audit;

alter table app.exports enable row level security;
alter table app.exports force row level security;
create policy exports_select on app.exports for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy exports_insert on app.exports for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('export.create'))
              and app.can_access_case(case_id));

revoke all on app.exports from public;
grant select, insert on app.exports to app_backend;   -- sem UPDATE/DELETE; app_worker (IA) sem privilégio algum (RI-1)
