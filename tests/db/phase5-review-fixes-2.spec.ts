// Segunda rodada dos revisores (migrações 0052-0056): S-B1..S-B3 e SHOULD-FIX, tratados em 0057/0058/0059. Postgres REAL; dados sintéticos.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra o banco em 0056 antes de aplicar 0057). Refs: RI-1, RI-5, RI-7, SEC-LGPD-018..021, PEND-V-97.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { beginRequestSql, createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
let partyA: string;
const ADMIN_M = 'a1000000-0000-4000-8000-0000000000ad';
const ADMIN_U = 'a0000000-0000-4000-8000-0000000000ad';
const adminCtx: Ctx = { tenant: T.A, membership: ADMIN_M, role: 'admin', kind: 'staff', type: 'user', user: ADMIN_U };
const lawyerCtx: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user', user: 'a0000000-0000-4000-8000-000000000002' };
const workerCtx: Ctx = { tenant: T.A, membership: null, role: null, kind: 'system', type: 'system' };

before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  await db.admin.query(`insert into auth.users (id, email) values ($1,'admin@a.test')`, [ADMIN_U]);
  await db.admin.query(`insert into app.user_profiles (user_id, email, full_name) values ($1,'admin@a.test','Admin Sintético')`, [ADMIN_U]);
  await db.admin.query('begin');
  await db.admin.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
    T.A,
  ]);
  await db.admin.query(`insert into app.memberships (id, tenant_id, user_id, role, status) values ($1,$2,$3,'admin','active')`, [ADMIN_M, T.A, ADMIN_U]);
  await db.admin.query('commit');
  partyA = (await db.admin.query(`select id from app.parties where tenant_id = $1 limit 1`, [T.A])).rows[0].id;
});
after(async () => db.dispose());

async function as<R>(ctx: Ctx, fn: (c: Client) => Promise<R>, login: string = LOGINS.api): Promise<R> {
  const c = await db.connect(login);
  try {
    return await withCtx(c, ctx, fn);
  } finally {
    await c.end();
  }
}
/** transação que COMMITA (para fluxos que cruzam papéis/sessões) */
async function commitAs<R>(ctx: Ctx, fn: (c: Client) => Promise<R>, login: string = LOGINS.api): Promise<R> {
  const c = await db.connect(login);
  try {
    await c.query('begin');
    const q = beginRequestSql(ctx);
    await c.query(q.text, q.values);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}
const mkReq = async (c: Client, kind = 'erasure', by: string = M.ownerA) =>
  (
    await c.query(
      `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by)
       values ($1,$2::app.dsr_kind,'Titular Sintético','email', now() + interval '15 days', $3) returning id`,
      [T.A, kind, by],
    )
  ).rows[0].id as string;
const addItem = (c: Client, req: string, type: string, id: string, caseId: string | null) =>
  c.query(
    `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, case_id, match_basis) values ($1,$2,$3,$4,$5,'document') returning retention_impediments`,
    [T.A, req, type, id, caseId],
  );

describe('S-B1: dsr_impediments funciona para TODOS os tipos (sem "permission denied for function")', () => {
  it('client, client_contact, party, case e document: o gatilho do item calcula sem erro', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const contact = (
        await c.query(`insert into app.client_contacts (tenant_id, client_id, name) values ($1,$2,'Contato Sintético') returning id`, [T.A, P1.A.client])
      ).rows[0].id;
      const req = await mkReq(c);
      const cases: Array<[string, string, string | null, string[]]> = [
        ['client', P1.A.client, null, ['active_case']],
        ['client_contact', contact, null, ['active_case']],
        ['party', partyA, P1.A.kase, ['active_case']],
        ['case', P1.A.kase, P1.A.kase, ['active_case']],
        ['document', P1.A.doc, P1.A.kase, ['active_case']],
      ];
      for (const [type, id, kase, expected] of cases) {
        await c.query('savepoint s');
        const ins = await addItem(c, req, type, id, kase).then(
          (x) => x.rows[0].retention_impediments as string[],
          (e: Error) => `ERRO:${e.message}`,
        );
        if (typeof ins === 'string') await c.query('rollback to savepoint s');
        assert.deepEqual(ins, expected, `tipo ${type}`);
      }
    });
  });
});

describe('SHOULD-FIX: dsr_impediments só por gatilho, falha fechada, legal_hold propagado', () => {
  it('chamada direta (fora de gatilho) é recusada', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const e = await tryQuery(c, `select app.dsr_impediments('client', $1)`, [P1.A.client]);
      assert.match(e?.message ?? 'sem erro', /gatilho|restrit/);
    });
  });

  it('dentro de gatilho: tenant nulo, id nulo, tipo desconhecido e entidade inexistente levantam exceção (nunca devolvem {})', async () => {
    const c = db.admin;
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
        T.A,
      ]);
      await c.query(`create temp table tt_dsr (x int)`);
      await c.query(
        `create function pg_temp.tt_fn() returns trigger language plpgsql as $f$ begin perform app.dsr_impediments(nullif(current_setting('tt.type'),''), nullif(current_setting('tt.id'),'')::uuid); return new; end $f$`,
      );
      await c.query(`create trigger tt_trg before insert on tt_dsr for each row execute function pg_temp.tt_fn()`);
      const via = async (type: string, id: string) => {
        await c.query(`select set_config('tt.type', $1, true), set_config('tt.id', $2, true)`, [type, id]);
        return tryQuery(c, `insert into tt_dsr values (1)`);
      };
      assert.match((await via('client', ''))?.message ?? 'sem erro', /obrigat|nulo|inválid/);
      assert.match((await via('inexistente', P1.A.client))?.message ?? 'sem erro', /tipo|inválid/);
      assert.match((await via('client', 'ffffffff-0000-4000-8000-00000000ffff'))?.message ?? 'sem erro', /inexistente|encontrad/);
      assert.equal(await via('client', P1.A.client), null, 'controle positivo');
      await c.query(`select set_config('app.tenant_id', '', true)`);
      assert.match((await via('client', P1.A.client))?.message ?? 'sem erro', /tenant|contexto/);
    } finally {
      await c.query('rollback');
    }
  });

  it('legal_hold em documento de caso do cliente/parte/contato propaga ao item do cliente', async () => {
    await as(ctxFor.ownerA, async (c) => {
      await c.query(`update app.documents set legal_hold = true where tenant_id = $1 and id = $2`, [T.A, P1.A.doc]);
      const req = await mkReq(c);
      const r = (await addItem(c, req, 'client', P1.A.client, null)).rows[0].retention_impediments as string[];
      assert.ok(r.includes('legal_hold'), `esperado legal_hold em ${JSON.stringify(r)}`);
    });
  });
});

describe('SHOULD-FIX: carimbo de identidade pela chegada de método+evidência; fora do GRANT; evidência sem CPF formatado', () => {
  it('identity_verified_by/at não são atualizáveis pelo app; o gatilho carimba ao chegar método+evidência', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c, 'objection');
      const e = await tryQuery(c, `update app.data_subject_requests set identity_verified_at = now() where id = $1`, [req]);
      assert.match(e?.message ?? 'sem erro', /permission denied|permiss/);
      const e2 = await tryQuery(c, `update app.data_subject_requests set identity_verified_by = $2 where id = $1`, [req, M.ownerA]);
      assert.match(e2?.message ?? 'sem erro', /permission denied|permiss/);
      await c.query(
        `update app.data_subject_requests set identity_method = 'in_person', identity_evidence_ref = 'livro-de-atendimento-12', status = 'in_analysis' where id = $1`,
        [req],
      );
      const r = await c.query(
        `select identity_verified_by, identity_verified_at > now() - interval '1 minute' as fresh from app.data_subject_requests where id = $1`,
        [req],
      );
      assert.equal(r.rows[0].identity_verified_by, M.ownerA);
      assert.equal(r.rows[0].fresh, true);
      const ev = (await c.query(`select event_type from app.data_subject_request_events where request_id = $1 order by created_at, id`, [req])).rows.map(
        (x) => x.event_type,
      );
      assert.deepEqual(ev, ['created', 'identity_verified', 'in_analysis'], 'linha do tempo registra a análise');
    });
  });

  it('constraint (by is null) = (at is null) existe e está validada', async () => {
    const r = await db.admin.query(
      `select convalidated from pg_constraint where conrelid = 'app.data_subject_requests'::regclass and conname = 'dsr_identity_by_at'`,
    );
    assert.equal(r.rows[0]?.convalidated, true);
  });

  it('CPF formatado na referência de evidência é recusado', async () => {
    await as(adminCtx, async (c) => {
      const req = await mkReq(c, 'objection', ADMIN_M);
      for (const ref of ['cpf 123.456.789-09 conferido', 'doc 123 456 789 09']) {
        const e = await tryQuery(c, `update app.data_subject_requests set identity_method = 'document_check', identity_evidence_ref = $2 where id = $1`, [
          req,
          ref,
        ]);
        assert.match(e?.message ?? 'sem erro', /dsr_evidence_no_cpf/, ref);
      }
    });
  });
});

describe('S-B3: operação audit_verify não é forjável', () => {
  const insertForged = (c: Client) =>
    c.query(
      `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress, result, error_code, finished_at, created_by, case_id)
       values ($1,'audit_verify','succeeded','case',$2,'{"done":9,"total":9}','{"verified":true,"sealsChecked":999,"broken":[]}','x', now(), $3, $4) returning id, status, result, resource_type, resource_id, case_id, finished_at, progress`,
      [T.A, P1.A.kase, M.ownerA, P1.A.kase],
    );

  it('insert por audit.read nasce queued, sem result, resource audit/tenant e sem caso (valores forjados são sobrescritos)', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const r = (await insertForged(c)).rows[0];
      assert.equal(r.status, 'queued');
      assert.equal(r.result, null);
      assert.equal(r.resource_type, 'audit');
      assert.equal(r.resource_id, T.A);
      assert.equal(r.case_id, null);
      assert.equal(r.finished_at, null);
      assert.deepEqual(r.progress, { stage: 'audit_verify', done: 0, total: 1, mode: 'incremental' });
    });
  });

  it('quem tem só ai.run (sem audit.read) não cria audit_verify; quem tem só audit.read não cria operação de IA', async () => {
    await as(lawyerCtx, async (c) => {
      const e = await tryQuery(
        c,
        `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress, created_by) values ($1,'audit_verify','queued','audit',$1,'{}',$2)`,
        [T.A, M.lawyerA],
      );
      assert.match(e?.message ?? 'sem erro', /row-level security|audit\.read/);
    });
  });

  it('unique parcial: no máximo 1 audit_verify queued/running por tenant', async () => {
    await as(ctxFor.ownerA, async (c) => {
      await insertForged(c);
      const e = await tryQuery(
        c,
        `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress, created_by) values ($1,'audit_verify','queued','audit',$1,'{}',$2)`,
        [T.A, M.ownerA],
      );
      assert.equal(e?.code, '23505');
    });
  });

  it('SELECT: audit_verify só para audit.read ou system (ai.run sozinho não lê o result)', async () => {
    const id = await commitAs(ctxFor.ownerA, async (c) => (await insertForged(c)).rows[0].id as string);
    try {
      assert.equal((await as(ctxFor.ownerA, (c) => c.query(`select 1 from app.operations where id = $1`, [id]))).rowCount, 1);
      assert.equal(
        (await as(lawyerCtx, (c) => c.query(`select 1 from app.operations where id = $1`, [id]))).rowCount,
        0,
        'lawyer tem ai.run mas não audit.read',
      );
      assert.equal((await as(workerCtx, (c) => c.query(`select 1 from app.operations where id = $1`, [id]), LOGINS.worker)).rowCount, 1);
    } finally {
      await db.admin.query(`delete from app.operations where id = $1`, [id]);
    }
  });

  it('só o worker (system) conclui; o resultado vem de audit.verify_chain_current; incremental parte do último selo; auditoria do ciclo de vida', async () => {
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    const id = await commitAs(ctxFor.ownerA, async (c) => (await insertForged(c)).rows[0].id as string);
    try {
      const forged = await as(ctxFor.ownerA, (c) =>
        tryQuery(c, `update app.operations set status = 'succeeded', result = '{"verified":true}' where id = $1`, [id]),
      );
      assert.ok(forged, 'staff não atualiza operação (policy ou gatilho)');
      const res = await as(
        workerCtx,
        async (c) => (await c.query(`select audit.verify_chain_current(0, 50) as r`)).rows[0].r as Record<string, unknown>,
        LOGINS.worker,
      );
      assert.equal(res['verified'], true);
      assert.ok(Number(res['sealsChecked']) >= 1);
      assert.equal(res['brokenTruncated'], false);
      const inc = await as(
        workerCtx,
        async (c) => (await c.query(`select audit.verify_chain_current($1, 50) as r`, [res['lastSeal']])).rows[0].r as Record<string, unknown>,
        LOGINS.worker,
      );
      assert.equal(inc['sealsChecked'], 0, 'incremental: nada novo desde o último selo verificado');
      const denied = await as(ctxFor.ownerA, (c) => tryQuery(c, `select audit.verify_chain_current(0, 50)`));
      assert.match(denied?.message ?? 'sem erro', /system|permiss|denied/);
      const ev = await db.admin.query(`select action from audit.events where entity_type = 'operations' and entity_id = $1 order by id`, [id]);
      assert.deepEqual(
        ev.rows.map((r) => r.action),
        ['operations.insert'],
        'criação da operação auditada (captura só para audit_verify)',
      );
    } finally {
      await db.admin.query(`delete from app.operations where id = $1`, [id]);
    }
  });
});

describe('SHOULD-FIX: permissão separada para produtividade por membro', () => {
  it('indicator.productivity existe, é sensível e vai a owner/admin/lawyer (não ao viewer)', async () => {
    const p = await db.admin.query(`select is_sensitive from app.permissions where code = 'indicator.productivity'`);
    assert.equal(p.rows[0]?.is_sensitive, true);
    const roles = (
      await db.admin.query(`select role::text from app.default_role_permissions where permission_code = 'indicator.productivity' order by 1`)
    ).rows.map((r) => r.role);
    assert.deepEqual(roles, ['admin', 'lawyer', 'owner']);
  });
});
