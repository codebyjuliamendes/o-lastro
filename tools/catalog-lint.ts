// Lint de catálogo do banco migrado (SEC-CI-001/002/005/008/009, ARQ-CI-001/003/008/009, QLT-ISO-001, ENV-020, TST-DAT-001/007).
// Gera as verificações a partir do catálogo: tabela nova entra sozinha. Devolve lista de violações (vazia = verde).
import { Client } from 'pg';

/** Schemas de negócio sob a regra de isolamento. */
export const BUSINESS_SCHEMAS = ['app', 'audit', 'ops'];
/** Papéis de runtime: nenhum pode ter BYPASSRLS/superusuário (ARQ-TEN-006). */
export const RUNTIME_ROLES = ['app_backend', 'app_worker', 'audit_sealer'];
/** Papéis do Supabase/Data API: nenhum privilégio nos schemas de negócio (ADR-007, ARQ-TEN-008). */
export const PUBLIC_API_ROLES = ['anon', 'authenticated', 'service_role', 'authenticator'];

/** Tabelas globais (sem tenant_id) - lista fechada e revisada (doc 04 §11.2 TST-DAT-001b). */
export const GLOBAL_TABLES = ['app.user_profiles', 'app.permissions', 'app.default_role_permissions', 'app.tenants'];
/** Tabelas globais sem RLS (catálogo somente leitura, só SELECT concedido). */
export const GLOBAL_NO_RLS = ['app.permissions', 'app.default_role_permissions'];
/** Exceções justificadas à regra tenant_id+RLS (infra sem acesso direto: só funções SECURITY DEFINER de escopo fixo). */
export const RLS_EXCEPTIONS: Record<string, string> = {
  'ops.outbox_events': 'infra: sem GRANT a papéis de runtime; acesso só por ops.emit_event/claim_outbox (definer, tenant do contexto)',
  'ops.processed_events': 'infra: sem tenant_id; chave (consumer,event_id uuid); acesso só por ops.mark_processed',
  'ops.dead_letters': 'infra: sem GRANT a papéis de runtime; escrita só por funções definer; leitura por runbook de plataforma',
  'ops.schema_migrations': 'infra: controle de migração, sem GRANT a papéis de runtime',
};
/** Lista fechada de funções SECURITY DEFINER (ARQ-TEN-007, ARQ-CI-008). */
export const DEFINER_ALLOWLIST = [
  'audit.seal_tenant',
  'audit.verify_tenant',
  'audit.verify_current_tenant',
  'audit.verify_chain_current',
  'audit.ensure_partitions',
  'audit.default_partition_rows',
  'ops.emit_event',
  'ops.claim_outbox',
  'ops.complete_event',
  'ops.fail_event',
  'ops.mark_processed',
  'ops.extend_lease',
  // Portal MOD-20 (PEND-V-77): resgate de código de uso único e sessão opaca. Dono = portal_owner (nosuperuser, nobypassrls),
  // com políticas próprias SÓ em portal_links/portal_sessions (não lê client_contacts); EXECUTE só app_backend.
  // RI-6 (0067): recálculo do Índice de Preparação. Dono = readiness_writer (nologin, nobypassrls), políticas próprias só de leitura dos insumos
  // e de escrita em case_readiness*; EXECUTE revogado de PUBLIC (só o gatilho chama). Ver PEND-V-101.
  'app.refresh_case_readiness',
  'app.case_readiness_on_input',
  'app.portal_redeem',
  'app.portal_session_resolve',
  'app.portal_session_revoke',
  // Achados 12/13 (PEND-V-88): consumo de franquia (dono usage_writer) e atribuição de plano (dono platform_operator); ambos nosuperuser/nobypassrls, search_path fixo.
  'app.consume_usage',
  'app.assign_plan_entitlement',
  // schema-reviewer #1 (0049): veredito do verificador de citação, só com ator system; dono citation_recorder (nosuperuser, nobypassrls), search_path fixo.
  'app.record_citation_verdict',
  // 0052 (A1): impedimentos de retenção de titular sem a RLS do ator; dono dsr_checker (nosuperuser, nobypassrls), políticas por tenant, devolve só códigos.
  'app.dsr_impediments',
  // 0060/0064 (A1): enumeração de tenants com operação presa (qualquer tipo), só ator system; dono operation_reaper (nosuperuser, nobypassrls), política própria só de SELECT em operations, devolve só tenant_id.
  'app.stuck_operation_tenants',
];
/** Tabelas em que o papel portal_owner (dono dos DEFINER do portal) pode ter política `true` (justificado acima). */
export const PORTAL_OWNER_TRUE_TABLES = ['app.portal_links', 'app.portal_sessions'];
/** platform_operator (dono da função de atribuição de plano; NOLOGIN, sem EXECUTE para runtime): política `true` só nestas tabelas. */
export const OPERATOR_TRUE_TABLES = ['app.plan_entitlements', 'app.tenants'];
/** operation_reaper (dono de app.stuck_operation_tenants; NOLOGIN, EXECUTE só do worker): política de SELECT sem tenant_id (enumeração cross-tenant), restrita a operações em voo. */
export const REAPER_SELECT_TABLES = ['app.operations'];
/** DEFINER que precisa de DDL em partições (donas = dono da migração): exceção revisada; argumento limitado e sem dado de tenant. */
export const DEFINER_SUPERUSER_OWNED = ['audit.ensure_partitions', 'audit.default_partition_rows'];
/** Papéis com superusuário/BYPASSRLS permitidos (donos de migração; nunca de runtime). Ajustável por ambiente. */
export const DEFAULT_PRIVILEGED_ALLOWLIST = ['postgres'];

export interface Violation {
  rule: string;
  object: string;
  detail: string;
}

type Q = <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

export async function catalogViolations(client: Client, opts: { privilegedAllowlist?: string[] } = {}): Promise<Violation[]> {
  const q: Q = async (sql, params) => (await client.query(sql, params)).rows as never;
  const out: Violation[] = [];
  const v = (rule: string, object: string, detail: string) => out.push({ rule, object, detail });
  const priv = opts.privilegedAllowlist ?? DEFAULT_PRIVILEGED_ALLOWLIST;

  // ---- Tabelas (partições folha excluídas: acesso só pelo pai) ----
  const tables = await q<{ fq: string; schema: string; rls: boolean; force: boolean; has_tenant: boolean; tenant_notnull: boolean }>(
    `
    select n.nspname||'.'||c.relname as fq, n.nspname as schema, c.relrowsecurity as rls, c.relforcerowsecurity as force,
           exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='tenant_id' and not a.attisdropped) as has_tenant,
           coalesce((select a.attnotnull from pg_attribute a where a.attrelid=c.oid and a.attname='tenant_id' and not a.attisdropped), false) as tenant_notnull
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where c.relkind in ('r','p') and not c.relispartition and n.nspname = any($1)
     order by 1`,
    [BUSINESS_SCHEMAS],
  );

  for (const t of tables) {
    if (t.fq in RLS_EXCEPTIONS) continue;
    const isGlobal = GLOBAL_TABLES.includes(t.fq);
    if (!isGlobal && !t.has_tenant) v('SEC-CI-001', t.fq, 'tabela de negócio sem coluna tenant_id (e fora da allowlist global)');
    if (t.has_tenant && !t.tenant_notnull) v('SEC-CI-001', t.fq, 'tenant_id não é NOT NULL');
    if (GLOBAL_NO_RLS.includes(t.fq)) continue;
    if (!t.rls) v('SEC-CI-001', t.fq, 'RLS não habilitada');
    if (!t.force) v('SEC-CI-001', t.fq, 'RLS não FORÇADA (FORCE ROW LEVEL SECURITY)');
  }

  // ---- Políticas: cobertura por operação, WITH CHECK em UPDATE, nenhuma permissiva/sem tenant ----
  const rlsTables = tables.filter((t) => !(t.fq in RLS_EXCEPTIONS) && !GLOBAL_NO_RLS.includes(t.fq));
  const policies = await q<{ fq: string; polname: string; cmd: string; qual: string | null; chk: string | null; roles: string[] }>(
    `
    select n.nspname||'.'||c.relname as fq, p.polname, p.polcmd as cmd,
           pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk,
           array(select rolname::text from pg_roles r where r.oid = any(p.polroles)) as roles
      from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
     where n.nspname = any($1)`,
    [BUSINESS_SCHEMAS],
  );
  const grants = await q<{ fq: string; grantee: string; priv: string }>(
    `
    select n.nspname||'.'||c.relname as fq, r.rolname as grantee, a.privilege_type as priv
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      join pg_roles r on r.oid = a.grantee
     where c.relkind in ('r','p') and n.nspname = any($1)`,
    [BUSINESS_SCHEMAS],
  );
  const cmdOf: Record<string, string> = { SELECT: 'r', INSERT: 'a', UPDATE: 'w', DELETE: 'd' };
  for (const t of rlsTables) {
    const mine = policies.filter((p) => p.fq === t.fq);
    if (mine.length === 0) v('SEC-CI-001', t.fq, 'nenhuma política RLS');
    for (const [op, code] of Object.entries(cmdOf)) {
      const granted = grants.some((g) => g.fq === t.fq && RUNTIME_ROLES.includes(g.grantee) && g.priv === op);
      const covered = mine.some((p) => p.cmd === code || p.cmd === '*');
      if (granted && !covered) v('SEC-CI-001', t.fq, `privilégio ${op} concedido a papel de runtime sem política para a operação`);
    }
    for (const p of mine) {
      const sealerOnly =
        p.roles.length > 0 &&
        p.roles.every(
          (r) =>
            r === 'audit_sealer' ||
            r === 'ops_owner' ||
            (r === 'portal_owner' && PORTAL_OWNER_TRUE_TABLES.includes(t.fq)) ||
            (r === 'platform_operator' && OPERATOR_TRUE_TABLES.includes(t.fq)) ||
            (r === 'operation_reaper' && REAPER_SELECT_TABLES.includes(t.fq)),
        );
      const exprs = [p.qual, p.chk].filter((x): x is string => !!x);
      if (p.roles.includes('operation_reaper')) {
        // o papel do reaper só pode ter UMA forma de política: SELECT (cmd 'r'), qual = status em (queued, running), sem WITH CHECK (A6)
        const okQual = /^\(status = ANY \(ARRAY\['queued'::text, 'running'::text\]\)\)$/.test((p.qual ?? '').trim());
        if (p.roles.length !== 1 || p.cmd !== 'r' || !okQual || p.chk)
          v(
            'SEC-CI-001',
            t.fq,
            `política ${p.polname} do operation_reaper fora do formato esperado (só SELECT, qual status in (queued,running), sem CHECK, só esse papel)`,
          );
      }
      if (!sealerOnly) {
        if (exprs.some((e) => /^\(?true\)?$/i.test(e.trim()))) v('SEC-CI-001', t.fq, `política ${p.polname} usa true`);
        if (exprs.length > 0 && !exprs.some((e) => /tenant_id/.test(e))) v('SEC-CI-001', t.fq, `política ${p.polname} não referencia tenant_id`);
      }
      if ((p.cmd === 'w' || p.cmd === '*') && !p.chk) v('SEC-THR-021', t.fq, `política de UPDATE ${p.polname} sem WITH CHECK`);
    }
  }

  // ---- FKs: compostas com tenant_id quando o pai é tenant-scoped; índice de abertura (TST-DAT-007) ----
  const fks = await q<{
    child: string;
    con: string;
    parent: string;
    child_cols: string[];
    parent_has_tenant: boolean;
    parent_is_root: boolean;
    del: string;
  }>(
    `
    select cn.nspname||'.'||cc.relname as child, c.conname as con, pn.nspname||'.'||pc.relname as parent,
           array(select a.attname::text from pg_attribute a where a.attrelid=c.conrelid and a.attnum = any(c.conkey)) as child_cols,
           exists (select 1 from pg_attribute a where a.attrelid=pc.oid and a.attname='tenant_id' and not a.attisdropped) as parent_has_tenant,
           (pn.nspname||'.'||pc.relname) = 'app.tenants' as parent_is_root, c.confdeltype::text as del
      from pg_constraint c join pg_class cc on cc.oid=c.conrelid join pg_namespace cn on cn.oid=cc.relnamespace
      join pg_class pc on pc.oid=c.confrelid join pg_namespace pn on pn.oid=pc.relnamespace
     where c.contype='f' and cn.nspname = any($1)`,
    [BUSINESS_SCHEMAS],
  );
  for (const f of fks) {
    if (f.parent_has_tenant && !f.parent_is_root && !f.child_cols.includes('tenant_id')) {
      v('ARQ-CI-001', `${f.child}.${f.con}`, `FK para ${f.parent} sem tenant_id (deve ser composta)`);
    }
  }
  // PEND-V-51: ON DELETE explícito. NO ACTION ('a') é o implícito do Postgres: proibido (declarar RESTRICT). CASCADE ('c') nunca em
  // trilha de auditoria/aprovação/assinatura/exportação (RI-1/3/5) nem sobre app.tenants (exclusão é lógica).
  for (const f of fks) {
    if (f.del === 'a') v('DAT-FK-001', `${f.child}.${f.con}`, 'FK com ON DELETE implícito (NO ACTION): declarar RESTRICT (ou justificar outra ação)');
    if (
      f.del === 'c' &&
      (f.parent_is_root || /(^|\.)(audit|approval|signature|export)/.test(f.child) || /(^|\.)(audit|approval|signature|export)/.test(f.parent))
    )
      v('DAT-FK-001', `${f.child}.${f.con}`, 'ON DELETE CASCADE proibido em auditoria/aprovação/assinatura/exportação e sobre app.tenants');
  }
  const noIdx = await q<{ tbl: string; conname: string }>(
    `
    with fk as (select c.conrelid, c.conname, c.conkey from pg_constraint c join pg_namespace n on n.oid=c.connamespace
                 where c.contype='f' and n.nspname = any($1))
    select conrelid::regclass::text as tbl, conname from fk
     where not exists (
       select 1 from pg_index i where i.indrelid=fk.conrelid and i.indisvalid
         and (string_to_array(i.indkey::text,' ')::int2[])[1:least(2,array_length(fk.conkey,1))] <@ fk.conkey
         and cardinality((string_to_array(i.indkey::text,' ')::int2[])[1:least(2,array_length(fk.conkey,1))]) = least(2,array_length(fk.conkey,1)))
     order by 1,2`,
    [BUSINESS_SCHEMAS],
  );
  for (const r of noIdx) v('TST-DAT-007', `${r.tbl}.${r.conname}`, 'FK sem índice de abertura');

  // ---- Papéis (ARQ-CI-003) ----
  const roles = await q<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
    `select rolname, rolsuper, rolbypassrls from pg_roles where (rolsuper or rolbypassrls) and rolname !~ '^pg_'`,
  );
  for (const r of roles) if (!priv.includes(r.rolname)) v('ARQ-CI-003', r.rolname, 'papel com superusuário/BYPASSRLS fora da lista fechada');
  const rt = await q<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }>(
    `select rolname, rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = any($1)`,
    [RUNTIME_ROLES],
  );
  for (const r of rt) {
    if (r.rolsuper || r.rolbypassrls) v('ARQ-CI-003', r.rolname, 'papel de runtime com superusuário/BYPASSRLS');
    if (r.rolcanlogin) v('ARQ-CI-003', r.rolname, 'papel de grupo de runtime com LOGIN (use logins que herdam)');
  }
  const members = await q<{ member: string; grp: string }>(
    `select m.rolname as member, g.rolname as grp from pg_auth_members am join pg_roles m on m.oid=am.member join pg_roles g on g.oid=am.roleid
      where g.rolname = any($1) and (m.rolsuper or m.rolbypassrls)`,
    [RUNTIME_ROLES],
  );
  for (const r of members) if (!priv.includes(r.member)) v('ARQ-CI-003', r.member, `login privilegiado é membro de ${r.grp}`);

  // ---- Tabelas de fila (exceções à regra tenant_id): RLS ENABLE+FORCE, nenhuma política/privilégio para runtime (RI-7; achado 4) ----
  for (const fq of ['ops.outbox_events', 'ops.processed_events', 'ops.dead_letters']) {
    const t = tables.find((x) => x.fq === fq);
    if (!t) continue;
    if (!t.rls || !t.force) v('SEC-CI-001', fq, 'tabela de fila sem RLS ENABLE+FORCE');
    if (policies.some((p) => p.fq === fq && !p.roles.every((r) => r === 'ops_owner'))) v('SEC-CI-001', fq, 'política para papel diferente de ops_owner');
    if (grants.some((g) => g.fq === fq && RUNTIME_ROLES.includes(g.grantee))) v('SEC-CI-001', fq, 'privilégio direto a papel de runtime');
  }
  // ---- Dono das funções SECURITY DEFINER: nunca superusuário/BYPASSRLS, salvo exceção revisada (achado 13) ----
  const owners = await q<{ fq: string; owner: string; sup: boolean }>(
    `select n.nspname||'.'||p.proname as fq, r.rolname as owner, (r.rolsuper or r.rolbypassrls) as sup
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner
      where p.prosecdef and n.nspname = any($1)`,
    [BUSINESS_SCHEMAS],
  );
  for (const o of owners)
    if (o.sup && !DEFINER_SUPERUSER_OWNED.includes(o.fq)) v('ARQ-CI-008', o.fq, `SECURITY DEFINER pertence a papel privilegiado (${o.owner})`);
  // ai_worker (quando existir) nunca herda papel de runtime nem de aprovação (RI-1; achado 13)
  const aiInherit = await q<{ grp: string }>(
    `select g.rolname as grp from pg_auth_members am join pg_roles m on m.oid=am.member join pg_roles g on g.oid=am.roleid where m.rolname = 'ai_worker'`,
  );
  for (const g of aiInherit) v('RI-1', 'ai_worker', `ai_worker é membro de ${g.grp}`);

  // ---- Timeouts por papel de runtime (PEND-V-59a): transação ociosa não pode travar a fila/selagem de todos os tenants ----
  const cfg = await q<{ rolname: string; cfg: string[] | null }>(
    `select r.rolname, (select s.setconfig from pg_db_role_setting s where s.setrole = r.oid and s.setdatabase = 0) as cfg from pg_roles r where r.rolname = any($1)`,
    [RUNTIME_ROLES],
  );
  for (const r of cfg)
    for (const k of ['idle_in_transaction_session_timeout', 'statement_timeout', 'lock_timeout'])
      if (!(r.cfg ?? []).some((c) => c.startsWith(`${k}=`))) v('ENV-TMO-001', r.rolname, `papel de runtime sem ${k}`);

  // ---- Funções: SECURITY DEFINER em lista fechada com search_path; sem EXECUTE para PUBLIC (ARQ-CI-008) ----
  const fns = await q<{ fq: string; definer: boolean; cfg: string[] | null; public_exec: boolean; args: string }>(
    `
    select n.nspname||'.'||p.proname as fq, p.prosecdef as definer, p.proconfig as cfg,
           has_function_privilege('public', p.oid, 'execute') as public_exec, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname = any($1) and p.prokind in ('f','p')`,
    [BUSINESS_SCHEMAS],
  );
  for (const f of fns) {
    if (f.public_exec) v('SEC-CI-005', `${f.fq}(${f.args})`, 'EXECUTE concedido a PUBLIC');
    if (f.definer) {
      if (!DEFINER_ALLOWLIST.includes(f.fq)) v('ARQ-CI-008', `${f.fq}(${f.args})`, 'SECURITY DEFINER fora da lista fechada');
      if (!(f.cfg ?? []).some((c) => c.startsWith('search_path='))) v('ARQ-CI-008', `${f.fq}(${f.args})`, 'SECURITY DEFINER sem search_path fixo');
    }
  }
  // ---- Funções do operation_reaper: EXECUTE só do app_worker (nem app_backend nem outro papel de runtime) ----
  const reaperFns = await q<{ fq: string; args: string; grantee: string }>(
    `select n.nspname||'.'||p.proname as fq, pg_get_function_identity_arguments(p.oid) as args, r.rolname as grantee
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles o on o.oid = p.proowner
       cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a join pg_roles r on r.oid = a.grantee
      where n.nspname = any($1) and o.rolname = 'operation_reaper' and a.privilege_type = 'EXECUTE'`,
    [BUSINESS_SCHEMAS],
  );
  for (const f of reaperFns)
    if (f.grantee !== 'app_worker' && f.grantee !== 'operation_reaper')
      v('SEC-CI-005', `${f.fq}(${f.args})`, `EXECUTE de função do operation_reaper concedido a ${f.grantee} (só app_worker)`);
  // ---- Índice INVALID (CREATE INDEX CONCURRENTLY interrompido) e dono de DEFINER sem superusuário/BYPASSRLS (achados 26/12) ----
  const bad = await q<{ fq: string }>(
    `select n.nspname||'.'||c.relname as fq from pg_index i join pg_class c on c.oid=i.indexrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname = any($1) and not i.indisvalid`,
    [BUSINESS_SCHEMAS],
  );
  for (const b of bad) v('ENV-IDX-001', b.fq, 'índice INVALID (recriar: DROP INDEX CONCURRENTLY + CREATE INDEX CONCURRENTLY)');
  // ---- Gatilhos de usuário em app/audit/ops: ENABLE ALWAYS (session_replication_role = replica não os desliga; M2 do V-92) ----
  const trg = await q<{ fq: string; name: string; e: string }>(
    `select n.nspname||'.'||c.relname as fq, t.tgname as name, t.tgenabled::text as e from pg_trigger t join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and not t.tgisinternal and t.tgenabled <> 'A' and c.relkind in ('r','p') and not c.relispartition`,
    [BUSINESS_SCHEMAS],
  );
  for (const t of trg) v('ENV-TRG-001', t.fq, `gatilho ${t.name} fora de ENABLE ALWAYS (alter table ... enable always trigger ${t.name})`);
  const definerOwners = await q<{ fq: string; owner: string }>(
    `select n.nspname||'.'||p.proname as fq, r.rolname as owner from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner
      where n.nspname = any($1) and p.prosecdef and (r.rolsuper or r.rolbypassrls)`,
    [BUSINESS_SCHEMAS],
  );
  for (const o of definerOwners)
    if (!DEFINER_SUPERUSER_OWNED.includes(o.fq))
      v('ARQ-CI-008', o.fq, `SECURITY DEFINER com dono ${o.owner} (superusuário/BYPASSRLS fora da exceção revisada)`);
  // ---- Views: security_invoker (ARQ-CI-009) ----
  const views = await q<{ fq: string; opts: string[] | null }>(
    `
    select n.nspname||'.'||c.relname as fq, c.reloptions as opts from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where c.relkind in ('v','m') and n.nspname = any($1)`,
    [BUSINESS_SCHEMAS],
  );
  for (const w of views) if (!(w.opts ?? []).includes('security_invoker=true')) v('ARQ-CI-009', w.fq, 'view sem security_invoker');

  // ---- Papéis da Data API sem privilégio nos schemas de negócio (SEC-CI-002) ----
  const apiPrivs = await q<{ role: string; obj: string }>(
    `
    select r as role, n.nspname||'.'||c.relname as obj from pg_class c join pg_namespace n on n.oid=c.relnamespace,
           unnest($2::text[]) r
     where n.nspname = any($1) and c.relkind in ('r','p','v','m','S')
       and exists (select 1 from pg_roles x where x.rolname = r)
       and (has_table_privilege(r, c.oid, 'select') or has_table_privilege(r, c.oid, 'insert') or has_table_privilege(r, c.oid, 'update') or has_table_privilege(r, c.oid, 'delete'))`,
    [BUSINESS_SCHEMAS, PUBLIC_API_ROLES],
  );
  for (const r of apiPrivs) v('SEC-CI-002', r.obj, `papel ${r.role} da Data API tem privilégio`);
  const schemaPrivs = await q<{ role: string; sch: string }>(
    `
    select r as role, s as sch from unnest($1::text[]) s, unnest($2::text[]) r
     where exists (select 1 from pg_roles x where x.rolname = r) and has_schema_privilege(r, s, 'usage')`,
    [BUSINESS_SCHEMAS, PUBLIC_API_ROLES],
  );
  for (const r of schemaPrivs) v('SEC-CI-002', r.sch, `papel ${r.role} da Data API tem USAGE no schema`);

  // ---- Partições folha: sem privilégio direto a papéis de runtime (RLS vale no pai) ----
  const leaf = await q<{ fq: string; role: string }>(
    `
    select n.nspname||'.'||c.relname as fq, r as role from pg_class c join pg_namespace n on n.oid=c.relnamespace, unnest($2::text[]) r
     where c.relispartition and n.nspname = any($1) and c.relkind = 'r'
       and (has_table_privilege(r, c.oid, 'select') or has_table_privilege(r, c.oid, 'insert') or has_table_privilege(r, c.oid, 'update') or has_table_privilege(r, c.oid, 'delete'))`,
    [BUSINESS_SCHEMAS, RUNTIME_ROLES],
  );
  for (const r of leaf) v('SEC-CI-001', r.fq, `partição acessível diretamente por ${r.role} (contorna política do pai)`);

  return out;
}

if (require.main === module) {
  void (async () => {
    const client = new Client();
    await client.connect();
    try {
      const vs = await catalogViolations(client);
      for (const x of vs) console.error(`FALHA ${x.rule} ${x.object}: ${x.detail}`);
      console.log(vs.length === 0 ? 'catálogo OK: 0 violações' : `${vs.length} violação(ões)`);
      process.exitCode = vs.length === 0 ? 0 : 1;
    } finally {
      await client.end();
    }
  })();
}
