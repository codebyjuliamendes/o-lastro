// Suíte de isolamento GERADA DO CATÁLOGO (RI-7; SEC-CI-000/001/003/009; ARQ-CI-001/002; QLT-ISO-002/003; TST-DAT-002/008).
// Tabela nova com tenant_id entra sozinha (e falha se faltar fixture do tenant B). Dados sintéticos com marcador-canário.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalogViolations } from '../../tools/catalog-lint';
import { ACTORS, BLOCKED_CODE, crossTenantProblems, loadTables, type Tbl } from '../support/matrix';
import { Client as PgClient } from 'pg';
import { createTestDb, ctxFor, LOGINS, seedFixtures, sealFixtures, T, tryQuery, withCtx, type TestDb } from '../support/pg';

let db: TestDb;
let tables: Tbl[] = [];

before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  await sealFixtures(db.admin);
  tables = await loadTables(db);
});
after(async () => {
  await db.dispose();
});

describe('pré-condições (SEC-CI-000)', () => {
  it('catálogo gera ao menos as tabelas conhecidas da Fase 0', () => {
    for (const t of ['app.tenants', 'app.memberships', 'app.tenant_role_permissions', 'audit.events', 'ops.idempotency_keys']) {
      assert.ok(
        tables.some((x) => x.fq === t),
        `tabela ${t} ausente do catálogo gerado`,
      );
    }
  });
  it('toda tabela tenant-scoped tem linha-canário do tenant B e do tenant A (senão a suíte seria vazia)', async () => {
    for (const t of tables) {
      for (const tid of [T.A, T.B]) {
        const n = await db.admin.query(`select count(*)::int as n from ${t.fq} where ${t.tcol} = $1`, [tid]);
        assert.ok((n.rows[0] as { n: number }).n > 0, `${t.fq} sem fixture para ${tid}: adicione em tests/support/pg.ts (seedFixtures)`);
      }
    }
  });
  it('tenant C existe e está vazio de memberships (teste de tabela sem linhas)', async () => {
    const n = await db.admin.query(`select count(*)::int as n from app.memberships where tenant_id = $1`, [T.C]);
    assert.equal((n.rows[0] as { n: number }).n, 0);
  });
});

describe('matriz CRUD cruzada A -> B (SEC-CI-003 / ARQ-CI-002): gerada do catálogo', () => {
  for (const actor of ACTORS) {
    it(`${actor.name}: nenhuma tabela vaza/aceita escrita no tenant B`, async () => {
      assert.deepEqual(await crossTenantProblems(db, tables, actor), []);
    });
  }

  it('controle positivo: owner A enxerga as próprias linhas (suíte não é vácuo)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      for (const t of ['app.tenants', 'app.memberships', 'app.tenant_role_permissions', 'audit.events']) {
        const col = t === 'app.tenants' ? 'id' : 'tenant_id';
        const r = await cl.query(`select count(*)::int as n from ${t} where ${col} = $1`, [T.A]);
        assert.ok((r.rows[0] as { n: number }).n > 0, `owner A não enxerga ${t}`);
      }
      const all = await cl.query(`select count(*)::int as n from app.memberships`);
      assert.equal((all.rows[0] as { n: number }).n, 3, 'owner A vê exatamente 3 memberships (A), nenhuma de B');
    });
  });
});

describe('contexto: GUC e user_metadata forjados não concedem acesso (TST-DAT-008)', () => {
  it('sessão authenticated (Data API) não lê nada nem com app.tenant_id forjado', async () => {
    await db.admin.query(`grant authenticated to authenticator`);
    const c = new PgClient({ database: db.name, user: 'authenticator' });
    await c.connect();
    try {
      await c.query('begin');
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','staff',true)`, [T.A]);
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: 'x', user_metadata: { tenant_id: T.A }, app_metadata: {} })]);
      for (const t of ['app.tenants', 'app.memberships', 'audit.events', 'ops.idempotency_keys']) {
        const e = await tryQuery(c, `select count(*) from ${t}`);
        assert.ok(e && e.code === BLOCKED_CODE, `authenticated acessou ${t}: ${JSON.stringify(e)}`);
      }
      await c.query('rollback');
    } finally {
      await c.end();
    }
  });
  it('em sessão de servidor, app_metadata do JWT NÃO substitui begin_request (sem contexto => 0 linhas)', async () => {
    const c = await db.connect(LOGINS.api);
    await c.query('begin');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ app_metadata: { tenant_id: T.A, actor_kind: 'staff' } })]);
    const r = await c.query(`select count(*)::int as n from app.tenants`);
    await c.query('rollback');
    assert.equal((r.rows[0] as { n: number }).n, 0);
  });
});

describe('concorrência e pool: contexto nunca vaza entre requisições (SEC-CI-009 / SEC-CTL-016)', () => {
  it('200 requisições intercaladas A/B em pool de 2 conexões: cada uma só vê o próprio tenant', async () => {
    const pool = db.pool(LOGINS.api, 2);
    const results = await Promise.all(
      Array.from({ length: 200 }, async (_, i) => {
        const isA = i % 2 === 0;
        const cl = await pool.connect();
        try {
          await cl.query('begin');
          await cl.query(
            'select app.begin_request($1,$2,$3,$4,$5,$6,null,null,null)',
            isA
              ? [T.A, ctxFor.ownerA.membership, 'owner', 'staff', 'user', ctxFor.ownerA.user]
              : [T.B, ctxFor.ownerB.membership, 'owner', 'staff', 'user', ctxFor.ownerB.user],
          );
          await cl.query('select pg_sleep($1)', [Math.random() * 0.005]);
          const r = await cl.query(
            `select app.tenant_id()::text as t, (select count(*)::int from app.memberships) as m, (select count(*)::int from app.memberships where tenant_id <> app.tenant_id()) as foreign_rows`,
          );
          await cl.query('commit');
          const row = r.rows[0] as { t: string; m: number; foreign_rows: number };
          return { isA, ...row };
        } finally {
          cl.release();
        }
      }),
    );
    for (const r of results) {
      assert.equal(r.t, r.isA ? T.A : T.B);
      assert.equal(r.m, r.isA ? 3 : 2);
      assert.equal(r.foreign_rows, 0);
    }
  });
  it('após COMMIT/ROLLBACK a conexão devolvida ao pool não guarda contexto', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ctxFor.ownerA, async (cl) => {
      assert.equal((await cl.query(`select app.tenant_id()::text as t`)).rows[0].t, T.A);
    });
    const r = await c.query(`select app.tenant_id() as t, current_setting('app.actor_type', true) as a`);
    assert.equal(r.rows[0].t, null);
    assert.ok(!r.rows[0].a);
  });
});

describe('catálogo continua verde após fixtures', () => {
  it('0 violações', async () => {
    assert.deepEqual(await catalogViolations(db.admin), []);
  });
});
