-- 0015_tenants_config_expand.sql
-- Refs: EP-TEN-001 (contrato Tenant), doc 04 §6.1 (app.tenants), T1-025, PEND-V-58. Fase EXPANDIR: colunas com DEFAULT (sem reescrita, N-1 compatível).
-- Política de mensageria e governança configurável; o piso técnico (RI-1/3) não é configurável por estas colunas.
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.case_visibility as enum ('team','restricted');

alter table app.tenants
  add column default_case_visibility app.case_visibility not null default 'team',
  add column msg_quiet_start time not null default '20:00',
  add column msg_quiet_end time not null default '08:00',
  add column msg_max_per_contact_day smallint not null default 3 check (msg_max_per_contact_day between 1 and 20),
  add column approval_blocks_on_critical_findings boolean not null default true,
  add column branding jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object');
