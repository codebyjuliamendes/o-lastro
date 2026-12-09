import { readFileSync } from 'node:fs';
import { Pool, PoolConfig } from 'pg';
import { isProductionLike } from './production-guard';

// Pool do runtime com limites explícitos (PEND-V-59 / achado 11): nenhuma conexão espera nem executa sem limite.
// Valores devem ser menores que os do banco (papel/transação) para que o cliente falhe antes, de forma limpa.
export function poolConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const max = Number(env['PGPOOL_MAX'] ?? 10);
  if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error('PGPOOL_MAX fora de 1..100');
  // S4/PEND-V-65: em produção TLS com verificação de certificado é obrigatório (falha fechada); CA por arquivo (PGSSLROOTCERT).
  let ssl: PoolConfig['ssl'];
  if (isProductionLike(env['NODE_ENV'])) {
    const ca = env['PGSSLROOTCERT'];
    if (!ca) throw new Error('PGSSLROOTCERT é obrigatório em produção (TLS com rejectUnauthorized)');
    ssl = { ca: readFileSync(ca, 'utf8'), rejectUnauthorized: true };
  }
  return {
    ssl,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 35_000,
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 15_000,
    allowExitOnIdle: false,
  };
}
export function createPool(env: NodeJS.ProcessEnv = process.env): Pool {
  const pool = new Pool(poolConfig(env));
  pool.on('error', (e) => console.error(JSON.stringify({ level: 'error', msg: 'pg_pool_error', err_class: e.constructor.name })));
  return pool;
}

/** Pool do VERIFICADOR de citações (login próprio; C1). Sem PG_VERIFIER_USER o veredito não é gravável (falha fechada). */
export function createVerifierPool(env: NodeJS.ProcessEnv = process.env): Pool | undefined {
  const user = env['PG_VERIFIER_USER'];
  const password = env['PG_VERIFIER_PASSWORD'];
  if (isProductionLike(env['NODE_ENV'])) {
    // S8: falha no BOOT (não na primeira minuta); sem senha o `pg` cairia no PGPASSWORD do login principal
    if (!user) throw new Error('PG_VERIFIER_USER é obrigatório em produção (login próprio do verificador de citações)');
    if (!password) throw new Error('PG_VERIFIER_PASSWORD é obrigatório em produção (nunca reutilize a senha do login principal)');
  }
  if (!user) return undefined;
  const pool = new Pool({ ...poolConfig(env), max: 2, user, password });
  pool.on('error', (e) => console.error(JSON.stringify({ level: 'error', msg: 'pg_verifier_pool_error', err_class: e.constructor.name })));
  return pool;
}

/**
 * S8: confere no boot os papéis do LOGIN de cada pool (pg_has_role no session_user): o login de API é app_backend e não é verificador/worker;
 * o do verificador é só citation_verifier; o do worker é só app_worker. Combinação errada = aborta (separação de papéis é a prova do C1/RI-1).
 * Provisionamento em produção: três logins distintos (api -> app_backend; worker -> app_worker; verifier -> citation_verifier), cada um com senha própria.
 */
export async function assertLoginRoles(pool: Pool, roles: { member: string[]; notMember: string[] }, label: string): Promise<void> {
  const r = await pool.query<{ role: string; is_member: boolean }>(
    `select r as role, pg_has_role(session_user, r, 'member') as is_member from unnest($1::text[]) as r`,
    [[...roles.member, ...roles.notMember]],
  );
  const has = new Map(r.rows.map((x) => [x.role, x.is_member]));
  for (const m of roles.member) if (has.get(m) !== true) throw new Error(`login "${label}" deveria ser membro de ${m} (configuração de papéis errada)`);
  for (const n of roles.notMember) if (has.get(n) === true) throw new Error(`login "${label}" não pode ser membro de ${n} (separação de papéis, RI-1/RI-2)`);
}
