// Fase 3 (0038) / T3-002, T3-004: consumo atômico e idempotente, limiar/estouro 1x por período, franquia por tenant, NUNCA bloqueia.
// Banco real, dados sintéticos. Refs: REQ-DAT-021, PEND-V-80.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { beginRequestSql, createTestDb, ctxFor, LOGINS, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  // limite pequeno só para o tenant A (T3-004: plano por tenant); canário do seed removido do cálculo usando outra métrica
  await db.admin.query(`update app.plan_entitlements set period_limit = 10, warn_percent = 80 where tenant_id = $1 and metric = 'ocr_pages'`, [T.A]);
  await db.admin.query(`delete from app.plan_entitlements where tenant_id = $1`, [T.B]);
});
after(async () => db.dispose());

const consume = async (ctx: Ctx, qty: number, key: string, metric = 'ocr_pages') => {
  const c = await db.connect(LOGINS.worker);
  try {
    await c.query('begin');
    const q = beginRequestSql(ctx);
    await c.query(q.text, q.values);
    const r = (await c.query(`select * from app.consume_usage($1::app.usage_metric,$2,$3,'test')`, [metric, qty, key])).rows[0];
    await c.query('commit');
    return r;
  } finally {
    await c.end();
  }
};
const adminTry = async (text: string, v: unknown[] = []) => {
  await db.admin.query('begin');
  try {
    return await tryQuery(db.admin, text, v);
  } finally {
    await db.admin.query('rollback');
  }
};

describe('consume_usage', () => {
  it('idempotente por chave: repetir não soma de novo', async () => {
    const a = await consume(ctxFor.workerA, 3, 'k-idem-0001');
    const b = await consume(ctxFor.workerA, 3, 'k-idem-0001');
    assert.equal(a.o_applied, true);
    assert.equal(b.o_applied, false);
    assert.equal(Number(b.o_used), Number(a.o_used));
  });
  it('cruza o limiar uma única vez e o estouro uma única vez, sem bloquear', async () => {
    const r1 = await consume(ctxFor.workerA, 4, 'k-warn-0001'); // 1 (canário) + 3 + 4 = 8 => 80%
    assert.equal(r1.o_crossed_warn, true);
    assert.equal(r1.o_crossed_exceeded, false);
    const r2 = await consume(ctxFor.workerA, 1, 'k-warn-0002');
    assert.equal(r2.o_crossed_warn, false);
    const r3 = await consume(ctxFor.workerA, 5, 'k-exc-0001'); // 14 > 10
    assert.equal(r3.o_crossed_exceeded, true);
    assert.equal(r3.o_applied, true, 'estouro não bloqueia o consumo');
    const r4 = await consume(ctxFor.workerA, 5, 'k-exc-0002');
    assert.equal(r4.o_crossed_exceeded, false);
    assert.equal(Number(r4.o_used), 19);
  });
  it('plano por tenant: B sem franquia = ilimitado e sem alerta; A não é afetado por B', async () => {
    const r = await consume(ctxFor.workerB, 500, 'k-b-0001');
    assert.equal(r.o_limit, null);
    assert.equal(r.o_crossed_warn, false);
    assert.equal(r.o_crossed_exceeded, false);
  });
  it('quantidade não positiva e ausência de contexto de tenant são recusadas', async () => {
    const c = await db.connect(LOGINS.worker);
    try {
      await withCtx(c, ctxFor.workerA, async (cc) => {
        assert.ok(await tryQuery(cc, `select * from app.consume_usage('ai_runs'::app.usage_metric, 0, 'k-zero-0001', 'test')`));
      });
      await c.query('begin');
      assert.ok(await tryQuery(c, `select * from app.consume_usage('ai_runs'::app.usage_metric, 1, 'k-noctx-001', 'test')`), 'sem contexto recusado');
      await c.query('rollback');
    } finally {
      await c.end();
    }
  });
});

describe('integridade do ledger', () => {
  it('usage_events é imutável e usage_rollups não decresce nem é apagado', async () => {
    const e1 = await adminTry(`update app.usage_events set quantity = 99 where tenant_id = $1`, [T.A]);
    assert.ok(e1, 'update de evento deve falhar');
    const e2 = await adminTry(`update app.usage_rollups set used = 0 where tenant_id = $1`, [T.A]);
    assert.ok(e2, 'contador não decresce');
    const e3 = await adminTry(`delete from app.usage_rollups where tenant_id = $1`, [T.A]);
    assert.ok(e3, 'contador não é apagado');
  });
  it('runtime não escreve em plan_entitlements; tenant só lê o próprio', async () => {
    const c = await db.connect(LOGINS.api);
    try {
      await withCtx(c, ctxFor.ownerA, async (cc) => {
        const rows = (await cc.query(`select tenant_id from app.plan_entitlements`)).rows;
        assert.ok(rows.length > 0 && rows.every((r) => r.tenant_id === T.A));
        const e = await tryQuery(cc, `update app.plan_entitlements set period_limit = null`);
        assert.ok(e, 'sem privilégio de escrita');
      });
      await withCtx(c, ctxFor.paralegalA, async (cc) => {
        const rows = (await cc.query(`select 1 from app.plan_entitlements`)).rows;
        assert.equal(rows.length, 0, 'sem billing.read não lê');
      });
    } finally {
      await c.end();
    }
  });
});

describe('ai_runs: PRECISA_HUMANO sem ZDR (T3-001)', () => {
  it('worker só registra falha needs_human_* sem tokens; zdr_attested=false com sucesso é recusado', async () => {
    const c = await db.connect(LOGINS.worker);
    try {
      const base = `insert into app.ai_runs (tenant_id, purpose, provider, model, prompt_template, prompt_version, retention_policy, zdr_attested, status, error_code, tokens_in, tokens_out)`;
      await withCtx(c, ctxFor.workerA, async (cc) => {
        const ok = await tryQuery(cc, `${base} values ($1,'extraction','double','m','t','v0','none',false,'failed','needs_human_zdr_not_approved',0,0)`, [T.A]);
        assert.equal(ok, null);
      });
      await withCtx(c, ctxFor.workerA, async (cc) => {
        const bad = await tryQuery(cc, `${base} values ($1,'extraction','double','m','t','v0','none',false,'succeeded',null,10,10)`, [T.A]);
        assert.ok(bad, 'sucesso sem ZDR recusado');
      });
      await withCtx(c, ctxFor.workerA, async (cc) => {
        const bad = await tryQuery(cc, `${base} values ($1,'extraction','double','m','t','v0','none',false,'failed','needs_human_x',5,0)`, [T.A]);
        assert.ok(bad, 'needs_human com tokens recusado');
      });
    } finally {
      await c.end();
    }
  });
});
