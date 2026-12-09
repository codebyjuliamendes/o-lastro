-- 0009_user_profiles_select_server_guard.sql
-- Refs: revisão adversarial das migrações 0001..0008 (PEND-V-51), RI-7, ADR-003, ARQ-TEN-002, SEC-CI-009.
-- Defeito (0002): o ramo "user_id = claim sub" da política user_profiles_select valia também em sessão de SERVIDOR. Como request.jwt.claims é um GUC
-- que qualquer sessão pode definir (set_config), um backend/worker sob contexto do tenant A que o forjasse lia o perfil (e-mail, telefone) de usuário
-- de OUTRO tenant: contornava a RLS exatamente no cenário que ela existe para conter (injeção de SQL/bug no backend).
-- Correção: o ramo por claim só vale fora de sessão de servidor (Data API/PostgREST, onde o GUC é gravado pelo gateway). Em sessão de servidor
-- só vale o ramo "compartilha tenant do contexto". Nada no backend usa o ramo por claim (identity.repository junta por membership).
set lock_timeout = '3s';
set statement_timeout = '60s';

drop policy user_profiles_select on app.user_profiles;
create policy user_profiles_select on app.user_profiles for select
  using (
    (not (select app.is_server_session()) and user_id = (select nullif(app.jwt_claims() ->> 'sub', '')::uuid))
    or ((select app.actor_kind()) in ('staff','system') and exists (
          select 1 from app.memberships m where m.user_id = user_profiles.user_id and m.tenant_id = (select app.tenant_id())))
  );
