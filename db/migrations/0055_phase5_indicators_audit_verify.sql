-- 0055_phase5_indicators_audit_verify.sql
-- Refs: T5-009/010/011 (EP-IND-001..004; RI-6/RI-7), T5-026 (EP-AUD-004; RI-5). Indicadores são CONTAGENS determinísticas sob a RLS do chamador
-- (sem tabela nova, sem fórmula do Índice: PEND-B06). Operação assíncrona nova: `audit_verify` (verificação interna da cadeia do tenant).
set lock_timeout = '3s';
set statement_timeout = '60s';

insert into app.permissions (code, description, is_sensitive) values
  ('indicator.read', 'Ler indicadores administrativos e painéis (contagens do escopo do papel; sem avaliação individual)', false);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','indicator.read'), ('admin','indicator.read'), ('lawyer','indicator.read'), ('viewer','indicator.read')
on conflict do nothing;

-- Operações ganham o tipo audit_verify (constraint recriada NOT VALID; VALIDATE em 0056).
alter table app.operations drop constraint operations_type_check;
alter table app.operations add constraint operations_type_check
  check (type in ('extraction','reprocess','summary','draft_generation','review','audit_export','audit_verify')) not valid;

-- Quem tem audit.read (sem ai.run) pode abrir a operação de verificação da própria cadeia: política aditiva, restrita ao tipo, sem caso e ao próprio membro.
create policy operations_insert_audit_verify on app.operations for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('audit.read'))
              and type = 'audit_verify' and case_id is null and created_by = (select app.membership_id()));
