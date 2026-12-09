// Fase 2 (0027): RI-1 (IA propõe, humano decide), RI-2 (fato sem citação não persiste), conferência por campo, solicitações. Banco real.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, U, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => db.dispose());
const lawyerA: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user', user: U.lawyerA };
const paralegalA = ctxFor.paralegalA;
const workerA = ctxFor.workerA;

const runId = async (cl: Parameters<Parameters<typeof withCtx>[2]>[0]) =>
  (
    await cl.query(
      `insert into app.ai_runs (tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, retention_policy, zdr_attested)
       values ('${T.A}','${P1.A.kase}','extraction','double','m','t','v0','zdr',true) returning id`,
    )
  ).rows[0].id as string;
const pageText = async () => (await db.admin.query(`select id from app.document_page_texts where tenant_id = $1 limit 1`, [T.A])).rows[0].id as string;
const insFact = (run: string, status = 'proposed') =>
  `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_numeric, ai_run_id, status) values ('${T.A}','${P1.A.kase}','amount','valor',500,'${run}','${status}') returning id`;

describe('RI-2: fato sem citação não persiste; citação literal', () => {
  it('worker propõe fato COM citação literal: ok', async () => {
    const c = await db.connect(LOGINS.worker);
    const pt = await pageText();
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    const run = await runId(c);
    const f = (await c.query(insFact(run))).rows[0].id;
    await c.query(
      `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
       values ($1,$2,$3,$4,$5,1,'R$ 1.000,00',19,30)`,
      [T.A, P1.A.kase, f, P1.A.ver, pt],
    );
    await c.query('commit');
  });
  it('fato sem citação falha no COMMIT; citação com trecho que não confere é recusada', async () => {
    const c = await db.connect(LOGINS.worker);
    const pt = await pageText();
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    const run = await runId(c);
    await c.query(insFact(run));
    await assert.rejects(() => c.query('commit'), /sem citação/);
    await c.query('rollback').catch(() => undefined);
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    const run2 = await runId(c);
    const f = (await c.query(insFact(run2))).rows[0].id;
    await c.query('savepoint s');
    const bad = await tryQuery(
      c,
      `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
       values ($1,$2,$3,$4,$5,1,'trecho inventado',19,34)`,
      [T.A, P1.A.kase, f, P1.A.ver, pt],
    );
    assert.equal(bad?.code, '23514');
    await c.query('rollback');
  });
});

describe('RI-1: IA propõe, humano decide', () => {
  it('worker não insere fato já decidido nem atualiza fato', async () => {
    await withCtx(await db.connect(LOGINS.worker), workerA, async (cl) => {
      const run = await runId(cl);
      await cl.query('savepoint s');
      assert.equal((await tryQuery(cl, insFact(run, 'confirmed'), []))?.code, '42501');
      await cl.query('rollback to savepoint s');
      const u = await tryQuery(cl, `update app.extracted_facts set status = 'confirmed' where tenant_id = '${T.A}'`, []);
      assert.equal(u?.code, '42501');
    });
  });
  it('paralegal sem fact.review não decide; advogado confirma; corrigir preserva o valor proposto; decidido não muda de novo', async () => {
    const facts = async () =>
      (await db.admin.query(`select id from app.extracted_facts where tenant_id = $1 and status = 'proposed' order by created_at`, [T.A])).rows.map(
        (r) => r.id as string,
      );
    const [f1] = await facts();
    const pcon = await db.connect(LOGINS.api);
    await withCtx(pcon, paralegalA, async (cl) => {
      const r = await cl.query(`update app.extracted_facts set status = 'confirmed' where id = $1`, [f1]);
      assert.equal(r.rowCount, 0); // RLS: sem fact.review a linha nem é visível ao UPDATE
    });
    const lcon = await db.connect(LOGINS.api);
    await withCtx(lcon, lawyerA, async (cl) => {
      await cl.query(`update app.extracted_facts set status = 'corrected', value_numeric = 750 where id = $1`, [f1]);
      const r = (await cl.query(`select status::text s, value_numeric::text v, original_value, reviewed_by from app.extracted_facts where id = $1`, [f1]))
        .rows[0];
      assert.equal(r.s, 'corrected');
      assert.equal(r.v, '750.0000');
      assert.equal(r.reviewed_by, M.lawyerA);
      assert.equal(Number(r.original_value.value_numeric), 1000);
      await cl.query('savepoint s');
      assert.equal((await tryQuery(cl, `update app.extracted_facts set status = 'rejected' where id = $1`, [f1]))?.code, '55000');
    });
  });
  it('item de solicitação: aprovar exige document.validate (paralegal não; advogado sim, com carimbo próprio)', async () => {
    const it0 = (await db.admin.query(`select id from app.document_request_items where tenant_id = $1 limit 1`, [T.A])).rows[0].id as string;
    await withCtx(await db.connect(LOGINS.api), paralegalA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.document_request_items set status = 'approved' where id = $1`, [it0]))?.code, 'P0403');
    });
    await withCtx(await db.connect(LOGINS.api), lawyerA, async (cl) => {
      await cl.query(`update app.document_request_items set status = 'approved' where id = $1`, [it0]);
      assert.equal((await cl.query(`select decided_by from app.document_request_items where id = $1`, [it0])).rows[0].decided_by, M.lawyerA);
    });
  });
  it('texto redigido por IA não sai de rascunho sem aprovação de pessoa (REQ-DAT-027)', async () => {
    await withCtx(await db.connect(LOGINS.api), lawyerA, async (cl) => {
      const ct = (await cl.query(`select id from app.client_contacts limit 1`)).rows[0].id;
      const r = await tryQuery(
        cl,
        `insert into app.document_requests (tenant_id, case_id, contact_id, title, status, instruction_source, sent_at) values ('${T.A}','${P1.A.kase}','${ct}','x','sent','ai_draft', now())`,
        [],
      );
      assert.equal(r?.code, '23514');
    });
  });
});
