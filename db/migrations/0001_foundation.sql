-- 0001_foundation.sql
-- Refs: ADR-003, ADR-007, ARQ-TEN-004/006, REQ-DAT-*, doc 04 §6.1 (subconjunto da Fase 0), RI-1/RI-5/RI-7.
-- Schemas, papéis de banco, enums da Fase 0, funções de contexto de requisição e gatilhos genéricos.
set lock_timeout = '3s';
set statement_timeout = '60s';

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;   -- digest() para hash de auditoria

create schema if not exists app;      -- dados de negócio (toda tabela com tenant_id, salvo allowlist global)
create schema if not exists audit;    -- trilha imutável
create schema if not exists ops;      -- outbox, idempotência, DLQ (sem acesso direto da aplicação)

-- Funções novas não ficam executáveis por PUBLIC: cada migração concede explicitamente (menor privilégio).
-- (forma global: a forma IN SCHEMA não remove o EXECUTE implícito de PUBLIC)
alter default privileges revoke execute on functions from public;

-- Papéis de runtime (sem LOGIN, sem BYPASSRLS, sem superusuário). Logins de conexão herdam destes.
-- app_backend = NestJS; app_worker = workers; audit_sealer = selagem/verificação da trilha.
do $$
declare r text;
begin
  foreach r in array array['app_backend','app_worker','audit_sealer'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin noinherit nosuperuser nobypassrls', r);
    end if;
  end loop;
end $$;

grant usage on schema extensions to app_backend, app_worker, audit_sealer;

-- ---------- Enums (conjuntos fechados que sustentam invariantes) ----------
create type app.member_role   as enum ('owner','admin','lawyer','paralegal','finance','viewer');
create type app.member_status as enum ('invited','active','suspended','removed');
create type app.actor_type    as enum ('user','client','system','ai','integration');
create type app.tenant_status as enum ('onboarding','active','suspended','canceled');

-- ---------- Contexto de requisição (ADR-003; doc 04 §7.1) ----------
-- Claims do JWT gravados pelo PostgREST/Realtime (VERIFICAR nome do GUC no projeto Supabase: OPEN-DAT-006).
create function app.jwt_claims() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

-- Só em sessão "de servidor" (login membro de app_backend/app_worker) os GUCs app.* são confiáveis.
create function app.is_server_session() returns boolean language sql stable as $$
  select pg_has_role(session_user, 'app_backend', 'member') or pg_has_role(session_user, 'app_worker', 'member')
$$;

create function app.ctx(p_key text) returns text language sql stable as $$
  select case
    when app.is_server_session() then nullif(current_setting('app.' || p_key, true), '')
    else nullif(app.jwt_claims() -> 'app_metadata' ->> p_key, '')   -- app_metadata só o servidor grava; user_metadata NUNCA é lido
  end
$$;

create function app.tenant_id()      returns uuid language sql stable as $$ select app.ctx('tenant_id')::uuid $$;
create function app.membership_id()  returns uuid language sql stable as $$ select app.ctx('membership_id')::uuid $$;
create function app.contact_id()     returns uuid language sql stable as $$ select app.ctx('contact_id')::uuid $$;
create function app.ctx_role()       returns text language sql stable as $$ select app.ctx('member_role') $$;
create function app.actor_kind()     returns text language sql stable as $$ select app.ctx('actor_kind') $$;
create function app.ctx_actor_type() returns text language sql stable as $$ select app.ctx('actor_type') $$;

-- Define o contexto da transação (escopo local: compatível com pooler em modo transação).
-- Endurecimentos além do doc 04 (RI-1, ARQ-CI-011, SEC-CI-009):
--  (a) combinações kind/type fechadas; (b) login de worker só pode declarar ator system/ai;
--  (c) o contexto só pode ser definido uma vez por transação (impede religar outro tenant/ator no meio).
create function app.begin_request(
  p_tenant uuid, p_membership uuid, p_role text, p_actor_kind text,
  p_actor_type text, p_user uuid, p_contact uuid, p_request_id uuid, p_ip inet
) returns void language plpgsql as $$
begin
  if coalesce(p_actor_kind, '') not in ('staff','client','system') then
    raise exception 'actor_kind inválido: %', coalesce(p_actor_kind, '<nulo>') using errcode = '22023';
  end if;
  if coalesce(p_actor_type, '') not in ('user','client','system','ai','integration') then
    raise exception 'actor_type inválido: %', coalesce(p_actor_type, '<nulo>') using errcode = '22023';
  end if;
  if not ((p_actor_kind = 'staff'  and p_actor_type in ('user','integration'))
       or (p_actor_kind = 'client' and p_actor_type = 'client')
       or (p_actor_kind = 'system' and p_actor_type in ('system','ai'))) then
    raise exception 'combinação actor_kind/actor_type inválida: %/%', p_actor_kind, p_actor_type using errcode = '22023';
  end if;
  if p_role is not null and p_role not in ('owner','admin','lawyer','paralegal','finance','viewer') then
    raise exception 'papel inválido: %', p_role using errcode = '22023';
  end if;
  -- Login de worker (e não de backend) nunca se declara humano nem cliente.
  if pg_has_role(session_user, 'app_worker', 'member') and not pg_has_role(session_user, 'app_backend', 'member')
     and not (p_actor_kind = 'system' and p_actor_type in ('system','ai')) then
    raise exception 'worker não pode assumir ator %/% (RI-1)', p_actor_kind, p_actor_type using errcode = 'P0403';
  end if;
  if nullif(current_setting('app.tenant_id', true), '') is not null
     or nullif(current_setting('app.actor_type', true), '') is not null then
    raise exception 'contexto de requisição já definido nesta transação' using errcode = 'P0403';
  end if;
  perform set_config('app.tenant_id',     coalesce(p_tenant::text, ''), true);
  perform set_config('app.membership_id', coalesce(p_membership::text, ''), true);
  perform set_config('app.member_role',   coalesce(p_role, ''), true);
  perform set_config('app.actor_kind',    p_actor_kind, true);
  perform set_config('app.actor_type',    p_actor_type, true);
  perform set_config('app.user_id',       coalesce(p_user::text, ''), true);
  perform set_config('app.contact_id',    coalesce(p_contact::text, ''), true);
  perform set_config('app.request_id',    coalesce(p_request_id::text, ''), true);
  perform set_config('app.client_ip',     coalesce(host(p_ip), ''), true);
end $$;

-- Trava técnica de "humano no circuito" (RI-1): falha se o ator não é pessoa autenticada da equipe.
create function app.assert_human_staff() returns void language plpgsql stable as $$
begin
  if app.ctx_actor_type() is distinct from 'user' or app.actor_kind() is distinct from 'staff'
     or app.membership_id() is null then
    raise exception 'ação reservada a usuário humano da equipe (ator=%, tipo=%)',
      coalesce(app.ctx_actor_type(), '?'), coalesce(app.actor_kind(), '?') using errcode = 'P0403';
  end if;
end $$;

-- ---------- Gatilhos genéricos ----------
create function app.touch_row() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end $$;

-- Tabela totalmente imutável (append-only).
create function app.forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'tabela %.% é imutável: % bloqueado', tg_table_schema, tg_table_name, tg_op using errcode = '55000';
end $$;

-- Colunas listadas (TG_ARGV) não mudam após a criação da linha.
create function app.forbid_column_change() returns trigger language plpgsql as $$
declare c text;
begin
  if tg_op = 'DELETE' then
    raise exception 'DELETE bloqueado em %.%', tg_table_schema, tg_table_name using errcode = '55000';
  end if;
  foreach c in array tg_argv loop
    if (to_jsonb(old) -> c) is distinct from (to_jsonb(new) -> c) then
      raise exception 'coluna %.%.% é imutável', tg_table_schema, tg_table_name, c using errcode = '55000';
    end if;
  end loop;
  return new;
end $$;

-- ---------- Privilégios (menor privilégio) ----------
revoke all on schema app, audit, ops from public;
grant usage on schema app, audit to app_backend, app_worker, audit_sealer;
grant usage on schema ops to app_backend, app_worker;

grant execute on function app.jwt_claims(), app.is_server_session(), app.ctx(text), app.tenant_id(), app.membership_id(),
  app.contact_id(), app.ctx_role(), app.actor_kind(), app.ctx_actor_type() to app_backend, app_worker, audit_sealer;
grant execute on function app.begin_request(uuid, uuid, text, text, text, uuid, uuid, uuid, inet) to app_backend, app_worker;
grant execute on function app.assert_human_staff() to app_backend;
