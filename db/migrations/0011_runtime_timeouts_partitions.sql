-- 0011_runtime_timeouts_partitions.sql
-- Refs: PEND-V-59 (a)(b), ADR-005, ADR-010, ARQ-JOB-*, RI-5; revisão adversarial das migrações 0001..0010.
-- (a) Timeouts por papel de runtime: transação ociosa de um tenant trava claim_outbox/selagem de todos (filtro txid < xmin).
--     ALTER ROLE ... SET em papel de GRUPO não é herdado por logins; por isso (1) o padrão fica nos papéis de grupo (referência/auditável),
--     (2) logins existentes membros dos grupos recebem o mesmo ajuste agora, (3) a aplicação reforça por transação (SET LOCAL em Database.inContext)
--     e o catálogo (lint) cobra o ajuste nos grupos.
-- (b) Partição mensal da trilha: ensure_partitions passa a ser executável pelo worker (definer, dono = dono da migração, argumento limitado),
--     recusa com mensagem clara se a partição DEFAULT já guarda linhas do mês (criar a partição falharia obscuramente) e devolve quantas criou.
set lock_timeout = '3s';
set statement_timeout = '60s';

alter role app_backend  set idle_in_transaction_session_timeout = '15s';
alter role app_backend  set statement_timeout = '30s';
alter role app_backend  set lock_timeout = '5s';
alter role app_worker   set idle_in_transaction_session_timeout = '30s';
alter role app_worker   set statement_timeout = '120s';
alter role app_worker   set lock_timeout = '5s';
alter role audit_sealer set idle_in_transaction_session_timeout = '30s';
alter role audit_sealer set statement_timeout = '120s';
alter role audit_sealer set lock_timeout = '5s';

do $$
declare r record;
begin
  for r in select m.rolname as login, g.rolname as grp
             from pg_auth_members am join pg_roles m on m.oid = am.member join pg_roles g on g.oid = am.roleid
            where g.rolname in ('app_backend','app_worker','audit_sealer') and m.rolcanlogin and not m.rolsuper loop
    execute format('alter role %I set idle_in_transaction_session_timeout = %L', r.login,
      case r.grp when 'app_backend' then '15s' else '30s' end);
    execute format('alter role %I set statement_timeout = %L', r.login,
      case r.grp when 'app_backend' then '30s' else '120s' end);
    execute format('alter role %I set lock_timeout = %L', r.login, '5s');
  end loop;
end $$;

-- Mudança de retorno: troca (drop + create) em vez de replace.
drop function audit.ensure_partitions(int);
create function audit.ensure_partitions(p_months_ahead int default 3) returns int
language plpgsql security definer set search_path = audit, pg_temp as $$
declare m date; part text; v_created int := 0;
begin
  if p_months_ahead is null or p_months_ahead < 0 or p_months_ahead > 12 then
    raise exception 'p_months_ahead fora de 0..12' using errcode = '22023';
  end if;
  for i in 0..p_months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := format('events_y%sm%s', to_char(m, 'YYYY'), to_char(m, 'MM'));
    if to_regclass('audit.' || part) is null then
      if exists (select 1 from audit.events_default where occurred_at >= m and occurred_at < (m + interval '1 month')) then
        raise exception 'partição DEFAULT já guarda linhas de %: reparo manual necessário (criar a partição falharia)', to_char(m, 'YYYY-MM') using errcode = '55000';
      end if;
      execute format('create table audit.%I partition of audit.events for values from (%L) to (%L)', part, m, (m + interval '1 month')::date);
      execute format('create trigger %I before truncate on audit.%I for each statement execute function audit.forbid()', part || '_no_truncate', part);
      execute format('alter table audit.%I enable always trigger %I', part, part || '_no_truncate');
      execute format('alter table audit.%I enable always trigger events_no_mutation', part);
      execute format('alter table audit.%I enable always trigger events_hash', part);
      v_created := v_created + 1;
    end if;
  end loop;
  return v_created;
end $$;
revoke execute on function audit.ensure_partitions(int) from public;
grant execute on function audit.ensure_partitions(int) to app_worker;

-- Saúde para o job/alarme: linhas na DEFAULT = partição ausente no momento do evento.
create function audit.default_partition_rows() returns bigint language sql security definer set search_path = audit, pg_temp as
$$ select count(*) from audit.events_default $$;
revoke execute on function audit.default_partition_rows() from public;
grant execute on function audit.default_partition_rows() to app_worker;
