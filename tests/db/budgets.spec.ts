// Regressão dos orçamentos de latência da Fase 0 (PEND-V-48; valores PROPOSTOS em tests/support/budgets.ts; ARQ-TEN-004, ARQ-JOB, SPK-05/06/09).
// Limites do CI têm folga grande: só falham em degradação grosseira. O plano (índice) é verificado de forma determinística.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../src/shared/database';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import type { RequestContext } from '../../src/shared/request-context';
import { BUDGETS } from '../support/budgets';
import { createTestDb, LOGINS, M, seedFixtures, T, U, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  await db.admin.query(`update ops.outbox_events set status='published'`);
});
after(async () => {
  await db.dispose();
});

const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;
const ctx = (tenant: string, m: string, u: string): RequestContext => ({
  tenantId: tenant,
  membershipId: m,
  role: 'owner',
  kind: 'staff',
  type: 'user',
  userId: u,
  contactId: null,
  requestId: '88888888-8888-4888-8888-888888888888',
  ip: null,
});
const A = ctx(T.A, M.ownerA, U.ownerA);
const bulk = async (tenant: string, n: number, type: string) => {
  const a = db.admin;
  await a.query('begin');
  await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
    tenant,
  ]);
  await a.query(`select ops.emit_event('t', gen_random_uuid(), $2, '{}') from generate_series(1, $1)`, [n, type]);
  await a.query('commit');
};

describe('SPK-06: consulta-chave sob RLS (p95 e plano)', () => {
  const ROWS_PER = 4000,
    TENANTS = 10,
    ITER = 200;
  const SQL = 'select id, title from spike.cases where tenant_id = $1 order by created_at desc limit 50';
  before(async () => {
    const a = db.admin;
    await a.query(`create schema spike; create table spike.cases (tenant_id uuid not null, id uuid not null default gen_random_uuid(), status text not null, title text not null, created_at timestamptz not null default now(), primary key (tenant_id, id));
      create index on spike.cases (tenant_id, created_at desc);
      alter table spike.cases enable row level security; alter table spike.cases force row level security;
      create policy p on spike.cases for select using (tenant_id = (select app.tenant_id()));
      grant usage on schema spike to app_backend; grant select on spike.cases to app_backend;`);
    const ids = [T.A, T.B, ...Array.from({ length: TENANTS - 2 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`)];
    for (const t of ids)
      await a.query(
        `insert into spike.cases (tenant_id, status, title, created_at) select $1, 'open', 'Caso sintético ' || g, now() - (g || ' minutes')::interval from generate_series(1, ${ROWS_PER}) g`,
        [t],
      );
    await a.query('analyze spike.cases');
  });
  it(`p95 (begin + begin_request + consulta + rollback) <= ${BUDGETS.rlsQueryP95Ms.ci} ms (proposto ${BUDGETS.rlsQueryP95Ms.proposed})`, async () => {
    const c = await db.connect(LOGINS.api);
    const t: number[] = [];
    for (let i = 0; i < ITER + 20; i++) {
      const s = process.hrtime.bigint();
      await c.query('begin');
      await c.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.A]);
      await c.query(SQL, [T.A]);
      await c.query('rollback');
      if (i >= 20) t.push(Number(process.hrtime.bigint() - s) / 1e6); // descarta aquecimento
    }
    const p95 = pct(t, 0.95);
    assert.ok(p95 <= BUDGETS.rlsQueryP95Ms.ci, `p95=${p95.toFixed(2)} ms`);
  });
  it('plano determinístico: acesso por índice com tenant_id, sem Seq Scan (política com (select app.tenant_id()))', async () => {
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.A]);
    const plan = (await c.query(`explain (costs off) ${SQL.replace('$1', `'${T.A}'`)}`)).rows.map((r) => r['QUERY PLAN']).join('\n');
    await c.query('rollback');
    assert.match(plan, /Index Scan/);
    assert.doesNotMatch(plan, /Seq Scan/);
  });
});

describe('SPK-09: contenção de escrita da trilha no mesmo tenant', () => {
  it(`8 sessões concorrentes: p95 por transação <= ${BUDGETS.auditWriteP95Ms8.ci} ms (proposto ${BUDGETS.auditWriteP95Ms8.proposed}); nenhuma perdida`, async () => {
    const dbA = new Database(db.pool(LOGINS.api, 8));
    const before = (await db.admin.query(`select count(*)::int n from audit.events where action='budget.probe'`)).rows[0].n;
    const lat: number[] = [];
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let i = 0; i < 60; i++) {
          const s = process.hrtime.bigint();
          await dbA.inContext(A, (tx) => tx.query(`select audit.log('budget.probe', 'budget', null)`));
          lat.push(Number(process.hrtime.bigint() - s) / 1e6);
        }
      }),
    );
    const after = (await db.admin.query(`select count(*)::int n from audit.events where action='budget.probe'`)).rows[0].n;
    assert.equal(after - before, 8 * 60, 'toda escrita concorrente persistiu');
    const p95 = pct(lat.slice(16), 0.95);
    assert.ok(p95 <= BUDGETS.auditWriteP95Ms8.ci, `p95=${p95.toFixed(2)} ms`);
  });
});

describe('SPK-05: fila (justiça e custo da reivindicação)', () => {
  it(`tenant leve (20 eventos) com backlog de 2.000 do pesado conclui em <= ${BUDGETS.lightTenantMaxMs.ci} ms (proposto ${BUDGETS.lightTenantMaxMs.proposed}) e ANTES do fim do backlog`, async () => {
    await bulk(T.A, 2000, 'bud.fair');
    await bulk(T.B, 20, 'bud.fair');
    const worker = new Database(db.pool(LOGINS.worker, 4));
    const bDone: number[] = [];
    let aDone = 0,
      aAtLastB = -1;
    const start = Date.now();
    const cons = new JobConsumer(worker, 'budget-fair').on('bud.fair', async (ev) => {
      if (ev.tenantId === T.B) {
        bDone.push(Date.now() - start);
        if (bDone.length === 20) aAtLastB = aDone;
      } else aDone++;
    });
    for (;;) {
      const r = await cons.runOnce(100);
      if (r.done + r.failed + r.skipped === 0) break;
    }
    assert.equal(bDone.length, 20);
    assert.equal(aDone, 2000, 'sem perda');
    assert.ok(Math.max(...bDone) <= BUDGETS.lightTenantMaxMs.ci, `máx=${Math.max(...bDone)} ms`);
    assert.ok(aAtLastB < 2000, `o tenant leve terminou antes do backlog (A concluídos=${aAtLastB})`);
  });
  it(`ops.claim_outbox(100) com 20.000 pendentes: p50 <= ${BUDGETS.claimP50Ms.ci} ms (proposto ${BUDGETS.claimP50Ms.proposed})`, async () => {
    await db.admin.query(`update ops.outbox_events set status='published'`);
    await bulk(T.A, 15000, 'bud.claim');
    await bulk(T.B, 5000, 'bud.claim');
    await db.admin.query('analyze ops.outbox_events');
    const w = await db.connect(LOGINS.worker);
    const t: number[] = [];
    for (let i = 0; i < 15; i++) {
      const s = process.hrtime.bigint();
      const n = (await w.query('select count(*)::int n from ops.claim_outbox(100)')).rows[0].n as number;
      t.push(Number(process.hrtime.bigint() - s) / 1e6);
      assert.ok(n > 0);
    }
    const p50 = pct(t, 0.5);
    assert.ok(p50 <= BUDGETS.claimP50Ms.ci, `p50=${p50.toFixed(1)} ms`);
  });
});
