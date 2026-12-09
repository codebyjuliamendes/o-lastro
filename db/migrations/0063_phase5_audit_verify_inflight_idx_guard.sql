-- migrate:no-transaction
-- 0063_phase5_audit_verify_inflight_idx_guard.sql (PEND-V-99, achado 2): o `create unique index concurrently if not exists` da 0061 pode terminar INVALID em silêncio
-- (a 0061 é imutável). Esta migração (a) recusa com mensagem clara se houver duplicatas em voo (o índice único não conseguiria nascer), (b) descarta o índice se INVALID,
-- (c) recria CONCURRENTLY e (d) TERMINA afirmando que o índice existe, é único e VÁLIDO (senão a migração falha: nunca fica INVALID calado).
-- Janela conhecida (registro): entre a 0060 (que descarta o INVALID) e a 0061/0063 (que recria) o tenant fica SEM o unique parcial; o serviço continua exclusivo por
-- advisory lock + pré-teste (409), o índice é só backstop. Para o caso INVALID, o DROP é o simples (lock curto, lock_timeout 3s): DROP CONCURRENTLY não roda em DO.
-- A precondição "o reaper fecha as presas" NÃO é premissa: duplicatas reais exigem saneamento manual antes (a migração aborta e diz quantos tenants).
set lock_timeout = '3s';
set statement_timeout = '0';
do $$
declare v_dup integer;
begin
  select count(*) into v_dup from (select tenant_id from app.operations where type = 'audit_verify' and status in ('queued','running') group by tenant_id having count(*) > 1) d;
  if v_dup > 0 then
    raise exception 'duplicadas em voo: % tenant(s) com mais de uma verificação audit_verify queued/running; feche as excedentes (status failed) e reaplique a 0063', v_dup using errcode = '23505';
  end if;
  if exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'app' and c.relname = 'operations_audit_verify_inflight_uq' and not i.indisvalid) then
    drop index app.operations_audit_verify_inflight_uq;
  end if;
end $$;
create unique index concurrently if not exists operations_audit_verify_inflight_uq on app.operations (tenant_id) where type = 'audit_verify' and status in ('queued','running');
do $$
begin
  if not exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'app' and c.relname = 'operations_audit_verify_inflight_uq' and i.indisvalid and i.indisunique and i.indisready) then
    raise exception 'índice operations_audit_verify_inflight_uq ausente ou INVALID após a 0063 (CREATE INDEX CONCURRENTLY interrompido?): DROP INDEX e reaplique' using errcode = 'XX002';
  end if;
end $$;
