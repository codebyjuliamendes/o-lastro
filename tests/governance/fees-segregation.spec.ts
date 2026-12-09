// T1-024 (salvaguarda OAB-RJ 616/2026, por notícias: VERIFICAR): honorários do escritório NUNCA alimentam a cobrança da Plataforma.
// Prova em catálogo: nenhuma FK, visão ou função cruza as tabelas de honorários com billing/metering/ops; e o worker não as toca (RI-1).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, seedFixtures, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const FEE_TABLES = ['fee_agreements', 'receivables', 'payments'];
const BILLING_LIKE = /(billing|metering|usage|invoice|subscription|plan|ledger)/i;

describe('honorários x cobrança da Plataforma (T1-024)', () => {
  it('as tabelas de honorários existem', async () => {
    const r = await db.admin.query(`select count(*)::int as c from pg_tables where schemaname = 'app' and tablename = any($1)`, [FEE_TABLES]);
    assert.equal(r.rows[0].c, FEE_TABLES.length);
  });
  const crossFks = async () => {
    const r = await db.admin.query<{ child: string; parent: string }>(
      `select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent from pg_constraint c where c.contype = 'f'`,
    );
    const fee = (n: string) => FEE_TABLES.some((t) => n === `app.${t}`);
    return r.rows.filter((x) => (fee(x.child) && BILLING_LIKE.test(x.parent)) || (fee(x.parent) && BILLING_LIKE.test(x.child)));
  };
  it('nenhuma FK liga honorários a tabela de cobrança/medição, em qualquer direção', async () => {
    assert.deepEqual(await crossFks(), []);
  });
  it('controle negativo: o detector reprova uma tabela de cobrança que referencia recebíveis', async () => {
    await db.admin.query('begin');
    try {
      await db.admin.query(
        `create table app.usage_ledger_probe (tenant_id uuid not null, receivable_id uuid not null, foreign key (tenant_id, receivable_id) references app.receivables (tenant_id, id))`,
      );
      assert.equal((await crossFks()).length, 1);
    } finally {
      await db.admin.query('rollback');
    }
  });
  it('nenhuma FK de honorários sai do schema app (nem para ops/audit)', async () => {
    const r = await db.admin.query<{ parent: string }>(
      `select c.confrelid::regclass::text as parent from pg_constraint c where c.contype = 'f' and c.conrelid = any($1::regclass[])`,
      [`{${FEE_TABLES.map((t) => `app.${t}`).join(',')}}`],
    );
    assert.deepEqual(
      r.rows.filter((x) => !x.parent.startsWith('app.')),
      [],
    );
  });
  // payments_rules e receivables_status_guard (0023) são gatilhos INTERNOS ao domínio honorários (estorno/saldo/situação); nenhum toca cobrança/medição.
  it('nenhuma visão/função cruza honorários com cobrança/medição', async () => {
    const v = await db.admin.query<{ n: string }>(
      `select schemaname || '.' || viewname as n from pg_views where schemaname not in ('pg_catalog','information_schema') and definition ~* '(fee_agreements|receivables|payments)'`,
    );
    assert.deepEqual(v.rows, []);
    const f = await db.admin.query<{ n: string }>(
      `select n.nspname || '.' || p.proname as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app','ops','audit') and p.prosrc ~* '(fee_agreements|receivables|app\\.payments)' and p.proname not like 'touch%' and p.proname <> 'capture' and p.proname not in ('payments_rules','receivables_status_guard')`,
    );
    assert.deepEqual(f.rows, []);
  });
  it('worker/IA não tem nenhum privilégio nas tabelas de honorários (RI-1)', async () => {
    for (const t of FEE_TABLES)
      for (const priv of ['select', 'insert', 'update', 'delete'])
        assert.equal((await db.admin.query(`select has_table_privilege('app_worker', $1, $2) as p`, [`app.${t}`, priv])).rows[0].p, false, `${t}:${priv}`);
  });
  it('pagamento: backend só insere (RI-5); recebível só muda a situação', async () => {
    const q = async (t: string, p: string) => (await db.admin.query(`select has_table_privilege('app_backend', $1, $2) as p`, [t, p])).rows[0].p;
    assert.equal(await q('app.payments', 'update'), false);
    assert.equal(await q('app.payments', 'delete'), false);
    assert.equal(await q('app.receivables', 'delete'), false);
    const col = await db.admin.query(`select has_column_privilege('app_backend', 'app.receivables', 'amount', 'update') as p`);
    assert.equal(col.rows[0].p, false);
  });
});
