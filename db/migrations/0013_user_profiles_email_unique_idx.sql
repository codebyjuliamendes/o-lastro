-- migrate:no-transaction
-- 0013_user_profiles_email_unique_idx.sql
-- Refs: achado 6 das revisões; doc 04 (perfil: e-mail único). Passo 1/2: índice único criado sem bloquear escrita.
-- ATENÇÃO (RI/anti-enumeração): violação 23505 na criação de perfil NÃO pode virar oráculo de existência; a aplicação responde de forma genérica.
set lock_timeout = '3s';
set statement_timeout = '0';
create unique index concurrently user_profiles_email_uq on app.user_profiles (email);
