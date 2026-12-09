-- 0010_audit_capture_null_argv.sql
-- Refs: RI-5, ADR-010, ARQ-CI-012, QLT-GOV-005; achado CRÍTICO da revisão adversarial das migrações 0001..0009 (PEND-V-51).
-- Defeito (0003): em gatilho SEM argumentos, TG_ARGV é NULL (não array vazio). `to_jsonb(row) - NULL` = NULL, logo before/after saíam NULL e, no UPDATE,
-- a lista de campos alterados ficava vazia e o evento era DESCARTADO. Afetava app.tenants e app.tenant_role_permissions (nenhuma coluna a redigir):
-- mudança de escritório e de PERMISSÕES não deixava rastro de UPDATE e os INSERT/DELETE ficavam sem dados. Memberships (com coluna redigida) funcionava.
-- Correção: tratar TG_ARGV nulo como lista vazia. Mesma assinatura (grants preservados). Eventos antigos com dados nulos são imutáveis (RI-5) e permanecem;
-- o que aconteceu antes desta migração em tenants/tenant_role_permissions não é reconstituível pela trilha.
set lock_timeout = '3s';
set statement_timeout = '60s';

create or replace function audit.capture() returns trigger language plpgsql as $$
declare b jsonb; a jsonb; v_changed text[]; v_tenant uuid; v_row jsonb; v_id uuid;
begin
  b := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) - coalesce(tg_argv, '{}'::text[]) end;
  a := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) - coalesce(tg_argv, '{}'::text[]) end;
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
