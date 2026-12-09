-- 0008_claim_outbox_fair.sql
-- Refs: PEND-V-50, ADR-028 (justiça entre tenants), ADR-005, ARQ-JOB-*, ARQ-DLQ-002, SPK-05 cenário 4.
-- Substitui o corpo de ops.claim_outbox (MESMA assinatura, N-1 compatível; grants preservados): em vez de FIFO global, o lote é dividido em
-- cotas IGUAIS por tenant com evento elegível: cota = floor(p_batch / tenants_ativos), mínimo 1. Com 1 tenant ativo a cota é o lote inteiro (sem perda de vazão);
-- um tenant com backlog grande nunca ocupa mais que sua cota por lote, e o tenant leve entra no PRIMEIRO lote. Dentro do tenant a ordem é por seq.
-- Tenants ativos = varredura "skip scan" recursiva no índice (tenant_id, seq) parcial (0007); não depende de ler app.tenants (RLS).
-- A trava FOR UPDATE SKIP LOCKED fica DENTRO da leitura por tenant: dois workers concorrentes recebem eventos diferentes (sem disputar o mesmo conjunto).
-- Elegibilidade (pending/failed, next_attempt_at <= now(), txid < xmin) é idêntica à da 0005. Reaper/DLQ por tentativas esgotadas inalterados.
set lock_timeout = '3s';
set statement_timeout = '60s';

create or replace function ops.claim_outbox(p_batch int default 100, p_max_attempts int default 5, p_lease interval default '30 seconds')
returns setof ops.outbox_events language plpgsql security definer set search_path = ops, pg_temp as $$
begin
  with dead as (
    update ops.outbox_events set status = 'dead', last_error = coalesce(last_error, 'tentativas esgotadas sem conclusão (lease expirada)')
     where status in ('pending','failed') and attempts >= p_max_attempts and next_attempt_at <= now()
       and txid < pg_snapshot_xmin(pg_current_snapshot())
    returning event_id, tenant_id, payload, last_error)
  insert into ops.dead_letters (source, event_id, tenant_id, payload, error)
  select 'outbox', event_id, tenant_id, payload, last_error from dead;

  return query
  with recursive active(tenant_id) as (
    (select o.tenant_id from ops.outbox_events o
      where o.status in ('pending','failed') and o.next_attempt_at <= now() and o.txid < pg_snapshot_xmin(pg_current_snapshot())
      order by o.tenant_id limit 1)
    union all
    select (select o.tenant_id from ops.outbox_events o
             where o.tenant_id > a.tenant_id and o.status in ('pending','failed') and o.next_attempt_at <= now()
               and o.txid < pg_snapshot_xmin(pg_current_snapshot())
             order by o.tenant_id limit 1)
      from active a where a.tenant_id is not null),
  n as (select greatest(count(tenant_id), 1) as c from active),
  picked as (
    select x.seq from active a cross join n
      cross join lateral (
        select o.seq from ops.outbox_events o
         where o.tenant_id = a.tenant_id and o.status in ('pending','failed') and o.next_attempt_at <= now()
           and o.txid < pg_snapshot_xmin(pg_current_snapshot())
         order by o.seq limit greatest(p_batch / n.c, 1) for update of o skip locked) x
     where a.tenant_id is not null
     order by x.seq limit p_batch),
  claimed as (
    update ops.outbox_events o set attempts = o.attempts + 1, next_attempt_at = now() + p_lease
     where o.seq in (select seq from picked)
    returning o.*)
  select * from claimed order by seq;
end $$;
