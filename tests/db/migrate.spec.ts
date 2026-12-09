// ENV-020/021: migrar do zero, re-migrar (no-op), detectar migração aplicada alterada ou removida.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from '../../tools/migrate';
import { createTestDb, TestDb } from '../support/pg';

let db: TestDb, dir: string;
before(async () => {
  db = await createTestDb({ migrations: false });
  dir = mkdtempSync(join(tmpdir(), 'pj-mig-'));
  writeFileSync(join(dir, '0001_a.sql'), 'create table public.t1 (id int);');
  writeFileSync(join(dir, '0002_b.sql'), 'create table public.t2 (id int);');
});
after(async () => {
  rmSync(dir, { recursive: true, force: true });
  await db.dispose();
});

test('do zero aplica tudo; segunda execução não aplica nada', async () => {
  assert.equal(await migrate(db.admin, dir, () => undefined), 2);
  assert.equal(await migrate(db.admin, dir, () => undefined), 0);
});
test('migração já aplicada e alterada é recusada (nunca editar migração aplicada)', async () => {
  writeFileSync(join(dir, '0001_a.sql'), 'create table public.t1 (id int, extra int);');
  await assert.rejects(
    migrate(db.admin, dir, () => undefined),
    /alterad|checksum/i,
  );
  writeFileSync(join(dir, '0001_a.sql'), 'create table public.t1 (id int);');
});
test('migração aplicada que sumiu do diretório é recusada', async () => {
  rmSync(join(dir, '0002_b.sql'));
  await assert.rejects(
    migrate(db.admin, dir, () => undefined),
    /ausente|sumiu|não encontrad|missing/i,
  );
});
test('migração com erro faz rollback completo (nada parcial)', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'pj-mig2-'));
  writeFileSync(join(d2, '0001_x.sql'), 'create table public.ok1 (id int); select 1/0;');
  const db2 = await createTestDb({ migrations: false });
  try {
    await assert.rejects(migrate(db2.admin, d2, () => undefined));
    assert.equal((await db2.admin.query(`select to_regclass('public.ok1') as r`)).rows[0].r, null);
  } finally {
    await db2.dispose();
    rmSync(d2, { recursive: true, force: true });
  }
});
test('arquivo "-- migrate:no-transaction" executa CREATE INDEX CONCURRENTLY (um comando por vez, fora de transação)', async () => {
  const d3 = mkdtempSync(join(tmpdir(), 'pj-mig3-'));
  writeFileSync(join(d3, '0001_t.sql'), 'create table public.tc (id int);');
  writeFileSync(
    join(d3, '0002_idx.sql'),
    "-- migrate:no-transaction\n-- comentário com ponto e vírgula; não pode quebrar\nset lock_timeout = '3s';\ncreate index concurrently tc_id_idx on public.tc (id);\n",
  );
  const db3 = await createTestDb({ migrations: false });
  try {
    assert.equal(await migrate(db3.admin, d3, () => undefined), 2);
    assert.equal((await db3.admin.query(`select count(*)::int n from pg_indexes where indexname='tc_id_idx'`)).rows[0].n, 1);
    assert.equal(await migrate(db3.admin, d3, () => undefined), 0);
  } finally {
    await db3.dispose();
    rmSync(d3, { recursive: true, force: true });
  }
});
