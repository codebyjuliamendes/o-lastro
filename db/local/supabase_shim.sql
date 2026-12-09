-- SOMENTE LOCAL/CI (nunca é migração): simula o mínimo do Supabase de que o esquema depende.
-- No Supabase real, o schema auth e estes papéis já existem (VERIFICAR paridade: VER-013).
create schema if not exists auth;
create table if not exists auth.users (
  id    uuid primary key,
  email text
);
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated','service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin noinherit', r); end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit;
  end if;
end $$;
-- Logins de execução (membros dos papéis de runtime criados pela migração 0001; concedidos em db/local/logins.sql após migrar).
