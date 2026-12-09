// Tenancy e permissões (MOD-01/02; EP-01 US-01-02; P-DAT-1 via expand; piso técnico RI-1/RI-4).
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

describe('P-DAT-1: jurisdição/seccional é atributo do tenant (expand)', () => {
  it('coluna existe, nula por padrão (fase expandir) e aceita UF válida', async () => {
    const r = await db.admin.query(
      `select is_nullable from information_schema.columns where table_schema='app' and table_name='tenants' and column_name='oab_seccional_uf'`,
    );
    assert.equal(r.rows[0].is_nullable, 'YES');
    const a = await db.connect(LOGINS.api);
    await withCtx(a, ctxFor.ownerA, async (c) => {
      assert.equal(await tryQuery(c, `update app.tenants set oab_seccional_uf = 'MA' where id = $1`, [T.A]), null);
      assert.equal(await tryQuery(c, `update app.tenants set oab_seccional_uf = null where id = $1`, [T.A]), null);
    });
  });
  it('rejeita UF inexistente (constraint validada)', async () => {
    const a = await db.connect(LOGINS.api);
    await withCtx(a, ctxFor.ownerA, async (c) => {
      assert.equal((await tryQuery(c, `update app.tenants set oab_seccional_uf = 'XX' where id = $1`, [T.A]))?.code, '23514');
      assert.equal((await tryQuery(c, `update app.tenants set oab_seccional_uf = 'ma' where id = $1`, [T.A]))?.code, '23514');
    });
    const v = await db.admin.query(`select convalidated from pg_constraint where conname='tenants_oab_seccional_uf_ck'`);
    assert.equal(v.rows[0].convalidated, true);
  });
  it('seccional por tenant é independente (A=MA, B=RJ): regra por UF não é constante global', async () => {
    const r = await db.admin.query(`select id, oab_seccional_uf from app.tenants where id in ($1,$2) order by id`, [T.A, T.B]);
    assert.deepEqual(
      r.rows.map((x) => x.oab_seccional_uf),
      ['MA', 'RJ'],
    );
  });
});

describe('matriz de permissões (MOD-02, US-01-02)', () => {
  const perm = async (ctx: typeof ctxFor.ownerA, code: string) => {
    const c = await db.connect(LOGINS.api);
    return withCtx(c, ctx, async (cl) => (await cl.query('select app.has_permission($1) as p', [code])).rows[0].p as boolean);
  };
  it('owner tem member.manage; paralegal não (negar por padrão)', async () => {
    assert.equal(await perm(ctxFor.ownerA, 'member.manage'), true);
    assert.equal(await perm(ctxFor.paralegalA, 'member.manage'), false);
    assert.equal(await perm(ctxFor.paralegalA, 'permissao.inexistente'), false);
  });
  it('override por tenant revoga permissão padrão e vale só naquele tenant; paralegal NÃO altera a matriz (política exige permission.manage)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'paralegal','member.read',false)`, [T.A]);
      assert.equal((await cl.query(`select app.has_permission('member.read') as p`)).rows[0].p, true, 'owner mantém');
    });
    await withCtx(c, ctxFor.paralegalA, async (cl) => {
      const e = await tryQuery(
        cl,
        `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'paralegal','member.read',false)`,
        [T.A],
      );
      assert.equal(e?.code, '42501', 'achado 15: escrita na matriz exige staff com permission.manage');
    });
    // efeito do override aplicado por quem tem permissão (aqui: superusuário de migração) vale para o paralegal de A e não para o de B
    await db.admin.query('begin');
    await db.admin.query(`insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'paralegal','member.read',false)`, [
      T.A,
    ]);
    await db.admin.query('set local role api_login');
    await db.admin.query(`select app.begin_request($1,$2,'paralegal','staff','user',$3,null,null,null)`, [
      T.A,
      ctxFor.paralegalA.membership,
      ctxFor.paralegalA.user,
    ]);
    assert.equal((await db.admin.query(`select app.has_permission('member.read') as p`)).rows[0].p, false);
    await db.admin.query('rollback');
  });
  it('piso técnico: draft.approve/procedural_deadline.confirm/document.validate nunca concedidos a paralegal/finance/viewer', async () => {
    for (const role of ['paralegal', 'finance', 'viewer']) {
      for (const code of ['draft.approve', 'procedural_deadline.confirm', 'document.validate']) {
        await db.admin.query('begin');
        const e = await tryQuery(db.admin, `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,$2,$3,true)`, [
          T.A,
          role,
          code,
        ]);
        await db.admin.query('rollback');
        // a FK para app.permissions pode falhar primeiro (permissão ainda não semeada na Fase 0): ambos bloqueiam; o CHECK vale quando a permissão existir
        assert.ok(e && (e.code === '23514' || e.code === '23503'), `${role}/${code}: ${JSON.stringify(e)}`);
      }
    }
  });
  it('piso técnico efetivo: com a permissão semeada o CHECK (23514) é o que barra', async () => {
    await db.admin.query('begin');
    await db.admin.query(`insert into app.permissions (code, description) values ('draft.approve','Aprovar minuta (teste do piso)') on conflict do nothing`);
    const e = await tryQuery(
      db.admin,
      `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'paralegal','draft.approve',true)`,
      [T.A],
    );
    const ok = await tryQuery(
      db.admin,
      `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'lawyer','draft.approve',true)`,
      [T.A],
    );
    await db.admin.query('rollback');
    assert.equal(e?.code, '23514');
    assert.equal(ok, null, 'advogado pode receber');
  });
});

describe('memberships: integridade (FKs compostas, unicidade, OAB)', () => {
  it('invited_by de outro tenant é rejeitado por FK composta (TST-DAT-002)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`insert into auth.users (id, email) values ('a0000000-0000-4000-8000-0000000000ff','x@a.test')`).catch(() => undefined);
    });
    await db.admin.query('begin');
    await db.admin.query(`insert into auth.users (id, email) values ('a0000000-0000-4000-8000-0000000000ff','x@a.test')`);
    await db.admin.query(`insert into app.user_profiles (user_id, email, full_name) values ('a0000000-0000-4000-8000-0000000000ff','x@a.test','X')`);
    await db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [T.A],
    );
    const e = await tryQuery(
      db.admin,
      `insert into app.memberships (tenant_id, user_id, role, invited_by) values ($1,'a0000000-0000-4000-8000-0000000000ff','viewer',$2)`,
      [T.A, M.ownerB],
    );
    await db.admin.query('rollback');
    assert.equal(e?.code, '23503');
  });
  it('oab_number e oab_uf andam juntos; usuário único por tenant', async () => {
    await db.admin.query('begin');
    const e1 = await tryQuery(db.admin, `update app.memberships set oab_number = '123' where id = $1`, [M.ownerA]);
    const e2 = await tryQuery(db.admin, `insert into app.memberships (tenant_id, user_id, role) values ($1, 'a0000000-0000-4000-8000-000000000001','viewer')`, [
      T.A,
    ]);
    await db.admin.query('rollback');
    assert.equal(e1?.code, '23514');
    assert.equal(e2?.code, '23505');
  });
});
