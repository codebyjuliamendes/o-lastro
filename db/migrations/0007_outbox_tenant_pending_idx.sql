-- migrate:no-transaction
-- 0007_outbox_tenant_pending_idx.sql
-- Refs: PEND-V-50, ADR-028, ARQ-JOB-*, doc 04 §12 (índice em arquivo separado, CONCURRENTLY).
-- Suporta a reivindicação justa por tenant (0008): varredura por tenant ativo e leitura das N mais antigas de cada um pela ordem de seq.
set lock_timeout = '3s';
set statement_timeout = '60s';

create index concurrently if not exists outbox_tenant_pending_idx on ops.outbox_events (tenant_id, seq) where status in ('pending','failed');
