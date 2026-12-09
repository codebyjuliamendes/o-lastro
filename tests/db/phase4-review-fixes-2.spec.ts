// Achados dos revisores independentes tratados na migração 0050 (A1, M1, M2, M3; C1 está em phase4-security-fixes). Postgres REAL.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createTestDb, ctxFor, LOGINS, M, seedFixtures, T, beginRequestSql, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => db.dispose());

describe('0050: revisão independente', () => {
  it('M2: nenhum gatilho de usuário em app/audit fica fora de ENABLE ALWAYS (session_replication_role não os desliga)', async () => {
    const r = await db.admin.query(
      `select c.oid::regclass::text as tbl, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('app','audit') and not t.tgisinternal and t.tgenabled <> 'A' and c.relkind in ('r','p')`,
    );
    assert.deepEqual(r.rows, []);
  });

  it('M1: veredito de citação tem trilha de auditoria (gatilho ENABLE ALWAYS) e registra ator/request', async () => {
    const r = await db.admin.query(`select tgenabled from pg_trigger where tgname = 'citation_verdicts_audit'`);
    assert.equal(r.rows[0]?.tgenabled, 'A');
    const col = await db.admin.query(
      `select column_name from information_schema.columns where table_schema='app' and table_name='citation_verdicts' and column_name in ('recorded_actor_type','request_id')`,
    );
    assert.equal(col.rowCount, 2);
  });

  const mkVersion = async () => {
    const ctx = ctxFor.ownerA;
    const c = await db.connect(LOGINS.api);
    const q = beginRequestSql(ctx);
    await c.query('begin');
    await c.query(q.text, q.values);
    const fam = (
      await c.query(`insert into app.template_families (tenant_id, name, doc_kind, created_by) values ($1,$2,'k',$3) returning id`, [
        T.A,
        `F-${Math.random()}`,
        M.ownerA,
      ])
    ).rows[0].id;
    const path = `${T.A}/templates/${fam}/x-${Math.random()}.docx`;
    const ver = (
      await c.query(
        `insert into app.template_versions (tenant_id, family_id, version_no, storage_path, sha256, size_bytes, created_by) values ($1,$2,1,$3,$4,10,$5) returning id`,
        [T.A, fam, path, createHash('sha256').update(path).digest(), M.ownerA],
      )
    ).rows[0].id;
    return { c, fam: fam as string, ver: ver as string };
  };

  it('M3: aposentar a versão zera a vigência da família no banco (sem depender do serviço)', async () => {
    const { c, fam, ver } = await mkVersion();
    await c.query(`update app.template_versions set status = 'homologated' where id = $1`, [ver]);
    await c.query(`update app.template_families set current_version_id = $2 where id = $1`, [fam, ver]);
    await c.query(`update app.template_versions set status = 'retired' where id = $1`, [ver]);
    const r = await c.query(`select current_version_id from app.template_families where id = $1`, [fam]);
    assert.equal(r.rows[0].current_version_id, null);
    await c.query('rollback');
    await c.end();
  });

  it('A1: variável concorrente com a homologação espera a transação da homologação e é recusada (lock compartilhado)', async () => {
    const { c, ver } = await mkVersion();
    await c.query('commit'); // família + versão rascunho visíveis às duas conexões
    const ctx = ctxFor.ownerA;
    const q = beginRequestSql(ctx);
    await c.query('begin');
    await c.query(q.text, q.values);
    await c.query(`update app.template_versions set status = 'homologated' where id = $1`, [ver]); // trava a linha, ainda sem commit
    const c2 = await db.connect(LOGINS.api);
    await c2.query('begin');
    await c2.query(q.text, q.values);
    const ins = c2.query(`insert into app.template_variables (tenant_id, template_version_id, key, label, type) values ($1,$2,'corrida','corrida','text')`, [
      T.A,
      ver,
    ]);
    const settled = await Promise.race([
      ins.then(
        () => 'done',
        () => 'done',
      ),
      new Promise((r) => setTimeout(() => r('waiting'), 600)),
    ]);
    assert.equal(settled, 'waiting', 'sem lock a inserção passaria enxergando rascunho');
    await c.query('commit');
    await assert.rejects(ins, /imutáveis/);
    await c2.query('rollback');
    await c2.end();
    await c.end();
  });
});
