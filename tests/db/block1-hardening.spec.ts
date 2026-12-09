// Bloco 1 (PEND-V-74/V-75): token de posse de lease, case_parties.removed_by, fee_agreements.status enum, flag de humano (S1), last4 só cpf/cnpj (S5).
// Teste vermelho antes da migração 0031-0033. Refs: RI-1, RI-5, RI-7; ARQ-JOB-*.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, U, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});
const lawyerA: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user', user: U.lawyerA };

describe('token de posse da lease (PEND-V-74 item 14)', () => {
  const seed = async () => {
    await db.admin.query(`delete from ops.outbox_events; delete from ops.dead_letters; delete from ops.processed_events`);
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.A, M.ownerA, 'owner', 'staff', 'user', ctxFor.ownerA.user]);
    await c.query(`select ops.emit_event('tenant', $1, 'tenant.updated', '{"ref":"x"}'::jsonb)`, [T.A]);
    await c.query('commit');
  };
  it('worker que perdeu a posse (lease reivindicada por outro) não estende, não conclui e não falha o evento', async () => {
    await seed();
    const w = await db.connect(LOGINS.worker);
    const a = (await w.query(`select event_id, attempts from ops.claim_outbox(10, 5, '0 seconds')`)).rows[0];
    const b = (await w.query(`select event_id, attempts from ops.claim_outbox(10, 5, '30 seconds')`)).rows[0]; // lease expirada: outro worker assume
    assert.equal(a.event_id, b.event_id);
    assert.equal(b.attempts, a.attempts + 1);
    // dono antigo (token a.attempts)
    assert.equal((await w.query(`select ops.extend_lease($1, '30 seconds', $2) as r`, [a.event_id, a.attempts])).rows[0].r, false);
    await w.query(`select ops.complete_event($1, $2)`, [a.event_id, a.attempts]);
    await w.query(`select ops.fail_event($1, 'x', true, 5, '5 seconds', $2)`, [a.event_id, a.attempts]);
    let st = (await db.admin.query(`select status::text s from ops.outbox_events where event_id = $1`, [a.event_id])).rows[0].s;
    assert.notEqual(st, 'published');
    assert.notEqual(st, 'dead');
    assert.equal((await db.admin.query(`select count(*)::int n from ops.dead_letters`)).rows[0].n, 0);
    // dono atual
    assert.equal((await w.query(`select ops.extend_lease($1, '30 seconds', $2) as r`, [b.event_id, b.attempts])).rows[0].r, true);
    await w.query(`select ops.complete_event($1, $2)`, [b.event_id, b.attempts]);
    st = (await db.admin.query(`select status::text s from ops.outbox_events where event_id = $1`, [b.event_id])).rows[0].s;
    assert.equal(st, 'published');
  });
  it('funções com token só ao worker (EXECUTE revogado de PUBLIC)', async () => {
    const r = await db.admin.query(
      `select p.proname, has_function_privilege('public', p.oid, 'execute') as pub from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'ops' and p.proname in ('extend_lease','complete_event','fail_event') and p.pronargs in (3,2,6) and p.prosecdef`,
    );
    assert.ok(r.rowCount! >= 3);
    assert.ok(r.rows.every((x) => x.pub === false));
  });
});

describe('case_parties.removed_by (PEND-V-74 item 17)', () => {
  it('remover parte carimba removed_by com o usuário humano; coluna não é gravável direto; FK validada', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyerA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.case_parties set removed_by = '${M.ownerA}' where case_id = '${P1.A.kase}'`))?.code, '42501');
      await cl.query(`update app.case_parties set removed_at = now() where case_id = '${P1.A.kase}'`);
      const r = await cl.query(`select removed_by::text b from app.case_parties where case_id = '${P1.A.kase}'`);
      assert.equal(r.rows[0].b, M.lawyerA);
    });
    const f = await db.admin.query(
      `select convalidated from pg_constraint where conrelid = 'app.case_parties'::regclass and contype = 'f' and conname like '%removed_by%'`,
    );
    assert.equal(f.rowCount, 1);
    assert.equal(f.rows[0].convalidated, true);
  });
});

describe('fee_agreements.status enum (PEND-V-74 item 13)', () => {
  it('status é enum; valor fora da lista falha com 22P02', async () => {
    const t = (
      await db.admin.query(
        `select data_type, udt_name from information_schema.columns where table_schema='app' and table_name='fee_agreements' and column_name='status'`,
      )
    ).rows[0];
    assert.equal(t.udt_name, 'fee_status');
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.fee_agreements set status = 'invalido' where case_id = '${P1.A.kase}'`))?.code, '22P02');
      await cl.query(`update app.fee_agreements set status = 'completed' where case_id = '${P1.A.kase}'`);
    });
  });
});

describe('flag de humano em memberships (S1)', () => {
  it('membership marcada como não humana (principal de serviço) não passa em assert_human_staff, mesmo com actor_type user', async () => {
    await db.admin.query(`update app.memberships set is_human = false where id = '${M.paralegalA}'`);
    const c = await db.connect(LOGINS.api);
    const para: Ctx = { tenant: T.A, membership: M.paralegalA, role: 'paralegal', kind: 'staff', type: 'user', user: U.paralegalA };
    await withCtx(c, para, async (cl) => {
      assert.equal((await tryQuery(cl, `select app.assert_human_staff()`))?.code, 'P0403');
    });
    await db.admin.query(`update app.memberships set is_human = true where id = '${M.paralegalA}'`);
    await withCtx(c, para, async (cl) => {
      assert.equal(await tryQuery(cl, `select app.assert_human_staff()`), null);
    });
  });
  it('backend não altera is_human (gatilho)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.memberships set is_human = false where id = '${M.lawyerA}'`))?.code, 'P0403');
    });
  });
});

describe('last4 só para cpf/cnpj (S5)', () => {
  it('CHECK impede last4 de documento "other" (clients e parties)', async () => {
    await db.admin.query('begin');
    try {
      await db.admin.query('set local session_replication_role = replica');
      const e1 = await tryQuery(
        db.admin,
        `insert into app.clients (tenant_id, kind, name, document_kind, document_ciphertext, document_hmac, document_last4) values ('${T.A}','individual','X','other','\\x01','\\x02','1234')`,
      );
      assert.equal(e1?.code, '23514');
    } finally {
      await db.admin.query('rollback');
    }
    const r = await db.admin.query(
      `select conrelid::regclass::text t, convalidated from pg_constraint where conname in ('clients_last4_kind_check','parties_last4_kind_check')`,
    );
    assert.equal(r.rowCount, 2);
    assert.ok(r.rows.every((x) => x.convalidated));
  });
});
