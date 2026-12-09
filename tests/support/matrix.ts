// Núcleo da matriz CRUD cruzada A -> B, gerado do catálogo (reutilizado pela suíte e pelo controle negativo).
import type { Client } from 'pg';
import { BUSINESS_SCHEMAS, RLS_EXCEPTIONS } from '../../tools/catalog-lint';
import { ctxFor, LOGINS, T, withCtx, type Ctx, type TestDb } from './pg';

export interface Tbl {
  fq: string;
  tcol: string;
}
export interface Actor {
  name: string;
  login: string;
  ctx: Ctx | null;
}

export const ACTORS: Actor[] = [
  { name: 'owner A (api)', login: LOGINS.api, ctx: ctxFor.ownerA },
  { name: 'paralegal A (api)', login: LOGINS.api, ctx: ctxFor.paralegalA },
  { name: 'worker/IA A', login: LOGINS.worker, ctx: ctxFor.workerA },
  { name: 'sem contexto (api)', login: LOGINS.api, ctx: null },
];

export const BLOCKED_CODE = '42501'; // violação de RLS OU permissão negada: ambas bloqueiam
// P0403 = gatilho de proveniência da trilha (tenant divergente do contexto): também é bloqueio.
export const isBlocked = (code: string | undefined): boolean => code === BLOCKED_CODE || code === 'P0403';

export async function loadTables(db: TestDb): Promise<Tbl[]> {
  const r = await db.admin.query(
    `
    select n.nspname||'.'||c.relname as fq,
           case when n.nspname||'.'||c.relname = 'app.tenants' then 'id' else 'tenant_id' end as tcol
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where c.relkind in ('r','p') and not c.relispartition and n.nspname = any($1)
       and (n.nspname||'.'||c.relname = 'app.tenants' or exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='tenant_id' and not a.attisdropped))
     order by 1`,
    [BUSINESS_SCHEMAS],
  );
  return (r.rows as Tbl[]).filter((t) => !(t.fq in RLS_EXCEPTIONS));
}

/** Devolve a lista de problemas (vazia = isolamento provado para o ator). */
export async function crossTenantProblems(db: TestDb, tables: Tbl[], actor: Actor): Promise<string[]> {
  const c = await db.connect(actor.login);
  try {
    const problems: string[] = [];
    const before = new Map<string, number>();
    for (const t of tables) {
      const n = await db.admin.query(`select count(*)::int as n from ${t.fq} where ${t.tcol} = $1`, [T.B]);
      before.set(t.fq, (n.rows[0] as { n: number }).n);
    }
    const run = async (fn: (c: Client) => Promise<void>) => {
      if (actor.ctx) await withCtx(c, actor.ctx, fn);
      else {
        await c.query('begin');
        try {
          await fn(c);
        } finally {
          await c.query('rollback');
        }
      }
    };
    for (const t of tables) {
      const tpl = (await db.admin.query(`select to_jsonb(x) as j from ${t.fq} x where ${t.tcol} = $1 limit 1`, [T.B])).rows[0] as { j: unknown };
      await run(async (cl) => {
        await cl.query('savepoint s');
        try {
          const r = await cl.query(`select count(*)::int as n from ${t.fq} where ${t.tcol} = $1`, [T.B]);
          if ((r.rows[0] as { n: number }).n !== 0) problems.push(`SELECT ${t.fq} viu linhas do tenant B`);
          await cl.query('release savepoint s');
        } catch (e) {
          await cl.query('rollback to savepoint s');
          if (!isBlocked((e as { code?: string }).code)) problems.push(`SELECT ${t.fq} erro inesperado ${(e as Error).message}`);
        }
        const ops: Array<[string, string, unknown[], 'count0' | 'blocked']> = [
          ['UPDATE', `update ${t.fq} set ${t.tcol} = ${t.tcol} where ${t.tcol} = $1`, [T.B], 'count0'],
          ['DELETE', `delete from ${t.fq} where ${t.tcol} = $1`, [T.B], 'count0'],
          ['MOVE A->B', `update ${t.fq} set ${t.tcol} = $2 where ${t.tcol} = $1`, [T.A, T.B], 'count0'],
          [
            'INSERT em B',
            `insert into ${t.fq} overriding system value select * from jsonb_populate_record(null::${t.fq}, $1::jsonb)`,
            [JSON.stringify(tpl.j)],
            'blocked',
          ],
        ];
        for (const [label, sql, params, expect] of ops) {
          await cl.query('savepoint o');
          try {
            const r = await cl.query(sql, params);
            await cl.query('release savepoint o');
            if (expect === 'blocked') problems.push(`${label} ${t.fq} foi ACEITO`);
            else if (label === 'MOVE A->B' && (r.rowCount ?? 0) > 0) problems.push(`${label} ${t.fq} moveu ${r.rowCount} linha(s) para B`);
            else if (label !== 'MOVE A->B' && (r.rowCount ?? 0) !== 0) problems.push(`${label} ${t.fq} afetou ${r.rowCount} linha(s) de B`);
          } catch (e) {
            await cl.query('rollback to savepoint o');
            if (!isBlocked((e as { code?: string }).code)) problems.push(`${label} ${t.fq} erro inesperado (gerador fraco?): ${(e as Error).message}`);
          }
        }
      });
    }
    for (const t of tables) {
      const n = await db.admin.query(`select count(*)::int as n from ${t.fq} where ${t.tcol} = $1`, [T.B]);
      if ((n.rows[0] as { n: number }).n !== before.get(t.fq)) problems.push(`${t.fq}: contagem do tenant B mudou`);
    }
    return problems;
  } finally {
    await c.end().catch(() => undefined);
  }
}
