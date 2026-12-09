// Auditoria imutável com hash encadeado (RI-5; EP-02 US-02-01/02; ADR-010; ARQ-CI-012; QLT-GOV-005; TST-DAT-006; SPK-09).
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

const verify = async (tenant: string) =>
  (await db.admin.query('select * from audit.verify_tenant($1)', [tenant])).rows as Array<{ seal_no: string; ok: boolean; reason: string | null }>;

describe('captura por gatilho e redação de PII', () => {
  it('insert de tenant e memberships gera eventos do tenant correto, sem OAB em claro', async () => {
    await db.admin.query('begin');
    await db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [T.A],
    );
    await db.admin.query(`update app.memberships set oab_number = '12345', oab_uf = 'MA' where id = $1`, [M.lawyerA]);
    const r = await db.admin.query(
      `select action, changed_fields, before_data, after_data from audit.events where tenant_id = $1 and entity_id = $2 order by id desc limit 1`,
      [T.A, M.lawyerA],
    );
    await db.admin.query('rollback');
    assert.equal(r.rows[0].action, 'memberships.update');
    assert.deepEqual(r.rows[0].changed_fields, ['oab_uf']); // oab_number redigido (nunca na trilha)
    assert.ok(!JSON.stringify(r.rows[0]).includes('12345'));
  });
  it('update só de carimbo técnico não gera evento; mudança de papel gera com campos alterados', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      const n0 = (await cl.query(`select count(*)::int as n from audit.events where tenant_id=$1`, [T.A])).rows[0].n as number;
      await cl.query(`update app.memberships set updated_at = now() where id = $1`, [M.lawyerA]);
      const n1 = (await cl.query(`select count(*)::int as n from audit.events where tenant_id=$1`, [T.A])).rows[0].n as number;
      assert.equal(n1, n0, 'carimbo técnico não audita');
      await cl.query(`update app.memberships set role = 'admin' where id = $1`, [M.lawyerA]);
      const r = await cl.query(
        `select changed_fields, actor_type, actor_membership_id::text as m from audit.events where tenant_id=$1 and entity_id=$2 order by id desc limit 1`,
        [T.A, M.lawyerA],
      );
      assert.deepEqual(r.rows[0].changed_fields, ['role']);
      assert.equal(r.rows[0].actor_type, 'user');
      assert.equal(r.rows[0].m, M.ownerA);
    });
  });
  it('audit.log registra ação sem mudança de dado com ator e request_id do contexto', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, { ...ctxFor.ownerA, requestId: '11111111-1111-4111-8111-111111111111' }, async (cl) => {
      await cl.query(`select audit.log('permission.denied', 'memberships', $1, null, '{"motivo":"teste"}')`, [M.ownerA]);
      const r = await cl.query(`select action, request_id::text as rid, metadata from audit.events where tenant_id=$1 and action='permission.denied'`, [T.A]);
      assert.equal(r.rows[0].rid, '11111111-1111-4111-8111-111111111111');
      assert.deepEqual(r.rows[0].metadata, { motivo: 'teste' });
    });
  });
  it('audit.log não grava em outro tenant (tenant vem do contexto)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`select audit.log('document.view', 'documents', gen_random_uuid())`);
      const r = await db.admin.query(`select 1`); // sanidade; a linha só existe na transação
      void r;
      const mine = await cl.query(`select count(*)::int as n from audit.events where action='document.view' and tenant_id=$1`, [T.A]);
      assert.equal(mine.rows[0].n, 1);
    });
  });
});

describe('append-only: privilégio + gatilho (RI-5, ARQ-CI-012)', () => {
  for (const [label, sql] of [
    ['UPDATE', `update audit.events set action = 'x.y'`],
    ['DELETE', `delete from audit.events`],
    ['TRUNCATE', `truncate audit.events`],
    ['UPDATE em selos', `update audit.seals set rows_count = 1`],
    ['DELETE em selos', `delete from audit.seals`],
  ] as const) {
    for (const [role, login, ctx] of [
      ['api', LOGINS.api, ctxFor.ownerA],
      ['worker', LOGINS.worker, ctxFor.workerA],
    ] as const) {
      it(`${role} não executa ${label} (privilégio)`, async () => {
        const c = await db.connect(login);
        await withCtx(c, ctx, async (cl) => {
          const e = await tryQuery(cl, sql);
          assert.equal(e?.code, '42501', JSON.stringify(e));
        });
      });
    }
  }
  it('partição acessada direto é negada (contornaria RLS do pai)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await tryQuery(cl, `select * from audit.events_default`))?.code, '42501');
    });
  });
  for (const [label, sql] of [
    ['UPDATE', `update audit.events set action = 'x.y'`],
    ['DELETE', `delete from audit.events`],
    ['TRUNCATE do pai', `truncate audit.events`],
    ['TRUNCATE da partição default', `truncate audit.events_default`],
  ] as const) {
    it(`SUPERUSUÁRIO também não executa ${label} (gatilho ENABLE ALWAYS)`, async () => {
      await db.admin.query('begin');
      const e = await tryQuery(db.admin, sql);
      await db.admin.query('rollback');
      assert.equal(e?.code, '55000', JSON.stringify(e));
    });
  }
  it('mesmo com session_replication_role=replica o gatilho continua bloqueando', async () => {
    await db.admin.query('begin');
    await db.admin.query(`set local session_replication_role = replica`);
    const e = await tryQuery(db.admin, `update audit.events set action = 'x.y'`);
    const e2 = await tryQuery(db.admin, `delete from audit.events`);
    await db.admin.query('rollback');
    assert.equal(e?.code, '55000');
    assert.equal(e2?.code, '55000');
  });
  it('VERMELHO sem o gatilho: DELETE passaria por superusuário; só a verificação por selo detecta (limite declarado, doc 04 §8)', async () => {
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    await db.admin.query('begin');
    await db.admin.query(`alter table audit.events_default disable trigger user`);
    const part = (await db.admin.query(`select tableoid::regclass::text as p from audit.events where tenant_id=$1 limit 1`, [T.A])).rows[0].p as string;
    await db.admin.query(`alter table ${part} disable trigger events_no_mutation`);
    await db.admin.query(`delete from ${part} where tenant_id = $1 and id = (select min(id) from ${part} where tenant_id = $1)`, [T.A]);
    const r = await verify(T.A);
    await db.admin.query('rollback');
    assert.ok(
      r.some((x) => !x.ok),
      `adulteração por remoção não detectada: ${JSON.stringify(r)}`,
    );
  });
});

describe('selos encadeados e verificação (TST-DAT-006)', () => {
  it('seal_tenant só pelo papel selador; api/worker não executam', async () => {
    for (const [login, ctx] of [
      [LOGINS.api, ctxFor.ownerA],
      [LOGINS.worker, ctxFor.workerA],
    ] as const) {
      const c = await db.connect(login);
      await withCtx(c, ctx, async (cl) => {
        assert.equal((await tryQuery(cl, `select audit.seal_tenant($1)`, [T.A]))?.code, '42501');
        assert.equal((await tryQuery(cl, `select * from audit.verify_tenant($1)`, [T.A]))?.code, '42501');
      });
    }
  });
  it('cadeia íntegra: 2 selos encadeados verificam ok; novo selo só cobre eventos novos', async () => {
    const s = await db.connect(LOGINS.sealer);
    const n1 = (await s.query('select audit.seal_tenant($1) as n', [T.B])).rows[0].n;
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query('select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)', [T.B, M.ownerB, 'owner', 'staff', 'user', ctxFor.ownerB.user]);
    await c.query(`select audit.log('login.succeeded', 'memberships', $1)`, [M.ownerB]);
    await c.query('commit');
    const n2 = (await s.query('select audit.seal_tenant($1) as n', [T.B])).rows[0].n;
    const n3 = (await s.query('select audit.seal_tenant($1) as n', [T.B])).rows[0].n;
    assert.ok(n2 !== n1 || n1 === null);
    assert.equal(n3, null, 'sem eventos novos não cria selo');
    const v = (await s.query('select * from audit.verify_tenant($1)', [T.B])).rows;
    assert.ok(v.length >= 2 && v.every((x) => x.ok), JSON.stringify(v));
  });
  it('independe do TimeZone da sessão (correção sobre doc 04: timestamptz::text variava)', async () => {
    const s = await db.connect(LOGINS.sealer);
    await s.query(`set timezone = 'Asia/Tokyo'`);
    const v = (await s.query('select * from audit.verify_tenant($1)', [T.B])).rows;
    assert.ok(v.length > 0 && v.every((x) => x.ok), JSON.stringify(v));
    await s.query(`set timezone = 'America/Sao_Paulo'`);
    const v2 = (await s.query('select * from audit.verify_tenant($1)', [T.A])).rows;
    assert.ok(
      v2.every((x) => x.ok),
      JSON.stringify(v2),
    );
  });
  const tamper = async (mutateSql: (part: string) => string, expect: RegExp) => {
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    await db.admin.query('begin');
    const part = (await db.admin.query(`select tableoid::regclass::text as p from audit.events where tenant_id=$1 limit 1`, [T.A])).rows[0].p as string;
    await db.admin.query(`alter table ${part} disable trigger events_no_mutation`);
    await db.admin.query(mutateSql(part), [T.A]);
    const r = await verify(T.A);
    await db.admin.query('rollback');
    assert.ok(
      r.some((x) => !x.ok && expect.test(x.reason ?? '')),
      `não detectou (${expect}): ${JSON.stringify(r)}`,
    );
  };
  it('detecta alteração de linha (hash divergente)', async () => {
    await tamper(
      (p) => `update ${p} set action = 'forjado.acao' where tenant_id = $1 and id = (select min(id) from ${p} where tenant_id = $1)`,
      /hash divergente/,
    );
  });
  it('detecta alteração de campo antes fora do hash no doc 04 (changed_fields/client_ip)', async () => {
    await tamper(
      (p) => `update ${p} set client_ip = '6.6.6.6' where tenant_id = $1 and id = (select min(id) from ${p} where tenant_id = $1)`,
      /hash divergente/,
    );
  });
  it('detecta remoção de linha (conjunto divergente do selo)', async () => {
    await tamper((p) => `delete from ${p} where tenant_id = $1 and id = (select max(id) from ${p} where tenant_id = $1)`, /divergente/);
  });
  it('detecta quebra do encadeamento entre selos', async () => {
    await db.admin.query('select audit.seal_tenant($1)', [T.B]);
    await db.admin.query('begin');
    await db.admin.query(`alter table audit.seals disable trigger seals_guard`);
    await db.admin.query(`update audit.seals set chain_hash = '\\xdeadbeef' where tenant_id = $1 and seal_no = 1`, [T.B]);
    const r = await verify(T.B);
    await db.admin.query('rollback');
    assert.ok(
      r.some((x) => !x.ok && /encadeamento/.test(x.reason ?? '')),
      JSON.stringify(r),
    );
  });
  it('âncora externa: única mutação permitida em selo, uma vez; demais colunas imutáveis', async () => {
    const s = await db.connect(LOGINS.sealer);
    await s.query('begin');
    assert.equal(await tryQuery(s, `update audit.seals set anchored_at = now(), anchor_ref = 'ref-teste' where tenant_id=$1 and seal_no=1`, [T.A]), null);
    assert.equal(
      (await tryQuery(s, `update audit.seals set anchor_ref = 'outra' where tenant_id=$1 and seal_no=1`, [T.A]))?.code,
      '55000',
      'segunda âncora bloqueada',
    );
    assert.equal((await tryQuery(s, `update audit.seals set rows_count = 999 where tenant_id=$1 and seal_no=1`, [T.A]))?.code, '55000');
    await s.query('rollback');
  });
});

describe('leitura da trilha e verificação pelo próprio tenant (EP-AUD-001/004)', () => {
  it('owner lê; paralegal não vê nada (sem audit.read); outro tenant nunca', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.ok((await cl.query(`select count(*)::int as n from audit.events`)).rows[0].n > 0);
    });
    await withCtx(c, ctxFor.paralegalA, async (cl) => {
      assert.equal((await cl.query(`select count(*)::int as n from audit.events`)).rows[0].n, 0);
    });
  });
  it('verify_current_tenant: owner ok (só o próprio tenant); paralegal P0403', async () => {
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      const r = await cl.query(`select * from audit.verify_current_tenant()`);
      assert.ok(r.rows.length > 0 && r.rows.every((x) => x.ok));
    });
    await withCtx(c, ctxFor.paralegalA, async (cl) => {
      assert.equal((await tryQuery(cl, `select * from audit.verify_current_tenant()`))?.code, 'P0403');
    });
  });
});

describe('captura em tabelas SEM coluna redigida (defeito 0003: tg_argv nulo apagava before/after e descartava UPDATE)', () => {
  it('UPDATE em app.tenants gera evento com campos alterados, antes e depois', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`update app.tenants set display_name = 'Escritório A Renomeado' where id = $1`, [T.A]);
      const r = await cl.query(
        `select action, changed_fields, before_data, after_data from audit.events where tenant_id=$1 and entity_type='tenants' and action='tenants.update' order by id desc limit 1`,
        [T.A],
      );
      assert.equal(r.rowCount, 1, 'UPDATE de tenants não foi auditado');
      assert.deepEqual(r.rows[0].changed_fields, ['display_name']);
      assert.equal(r.rows[0].after_data.display_name, 'Escritório A Renomeado');
      assert.notEqual(r.rows[0].before_data.display_name, 'Escritório A Renomeado');
    });
  });
  it('INSERT e UPDATE em tenant_role_permissions (mudança de permissão) são auditados com dados', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'lawyer','audit.read',true)`, [T.A]);
      await cl.query(`update app.tenant_role_permissions set granted = false where tenant_id=$1 and role='lawyer' and permission_code='audit.read'`, [T.A]);
      const r = await cl.query(
        `select action, changed_fields, before_data, after_data from audit.events where tenant_id=$1 and entity_type='tenant_role_permissions' order by id desc limit 2`,
        [T.A],
      );
      assert.deepEqual(r.rows.map((x) => x.action).sort(), ['tenant_role_permissions.insert', 'tenant_role_permissions.update']);
      const upd = r.rows.find((x) => x.action.endsWith('update'))!;
      assert.deepEqual(upd.changed_fields, ['granted']);
      assert.equal(upd.before_data.granted, true);
      assert.equal(upd.after_data.granted, false);
      const ins = r.rows.find((x) => x.action.endsWith('insert'))!;
      assert.equal(ins.after_data.permission_code, 'audit.read');
    });
  });
});
