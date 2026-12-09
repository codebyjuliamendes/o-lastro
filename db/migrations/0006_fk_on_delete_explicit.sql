-- 0006_fk_on_delete_explicit.sql
-- Refs: PEND-V-51, doc 04 §4 (convenções) e §12.4, ENV-020..026, RI-5 (auditoria/aprovação nunca somem por cascata), DAT-FK-001.
-- Declara ON DELETE EXPLÍCITO em todas as FKs que tinham o NO ACTION implícito (0002 e 0005). Decisão por FK, todas RESTRICT:
--   * exclusão é LÓGICA em todo o esquema (CLAUDE.md §7.1): DELETE físico de pai com filhos é erro de programação, não fluxo; falhar alto
--     e imediato (RESTRICT) é o comportamento desejado. NO ACTION só difere de RESTRICT por permitir adiar a checagem; não usamos FK adiável.
--   * CASCADE rejeitado em todas: apagaria filhos em silêncio (memberships/permissões do tenant, e, no futuro, trilha de auditoria e
--     aprovações, que referenciam tenant e membership). SET NULL rejeitado: tenant_id é parte da chave e NOT NULL; invited_by é histórico.
--   * outbox_events/idempotency_keys -> tenants: RESTRICT; evento pendente nunca é descartado por cascata (ARQ-JOB-001). Limpeza de
--     idempotency_keys é por expires_at (job), não por exclusão de tenant.
-- Constraint recriada com o MESMO nome: DROP + ADD NOT VALID na mesma transação (sem janela sem proteção) e VALIDATE em seguida
-- (lock SHARE UPDATE EXCLUSIVE; não bloqueia escrita). Idempotente em efeito: re-executar não é possível (migração aplicada uma vez).
set lock_timeout = '3s';
set statement_timeout = '60s';

alter table app.memberships drop constraint memberships_tenant_id_fkey;
alter table app.memberships add constraint memberships_tenant_id_fkey
  foreign key (tenant_id) references app.tenants(id) on delete restrict not valid;
alter table app.memberships validate constraint memberships_tenant_id_fkey;

alter table app.memberships drop constraint memberships_user_id_fkey;
alter table app.memberships add constraint memberships_user_id_fkey
  foreign key (user_id) references app.user_profiles(user_id) on delete restrict not valid;
alter table app.memberships validate constraint memberships_user_id_fkey;

alter table app.memberships drop constraint memberships_tenant_id_invited_by_fkey;
alter table app.memberships add constraint memberships_tenant_id_invited_by_fkey
  foreign key (tenant_id, invited_by) references app.memberships (tenant_id, id) on delete restrict not valid;
alter table app.memberships validate constraint memberships_tenant_id_invited_by_fkey;

alter table app.default_role_permissions drop constraint default_role_permissions_permission_code_fkey;
alter table app.default_role_permissions add constraint default_role_permissions_permission_code_fkey
  foreign key (permission_code) references app.permissions(code) on delete restrict not valid;
alter table app.default_role_permissions validate constraint default_role_permissions_permission_code_fkey;

alter table app.tenant_role_permissions drop constraint tenant_role_permissions_tenant_id_fkey;
alter table app.tenant_role_permissions add constraint tenant_role_permissions_tenant_id_fkey
  foreign key (tenant_id) references app.tenants(id) on delete restrict not valid;
alter table app.tenant_role_permissions validate constraint tenant_role_permissions_tenant_id_fkey;

alter table app.tenant_role_permissions drop constraint tenant_role_permissions_permission_code_fkey;
alter table app.tenant_role_permissions add constraint tenant_role_permissions_permission_code_fkey
  foreign key (permission_code) references app.permissions(code) on delete restrict not valid;
alter table app.tenant_role_permissions validate constraint tenant_role_permissions_permission_code_fkey;

alter table ops.outbox_events drop constraint outbox_events_tenant_id_fkey;
alter table ops.outbox_events add constraint outbox_events_tenant_id_fkey
  foreign key (tenant_id) references app.tenants(id) on delete restrict not valid;
alter table ops.outbox_events validate constraint outbox_events_tenant_id_fkey;

alter table ops.idempotency_keys drop constraint idempotency_keys_tenant_id_fkey;
alter table ops.idempotency_keys add constraint idempotency_keys_tenant_id_fkey
  foreign key (tenant_id) references app.tenants(id) on delete restrict not valid;
alter table ops.idempotency_keys validate constraint idempotency_keys_tenant_id_fkey;
