// MOD-04 / ADR-005: outbox transacional, consumer idempotente, isolamento de tenant no worker, IA sem humano (ARQ-CI-007/011/013/016, ARQ-DLQ-*).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../src/shared/database';
import { RequestContext } from '../../src/shared/request-context';
import { OutboxPublisher } from '../../src/modules/jobs/outbox.publisher';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { DeterministicLlmGateway } from '../../src/modules/ai-gateway/deterministic-llm.double';
import { createTestDb, LOGINS, M, seedFixtures, T, TestDb, U } from '../support/pg';

let db: TestDb, api: Database, worker: Database;
const pub = new OutboxPublisher();
const ownerA: RequestContext = {
  tenantId: T.A,
  membershipId: M.ownerA,
  role: 'owner',
  kind: 'staff',
  type: 'user',
  userId: U.ownerA,
  contactId: null,
  requestId: '22222222-2222-4222-8222-222222222222',
  ip: null,
};

before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  api = new Database(db.pool(LOGINS.api));
  worker = new Database(db.pool(LOGINS.worker));
  await db.admin.query(`update ops.outbox_events set status='published'`); // limpa eventos-canário do seed
});
after(async () => db.dispose());
const status = async (id: string) => (await db.admin.query('select status::text s, attempts from ops.outbox_events where event_id=$1', [id])).rows[0];
const AGG = 'dddddddd-0000-4000-8000-000000000001';

describe('outbox transacional', () => {
  test('rollback do negócio descarta o evento; commit o grava com o tenant do contexto', async () => {
    const before = (await db.admin.query('select count(*)::int n from ops.outbox_events')).rows[0].n;
    await assert.rejects(
      api.inContext(ownerA, async (tx) => {
        await pub.publish(tx, 'case', AGG, 'case.created', { x: 1 });
        throw new Error('falha de negócio');
      }),
    );
    assert.equal((await db.admin.query('select count(*)::int n from ops.outbox_events')).rows[0].n, before);
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.created', { x: 1 }));
    const row = (await db.admin.query('select tenant_id, actor_type::text a from ops.outbox_events where event_id=$1', [id])).rows[0];
    assert.deepEqual([row.tenant_id, row.a], [T.A, 'user']);
  });
});

describe('consumer', () => {
  before(async () => {
    await db.admin.query(`update ops.outbox_events set status='published'`);
  }); // isola do evento do bloco anterior
  test('processa com contexto do tenant do evento (handler só enxerga o próprio tenant) e conclui', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.counted', { y: 2 }));
    const seen: number[] = [];
    const c = new JobConsumer(worker, 'counter').on('case.counted', async (ev, tx) => {
      assert.equal(ev.tenantId, T.A);
      seen.push((await tx.query<{ n: number }>('select count(*)::int n from app.memberships')).rows[0]!.n);
    });
    const r = await c.runOnce();
    assert.deepEqual(r, { done: 1, failed: 0, skipped: 0 });
    assert.deepEqual(seen, [3]); // A tem 3 membros; B (2) invisível
    assert.equal((await status(id)).s, 'published');
  });

  test('reentrega do mesmo evento ao mesmo consumer não repete o efeito (idempotência)', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.idem', {}));
    let calls = 0;
    const c = new JobConsumer(worker, 'idem').on('case.idem', async () => {
      calls++;
    });
    await c.runOnce();
    await db.admin.query(`update ops.outbox_events set status='pending', next_attempt_at=now() where event_id=$1`, [id]); // simula falha ao concluir
    const r = await c.runOnce();
    assert.equal(calls, 1);
    assert.equal(r.skipped, 1);
  });

  test('tenant do payload diferente do tenant do evento => erro permanente, handler NÃO roda, vai à DLQ (ARQ-CI-007)', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.forged', { tenant_id: T.B }));
    let ran = false;
    await new JobConsumer(worker, 'forged')
      .on('case.forged', async () => {
        ran = true;
      })
      .runOnce();
    assert.equal(ran, false);
    assert.equal((await status(id)).s, 'dead');
    const dl = await db.admin.query(`select tenant_id, error from ops.dead_letters where event_id=$1`, [id]);
    assert.equal(dl.rows[0].tenant_id, T.A);
    assert.match(dl.rows[0].error, /tenant_mismatch/);
  });

  test('falha transitória reagenda com backoff; esgotadas as tentativas vai à DLQ', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.flaky', {}));
    const c = new JobConsumer(worker, 'flaky', 2).on('case.flaky', async () => {
      throw new Error('indisponível');
    });
    await c.runOnce();
    const s1 = await status(id);
    assert.equal(s1.s, 'failed');
    const nxt = (await db.admin.query('select next_attempt_at > now() as fut from ops.outbox_events where event_id=$1', [id])).rows[0].fut;
    assert.equal(nxt, true);
    await db.admin.query(`update ops.outbox_events set next_attempt_at=now() where event_id=$1`, [id]);
    await c.runOnce();
    assert.equal((await status(id)).s, 'dead');
  });

  test('dois consumers concorrentes não processam o mesmo evento duas vezes (SKIP LOCKED)', async () => {
    for (let i = 0; i < 10; i++) await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'case.par', { i }));
    const seen: string[] = [];
    const mk = (n: string) =>
      new JobConsumer(worker, n).on('case.par', async (ev) => {
        seen.push(ev.eventId);
      });
    await Promise.all([mk('p1').runOnce(10), mk('p2').runOnce(10)]);
    assert.equal(seen.length, 10);
    assert.equal(new Set(seen).size, 10);
  });
});

describe('IA e worker (RI-1, ARQ-CI-011/013/016)', () => {
  test('login de worker não assume ator humano nem cliente; ator ai é permitido só como system', async () => {
    const humano: RequestContext = { ...ownerA };
    await assert.rejects(
      worker.inContext(humano, async () => undefined),
      /RI-1/,
    );
    const ai: RequestContext = {
      tenantId: T.A,
      membershipId: null,
      role: null,
      kind: 'system',
      type: 'ai',
      userId: null,
      contactId: null,
      requestId: '33333333-3333-4333-8333-333333333333',
      ip: null,
    };
    await worker.inContext(ai, async (tx) => {
      await tx.query('select 1');
    });
  });
  test('ator ai não passa a trava de humano no circuito (assert_human_staff) e não lê trilha', async () => {
    const ai: RequestContext = {
      tenantId: T.A,
      membershipId: null,
      role: null,
      kind: 'system',
      type: 'ai',
      userId: null,
      contactId: null,
      requestId: '44444444-4444-4444-8444-444444444444',
      ip: null,
    };
    await assert.rejects(worker.inContext(ai, (tx) => tx.query('select app.assert_human_staff()')));
  });
  test('LlmGateway: double determinístico, mesma entrada => mesma saída, sem provedor externo', async () => {
    const g = new DeterministicLlmGateway();
    const req = { tenantId: T.A, purpose: 'resumo', promptRef: 'p@1', input: { a: 1 }, aiRunId: '55555555-5555-4555-8555-555555555555' };
    const a = await g.complete(req),
      b = await g.complete(req);
    assert.deepEqual(a, b);
    assert.equal(a.model, 'deterministic-double');
    assert.notDeepEqual((await g.complete({ ...req, input: { a: 2 } })).output, a.output);
  });
});

describe('lease e heartbeat do consumer (PEND-V-59: fila com timeout/heartbeat)', () => {
  before(async () => {
    await db.admin.query(`update ops.outbox_events set status='published'`);
  });
  test('handler lento NÃO é reivindicado de novo enquanto o heartbeat renova a lease (lease 600ms, handler 1,3s)', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'slow.event', { z: 1 }));
    let runs = 0;
    const slow = new JobConsumer(worker, 'slow', 5, 2_000, 600).on('slow.event', async () => {
      runs++;
      await new Promise((r) => setTimeout(r, 1_300));
    });
    const first = slow.runOnce(10);
    await new Promise((r) => setTimeout(r, 900)); // lease original (600ms) já expirou; o heartbeat (a cada 200ms) deve tê-la renovado
    const other = new JobConsumer(worker, 'slow2', 5, 2_000, 600).on('slow.event', async () => void runs++);
    const stolen = await other.runOnce(10);
    assert.equal(stolen.done + stolen.skipped + stolen.failed, 0, 'segundo worker não deve receber o evento em andamento');
    const r = await first;
    assert.equal(r.done, 1);
    assert.equal(runs, 1);
    assert.equal((await status(id)).s, 'published');
  });
  test('sem heartbeat (worker morto) a lease expira e o evento volta (reaper)', async () => {
    const id = await api.inContext(ownerA, (tx) => pub.publish(tx, 'case', AGG, 'dead.worker', { z: 2 }));
    await worker.bare((c) => c.query(`select * from ops.claim_outbox(10, 5, interval '300 milliseconds')`)); // reivindica e "morre"
    assert.equal((await status(id)).attempts, 1);
    await new Promise((r) => setTimeout(r, 450));
    const again = await worker.bare((c) => c.query(`select event_id from ops.claim_outbox(10, 5, interval '30 seconds')`));
    assert.ok(again.rows.some((x: { event_id: string }) => x.event_id === id));
  });
  test('configuração incoerente (lease < 300ms ou timeout <= 0) é recusada na construção', () => {
    assert.throws(() => new JobConsumer(worker, 'x', 5, 30_000, 100));
    assert.throws(() => new JobConsumer(worker, 'y', 5, 0));
  });
});
