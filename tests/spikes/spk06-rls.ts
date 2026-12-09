// SPK-06 (T0-035): custo da RLS sob papel de runtime com contexto por transação. Execução manual: node dist/tests/spikes/spk06-rls.js
// Dados 100% sintéticos, banco efêmero. Não faz parte do `verify`.
import { Client } from 'pg';
import { createTestDb, LOGINS, T } from '../support/pg';

const N_TENANTS = 50,
  ROWS_PER = 4000,
  ITER = 400;
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;

async function bench(label: string, c: Client, tenant: string, sql: string, ctx: boolean): Promise<string> {
  const t: number[] = [];
  for (let i = 0; i < ITER; i++) {
    const s = process.hrtime.bigint();
    await c.query('begin');
    if (ctx) await c.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [tenant]);
    await c.query(sql, sql.includes('$1') ? [tenant] : []);
    await c.query('rollback');
    t.push(Number(process.hrtime.bigint() - s) / 1e6);
  }
  return `${label.padEnd(44)} p50=${pct(t, 0.5).toFixed(2)}ms p95=${pct(t, 0.95).toFixed(2)}ms`;
}

async function main(): Promise<void> {
  const db = await createTestDb();
  try {
    const a = db.admin;
    await a.query(`create schema spike; create table spike.cases (tenant_id uuid not null, id uuid not null default gen_random_uuid(), status text not null, title text not null, created_at timestamptz not null default now(), primary key (tenant_id, id));
      create index on spike.cases (tenant_id, created_at desc); create index on spike.cases (tenant_id, status);
      alter table spike.cases enable row level security; alter table spike.cases force row level security;
      grant usage on schema spike to app_backend; grant select on spike.cases to app_backend;`);
    const tenants = [T.A, ...Array.from({ length: N_TENANTS - 1 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`)];
    for (const t of tenants)
      await a.query(
        `insert into spike.cases (tenant_id, status, title, created_at)
        select $1, (array['open','closed','archived'])[1 + (g % 3)], 'Caso sintético ' || g, now() - (g || ' minutes')::interval from generate_series(1, ${ROWS_PER}) g`,
        [t],
      );
    await a.query('analyze spike.cases');
    const total = (await a.query('select count(*)::int n from spike.cases')).rows[0].n;
    const api = await db.connect(LOGINS.api);
    const out: string[] = [`volume: ${total} linhas, ${N_TENANTS} tenants (${ROWS_PER}/tenant), ${ITER} iterações por consulta`];
    const queries: Array<[string, string]> = [
      ['lista paginada (50 mais recentes)', `select id, title from spike.cases where tenant_id = $1 order by created_at desc limit 50`],
      ['contagem por status', `select status, count(*) from spike.cases where tenant_id = $1 group by status`],
      ['lista SEM filtro explícito (só RLS)', `select id from spike.cases order by created_at desc limit 50 -- $1`],
    ];
    for (const variant of ['direta', 'subselect']) {
      await a.query('drop policy if exists p on spike.cases');
      await a.query(
        variant === 'direta'
          ? `create policy p on spike.cases for select using (tenant_id = app.tenant_id())`
          : `create policy p on spike.cases for select using (tenant_id = (select app.tenant_id()))`,
      );
      for (const [name, sql] of queries) {
        const q = sql.includes('$1') ? sql : sql;
        out.push(await bench(`RLS ${variant.padEnd(9)} | ${name}`, api, T.A, q.replace(' -- $1', ''), true));
      }
    }
    out.push(await bench('SEM RLS (superusuário, filtro explícito)', a, T.A, queries[0]![1], false));
    // plano da política direta vs subselect (por que o subselect importa)
    for (const variant of ['direta', 'subselect']) {
      await a.query('drop policy p on spike.cases');
      await a.query(`create policy p on spike.cases for select using (tenant_id = ${variant === 'direta' ? 'app.tenant_id()' : '(select app.tenant_id())'})`);
      await api.query('begin');
      await api.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.A]);
      const plan = await api.query(`explain (analyze, costs off, timing off) select id from spike.cases order by created_at desc limit 50`);
      await api.query('rollback');
      out.push(
        `plano ${variant}: ${plan.rows
          .map((r) => r['QUERY PLAN'])
          .slice(0, 4)
          .join(' / ')}`,
      );
    }
    // Reuso de conexão: contexto da requisição 1 não pode vazar para a 2 (SET LOCAL via set_config(...,true)).
    const one = await db.connect(LOGINS.api);
    await one.query('begin');
    await one.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.A]);
    await one.query('commit');
    await one.query('begin');
    const leak = await one.query('select app.tenant_id() as t, (select count(*) from spike.cases)::int as n');
    await one.query('rollback');
    out.push(`reuso de conexão: tenant_id na tx seguinte = ${leak.rows[0].t}, linhas visíveis = ${leak.rows[0].n} (esperado: null e 0)`);
    console.log(out.join('\n'));
  } finally {
    await db.dispose();
  }
}
void main();
