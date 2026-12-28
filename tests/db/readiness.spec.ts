// RI-6 (ADR-019, doc 03 §9.6, doc 04 §15.1, T2-015): Índice de Preparação por caso, determinístico, fórmula versionada, sem IA,
// recalculado no banco quando os insumos mudam (itens de solicitação, fatos, versões de minuta/aprovação). Banco real, dados sintéticos.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, U, withCtx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => db.dispose());

const readiness = async (kase: string) =>
  (await db.admin.query(`select pct::text as pct, steps_counted, steps_completed, formula_version from app.case_readiness where case_id = $1`, [kase]))
    .rows[0] as { pct: string; steps_counted: number; steps_completed: number; formula_version: number } | undefined;

/** Transação de servidor humana (lawyer A) no superusuário, como o seed: gatilhos e guardas rodam. */
async function asLawyerA<R>(fn: (a: Client) => Promise<R>): Promise<R> {
  const a = db.admin;
  await a.query('begin');
  await a.query(
    `select set_config('app.tenant_id',$1,true), set_config('app.membership_id',$2,true), set_config('app.member_role','lawyer',true),
            set_config('app.actor_kind','staff',true), set_config('app.actor_type','user',true), set_config('app.user_id',$3,true)`,
    [T.A, M.lawyerA, U.lawyerA],
  );
  try {
    const r = await fn(a);
    await a.query('commit');
    return r;
  } catch (e) {
    await a.query('rollback');
    throw e;
  }
}

describe('RI-6: fórmula v1 (determinística, versionada)', () => {
  it('seed do caso A: 1 item obrigatório pendente (0/1) + fatos 1 de 2 conferidos + minuta aprovada vigente (1/1) = 2/4 = 50,00', async () => {
    const r = await readiness(P1.A.kase);
    assert.ok(r, 'linha de case_readiness criada pelos gatilhos');
    assert.equal(r.formula_version, 1);
    assert.equal(r.steps_counted, 4);
    assert.equal(r.steps_completed, 2);
    assert.equal(r.pct, '50.00');
  });

  it('item dispensado e item não obrigatório saem do denominador; recálculo automático ao aprovar item; histórico com motivo', async () => {
    const before = await readiness(P1.A.kase);
    await asLawyerA(async (a) => {
      const rq = (await a.query(`select request_id from app.document_request_items where case_id = $1 limit 1`, [P1.A.kase])).rows[0].request_id;
      await a.query(
        `insert into app.document_request_items (tenant_id, request_id, case_id, doc_type, name, is_required) values ($1,$2,$3,'cpf','Opcional',false)`,
        [T.A, rq, P1.A.kase],
      );
      await a.query(
        `insert into app.document_request_items (tenant_id, request_id, case_id, doc_type, name, status, decided_by, decided_at)
         values ($1,$2,$3,'cnh','Dispensado','waived',$4,now())`,
        [T.A, rq, P1.A.kase, M.lawyerA],
      );
    });
    assert.deepEqual(await readiness(P1.A.kase), before, 'opcional e dispensado não mudam o índice');
    await asLawyerA((a) =>
      a.query(`update app.document_request_items set status = 'approved', decided_by = $2, decided_at = now() where case_id = $1 and doc_type = 'rg'`, [
        P1.A.kase,
        M.lawyerA,
      ]),
    );
    const r = await readiness(P1.A.kase);
    assert.equal(r?.steps_completed, 3);
    assert.equal(r?.pct, '75.00');
    const h = await db.admin.query(
      `select pct::text as pct, formula_version, reason from app.case_readiness_history where case_id = $1 order by computed_at desc limit 1`,
      [P1.A.kase],
    );
    assert.equal(h.rows[0].pct, '75.00');
    assert.equal(h.rows[0].formula_version, 1);
    assert.match(h.rows[0].reason, /document_request_items/);
  });

  it('nova versão de minuta (não aprovada) retira a aprovação vigente do índice (RI-3)', async () => {
    const before = await readiness(P1.A.kase);
    await asLawyerA(async (a) => {
      const d = (await a.query(`select draft_id from app.draft_versions where case_id = $1 order by version_no desc limit 1`, [P1.A.kase])).rows[0];
      await a.query(
        `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state)
         values ($1,$2,$3,2,$4::jsonb,'user',$5,'ai_draft')`,
        [T.A, d.draft_id, P1.A.kase, JSON.stringify({ blocks: [] }), M.lawyerA],
      );
    });
    const r = await readiness(P1.A.kase);
    assert.equal(r?.steps_completed, (before?.steps_completed ?? 0) - 1);
  });

  it('caso sem insumos: só a etapa do dossiê conta (0 de 1 = 0), sem divisão por zero', async () => {
    const r = await db.admin.query(`select pct::text as pct, steps_counted from app.compute_case_readiness($1, $2)`, [
      T.A,
      '00000000-0000-4000-8000-0000000000ff',
    ]);
    assert.equal(r.rows[0].pct, '0.00');
    assert.equal(r.rows[0].steps_counted, 1);
  });

  it('histórico é imutável (RI-5)', async () => {
    await db.admin.query('begin');
    const e = await tryQuery(db.admin, `update app.case_readiness_history set pct = 1 where case_id = '${P1.A.kase}'`);
    await db.admin.query('rollback');
    assert.ok(e, 'UPDATE no histórico deve falhar');
  });
});

describe('RI-6/RI-1: IA (app_worker) não escreve o índice; RI-7: isolamento', () => {
  it('worker não insere, não altera e não chama o recálculo diretamente', async () => {
    await withCtx(await db.connect(LOGINS.worker), ctxFor.workerA, async (c) => {
      for (const sql of [
        `insert into app.case_readiness (case_id, tenant_id, pct, steps_counted, steps_completed, formula_version) values ('${P1.A.kase}','${T.A}',100,1,1,1)`,
        `update app.case_readiness set pct = 100 where case_id = '${P1.A.kase}'`,
        `insert into app.case_readiness_history (tenant_id, case_id, pct, formula_version) values ('${T.A}','${P1.A.kase}',100,1)`,
        `select app.refresh_case_readiness('${T.A}','${P1.A.kase}','forjado')`,
      ]) {
        const e = await tryQuery(c, sql);
        assert.equal(e?.code, '42501', sql);
      }
    });
  });

  it('fato PROPOSTO pela IA recalcula o índice (só aumenta o denominador; conclusão é ato humano)', async () => {
    const before = await readiness(P1.B.kase);
    const c = await db.connect(LOGINS.worker);
    const pt = (await db.admin.query(`select id from app.document_page_texts where tenant_id = $1 limit 1`, [T.B])).rows[0].id;
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.B]);
    const run = (
      await c.query(
        `insert into app.ai_runs (tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, retention_policy, zdr_attested)
         values ($1,$2,'extraction','double','m','t','v0','zdr',true) returning id`,
        [T.B, P1.B.kase],
      )
    ).rows[0].id;
    const f = (
      await c.query(
        `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_numeric, ai_run_id) values ($1,$2,'amount','valor',1000,$3) returning id`,
        [T.B, P1.B.kase, run],
      )
    ).rows[0].id;
    await c.query(
      `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
       values ($1,$2,$3,$4,$5,1,'R$ 1.000,00',19,30)`,
      [T.B, P1.B.kase, f, P1.B.ver, pt],
    );
    await c.query('commit');
    const r = await readiness(P1.B.kase);
    assert.equal(r?.steps_counted, (before?.steps_counted ?? 0) + 1);
    assert.equal(r?.steps_completed, before?.steps_completed);
  });

  it('readiness_writer avalia as políticas de todos os insumos em qualquer contexto (staff, system, client) sem erro de privilégio', async () => {
    for (const kind of ['staff', 'system', 'client']) {
      await db.admin.query('begin');
      try {
        await db.admin.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind',$2,true)`, [T.A, kind]);
        await db.admin.query('set local role readiness_writer');
        const r = await db.admin.query(`select steps_counted from app.compute_case_readiness($1,$2)`, [T.A, P1.A.kase]);
        assert.ok(r.rows[0].steps_counted >= 1, kind);
      } finally {
        await db.admin.query('rollback');
      }
    }
  });

  it('API também não escreve diretamente (só leitura)', async () => {
    await withCtx(await db.connect(LOGINS.api), ctxFor.ownerA, async (c) => {
      const e = await tryQuery(c, `update app.case_readiness set pct = 100 where case_id = '${P1.A.kase}'`);
      assert.equal(e?.code, '42501');
      assert.equal((await c.query(`select 1 from app.case_readiness where case_id = $1`, [P1.A.kase])).rowCount, 1);
    });
  });

  it('staff de B não vê o índice do caso de A', async () => {
    await withCtx(await db.connect(LOGINS.api), ctxFor.ownerB, async (c) => {
      assert.equal((await c.query(`select 1 from app.case_readiness where case_id = $1`, [P1.A.kase])).rowCount, 0);
      assert.equal((await c.query(`select 1 from app.case_readiness_history where case_id = $1`, [P1.A.kase])).rowCount, 0);
      assert.equal((await c.query(`select 1 from app.case_readiness where case_id = $1`, [P1.B.kase])).rowCount, 1);
    });
  });
});
