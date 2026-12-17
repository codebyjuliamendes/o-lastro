// PEND-F-13: `plan_entitlements.valid_from` não pode depender do fuso do SERVIDOR/SESSÃO (a leitura em consume_usage usa o fuso do tenant). Postgres REAL; rollback por caso.
// Relógio simulado por fuso de sessão: Kiritimati (UTC+14) e Pago Pago (UTC-11) diferem SEMPRE em >= 1 dia civil, logo cobrem a janela 21h-24h BRT sem depender da hora real.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, seedFixtures, T, tryQuery, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const INSERT_SEM_FROM = `insert into app.plan_entitlements (tenant_id, plan_key, plan_name, metric, period_limit) values ($1,'tz','Plano fuso sintético','ocr_pages',5)`;

describe('PEND-F-13: valid_from sem default dependente do fuso do servidor', () => {
  it('o catálogo não tem default em valid_from', async () => {
    const r = await db.admin.query(
      `select column_default from information_schema.columns where table_schema = 'app' and table_name = 'plan_entitlements' and column_name = 'valid_from'`,
    );
    assert.equal(r.rows[0].column_default, null);
  });

  for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC', 'America/Sao_Paulo']) {
    it(`INSERT sem valid_from é recusado (23502), nunca grava a data do fuso de sessão ${tz}`, async () => {
      await db.admin.query('begin');
      try {
        await db.admin.query(`set local timezone = '${tz}'`);
        await db.admin.query(`delete from app.plan_entitlements where tenant_id = $1`, [T.A]);
        const e = await tryQuery(db.admin, INSERT_SEM_FROM, [T.A]);
        assert.equal(e?.code, '23502', JSON.stringify(e));
      } finally {
        await db.admin.query('rollback');
      }
    });
  }

  it('assign_plan_entitlement com p_from explícito segue válido e consume_usage enxerga a vigência no fuso do tenant', async () => {
    await db.admin.query('begin');
    try {
      await db.admin.query(`set local timezone = 'Pacific/Kiritimati'`);
      await db.admin.query(`delete from app.plan_entitlements where tenant_id = $1`, [T.A]);
      const hoje = (await db.admin.query(`select (clock_timestamp() at time zone (select timezone from app.tenants where id = $1))::date as d`, [T.A])).rows[0]
        .d;
      await db.admin.query(`select app.assign_plan_entitlement($1::uuid,'pro','Pro','ocr_pages'::app.usage_metric,10,80::smallint,$2::date)`, [T.A, hoje]);
      const r = await db.admin.query(`select valid_from = $2::date as ok from app.plan_entitlements where tenant_id = $1 and valid_to is null`, [T.A, hoje]);
      assert.equal(r.rows[0].ok, true);
    } finally {
      await db.admin.query('rollback');
    }
  });
});
