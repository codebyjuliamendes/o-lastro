// Lint ESTÁTICO de migração (ENV-020/021/024/025/026, doc 04 §12.4, QLT-ISO-001, SEC-CI-014).
// Bloqueia: tabela sem tenant_id/RLS/política; DROP/RENAME de coluna; ALTER TYPE de coluna; índice sem CONCURRENTLY em tabela existente;
// constraint nova sem NOT VALID; SECURITY DEFINER sem search_path; remoção de gatilho de imutabilidade; grants a PUBLIC/anon/authenticated;
// roles com BYPASSRLS/SUPERUSER; DROP/TRUNCATE; DROP POLICY sem recriação; valor de enum misturado com DDL; timestamp sem fuso.
// Exceção revisada: comentário "-- lint:allow <REGRA> <motivo>" no arquivo (CODEOWNERS revisa). Limite: DDL dinâmico (EXECUTE format) é
// invisível a este lint; o lint de catálogo (tools/catalog-lint.ts) cobre o esquema resultante.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listMigrations, MIGRATIONS_DIR } from './migrate';
import { GLOBAL_TABLES, GLOBAL_NO_RLS, RLS_EXCEPTIONS } from './catalog-lint';

export interface Finding {
  file: string;
  rule: string;
  message: string;
}

const IMMUTABILITY_TRIGGER = /(no_mutation|no_truncate|no_delete|events_hash|seals_guard|_immutable|forbid)/i;

function sanitize(sql: string): string {
  let s = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  s = s.replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi, ' $$$$ '); // corpos dollar-quoted (funções/DO): DDL dinâmico fora do alcance
  s = s.replace(/'(?:[^']|'')*'/g, "''");
  return s.toLowerCase().replace(/\s+/g, ' ');
}

export function lintSql(file: string, rawSql: string): Finding[] {
  const out: Finding[] = [];
  const allow = new Set([...rawSql.matchAll(/--\s*lint:allow\s+([A-Z0-9-]+)\s+\S+/g)].map((m) => m[1]!));
  const f = (rule: string, message: string) => {
    if (!allow.has(rule)) out.push({ file, rule, message });
  };
  const s = sanitize(rawSql);
  const stmts = s
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);

  // ENV-020: timeouts
  if (!/set lock_timeout\b/.test(s)) f('MIG-001', "falta set lock_timeout (ex.: set lock_timeout = '3s')");
  if (!/set statement_timeout\b/.test(s)) f('MIG-001', 'falta set statement_timeout');

  const createdHere = new Set<string>();
  for (const st of stmts) {
    const m = /^create table (?:if not exists )?([a-z_]+\.[a-z_0-9]+)/.exec(st);
    if (m) createdHere.add(m[1]!);
  }

  for (const st of stmts) {
    // tabelas novas: tenant_id + RLS + política (QLT-ISO-001)
    const ct = /^create table (?:if not exists )?([a-z_]+)\.([a-z_0-9]+)\s*\((.*)$/.exec(st);
    if (ct && ['app', 'ops', 'audit', 'billing'].includes(ct[1]!) && !/partition of/.test(st)) {
      const fq = `${ct[1]}.${ct[2]}`;
      const exempt = GLOBAL_TABLES.includes(fq) || fq in RLS_EXCEPTIONS; // allowlists revisadas (catalog-lint)
      if (!exempt && !/tenant_id uuid not null/.test(ct[3]!) && !allow.has('MIG-TENANT'))
        f('MIG-TENANT', `${fq}: tabela nova sem "tenant_id uuid not null" (use -- lint:allow MIG-TENANT <motivo> para tabela global revisada)`);
      const esc = fq.replace('.', '\\.');
      if (GLOBAL_NO_RLS.includes(fq) || fq in RLS_EXCEPTIONS) continue;
      if (!new RegExp(`alter table ${esc} enable row level security`).test(s)) f('MIG-RLS', `${fq}: falta ENABLE ROW LEVEL SECURITY na mesma migração`);
      if (!new RegExp(`alter table ${esc} force row level security`).test(s)) f('MIG-RLS', `${fq}: falta FORCE ROW LEVEL SECURITY na mesma migração`);
      if (!new RegExp(`create policy [a-z_0-9]+ on ${esc}\\b`).test(s)) f('MIG-RLS', `${fq}: falta CREATE POLICY na mesma migração`);
    }
    if (/^drop table\b/.test(st) || /^truncate\b/.test(st)) f('MIG-DESTRUCTIVE', `comando destrutivo: ${st.slice(0, 60)}`);
    if (/\bdrop column\b/.test(st)) f('MIG-CONTRACT', 'DROP COLUMN só na fase contrair (release posterior) e com -- lint:allow MIG-CONTRACT <ticket>');
    if (/\brename (column|to)\b/.test(st) && /^alter table/.test(st)) f('MIG-CONTRACT', 'RENAME de coluna/tabela quebra N-1 (use expandir/migrar/contrair)');
    if (/\balter column [a-z_0-9]+ (set data )?type\b/.test(st)) f('MIG-REWRITE', 'ALTER COLUMN TYPE reescreve a tabela (use coluna nova + backfill)');
    if (/\balter column [a-z_0-9]+ set not null\b/.test(st))
      f('MIG-NOTNULL', 'SET NOT NULL direto: valide antes uma CHECK NOT VALID/VALIDATE e use -- lint:allow MIG-NOTNULL <ref>');
    const ci = /^create (unique )?index (concurrently )?(?:if not exists )?[a-z_0-9]*\s*on ([a-z_]+\.[a-z_0-9]+)/.exec(st);
    if (ci && !ci[2] && !createdHere.has(ci[3]!))
      f('MIG-INDEX', `índice em tabela existente (${ci[3]}) sem CONCURRENTLY (arquivo separado com -- migrate:no-transaction)`);
    if (ci && ci[2] && !rawSql.startsWith('-- migrate:no-transaction'))
      f('MIG-INDEX', 'CREATE INDEX CONCURRENTLY exige a 1ª linha "-- migrate:no-transaction"');
    const ac = /^alter table (?:only )?([a-z_]+\.[a-z_0-9]+) add constraint [a-z_0-9]+ (check|foreign key)/.exec(st);
    if (ac && !createdHere.has(ac[1]!) && !/\bnot valid\b/.test(st))
      f('MIG-CONSTRAINT', `${ac[1]}: constraint nova em tabela existente sem NOT VALID (+ VALIDATE em seguida)`);
    if (/^alter table .* disable trigger\b/.test(st) || (/^drop trigger\b/.test(st) && IMMUTABILITY_TRIGGER.test(st)))
      f('MIG-IMMUTABLE', `remoção/desativação de gatilho de imutabilidade (ENV-025): ${st.slice(0, 80)}`);
    if (/^alter table audit\./.test(st) && /\b(drop|rename|disable)\b/.test(st) && !/enable always trigger/.test(st))
      f('MIG-IMMUTABLE', 'alteração não aditiva em audit.* (ENV-025: dupla aprovação + QLT-GOV-005)');
    if (/^grant .* to .*\b(public|anon|authenticated|service_role)\b/.test(st) && /\b(app|audit|ops)\./.test(st))
      f('MIG-GRANT', 'GRANT a PUBLIC/anon/authenticated/service_role em schema de negócio');
    if (/^grant usage on schema (app|audit|ops)\b.*\b(public|anon|authenticated|service_role)\b/.test(st))
      f('MIG-GRANT', 'USAGE de schema de negócio a papel da Data API');
    if (
      /\b(bypassrls|superuser)\b/.test(st) &&
      /^(create|alter) role/.test(st) &&
      !/\bnobypassrls\b|\bnosuperuser\b/.test(st.replace(/nobypassrls|nosuperuser/g, ''))
    ) {
      if (!/no(bypassrls|superuser)/.test(st) || /(^|\s)(bypassrls|superuser)\b/.test(st.replace(/no(bypassrls|superuser)/g, '')))
        f('MIG-ROLE', 'papel com BYPASSRLS/SUPERUSER (ARQ-TEN-006)');
    }
    if (/^disable row level security|alter table [a-z_.0-9]+ (disable|no force) row level security/.test(st) || /\bno force row level security\b/.test(st))
      f('MIG-RLS', 'remoção de RLS/FORCE (ARQ-CI-001)');
    if (
      /\btimestamp(?! with time zone)(?!tz)\b(?!\s*with)/.test(st) &&
      /(create|alter) table/.test(st) &&
      !/timestamp with time zone|timestamptz/.test(st.replace(/timestamp with time zone|timestamptz/g, ''))
    ) {
      // tratado abaixo
    }
  }
  // timestamp sem fuso em DDL de tabela
  for (const st of stmts)
    if (/^(create|alter) table/.test(st) && /\btimestamp\b(?!\s*with time zone)(?!tz)/.test(st.replace(/timestamptz|timestamp with time zone/g, '')))
      f('MIG-TIME', 'use timestamptz (nunca timestamp sem fuso)');

  // SECURITY DEFINER exige search_path (a verificação do corpo usa o texto cru da definição)
  for (const m of rawSql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([a-z_.0-9]+)\s*\([^)]*\)[\s\S]*?(?=\$\$;|\$[a-z_]*\$;|;\s*\n\n|$)/gi)) {
    const head = m[0].slice(0, 600).toLowerCase().replace(/\s+/g, ' ');
    const headBeforeBody = head.split(/ as \$|\bas '/)[0]!;
    if (/security definer/.test(headBeforeBody) && !/set search_path/.test(headBeforeBody)) f('MIG-DEFINER', `${m[1]}: SECURITY DEFINER sem SET search_path`);
  }

  // Achado 5: toda função SECURITY DEFINER criada a partir da 0012 traz REVOKE EXECUTE ... FROM PUBLIC na mesma migração.
  if (Number(/^(\d{4})_/.exec(file)?.[1] ?? 0) >= 12)
    for (const m of rawSql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([a-z_.0-9]+)\s*\(([^)]*)\)[\s\S]*?(?=\$\$;|\$[a-z_]*\$;)/gi)) {
      const headBeforeBody = m[0]
        .slice(0, 700)
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .split(/ as \$/)[0]!;
      if (
        /security definer/.test(headBeforeBody) &&
        !new RegExp(`revoke execute on function ${m[1]!.toLowerCase().replace('.', '\\.')}\\s*\\(`, 'i').test(rawSql)
      )
        f('MIG-DEFINER-REVOKE', `${m[1]}: SECURITY DEFINER sem REVOKE EXECUTE ... FROM PUBLIC na mesma migração`);
    }

  // DROP POLICY exige recriação da política da mesma tabela (ENV-026: troca de política vem com teste)
  for (const st of stmts) {
    const dp = /^drop policy (?:if exists )?[a-z_0-9]+ on ([a-z_.0-9]+)/.exec(st);
    if (dp && !new RegExp(`create policy [a-z_0-9]+ on ${dp[1]!.replace('.', '\\.')}\\b`).test(s))
      f('MIG-RLS', `${dp[1]}: DROP POLICY sem CREATE POLICY correspondente`);
  }
  // valor de enum em migração própria
  if (/alter type [a-z_.0-9]+ add value/.test(s) && /\b(create table|alter table|create function|create policy|create trigger)\b/.test(s)) {
    f('MIG-ENUM', 'ALTER TYPE ... ADD VALUE deve estar em migração própria, antes do código (doc 04 §12.2d)');
  }
  return out;
}

export function lintDir(dir: string = MIGRATIONS_DIR): Finding[] {
  const out: Finding[] = [];
  for (const m of listMigrations(dir)) out.push(...lintSql(m.name, readFileSync(join(dir, m.name), 'utf8')));
  return out;
}

if (require.main === module) {
  const findings = lintDir();
  for (const x of findings) console.error(`FALHA ${x.rule} ${x.file}: ${x.message}`);
  const n = readdirSync(MIGRATIONS_DIR).filter((x) => x.endsWith('.sql')).length;
  console.log(findings.length === 0 ? `lint de migração OK: ${n} arquivo(s), 0 achados` : `${findings.length} achado(s)`);
  process.exitCode = findings.length === 0 ? 0 : 1;
}
