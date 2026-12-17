-- 0066_pend_f_13_valid_from_sem_default.sql: remove o default `current_date` de app.plan_entitlements.valid_from (PEND-F-13).
-- Motivo: current_date usa o fuso da SESSÃO/servidor; consume_usage lê a vigência no fuso do tenant (America/Sao_Paulo). Entre 21h e 24h BRT (UTC já no dia
-- seguinte) a franquia nova ficaria "no futuro" e o limite não seria aplicado. Escolha: EXIGIR valor explícito (a coluna segue NOT NULL), em vez de trigger que
-- consulta app.tenants: mais simples, sem função nova, sem privilégio extra; o único escritor (app.assign_plan_entitlement) já passa p_from.
-- Lock: ALTER ... DROP DEFAULT é só catálogo (ACCESS EXCLUSIVE instantâneo; lock_timeout protege). Idempotente: DROP DEFAULT repetido é no-op. Linhas existentes intactas.
-- ROLLBACK documentado (não destrutivo): alter table app.plan_entitlements alter column valid_from set default current_date;
--   (reintroduz o risco de fuso; só para reverter um deploy ruim).
-- Compatibilidade: INSERT que omitir valid_from passa a falhar com 23502; auditado: pg.ts, 0045 e testes passam valid_from explícito.
set lock_timeout = '3s';
set statement_timeout = '30s';
alter table app.plan_entitlements alter column valid_from drop default;
