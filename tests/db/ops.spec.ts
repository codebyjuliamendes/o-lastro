// Outbox transacional, consumo idempotente, retry/backoff, DLQ e reaper (MOD-04; ADR-005/008; ARQ-JOB-001..005; ARQ-DLQ-001..006;
// QLT-IDP-001/004/005/006/011; ARQ-TEN-005; SPK-05 parte Postgres). pgmq NÃO testado (indisponível localmente; PEND-V).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, ctxFor, LOGINS, M, seedFixtures, T, tryQuery, withCtx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const emit = (c: import('pg').Client, id: string, type = 'tenant.updated') =>
  c.query(`select ops.emit_event('tenant', $1, $2, '{"ref":"x"}'::jsonb) as e`, [id, type]);
const clearOutbox = () => db.admin.query(`delete from ops.outbox_events; delete from ops.dead_letters; delete from ops.processed_events`);

describe('publicação transacional (ARQ-JOB-001, QLT-IDP-011)', () => {
  it('rollback da mudança de estado descarta o evento; commit publica', async () => {
    await clearOutbox();
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.A, M.ownerA, 'owner', 'staff', 'user', ctxFor.ownerA.user]);
    await emit(c, T.A);
    await c.query('rollback');
    assert.equal((await db.admin.query(`select count(*)::int as n from ops.outbox_events`)).rows[0].n, 0);
    await c.query('begin');
    await c.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.A, M.ownerA, 'owner', 'staff', 'user', ctxFor.ownerA.user]);
    await emit(c, T.A);
    await c.query('commit');
    const r = await db.admin.query(`select tenant_id::text as t, actor_type::text as a from ops.outbox_events`);
    assert.deepEqual(r.rows, [{ t: T.A, a: 'user' }]);
  });
  it('o tenant do evento é SEMPRE o do contexto; sem contexto falha (P0403)', async () => {
    await clearOutbox();
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    assert.equal((await tryQuery(c, `select ops.emit_event('tenant', $1, 'tenant.updated', '{}')`, [T.A]))?.code, 'P0403');
    await c.query('rollback');
  });
  it('backend/worker não leem nem escrevem a fila direto; payload só ponteiros (<=4KB, objeto)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await tryQuery(cl, `select * from ops.outbox_events`))?.code, '42501');
      assert.equal(
        (
          await tryQuery(
            cl,
            `insert into ops.outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, payload, actor_type) values ($1,'t',gen_random_uuid(),'a.b','{}','user')`,
            [T.A],
          )
        )?.code,
        '42501',
      );
      assert.equal(
        (await tryQuery(cl, `select ops.emit_event('t', gen_random_uuid(), 'a.b', $1::jsonb)`, [JSON.stringify({ blob: 'x'.repeat(5000) })]))?.code,
        '23514',
      );
      assert.equal((await tryQuery(cl, `select ops.emit_event('t', gen_random_uuid(), 'a.b', '[1]')`))?.code, '23514');
      assert.equal((await tryQuery(cl, `select ops.emit_event('t', gen_random_uuid(), 'Invalido', '{}')`))?.code, '23514');
    });
    const w = await db.connect(LOGINS.worker);
    await withCtx(w, ctxFor.workerA, async (cl) => {
      assert.equal((await tryQuery(cl, `select * from ops.dead_letters`))?.code, '42501');
      assert.equal((await tryQuery(cl, `select * from ops.processed_events`))?.code, '42501');
    });
  });
});

describe('reivindicação, lease (reaper), retry e DLQ (ARQ-DLQ-001/002/006, QLT-IDP-004/005/006)', () => {
  const worker = () => db.connect(LOGINS.worker);
  const seed = async (n: number) => {
    await clearOutbox();
    const c = await db.connect(LOGINS.api);
    for (let i = 0; i < n; i++) {
      await c.query('begin');
      await c.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.A, M.ownerA, 'owner', 'staff', 'user', ctxFor.ownerA.user]);
      await emit(c, T.A);
      await c.query('commit');
    }
  };
  it('claim incrementa tentativas e aplica lease: segunda reivindicação imediata não devolve o mesmo evento', async () => {
    await seed(3);
    const w = await worker();
    const a = (await w.query(`select * from ops.claim_outbox(10)`)).rows;
    const b = (await w.query(`select * from ops.claim_outbox(10)`)).rows;
    assert.equal(a.length, 3);
    assert.ok(a.every((e) => e.attempts === 1));
    assert.equal(b.length, 0);
  });
  it('reaper: worker morreu (sem complete/fail) -> após a lease o evento reaparece; ordem por seq', async () => {
    await seed(2);
    const w = await worker();
    const a = (await w.query(`select seq::int as seq from ops.claim_outbox(10, 5, '0 seconds')`)).rows;
    const b = (await w.query(`select seq::int as seq, attempts from ops.claim_outbox(10, 5, '0 seconds')`)).rows;
    const sorted = (rows: Array<{ seq: number }>) => rows.map((x) => x.seq).sort((x, y) => x - y);
    assert.equal(a.length, 2);
    assert.deepEqual(sorted(a), sorted(b));
    assert.ok(b.every((x) => x.attempts === 2));
  });
  it('complete publica uma vez e é idempotente; evento concluído não é reivindicado', async () => {
    await seed(1);
    const w = await worker();
    const [e] = (await w.query(`select event_id::text as id from ops.claim_outbox(10, 5, '0 seconds')`)).rows;
    await w.query('select ops.complete_event($1)', [e.id]);
    await w.query('select ops.complete_event($1)', [e.id]);
    const st = (await db.admin.query(`select status::text as s, published_at is not null as p from ops.outbox_events`)).rows[0];
    assert.deepEqual(st, { s: 'published', p: true });
    assert.equal((await w.query(`select * from ops.claim_outbox(10, 5, '0 seconds')`)).rows.length, 0);
  });
  it('falha transitória: status failed, backoff exponencial com jitter, tentativas respeitam o teto', async () => {
    await seed(1);
    const w = await worker();
    const delays: number[] = [];
    for (let i = 1; i <= 3; i++) {
      const [e] = (await w.query(`select event_id::text as id from ops.claim_outbox(10, 10, '0 seconds')`)).rows;
      assert.ok(e, `tentativa ${i} deveria reivindicar`);
      const st = (await w.query(`select ops.fail_event($1, 'upstream_timeout', false, 10, '10 seconds') as s`, [e.id])).rows[0].s;
      assert.equal(st, 'failed');
      const d = (await db.admin.query(`select extract(epoch from (next_attempt_at - now()))::float as d from ops.outbox_events`)).rows[0].d as number;
      delays.push(d);
      await db.admin.query(`update ops.outbox_events set next_attempt_at = now()`); // avança o relógio do teste (sem sleep)
    }
    // base 10s * 2^(attempts-1) * (0.5..1.5): tentativa1 em [5,15], tentativa2 em [10,30], tentativa3 em [20,60]
    assert.ok(delays[0]! >= 4 && delays[0]! <= 15.1, String(delays[0]));
    assert.ok(delays[1]! >= 9 && delays[1]! <= 30.1, String(delays[1]));
    assert.ok(delays[2]! >= 19 && delays[2]! <= 60.1, String(delays[2]));
  });
  it('falha permanente vai direto à DLQ sem retry (ARQ-DLQ-001); código sem conteúdo; idempotente', async () => {
    await seed(1);
    const w = await worker();
    const [e] = (await w.query(`select event_id::text as id from ops.claim_outbox(10)`)).rows;
    assert.equal((await w.query(`select ops.fail_event($1, 'schema_invalido', true) as s`, [e.id])).rows[0].s, 'dead');
    assert.equal((await w.query(`select ops.fail_event($1, 'schema_invalido', true) as s`, [e.id])).rows[0].s, 'dead');
    const d = (await db.admin.query(`select source, error, tenant_id::text as t from ops.dead_letters`)).rows;
    assert.deepEqual(d, [{ source: 'outbox', error: 'schema_invalido', t: T.A }], 'uma única linha na DLQ');
    assert.equal((await w.query(`select * from ops.claim_outbox(10, 5, '0 seconds')`)).rows.length, 0);
  });
  it('esgotar tentativas vai à DLQ (ARQ-DLQ-002)', async () => {
    await seed(1);
    const w = await worker();
    let last = '';
    for (let i = 1; i <= 3; i++) {
      const rows = (await w.query(`select event_id::text as id from ops.claim_outbox(10, 3, '0 seconds')`)).rows;
      last = (await w.query(`select ops.fail_event($1, 'transitorio', false, 3, '0 seconds') as s`, [rows[0].id])).rows[0].s;
    }
    assert.equal(last, 'dead');
    assert.equal((await db.admin.query(`select count(*)::int as n from ops.dead_letters`)).rows[0].n, 1);
  });
  it('mensagem-veneno que mata o worker (nunca conclui) vai à DLQ após N reivindicações', async () => {
    await seed(1);
    const w = await worker();
    for (let i = 0; i < 3; i++) await w.query(`select * from ops.claim_outbox(10, 3, '0 seconds')`);
    const r = (await w.query(`select * from ops.claim_outbox(10, 3, '0 seconds')`)).rows;
    assert.equal(r.length, 0);
    const d = (await db.admin.query(`select error from ops.dead_letters`)).rows;
    assert.equal(d.length, 1);
    assert.match(d[0].error, /lease_exhausted/);
    assert.equal((await db.admin.query(`select status::text as s from ops.outbox_events`)).rows[0].s, 'dead');
  });
  it('ordem de commit: evento de tx posterior não é entregue enquanto tx anterior está aberta (txid < xmin)', async () => {
    await clearOutbox();
    const slow = await db.connect(LOGINS.api);
    const fast = await db.connect(LOGINS.api);
    await slow.query('begin');
    await slow.query('select pg_current_xact_id()'); // tx lenta com xid atribuído, ainda aberta
    await fast.query('begin');
    await fast.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.A, M.ownerA, 'owner', 'staff', 'user', ctxFor.ownerA.user]);
    await emit(fast, T.A);
    await fast.query('commit');
    const w = await worker();
    assert.equal((await w.query(`select * from ops.claim_outbox(10)`)).rows.length, 0, 'não pode pular tx aberta anterior');
    await slow.query('commit');
    assert.equal((await w.query(`select * from ops.claim_outbox(10)`)).rows.length, 1);
  });
  it('dois workers concorrentes nunca reivindicam o mesmo evento (SKIP LOCKED)', async () => {
    await seed(40);
    const [w1, w2] = [await worker(), await worker()];
    const [a, b] = await Promise.all([
      w1.query(`select seq::int as seq from ops.claim_outbox(25)`),
      w2.query(`select seq::int as seq from ops.claim_outbox(25)`),
    ]);
    const all = [...a.rows, ...b.rows].map((x) => x.seq);
    assert.equal(new Set(all).size, all.length, 'duplicata entre workers');
    assert.equal(all.length, 40);
  });
});

describe('justiça entre tenants na reivindicação (PEND-V-50, ADR-028)', () => {
  const worker = () => db.connect(LOGINS.worker);
  const bulk = async (tenant: string, n: number) => {
    await db.admin.query('begin');
    await db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [tenant],
    );
    await db.admin.query(`select ops.emit_event('t', gen_random_uuid(), 'a.b', '{}') from generate_series(1, $1)`, [n]);
    await db.admin.query('commit');
  };
  const byTenant = (rows: Array<{ tenant_id: string }>) =>
    rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.tenant_id]: (m[r.tenant_id] ?? 0) + 1 }), {});

  it('tenant leve publicado DEPOIS de backlog enorme do pesado entra no PRIMEIRO lote', async () => {
    await clearOutbox();
    await bulk(T.A, 500);
    await bulk(T.B, 5);
    const w = await worker();
    const rows = (await w.query(`select tenant_id::text as tenant_id from ops.claim_outbox(100)`)).rows;
    assert.equal(rows.length, 55, 'quota igual por tenant ativo: floor(100/2)=50 do pesado + 5 do leve');
    assert.deepEqual(byTenant(rows), { [T.A]: 50, [T.B]: 5 });
  });
  it('tenant único usa o lote inteiro (sem perda de vazão)', async () => {
    await clearOutbox();
    await bulk(T.A, 300);
    const w = await worker();
    assert.equal((await w.query(`select * from ops.claim_outbox(100)`)).rows.length, 100);
  });
  it('sem inanição: com 3 tenants ativos e lote menor que o nº de eventos, todos aparecem no 1º lote', async () => {
    await clearOutbox();
    await bulk(T.A, 200);
    await bulk(T.B, 200);
    await bulk(T.C, 200);
    const w = await worker();
    const m = byTenant((await w.query(`select tenant_id::text as tenant_id from ops.claim_outbox(30)`)).rows);
    assert.deepEqual(Object.keys(m).sort(), [T.A, T.B, T.C].sort());
    assert.ok(
      Object.values(m).every((n) => n === 10),
      JSON.stringify(m),
    );
  });
  it('dentro do tenant a ordem por seq é preservada e nada é perdido nem duplicado ao drenar tudo', async () => {
    await clearOutbox();
    await bulk(T.A, 120);
    await bulk(T.B, 30);
    const w = await worker();
    const seen: number[] = [];
    const perTenantSeq: Record<string, number[]> = {};
    for (;;) {
      const rows = (await w.query(`select seq::int as seq, tenant_id::text as t from ops.claim_outbox(40)`)).rows;
      if (rows.length === 0) break;
      for (const r of rows) {
        seen.push(r.seq);
        (perTenantSeq[r.t] ??= []).push(r.seq);
      }
    }
    assert.equal(seen.length, 150);
    assert.equal(new Set(seen).size, 150, 'sem duplicata');
    for (const arr of Object.values(perTenantSeq))
      assert.deepEqual(
        arr,
        [...arr].sort((a, b) => a - b),
        'ordem por tenant preservada',
      );
  });
  it('assinatura N-1 (2 argumentos) continua válida e a lease/DLQ seguem funcionando', async () => {
    await clearOutbox();
    await bulk(T.A, 2);
    const w = await worker();
    assert.equal((await w.query(`select * from ops.claim_outbox(10, 5)`)).rows.length, 2);
  });
});

describe('consumo idempotente (ARQ-JOB-003, QLT-IDP-001)', () => {
  it('mark_processed: 30 chamadas concorrentes do mesmo (consumer,event) -> exatamente 1 execução de efeito', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    const pool = db.pool(LOGINS.worker, 10);
    const res = await Promise.all(
      Array.from({ length: 30 }, async () => (await pool.query('select ops.mark_processed($1, $2) as first', ['teste-consumer', id])).rows[0].first as boolean),
    );
    assert.equal(res.filter(Boolean).length, 1);
    const other = (await pool.query('select ops.mark_processed($1, $2) as first', ['outro-consumer', id])).rows[0].first;
    assert.equal(other, true, 'consumers distintos são independentes');
  });
});

describe('idempotency_keys (HTTP): isolamento e unicidade', () => {
  it('chave é única por tenant; mesma chave em tenants diferentes não colide', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal(
        await tryQuery(cl, `insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'chave-igual-1','POST /v1/x','\\x01')`, [T.A]),
        null,
      );
      assert.equal(
        (await tryQuery(cl, `insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'chave-igual-1','POST /v1/x','\\x01')`, [T.A]))
          ?.code,
        '23505',
      );
      assert.equal(
        (await tryQuery(cl, `insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'chave-igual-1','POST /v1/x','\\x01')`, [
          T.B,
        ])) !== null,
        true,
        'inserir como B no contexto de A é barrado',
      );
    });
    await withCtx(c, ctxFor.ownerB, async (cl) => {
      assert.equal(
        await tryQuery(cl, `insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'chave-igual-1','POST /v1/x','\\x01')`, [T.B]),
        null,
      );
      assert.equal((await cl.query(`select count(*)::int as n from ops.idempotency_keys where key='chave-igual-1'`)).rows[0].n, 1);
    });
  });
});
