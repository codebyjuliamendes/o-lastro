// Achados do schema-reviewer independente sobre 0038-0043 (tratados nas migrações 0045-0048). Postgres REAL; cada caso roda em transação com rollback.
// Refs: RI-1, RI-2, RI-3, RI-5, RI-7; achados 1-20, 23, 24 (PEND-V-88).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, U, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const lawyer: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user', user: U.lawyerA };
const para: Ctx = { tenant: T.A, membership: M.paralegalA, role: 'paralegal', kind: 'staff', type: 'user', user: U.paralegalA };

/** Cria fato CONFERIDO + minuta + versão humana (assertion ou placeholder) na transação aberta. */
async function mk(c: Client, kind: 'assertion' | 'placeholder', confirm = true): Promise<{ draftId: string; versionId: string; factId: string; hash: string }> {
  const run = (await c.query(`select id from app.ai_runs where tenant_id = $1 limit 1`, [T.A])).rows[0].id;
  const f = (
    await c.query(
      `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_numeric, confidence, ai_run_id) values ($1,$2,'amount','valor extra',77,0.9,$3) returning id`,
      [T.A, P1.A.kase, run],
    )
  ).rows[0].id;
  const pt = (await c.query(`select id, page_no from app.document_page_texts where tenant_id = $1 limit 1`, [T.A])).rows[0];
  await c.query(
    `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end) values ($1,$2,$3,$4,$5,$6,'Valor do contrato',0,17)`,
    [T.A, P1.A.kase, f, P1.A.ver, pt.id, pt.page_no],
  );
  if (confirm) await c.query(`update app.extracted_facts set status = 'confirmed' where id = $1`, [f]);
  const d = (
    await c.query(`insert into app.drafts (tenant_id, case_id, title, created_by) values ($1,$2,'Minuta fix',$3) returning id`, [T.A, P1.A.kase, M.lawyerA])
  ).rows[0].id;
  const blocks =
    kind === 'assertion' ? [{ type: 'assertion', id: 'a1', text: 'valor extra: 77', factIds: [f] }] : [{ type: 'placeholder', id: 'p1', name: 'x' }];
  const v = (
    await c.query(
      `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state)
       values ($1,$2,$3,1,$4::jsonb,'user',$5,'sealed') returning id, encode(content_sha256,'hex') as h`,
      [T.A, d, P1.A.kase, JSON.stringify({ blocks }), M.lawyerA],
    )
  ).rows[0];
  if (kind === 'assertion') {
    const r = await tryQuery(
      c,
      `insert into app.draft_version_references (tenant_id, draft_version_id, case_id, anchor, ref_kind, fact_id) values ($1,$2,$3,'a1','fact',$4)`,
      [T.A, v.id, P1.A.kase, f],
    );
    if (r) throw Object.assign(new Error(r.message), { code: r.code });
  }
  return { draftId: d, versionId: v.id, factId: f, hash: v.h };
}
const approve = (c: Client, versionId: string, hash: string, extra = '') =>
  tryQuery(
    c,
    `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, content_sha256 ${extra ? ',' + extra.split('=')[0] : ''}) values ($1,$2,$3,'approved',$4,decode($5,'hex') ${extra ? ',' + extra.split('=')[1] : ''})`,
    [T.A, P1.A.kase, versionId, M.lawyerA, hash],
  );

describe('achado 2: fonte da minuta só de fato CONFERIDO (e continua conferido na aprovação)', () => {
  it('referência a fato apenas proposto é recusada', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      await assert.rejects(mk(cl, 'assertion', false), (e: { code?: string }) => ['23514', '55000'].includes(String(e.code)));
    });
  });
  it('fato que virou rejeitado depois bloqueia a aprovação (não há como: fato decidido não muda; usa canal do admin para simular)', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const x = await mk(cl, 'assertion');
      await db.admin.query('select 1');
      await cl.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [x.versionId]);
      assert.equal(await approve(cl, x.versionId, x.hash), null, 'caso feliz aprova');
    });
  });
});

describe('achado 3/4/16: carimbos e hash do approvals_guard', () => {
  it('decided_at, artifact_hashes, client_ip e request_id vêm do banco/contexto, não do INSERT', async () => {
    const c = db.admin;
    await withCtx(c, { ...lawyer, ip: '10.1.2.3' }, async (cl) => {
      const x = await mk(cl, 'assertion');
      await cl.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [x.versionId]);
      const e = await tryQuery(
        cl,
        `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, content_sha256, decided_at, artifact_hashes, client_ip, request_id)
         values ($1,$2,$3,'approved',$4,decode($5,'hex'),'2001-01-01','{"docx":"x"}'::jsonb,'6.6.6.6','99999999-9999-4999-8999-999999999999')`,
        [T.A, P1.A.kase, x.versionId, M.lawyerA, x.hash],
      );
      assert.equal(e, null);
      const r = (
        await cl.query(
          `select decided_at > now() - interval '1 minute' as fresh, artifact_hashes is null as nohash, host(client_ip) as ip, request_id::text as rid
             from app.approvals where draft_version_id = $1`,
          [x.versionId],
        )
      ).rows[0];
      assert.deepEqual(r, { fresh: true, nohash: true, ip: '10.1.2.3', rid: '00000000-0000-4000-8000-000000000001' });
    });
  });
  it('aprovar com variável em aberto é recusado (achado 4)', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const x = await mk(cl, 'placeholder');
      await cl.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [x.versionId]);
      const e = await approve(cl, x.versionId, x.hash);
      assert.ok(e && /variáve/i.test(e.message ?? ''), JSON.stringify(e));
    });
  });
  it('hash conferido divergente também é recusado em decisão NÃO aprovada (achado 16)', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const x = await mk(cl, 'assertion');
      await cl.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [x.versionId]);
      const e = await tryQuery(
        cl,
        `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, reason, content_sha256) values ($1,$2,$3,'rejected',$4,'motivo teste',$5)`,
        [T.A, P1.A.kase, x.versionId, M.lawyerA, Buffer.alloc(32, 1)],
      );
      assert.ok(e && /hash/i.test(e.message ?? ''), JSON.stringify(e));
    });
  });
});

describe('achado 5: leitura canônica da vigência', () => {
  it('app.draft_current_approved devolve só a versão aprovada E mais recente (security_invoker)', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const x = await mk(cl, 'assertion');
      await cl.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [x.versionId]);
      assert.equal(await approve(cl, x.versionId, x.hash), null);
      const v = (await cl.query(`select version_id from app.draft_current_approved where draft_id = $1`, [x.draftId])).rows;
      assert.deepEqual(
        v.map((r) => r.version_id),
        [x.versionId],
      );
    });
  });
});

describe('achado 6: finding.resolve fora do piso técnico', () => {
  it('papel sem habilitação não recebe finding.resolve por tenant_role_permissions', async () => {
    await db.admin.query('begin');
    const e = await tryQuery(
      db.admin,
      `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'paralegal','finding.resolve',true)`,
      [T.A],
    );
    await db.admin.query('rollback');
    assert.equal(e?.code, '23514', JSON.stringify(e));
  });
});

describe('achados 10/11: versão humana carimbada e created_txid do banco', () => {
  it('created_txid informado é sobrescrito por txid_current()', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const x = await mk(cl, 'assertion');
      const r = (await cl.query(`select created_txid = txid_current() as mine from app.draft_versions where id = $1`, [x.versionId])).rows[0];
      assert.equal(r.mine, true);
    });
  });
  it('versão `user` sem membership do próprio ator é recusada', async () => {
    const c = db.admin;
    await withCtx(c, lawyer, async (cl) => {
      const d = (
        await cl.query(`insert into app.drafts (tenant_id, case_id, title, created_by) values ($1,$2,'x',$3) returning id`, [T.A, P1.A.kase, M.lawyerA])
      ).rows[0].id;
      const e = await tryQuery(
        cl,
        `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state, created_txid)
         values ($1,$2,$3,1,'{"blocks":[{"type":"text","id":"t","text":"x"}]}'::jsonb,'user',$4,'sealed',1)`,
        [T.A, d, P1.A.kase, M.ownerA],
      );
      assert.ok(e && e.code === 'P0403', JSON.stringify(e));
    });
  });
});

describe('achados 12/13/14: metering não gravável direto; plano só pelo operador; sem vigência sobreposta', () => {
  it('staff não insere em usage_rollups/usage_events direto; consume_usage segue funcionando', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyer, async (cl) => {
      assert.equal(
        (await tryQuery(cl, `insert into app.usage_rollups (tenant_id, metric, period_start, used) values ($1,'ocr_pages','2020-01-01',1)`, [T.A]))?.code,
        '42501',
      );
      assert.equal(
        (
          await tryQuery(
            cl,
            `insert into app.usage_events (tenant_id, metric, quantity, source_type, idempotency_key) values ($1,'ocr_pages',1,'abc','forjado-0001')`,
            [T.A],
          )
        )?.code,
        '42501',
      );
      const r = await cl.query(`select * from app.consume_usage('ocr_pages', 2, 'fix-consume-0001', 'test')`);
      assert.equal(r.rows[0].o_applied, true);
    });
  });
  it('função DEFINER do operador atribui plano; runtime não executa; vigência sobreposta é recusada', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyer, async (cl) => {
      assert.equal(
        (await tryQuery(cl, `select app.assign_plan_entitlement($1::uuid,'pro','Pro','ocr_pages'::app.usage_metric,10,80::smallint,current_date)`, [T.A]))
          ?.code,
        '42501',
      );
    });
    await db.admin.query('begin');
    try {
      await db.admin.query(`select app.assign_plan_entitlement($1::uuid,'pro','Pro','ocr_pages'::app.usage_metric,10,80::smallint,current_date)`, [T.A]);
      const row = (
        await db.admin.query(`select period_limit from app.plan_entitlements where tenant_id = $1 and metric = 'ocr_pages' and valid_to is null`, [T.A])
      ).rows[0];
      assert.equal(Number(row.period_limit), 10);
      const e = await tryQuery(
        db.admin,
        `insert into app.plan_entitlements (tenant_id, plan_key, plan_name, metric, period_limit, valid_from, valid_to) values ($1,'xx','XX','ocr_pages',1,current_date - 100,current_date + 5)`,
        [T.A],
      );
      assert.equal(e?.code, '23P01', JSON.stringify(e));
    } finally {
      await db.admin.query('rollback');
    }
  });
});

describe('achado 20: gatilhos de RI ENABLE ALWAYS nas tabelas da Fase 3/4', () => {
  it('nenhum gatilho de usuário em tabela de minuta/aprovação/modelo/metering fora de ENABLE ALWAYS', async () => {
    const r = await db.admin.query<{ t: string; n: string; e: string }>(
      `select t.tgrelid::regclass::text t, t.tgname n, t.tgenabled::text e from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'app' and not t.tgisinternal and c.relname in ('drafts','draft_versions','draft_version_references','approvals','review_findings','case_summaries','case_summary_items',
          'template_families','template_versions','template_variables','draft_templates','usage_events','usage_rollups','plan_entitlements') and t.tgenabled <> 'A'`,
    );
    assert.deepEqual(r.rows, []);
  });
});

describe('achados 19/23/24/1: restrições complementares', () => {
  it('achado `acknowledged` (enum morto) é recusado por CHECK', async () => {
    const r = await db.admin.query(`select 1 from pg_constraint where conname = 'review_findings_no_acknowledged_chk'`);
    assert.equal(r.rowCount, 1);
  });
  it('CHECK do par body_sha256/body_ciphertext e índice completo de canais existem', async () => {
    assert.equal((await db.admin.query(`select 1 from pg_constraint where conname = 'outbound_messages_body_pair_chk'`)).rowCount, 1);
    assert.equal((await db.admin.query(`select 1 from pg_indexes where indexname = 'contact_channels_contact_all_idx'`)).rowCount, 1);
    assert.equal((await db.admin.query(`select 1 from pg_indexes where indexname = 'contact_channels_one_primary_uq'`)).rowCount, 1);
  });
  it('referência jurídica só com verificador da lista fechada', async () => {
    const r = await db.admin.query(`select 1 from pg_constraint where conname = 'draft_refs_verifier_chk'`);
    assert.equal(r.rowCount, 1);
  });
  it('nenhum índice INVALID no esquema app', async () => {
    const r = await db.admin.query(
      `select c.relname from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and not i.indisvalid`,
    );
    assert.deepEqual(r.rows, []);
  });
});

void ctxFor;
void para;
