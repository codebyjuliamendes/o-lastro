-- 0064_phase5_review_fixes_4.sql: 4ª rodada dos revisores independentes (0060-0062, reaper, DLQ, audit-verify; PEND-V-99). Forward-only; 0001-0063 intactas.
-- VALIDATE em 0065; índice CONCURRENTLY em 0063 (arquivo próprio, sem transação).
-- A3/A4/A8: reaper GENÉRICO (todos os tipos de operação), com piso de 5 min no banco, atividade medida por updated_at (não created_at) e teto de tenants por ciclo.
-- A1: `mode` do audit_verify preservado em operations.progress (base do cooldown do full). A5: regra de CPF da evidência do DSR por sequência normalizada + dígito verificador.
-- ATENÇÃO (operação): DROP/ADD CONSTRAINT e DROP FUNCTION tomam lock curto (lock_timeout 3s); tabelas do DSR sem dados reais.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Reaper genérico =====================
-- o reaper agora enumera operações em voo de QUALQUER tipo; a atividade (updated_at, tocada a cada advance) mede o abandono
grant select (updated_at) on app.operations to operation_reaper;
drop policy operations_reaper_select on app.operations;
create policy operations_reaper_select on app.operations for select to operation_reaper using (status in ('queued','running'));

drop function app.stuck_audit_verify_tenants(interval);
drop function app.reap_stuck_audit_verify(interval);

create function app.stuck_operation_tenants(p_type text, p_max_age interval, p_limit integer default 100) returns setof uuid
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'enumeração de operações presas é do worker (ator system)' using errcode = 'P0403';
  end if;
  if p_type is null or p_type not in ('extraction','reprocess','summary','draft_generation','review','audit_export','audit_verify') then
    raise exception 'parâmetros inválidos: tipo de operação desconhecido' using errcode = '22023';
  end if;
  -- piso de 5 min: uma operação legítima (handler + lease + folga) nunca é considerada presa antes disso
  if p_max_age is null or p_max_age < interval '5 minutes' then raise exception 'parâmetros inválidos: limite mínimo de 5 minutos' using errcode = '22023'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'parâmetros inválidos: limite de tenants entre 1 e 1000' using errcode = '22023'; end if;
  return query select o.tenant_id from app.operations o
    where o.type = p_type and o.status in ('queued','running') and o.updated_at < clock_timestamp() - p_max_age
    group by o.tenant_id order by min(o.updated_at) limit p_limit;
end $$;
revoke execute on function app.stuck_operation_tenants(text, interval, integer) from public;
grant execute on function app.stuck_operation_tenants(text, interval, integer) to app_worker;
grant create on schema app to operation_reaper;
alter function app.stuck_operation_tenants(text, interval, integer) owner to operation_reaper;
revoke create on schema app from operation_reaper;

-- Fecha, no tenant do contexto, as operações do tipo queued/running sem atividade há mais que o limite (failed/timeout). Direitos do chamador (só o worker system atualiza).
create function app.reap_stuck_operations(p_type text, p_max_age interval) returns integer
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_n integer;
begin
  if app.tenant_id() is null or app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'o reaper é do worker (ator system, com tenant no contexto)' using errcode = 'P0403';
  end if;
  if p_type is null or p_type not in ('extraction','reprocess','summary','draft_generation','review','audit_export','audit_verify') then
    raise exception 'parâmetros inválidos: tipo de operação desconhecido' using errcode = '22023';
  end if;
  if p_max_age is null or p_max_age < interval '5 minutes' then raise exception 'parâmetros inválidos: limite mínimo de 5 minutos' using errcode = '22023'; end if;
  update app.operations set status = 'failed', error_code = 'timeout', finished_at = clock_timestamp()
   where tenant_id = app.tenant_id() and type = p_type and status in ('queued','running') and updated_at < clock_timestamp() - p_max_age;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function app.reap_stuck_operations(text, interval) from public;
grant execute on function app.reap_stuck_operations(text, interval) to app_worker;

-- ===================== A1: `mode` do audit_verify preservado (cooldown do full) =====================
create or replace function app.operations_audit_verify_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.type <> 'audit_verify' then return new; end if;
    if (select app.actor_kind()) is distinct from 'staff' or not app.has_permission('audit.read') then
      raise exception 'audit_verify exige audit.read' using errcode = 'P0403';
    end if;
    new.status := 'queued'; new.result := null; new.error_code := null; new.finished_at := null; new.case_id := null;
    new.resource_type := 'audit'; new.resource_id := new.tenant_id;
    new.progress := jsonb_build_object('stage', 'audit_verify', 'done', 0, 'total', 1, 'mode', case when new.progress->>'mode' = 'full' then 'full' else 'incremental' end);
    return new;
  end if;
  if old.type = 'audit_verify' or new.type = 'audit_verify' then
    if new.type is distinct from old.type or new.tenant_id is distinct from old.tenant_id or new.created_by is distinct from old.created_by then
      raise exception 'tipo/tenant/autor da operação audit_verify são imutáveis' using errcode = '55000';
    end if;
    if (select app.actor_kind()) is distinct from 'system' or (select app.ctx_actor_type()) is distinct from 'system' then
      raise exception 'só o worker (ator system) conclui a verificação da cadeia' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
-- índice do cooldown do full por tenant (janela curta; só audit_verify)
-- (sem índice novo: o filtro é por tenant+tipo e a tabela tem operations_created_by_idx/case_idx; o volume de audit_verify por tenant é minúsculo)

-- ===================== A5: evidência sem CPF por sequência normalizada + dígito verificador =====================
-- DV do CPF (11 dígitos; recusa sequência de dígitos iguais)
create function app.cpf_dv_ok(p_digits text) returns boolean
language plpgsql immutable strict parallel safe set search_path = pg_catalog, pg_temp as $$
declare v_s1 integer := 0; v_s2 integer := 0; v_i integer; v_d integer; v_dv1 integer; v_dv2 integer;
begin
  if p_digits !~ '^\d{11}$' or p_digits ~ '^(\d)\1{10}$' then return false; end if;
  for v_i in 1..9 loop
    v_d := substr(p_digits, v_i, 1)::integer;
    v_s1 := v_s1 + v_d * (11 - v_i);
    v_s2 := v_s2 + v_d * (12 - v_i);
  end loop;
  v_dv1 := ((v_s1 * 10) % 11) % 10;
  v_s2 := v_s2 + v_dv1 * 2;
  v_dv2 := ((v_s2 * 10) % 11) % 10;
  return v_dv1 = substr(p_digits, 10, 1)::integer and v_dv2 = substr(p_digits, 11, 1)::integer;
end $$;
-- Une dígitos separados por 1 a 3 separadores comuns (espaço, NBSP, ponto, vírgula, barra, sublinhado, hífen) e examina cada sequência de 11+ dígitos:
--   11 dígitos = recusa (CPF só em dígitos, com ou sem formatação); 12 a 14 dígitos = recusa se QUALQUER janela de 11 tiver DV de CPF válido (CPF colado a dígitos);
--   20 dígitos (nº CNJ, formatado ou não) e demais sequências longas (protocolos) são ACEITAS. RISCO RESIDUAL: CPF colado em sequência com 15+ dígitos (exceto 20) não é detectado.
create function app.dsr_evidence_has_cpf(p_text text) returns boolean
language plpgsql immutable strict parallel safe set search_path = pg_catalog, pg_temp as $$
declare v_norm text; v_run text; v_n integer; v_i integer;
begin
  v_norm := regexp_replace(p_text, '(\d)[[:space:].,/_' || chr(160) || '-]{1,3}(?=\d)', '\1', 'g');
  for v_run in select m[1] from regexp_matches(v_norm, '(\d{11,})', 'g') as m loop
    v_n := length(v_run);
    if v_n = 11 then return true; end if;
    if v_n between 12 and 14 then
      for v_i in 1..(v_n - 10) loop
        if app.cpf_dv_ok(substr(v_run, v_i, 11)) then return true; end if;
      end loop;
    end if;
  end loop;
  return false;
end $$;
revoke execute on function app.cpf_dv_ok(text) from public;
revoke execute on function app.dsr_evidence_has_cpf(text) from public;
grant execute on function app.cpf_dv_ok(text), app.dsr_evidence_has_cpf(text) to app_backend, app_worker;

alter table app.data_subject_requests drop constraint dsr_evidence_no_cpf;
alter table app.data_subject_requests add constraint dsr_evidence_no_cpf
  check (identity_evidence_ref is null or (length(btrim(identity_evidence_ref)) between 3 and 200 and not app.dsr_evidence_has_cpf(identity_evidence_ref))) not valid;
