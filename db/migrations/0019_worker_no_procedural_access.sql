-- 0019_worker_no_procedural_access.sql
-- Refs: RI-1 ("ai_worker SEM acesso a prazos processuais"), RI-4 ("cron sem privilégio sobre processual"), ARQ-CI-014, MET-G-05, T1-012/T1-013.
-- Prazo INTERNO é gestão operacional e o worker pode escrevê-lo (allowlist explícita em tests/governance). Prazo PROCESSUAL é decisão humana:
-- o worker/cron não tem NENHUM privilégio sobre app.procedural_deadlines (nem SELECT; 0017 concedia SELECT "para lembrar a equipe"),
-- e a política de leitura passa a ser só da equipe humana (defesa em profundidade: mesmo um GRANT por engano não abre o dado ao ator system/ai).
-- Lembretes de prazo processual (T1-016, BLOQUEADO por PEND-B10) deverão ser calculados no backend/por função DEFINER de mínimo retorno, nunca pelo worker lendo a tabela.
set lock_timeout = '3s';
set statement_timeout = '60s';

revoke all on app.procedural_deadlines from app_worker;

drop policy proc_deadlines_select on app.procedural_deadlines;
create policy proc_deadlines_select on app.procedural_deadlines for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.ctx_actor_type()) = 'user' and app.can_access_case(case_id));
