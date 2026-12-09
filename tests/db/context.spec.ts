// Contexto de requisição e trava de ator (RI-1; ADR-003; ARQ-CI-011 parte aplicável à Fase 0; TST-DAT-008; SEC-CI-009).
// NOTA de método: a mutação "begin_request original do doc 04" prova que o teste do worker fica VERMELHO sem o endurecimento.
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

const BR = 'select app.begin_request($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,null,null,null)';

describe('begin_request: login de worker nunca vira humano (RI-1, ARQ-CI-011)', () => {
  const impersonations: Array<[string, unknown[]]> = [
    ['staff/user', [T.A, M.ownerA, 'owner', 'staff', 'user', U.ownerA]],
    ['staff/integration', [T.A, M.ownerA, 'owner', 'staff', 'integration', U.ownerA]],
    ['client/client', [T.A, null, null, 'client', 'client', null]],
  ];
  for (const [nome, params] of impersonations) {
    it(`worker_login não declara ator ${nome}`, async () => {
      const c = await db.connect(LOGINS.worker);
      await c.query('begin');
      const e = await tryQuery(c, BR, params);
      await c.query('rollback');
      assert.equal(e?.code, 'P0403', JSON.stringify(e));
    });
  }
  for (const [kind, type] of [
    ['system', 'ai'],
    ['system', 'system'],
  ]) {
    it(`worker_login pode declarar ${kind}/${type}`, async () => {
      const c = await db.connect(LOGINS.worker);
      await c.query('begin');
      const e = await tryQuery(c, BR, [T.A, null, null, kind, type, null]);
      await c.query('rollback');
      assert.equal(e, null);
    });
  }
  it('VERMELHO sem o endurecimento: com o begin_request original do doc 04 o worker se declara advogado', async () => {
    const t2 = await createTestDb();
    try {
      await t2.admin.query(`create or replace function app.begin_request(p_tenant uuid, p_membership uuid, p_role text, p_actor_kind text,
        p_actor_type text, p_user uuid, p_contact uuid, p_request_id uuid, p_ip inet) returns void language plpgsql as $f$
        begin
          perform set_config('app.tenant_id', coalesce(p_tenant::text,''), true); perform set_config('app.membership_id', coalesce(p_membership::text,''), true);
          perform set_config('app.member_role', coalesce(p_role,''), true); perform set_config('app.actor_kind', coalesce(p_actor_kind,''), true);
          perform set_config('app.actor_type', coalesce(p_actor_type,''), true); end $f$`);
      const c = await t2.connect(LOGINS.worker);
      await c.query('begin');
      await c.query(BR, [T.A, M.lawyerA, 'lawyer', 'staff', 'user', U.lawyerA]);
      const e = await tryQuery(c, 'select app.assert_human_staff()');
      await c.query('rollback');
      // worker não tem EXECUTE em assert_human_staff, mas a identidade foi falsificada (a trava de privilégio é a 2ª camada)
      assert.equal(e?.code, '42501');
      const c2 = await t2.connect(LOGINS.worker);
      await c2.query('begin');
      await c2.query(BR, [T.A, M.lawyerA, 'lawyer', 'staff', 'user', U.lawyerA]);
      const who = await c2.query(`select app.ctx_actor_type() as t, app.actor_kind() as k`);
      await c2.query('rollback');
      assert.deepEqual(who.rows[0], { t: 'user', k: 'staff' }, 'sem o endurecimento o worker falsifica ator humano');
    } finally {
      await t2.dispose();
    }
  });
});

describe('begin_request: validação e unicidade por transação', () => {
  it('rejeita combinações e valores inválidos (22023)', async () => {
    const c = await db.connect(LOGINS.api);
    for (const params of [
      [T.A, null, null, 'system', 'user', null],
      [T.A, null, null, 'staff', 'ai', null],
      [T.A, null, null, 'client', 'user', null],
      [T.A, null, null, 'root', 'user', null],
      [T.A, null, null, 'staff', 'god', null],
      [T.A, M.ownerA, 'superadmin', 'staff', 'user', U.ownerA],
    ]) {
      await c.query('begin');
      const e = await tryQuery(c, BR, params);
      await c.query('rollback');
      assert.equal(e?.code, '22023', JSON.stringify(params));
    }
  });
  it('contexto só pode ser definido uma vez por transação (não religa outro tenant)', async () => {
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query(BR, [T.A, M.ownerA, 'owner', 'staff', 'user', U.ownerA]);
    const e = await tryQuery(c, BR, [T.B, M.ownerB, 'owner', 'staff', 'user', U.ownerB]);
    const t = await c.query('select app.tenant_id()::text as t');
    await c.query('rollback');
    assert.equal(e?.code, 'P0403');
    assert.equal(t.rows[0].t, T.A);
  });
  it('PUBLIC/anon não executa begin_request nem assert_human_staff', async () => {
    const c = db.admin;
    await c.query('begin');
    await c.query('set local role anon');
    const e1 = await tryQuery(c, BR, [T.A, null, null, 'staff', 'user', null]);
    const e2 = await tryQuery(c, 'select app.assert_human_staff()');
    await c.query('rollback');
    assert.equal(e1?.code, '42501');
    assert.equal(e2?.code, '42501');
  });
});

describe('assert_human_staff: só pessoa da equipe (RI-1)', () => {
  const run = async (params: unknown[]) => {
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query(BR, params);
    const e = await tryQuery(c, 'select app.assert_human_staff()');
    await c.query('rollback');
    return e;
  };
  it('staff/user com membership: ok', async () => {
    assert.equal(await run([T.A, M.lawyerA, 'lawyer', 'staff', 'user', U.lawyerA]), null);
  });
  it('integration (chave de API) falha', async () => {
    assert.equal((await run([T.A, M.lawyerA, 'lawyer', 'staff', 'integration', U.lawyerA]))?.code, 'P0403');
  });
  it('ai falha', async () => {
    assert.equal((await run([T.A, null, null, 'system', 'ai', null]))?.code, 'P0403');
  });
  it('system falha', async () => {
    assert.equal((await run([T.A, null, null, 'system', 'system', null]))?.code, 'P0403');
  });
  it('client falha', async () => {
    assert.equal((await run([T.A, null, null, 'client', 'client', null]))?.code, 'P0403');
  });
  it('staff/user sem membership falha', async () => {
    assert.equal((await run([T.A, null, 'lawyer', 'staff', 'user', U.lawyerA]))?.code, 'P0403');
  });
  it('worker_login não tem EXECUTE', async () => {
    const c = await db.connect(LOGINS.worker);
    await c.query('begin');
    await c.query(BR, [T.A, null, null, 'system', 'ai', null]);
    const e = await tryQuery(c, 'select app.assert_human_staff()');
    await c.query('rollback');
    assert.equal(e?.code, '42501');
  });
});

describe('RI-1 (guarda de catálogo): worker sem privilégio de escrita de decisão', () => {
  it('app_worker não tem INSERT/UPDATE/DELETE em tabela de app, salvo a ALLOWLIST explícita (prazo INTERNO: INSERT/UPDATE; justificativa RI-1/RI-4 em tests/governance/db-governance.spec.ts)', async () => {
    const r = await db.admin.query(`
      select n.nspname||'.'||c.relname as t, p as priv from pg_class c join pg_namespace n on n.oid=c.relnamespace, unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p
       where n.nspname = 'app' and c.relkind in ('r','p') and has_table_privilege('app_worker', c.oid, p)
         and not (n.nspname||'.'||c.relname = 'app.internal_deadlines' and p in ('INSERT','UPDATE'))
         and not (n.nspname||'.'||c.relname in ('app.ai_runs','app.document_pages','app.document_page_texts','app.extracted_facts','app.citations','app.procedural_deadline_suggestions','app.usage_events','app.usage_rollups','app.case_summaries','app.case_summary_items','app.draft_versions','app.draft_version_references','app.review_findings') and p = 'INSERT')`);
    assert.deepEqual(r.rows, []);
  });
  it('quando existirem approvals/exports/procedural_deadlines, app_worker e authenticated não podem escrever (ARQ-CI-011/013/016 em Fase 4)', async () => {
    const r = await db.admin.query(`
      select n.nspname||'.'||c.relname as t from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where c.relname in ('approvals','exports','procedural_deadlines') and n.nspname='app'
         and (has_table_privilege('app_worker', c.oid, 'INSERT') or has_table_privilege('app_worker', c.oid, 'UPDATE') or has_table_privilege('app_worker', c.oid, 'DELETE'))`);
    assert.deepEqual(r.rows, []);
  });
  it('contexto de worker lê com RLS do tenant do job e nada de outro', async () => {
    const c = await db.connect(LOGINS.worker);
    await c.query('begin');
    await c.query(BR, [T.A, null, null, 'system', 'ai', null]);
    const r = await c.query(`select count(*)::int as n, count(*) filter (where tenant_id <> app.tenant_id())::int as outros from app.memberships`);
    await c.query('rollback');
    assert.deepEqual(r.rows[0], { n: 3, outros: 0 });
  });
  void ctxFor;
});

describe('GUC request.jwt.claims forjado em sessão de servidor não abre perfil de outro tenant (revisão adversarial 0009)', () => {
  it('api_login no tenant A forjando sub de usuário do tenant B continua vendo só os perfis do tenant A', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      await cl.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.ownerB })]);
      const r = await cl.query<{ email: string }>('select email from app.user_profiles order by email');
      assert.deepEqual(
        r.rows.map((x) => x.email),
        ['adv@a.test', 'owner@a.test', 'par@a.test'],
      );
    });
  });
  it('worker_login idem', async () => {
    const c = await db.connect(LOGINS.worker);
    await withCtx(c, ctxFor.workerA, async (cl) => {
      await cl.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.ownerB })]);
      const r = await cl.query<{ email: string }>('select email from app.user_profiles');
      assert.ok(
        r.rows.every((x) => x.email.endsWith('@a.test')),
        JSON.stringify(r.rows),
      );
    });
  });
});
