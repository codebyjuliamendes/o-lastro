// PEND-V-59 (a)(b): timeouts por papel e job de partição da trilha. Refs: ARQ-JOB-*, RI-5, ENV-TMO-001.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AuditPartitionJob } from '../../src/modules/audit/partition-maintenance.job';
import { Database } from '../../src/shared/database';
import { createTestDb, LOGINS, M, seedFixtures, T, tryQuery, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

describe('timeouts por papel (PEND-V-59a)', () => {
  it('papéis de grupo de runtime e logins trazem idle_in_transaction/statement/lock timeout', async () => {
    const r = await db.admin.query(
      `select r.rolname, s.setconfig from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
        where r.rolname in ('app_backend','app_worker','audit_sealer','api_login','worker_login','sealer_login')`,
    );
    assert.equal(r.rows.length, 6);
    for (const x of r.rows as Array<{ rolname: string; setconfig: string[] }>)
      for (const k of ['idle_in_transaction_session_timeout', 'statement_timeout', 'lock_timeout'])
        assert.ok(
          x.setconfig.some((c) => c.startsWith(`${k}=`)),
          `${x.rolname} sem ${k}`,
        );
  });
  it('uma conexão nova do login da API nasce com os limites; Database.inContext os reforça por transação', async () => {
    const c = await db.connect(LOGINS.api);
    assert.equal((await c.query('show idle_in_transaction_session_timeout')).rows[0].idle_in_transaction_session_timeout, '15s');
    const d = new Database(db.pool(LOGINS.api), { statementTimeout: '7s', idleInTransactionTimeout: '9s' });
    const got = await d.inContext(
      {
        tenantId: T.A,
        membershipId: M.ownerA,
        role: 'owner',
        kind: 'staff',
        type: 'user',
        userId: null,
        contactId: null,
        requestId: '33333333-3333-4333-8333-333333333333',
        ip: null,
      },
      async (tx) =>
        (await tx.query<{ a: string; b: string }>(`select current_setting('statement_timeout') a, current_setting('idle_in_transaction_session_timeout') b`))
          .rows[0],
    );
    assert.deepEqual(got, { a: '7s', b: '9s' });
  });
  it('transação ociosa é encerrada e libera o horizonte da fila/selagem (mecanismo; limite encurtado para o teste)', async () => {
    const idle = await db.connect(LOGINS.api);
    idle.on('error', () => undefined);
    await idle.query('begin');
    await idle.query(`set local idle_in_transaction_session_timeout = '1s'`);
    await idle.query('select pg_current_xact_id()'); // segura o xmin
    await new Promise((r) => setTimeout(r, 2500));
    const still = await db.admin.query(`select count(*)::int n from pg_stat_activity where usename = 'api_login' and state = 'idle in transaction'`);
    assert.equal(still.rows[0].n, 0);
  });
});

describe('job da partição da trilha (PEND-V-59b)', () => {
  it('worker cria as partições faltantes; segunda execução não cria nada (idempotente); API não executa', async () => {
    const job = new AuditPartitionJob(new Database(db.pool(LOGINS.worker)));
    const a = await job.runOnce(3);
    const b = await job.runOnce(3);
    assert.equal(b.created, 0);
    assert.equal(a.defaultRows, 0);
    const api = await db.connect(LOGINS.api);
    await api.query('begin');
    assert.equal((await tryQuery(api, 'select audit.ensure_partitions(1)'))?.code, '42501');
    assert.equal((await tryQuery(api, 'select audit.default_partition_rows()'))?.code, '42501');
  });
  it('mês ausente com linha já na DEFAULT: falha com mensagem clara (não cria partição sobreposta) e a saúde acusa a linha', async () => {
    await db.admin.query(
      `insert into audit.events (tenant_id, actor_type, action, entity_type, occurred_at)
       values ($1, 'system', 'test.default_row', 'canary', date_trunc('month', now()) + interval '8 months 3 days')`,
      [T.A],
    );
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    const e = await tryQuery(w, 'select audit.ensure_partitions(12)');
    assert.equal(e?.code, '55000');
    assert.match(e?.message ?? '', /DEFAULT já guarda linhas/);
    const rows = await new AuditPartitionJob(new Database(db.pool(LOGINS.worker))).runOnce(3);
    assert.equal(rows.defaultRows, 1);
  });
});
