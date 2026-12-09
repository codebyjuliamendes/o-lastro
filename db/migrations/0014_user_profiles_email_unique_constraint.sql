-- 0014_user_profiles_email_unique_constraint.sql
-- Refs: achado 6. Passo 2/2: constraint sobre o índice já válido (sem varredura). Verifica antes que o índice é válido.
set lock_timeout = '3s';
set statement_timeout = '60s';

do $$ begin
  if not exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 'user_profiles_email_uq' and i.indisvalid) then
    raise exception 'índice user_profiles_email_uq ausente ou inválido (0013)';
  end if;
end $$;
alter table app.user_profiles add constraint user_profiles_email_key unique using index user_profiles_email_uq;
