// Governança do banco para os atos humanos acrescentados pela 0021 (RI-1): confirmar classificação do caso e validar/rejeitar versão de documento.
// Cada afirmação negativa tem controle positivo (o mesmo UPDATE passa para quem pode); sem isso a negativa não prova nada.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type TestDb } from '../support/pg';

let db: TestDb;
let api: Client;
let worker: Client;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  api = await db.connect(LOGINS.api);
  worker = await db.connect(LOGINS.worker);
});
after(async () => {
  await api.end();
  await worker.end();
  await db.dispose();
});

const CONFIRM = `update app.cases set classification_confirmed_by = $2, classification_confirmed_at = now() where id = $1`;
const VALIDATE = `update app.document_versions set validation_status = 'approved' where id = $1`;

describe('0021: confirmar classificação (RI-1)', () => {
  it('controle positivo: advogado/owner com a permissão confirma', async () => {
    await withCtx(api, ctxFor.ownerA, async (c) => assert.equal(await tryQuery(c, CONFIRM, [P1.A.kase, M.ownerA]), null));
  });
  it('paralegal (sem a permissão) não confirma', async () => {
    await withCtx(api, ctxFor.paralegalA, async (c) => assert.ok(await tryQuery(c, CONFIRM, [P1.A.kase, M.paralegalA])));
  });
  it('ator ai/system (worker) não confirma', async () => {
    await withCtx(worker, ctxFor.workerA, async (c) => assert.ok(await tryQuery(c, CONFIRM, [P1.A.kase, M.ownerA])));
  });
  it('carimbo é do próprio usuário: owner não carimba em nome de outro', async () => {
    await withCtx(api, ctxFor.ownerA, async (c) => assert.ok(await tryQuery(c, CONFIRM, [P1.A.kase, M.paralegalA])));
  });
  it('piso técnico: a permissão nunca é concedida a paralegal/finance/viewer, nem por matriz do tenant', async () => {
    for (const role of ['paralegal', 'finance', 'viewer']) {
      await db.admin.query('begin');
      const e = await tryQuery(
        db.admin,
        `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,$2::app.member_role,'case.classification.confirm',true)`,
        [T.A, role],
      );
      await db.admin.query('rollback');
      assert.equal(e?.code, '23514', `${role} deveria violar o piso técnico`);
    }
  });
});

describe('0021: validar/rejeitar versão de documento (RI-1)', () => {
  it('controle positivo: owner valida e o carimbo vira o do próprio usuário', async () => {
    await withCtx(api, ctxFor.ownerA, async (c) => {
      assert.equal(await tryQuery(c, VALIDATE, [P1.A.ver]), null);
      const r = await c.query('select validated_by from app.document_versions where id = $1', [P1.A.ver]);
      assert.equal(r.rows[0].validated_by, M.ownerA);
    });
  });
  it('paralegal não valida', async () => {
    await withCtx(api, ctxFor.paralegalA, async (c) => assert.ok(await tryQuery(c, VALIDATE, [P1.A.ver])));
  });
  it('worker (ator ai) não valida: sem privilégio de coluna', async () => {
    await withCtx(worker, ctxFor.workerA, async (c) => assert.ok(await tryQuery(c, VALIDATE, [P1.A.ver])));
  });
  it('ator ai com login do backend também não valida (trava de banco, não só privilégio)', async () => {
    await withCtx(api, { ...ctxFor.ownerA, type: 'ai', kind: 'system', membership: null, role: null, user: undefined }, async (c) =>
      assert.ok(await tryQuery(c, VALIDATE, [P1.A.ver])),
    );
  });
  it('tenant B não valida versão do tenant A (RLS, RI-7)', async () => {
    await withCtx(api, ctxFor.ownerB, async (c) => {
      const r = await c.query(`update app.document_versions set validation_status = 'approved' where id = $1`, [P1.A.ver]);
      assert.equal(r.rowCount, 0);
    });
  });
});
