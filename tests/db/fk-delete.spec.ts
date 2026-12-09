// PEND-V-51 / DAT-FK-001: ON DELETE explícito (RESTRICT). Prova a migração 0006 (a) do zero e (b) SOBRE banco já migrado até 0005 com dados.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, MIGRATIONS_DIR } from '../../tools/migrate';
import { createTestDb, seedFixtures, T, tryQuery, type TestDb } from '../support/pg';

const FK_ACTIONS = `select conrelid::regclass::text as tbl, conname, confdeltype::text as del
  from pg_constraint where contype='f' and connamespace in (select oid from pg_namespace where nspname in ('app','audit','ops')) order by 1,2`;

let upgraded: TestDb, fresh: TestDb, dir: string;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pj-up-'));
  for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => /^000[1-5]_/.test(x))) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
  upgraded = await createTestDb({ migrations: false });
  assert.equal(await migrate(upgraded.admin, dir, () => undefined), 5);
  await seedFixtures(upgraded.admin); // dados reais (sintéticos) ANTES da 0006
  fresh = await createTestDb();
});
after(async () => {
  await upgraded.dispose();
  await fresh.dispose();
  rmSync(dir, { recursive: true, force: true });
});

describe('0006 sobre banco migrado até 0005 com dados', () => {
  it('antes: há FK NO ACTION implícito (o defeito existe de fato)', async () => {
    const r = (await upgraded.admin.query(FK_ACTIONS)).rows;
    assert.ok(r.some((x) => x.del === 'a'));
  });
  it('aplica 0006 sem perder dado e deixa toda FK sem NO ACTION', async () => {
    const before = (await upgraded.admin.query('select count(*)::int n from app.memberships')).rows[0].n;
    assert.equal(
      await migrate(upgraded.admin, undefined, () => undefined),
      readdirSync(MIGRATIONS_DIR).filter((x) => x.endsWith('.sql')).length - 5,
      'todas as migrações após a 0005',
    );
    assert.equal((await upgraded.admin.query('select count(*)::int n from app.memberships')).rows[0].n, before);
    assert.equal(await migrate(upgraded.admin, undefined, () => undefined), 0);
    const bad = (await upgraded.admin.query(FK_ACTIONS)).rows.filter((x) => x.del !== 'r');
    assert.deepEqual(bad, []);
    const v = (await upgraded.admin.query(`select count(*)::int n from pg_constraint where contype='f' and not convalidated`)).rows[0].n;
    assert.equal(v, 0, 'todas as FKs validadas');
  });
});

describe('0006 do zero: RESTRICT efetivo', () => {
  it('toda FK dos schemas de negócio é RESTRICT', async () => {
    const r = (await fresh.admin.query(FK_ACTIONS)).rows;
    assert.ok(r.length >= 8);
    assert.deepEqual(
      r.filter((x) => x.del !== 'r'),
      [],
    );
  });
  it('DELETE físico de tenant com membros/permissões/eventos/chaves é recusado (23503) e nada some', async () => {
    const a = fresh.admin;
    await seedFixtures(a);
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      T.A,
    ]);
    await a.query(`select ops.emit_event('tenant', gen_random_uuid(), 'tenant.updated', '{}')`);
    await a.query(`insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'chave-sintetica-1','s','\\x00')`, [T.A]);
    await a.query('commit');
    const n = async (t: string) => (await a.query(`select count(*)::int n from ${t}`)).rows[0].n;
    const snap = [await n('app.memberships'), await n('ops.outbox_events'), await n('ops.idempotency_keys')];
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      T.A,
    ]);
    const err = await tryQuery(a, 'delete from app.tenants where id = $1', [T.A]);
    await a.query('rollback');
    assert.equal(err?.code, '23503');
    assert.deepEqual([await n('app.memberships'), await n('ops.outbox_events'), await n('ops.idempotency_keys')], snap);
  });
  it('apagar membership que convidou outro é recusado (histórico de convite preservado)', async () => {
    const a = fresh.admin;
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      T.A,
    ]);
    const one = (await a.query('select id, tenant_id from app.memberships where tenant_id=$1 limit 1', [T.A])).rows[0];
    await a.query('update app.memberships set invited_by = $1 where tenant_id=$2 and id <> $1', [one.id, T.A]);
    const err = await tryQuery(a, 'delete from app.memberships where id = $1', [one.id]);
    await a.query('rollback');
    assert.equal(err?.code, '23503');
  });
});
