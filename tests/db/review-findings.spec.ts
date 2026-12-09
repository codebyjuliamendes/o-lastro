// Achados das revisões independentes (migração 0012/0013/0014): RI-5 proveniência da trilha, RLS da fila, escrita por política, e-mail único.
// Refs: ARQ-CI-012, RI-5, RI-7, ARQ-DLQ-*, SEC-CI-001.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, ctxFor, LOGINS, M, seedFixtures, T, tryQuery, U, withCtx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const INS = `insert into audit.events (tenant_id, occurred_at, txid, actor_type, actor_user_id, actor_membership_id, request_id, action, entity_type)
             values ($1, $2, '1'::xid8, $3, $4, $5, $6, 'forged.event', 'canary') returning id`;

describe('RI-5: proveniência de audit.events não é forjável por runtime (ARQ-CI-012)', () => {
  it('occurred_at distante do relógio do servidor é recusado (P0403)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await tryQuery(cl, INS, [T.A, '2001-01-01T00:00:00Z', 'user', U.ownerA, M.ownerA, null]))?.code, 'P0403');
    });
  });
  it('INSERT direto com txid/ator/request_id forjados (e occurred_at na janela) grava os valores do CONTEXTO e do relógio do servidor', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      const r = await cl.query(INS, [T.A, new Date().toISOString(), 'system', U.ownerB, M.ownerB, '99999999-9999-4999-8999-999999999999']);
      const row = (
        await cl.query(
          `select actor_type::text a, actor_user_id::text u, actor_membership_id::text m, request_id::text r, occurred_at > now() - interval '1 minute' as fresh,
                  txid = pg_current_xact_id() as mine from audit.events where id = $1`,
          [r.rows[0].id],
        )
      ).rows[0];
      assert.deepEqual(row, {
        a: 'user',
        u: U.ownerA,
        m: M.ownerA,
        r: ctxFor.ownerA.requestId ?? '00000000-0000-4000-8000-000000000001',
        fresh: true,
        mine: true,
      });
    });
  });
  it('tenant divergente do contexto e inserção sem contexto são recusadas (P0403/42501)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      const e = await tryQuery(cl, INS, [T.B, '2001-01-01T00:00:00Z', 'user', U.ownerA, M.ownerA, null]);
      assert.ok(e && (e.code === 'P0403' || e.code === '42501'), JSON.stringify(e));
    });
    await c.query('begin');
    const e2 = await tryQuery(c, INS, [T.A, '2001-01-01T00:00:00Z', 'user', U.ownerA, M.ownerA, null]);
    await c.query('rollback');
    assert.ok(e2 && (e2.code === 'P0403' || e2.code === '42501'), JSON.stringify(e2));
  });
  it('worker/IA grava como o ator do CONTEXTO (ai), nunca como humano', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select app.begin_request($1,null,null,'system','ai',null,null,null,null)`, [T.A]);
    await w.query(INS.replace(' returning id', '').replace("'forged.event'", "'forged.worker'"), [
      T.A,
      new Date().toISOString(),
      'user',
      U.ownerA,
      M.ownerA,
      null,
    ]);
    await w.query('commit');
    const a = (await db.admin.query(`select actor_type::text a, actor_membership_id m from audit.events where action = 'forged.worker'`)).rows[0];
    assert.deepEqual(a, { a: 'ai', m: null });
  });
});

describe('RLS da fila (achado 4) e funções DEFINER (achado 13)', () => {
  it('runtime não lê nem escreve ops.outbox_events/processed_events/dead_letters (42501), mesmo com contexto', async () => {
    for (const login of [LOGINS.api, LOGINS.worker]) {
      const c = await db.connect(login);
      await withCtx(c, login === LOGINS.api ? ctxFor.ownerA : ctxFor.workerA, async (cl) => {
        for (const t of ['ops.outbox_events', 'ops.processed_events', 'ops.dead_letters'])
          assert.equal((await tryQuery(cl, `select count(*) from ${t}`))?.code, '42501', `${login} leu ${t}`);
      });
    }
  });
  it('funções de fila continuam operando como ops_owner (RLS com política só para ele) e validam o tenant', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.A]);
    const ev = (await w.query(`select ops.emit_event('tenant', $1, 'tenant.updated', '{}'::jsonb) as e`, [T.A])).rows[0].e as string;
    assert.equal((await w.query(`select ops.mark_processed('c1', $1) as f`, [ev])).rows[0].f, true);
    await w.query('commit');
    // outro tenant (B) não marca nem falha/conclui evento de A
    await w.query('begin');
    await w.query(`select app.begin_request($1,null,null,'system','system',null,null,null,null)`, [T.B]);
    assert.equal((await tryQuery(w, `select ops.mark_processed('c1', $1)`, [ev]))?.code, 'P0403');
    assert.equal((await tryQuery(w, `select ops.fail_event($1, 'x', true)`, [ev]))?.code, 'P0002');
    await w.query('rollback');
    const owner = await db.admin.query(`select r.rolname from pg_proc p join pg_roles r on r.oid = p.proowner where p.proname = 'emit_event'`);
    assert.equal(owner.rows[0].rolname, 'ops_owner');
  });
  it('last_error só guarda código de lista fechada (sem conteúdo livre)', async () => {
    const ev = await db.admin.query(`select event_id from ops.outbox_events where tenant_id = $1 limit 1`, [T.A]);
    const w = await db.connect(LOGINS.worker);
    await w.query(`select ops.fail_event($1, 'duplicate key value violates unique constraint "x" CPF 123', false)`, [ev.rows[0].event_id]);
    const le = await db.admin.query(`select last_error from ops.outbox_events where event_id = $1`, [ev.rows[0].event_id]);
    assert.equal(le.rows[0].last_error, 'handler_error');
  });
  it('claim_outbox recusa lote inválido', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    assert.equal((await tryQuery(w, `select * from ops.claim_outbox(0)`))?.code, '22023');
    await w.query('rollback');
  });
});

describe('escrita por política (achado 15) e e-mail único (achado 6)', () => {
  it('ator de IA (system/ai) não escreve em memberships/tenant_role_permissions nem cria perfil global', async () => {
    const w = await db.connect(LOGINS.api);
    await withCtx(w, { ...ctxFor.workerA }, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.memberships set status = 'suspended' where tenant_id = $1`, [T.A]))?.code ?? 'sem erro', 'sem erro');
      const n = (await cl.query(`select count(*)::int n from app.memberships where status = 'suspended' and tenant_id = $1`, [T.A])).rows[0].n;
      assert.equal(n, 0, 'ai suspendeu membro');
      assert.equal(
        (
          await tryQuery(cl, `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'viewer','audit.read',true)`, [
            T.A,
          ])
        )?.code,
        '42501',
      );
    });
    const p = await db.connect(LOGINS.api);
    await withCtx(p, ctxFor.paralegalA, async (cl) => {
      const e = await tryQuery(cl, `insert into app.user_profiles (user_id, email, full_name) values ('a0000000-0000-4000-8000-0000000000aa','x@y.test','X')`);
      assert.ok(e && ['42501', '23503'].includes(e.code ?? ''), JSON.stringify(e));
    });
  });
  it('user_profiles.email é UNIQUE', async () => {
    await db.admin.query('begin');
    await db.admin.query(`insert into auth.users (id, email) values ('a0000000-0000-4000-8000-0000000000bb','dup@a.test')`);
    const e = await tryQuery(
      db.admin,
      `insert into app.user_profiles (user_id, email, full_name) values ('a0000000-0000-4000-8000-0000000000bb','owner@a.test','Dup')`,
    );
    await db.admin.query('rollback');
    assert.equal(e?.code, '23505');
  });
});
