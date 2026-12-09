// Achados do schema-reviewer independente sobre 0019-0022 (itens 1-19), tratados na migração 0023/0024/0025. Teste vermelho antes da migração.
// Refs: RI-1, RI-4, RI-5, RI-7; ARQ-CI-011/012; DAT-FK-001.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, LOGINS, M, P1, seedFixtures, T, tryQuery, U, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});
const lawyerA: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user', user: U.lawyerA };
const paralegalA: Ctx = { tenant: T.A, membership: M.paralegalA, role: 'paralegal', kind: 'staff', type: 'user', user: U.paralegalA };
const ownerA: Ctx = { tenant: T.A, membership: M.ownerA, role: 'owner', kind: 'staff', type: 'user', user: U.ownerA };
const sha = Buffer.alloc(32, 9);
const INS_VER = (status: string) =>
  `insert into app.document_versions (tenant_id, document_id, case_id, version_no, storage_path, sha256, size_bytes, mime_type, uploaded_by_actor, uploaded_by, validation_status)
   values ('${T.A}','${P1.A.doc}','${P1.A.kase}',2,'${T.A}/${P1.A.kase}/x-${status}',$1,10,'application/pdf','user','${M.lawyerA}','${status}')`;

describe('RI-1 document_versions (itens 1-3, 16)', () => {
  it('1: INSERT com validation_status decidido é recusado mesmo para advogado com document.validate', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyerA, async (cl) => {
      for (const s of ['approved', 'rejected', 'resubmission_requested']) assert.equal((await tryQuery(cl, INS_VER(s), [sha]))?.code, 'P0403', s);
      assert.equal(await tryQuery(cl, INS_VER('pending'), [sha]), null);
    });
  });
  it('2: CHECK de consistência (validated_by/at obrigatórios quando decidido) existe e está validado', async () => {
    const r = await db.admin.query(
      `select conname, convalidated from pg_constraint where conrelid = 'app.document_versions'::regclass and conname in ('document_versions_decided_stamp_check','document_versions_stamp_pair_check')`,
    );
    assert.equal(r.rowCount, 2);
    assert.ok(r.rows.every((x) => x.convalidated));
    await db.admin.query('begin');
    try {
      await db.admin.query('alter table app.document_versions disable trigger user'); // (0050/M2: replica não desliga mais gatilhos de RI) desliga na transação: prova só a CHECK
      assert.equal((await tryQuery(db.admin, INS_VER('approved'), [sha]))?.code, '23514');
    } finally {
      await db.admin.query('rollback');
    }
  });
  it('3: backend não atualiza validated_by/validated_at diretamente (privilégio de coluna)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyerA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.document_versions set validated_by = '${M.lawyerA}' where id = '${P1.A.ver}'`))?.code, '42501');
      assert.equal((await tryQuery(cl, `update app.document_versions set validated_at = now() where id = '${P1.A.ver}'`))?.code, '42501');
    });
  });
  it('16: validar carimba validated_by/at do próprio usuário (um único gatilho)', async () => {
    await db.admin.query(`update app.document_versions set scan_status='clean' where id = '${P1.A.ver}'`);
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyerA, async (cl) => {
      await cl.query(`update app.document_versions set validation_status = 'approved' where id = '${P1.A.ver}'`);
      const r = await cl.query(`select validated_by::text b, validated_at is not null a from app.document_versions where id = '${P1.A.ver}'`);
      assert.deepEqual(r.rows[0], { b: M.lawyerA, a: true });
    });
    await withCtx(c, paralegalA, async (cl) => {
      assert.ok((await tryQuery(cl, `update app.document_versions set validation_status = 'rejected', rejection_reason='abc' where id = '${P1.A.ver}'`))?.code);
    });
  });
});

describe('RI-1 / RI-4 cases e permissões (itens 4, 6, 19)', () => {
  it('4: INSERT de caso com confirmação de classificação ou protocolo pré-carimbados é recusado', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, lawyerA, async (cl) => {
      const base = (extra: string, val: string) =>
        `insert into app.cases (tenant_id, client_id, code, title, created_by, ${extra}) values ('${T.A}','${P1.A.client}','X-${extra}','t','${M.lawyerA}', ${val})`;
      assert.equal((await tryQuery(cl, base('classification_confirmed_by, classification_confirmed_at', `'${M.lawyerA}', now()`)))?.code, 'P0403');
      assert.equal((await tryQuery(cl, base('filed_marked_by, filed_marked_at', `'${M.lawyerA}', now()`)))?.code, 'P0403');
      assert.equal((await tryQuery(cl, base('filed_on', 'current_date')))?.code, 'P0403');
    });
  });
  it('19: filed_on só muda com case.mark_filed (paralegal não)', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, paralegalA, async (cl) => {
      assert.equal((await tryQuery(cl, `update app.cases set filed_on = current_date where id = '${P1.A.kase}'`))?.code, 'P0403');
    });
  });
  it('6: default_role_permissions também tem piso técnico', async () => {
    for (const p of ['draft.approve', 'document.validate', 'case.classification.confirm', 'procedural_deadline.confirm']) {
      await db.admin.query('begin');
      const e = await tryQuery(db.admin, `insert into app.default_role_permissions (role, permission_code) values ('paralegal', $1)`, [p]);
      await db.admin.query('rollback');
      assert.ok(e && ['23514', '23503'].includes(e.code ?? ''), `${p}: ${JSON.stringify(e)}`);
    }
  });
});

describe('financeiro (itens 8, 11, 13)', () => {
  it('8: estorno exige mesmo recebível, valor oposto ao original, soma entre 0 e o valor; status do recebível não é gravável à mão', async () => {
    const rec = (await db.admin.query(`select id::text, amount::text a from app.receivables where tenant_id = '${T.A}' limit 1`)).rows[0];
    const pay = (await db.admin.query(`select id::text from app.payments where tenant_id = '${T.A}' limit 1`)).rows[0];
    const other = (await db.admin.query(`select id::text from app.receivables where tenant_id = '${T.B}' limit 1`)).rows[0];
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ownerA, async (cl) => {
      const ins = (rid: string, amt: string, rev: string | null) =>
        tryQuery(
          cl,
          `insert into app.payments (tenant_id, receivable_id, amount, paid_on, method, reverses_payment_id, recorded_by) values ('${T.A}',$1,$2,current_date,'pix',$3,'${M.ownerA}')`,
          [rid, amt, rev],
        );
      assert.ok(await ins(rec.id, '-50.00', pay.id), 'estorno com valor diferente do original');
      assert.ok(await ins(rec.id, '99999.00', null), 'soma acima do valor da parcela');
      assert.ok(await ins(other.id, '-100.00', pay.id), 'estorno em outro recebível');
      assert.ok(await tryQuery(cl, `update app.receivables set status = 'paid' where id = $1`, [rec.id]), 'status pago sem pagamento');
      assert.equal(await ins(rec.id, '-100.00', pay.id), null, 'estorno válido passa');
    });
  });
  it('11: payments_select herda o escopo do caso via recebível', async () => {
    const r = await db.admin.query(`select pg_get_expr(polqual, polrelid) q from pg_policy where polname = 'payments_select'`);
    assert.match(r.rows[0].q, /receivables/);
  });
  it('13: contrato por hora exige valor-hora; êxito exige percentual', async () => {
    const ins = (k: string, extra: string) =>
      `insert into app.fee_agreements (tenant_id, client_id, kind, starts_on ${extra.split('|')[0]}) values ('${T.A}','${P1.A.client}','${k}',current_date ${extra.split('|')[1] ?? ''})`;
    for (const k of ['hourly', 'contingency']) {
      await db.admin.query('begin');
      const e = await tryQuery(db.admin, ins(k, ''));
      await db.admin.query('rollback');
      assert.equal(e?.code, '23514', k);
    }
  });
});

describe('RLS e privilégios (itens 9, 10, 12, 18)', () => {
  it('9: equipe não forja notificação de prazo processual nem para caso fora do escopo', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, ownerA, async (cl) => {
      assert.equal(
        (
          await tryQuery(
            cl,
            `insert into app.notifications (tenant_id, recipient_membership_id, kind, title) values ('${T.A}','${M.lawyerA}','procedural_deadline.due','forjado')`,
          )
        )?.code,
        '42501',
      );
      assert.equal(
        await tryQuery(
          cl,
          `insert into app.notifications (tenant_id, recipient_membership_id, kind, title) values ('${T.A}','${M.lawyerA}','task.assigned','ok')`,
        ),
        null,
      );
    });
  });
  it('10: WITH CHECK dos UPDATE herda o escopo do caso', async () => {
    const r = await db.admin.query(
      `select polname, pg_get_expr(polwithcheck, polrelid) c from pg_policy where polname in ('case_parties_update','tasks_update','fee_agreements_update','receivables_update')`,
    );
    assert.equal(r.rowCount, 4);
    for (const x of r.rows) assert.match(x.c, /can_access_case/, x.polname);
  });
  it('12: sem UPDATE de tabela inteira em case_parties/tasks/fee_agreements/notification_preferences; colunas-chave não atualizáveis', async () => {
    for (const t of ['case_parties', 'tasks', 'fee_agreements', 'notification_preferences']) {
      const r = await db.admin.query(
        `select has_table_privilege('app_backend','app.${t}','update') as tbl,
                has_column_privilege('app_backend','app.${t}','tenant_id','update') as tcol,
                has_column_privilege('app_backend','app.${t}','updated_at','update') as ucol`,
      );
      assert.equal(r.rows[0].tbl, false, t);
      assert.equal(r.rows[0].tcol, false, t);
    }
  });
  it('18: worker sem leitura de case_parties', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    assert.equal((await tryQuery(w, `select 1 from app.case_parties limit 1`))?.code, '42501');
    await w.query('rollback');
  });
});

describe('fila (item 14) e índice (item 7)', () => {
  it('14: extend_lease não reanima lease expirada', async () => {
    await db.admin.query('begin');
    await db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [T.A],
    );
    const id = (await db.admin.query(`select ops.emit_event('tenant', $1, 'tenant.created', '{"x":1}'::jsonb) as id`, [T.A])).rows[0].id;
    await db.admin.query('commit');
    const w = await db.connect(LOGINS.worker);
    await w.query(`select * from ops.claim_outbox(1000, 5, '200 milliseconds')`);
    assert.equal((await w.query(`select ops.extend_lease($1, '30 seconds') as r`, [id])).rows[0].r, true, 'lease ativa estende');
    await w.query(`update ops.outbox_events set next_attempt_at = now() where false`).catch(() => undefined);
    await db.admin.query(`update ops.outbox_events set next_attempt_at = now() - interval '1 second' where event_id = $1`, [id]);
    assert.equal((await w.query(`select ops.extend_lease($1, '30 seconds') as r`, [id])).rows[0].r, false, 'lease expirada não é reanimada');
  });
  it('7: índice de validated_by é parcial e válido', async () => {
    const r = await db.admin.query(
      `select i.indisvalid, pg_get_indexdef(i.indexrelid) d from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 'document_versions_validated_by_idx'`,
    );
    assert.equal(r.rowCount, 1);
    assert.ok(r.rows[0].indisvalid);
    assert.match(r.rows[0].d, /WHERE/i);
  });
});

describe('B2 (security-reviewer, PEND-V-74): prazo processual exige procedural_deadline.confirm', () => {
  const INS = `insert into app.procedural_deadlines (tenant_id, case_id, title, due_date, counting_notes, responsible_membership_id, confirmed_by)
    values ('${T.A}','${P1.A.kase}','prazo B2','2027-05-05','contagem sintética','${M.lawyerA}','${M.lawyerA}')`;
  it('papel com .write mas sem .confirm (admin) não cria prazo processual; advogado cria', async () => {
    const c = await db.connect(LOGINS.api);
    const adminCtx: Ctx = { ...lawyerA, role: 'admin' };
    await withCtx(c, adminCtx, async (cl) => {
      assert.equal((await tryQuery(cl, INS, []))?.code, 'P0403');
    });
    await withCtx(c, lawyerA, async (cl) => {
      assert.equal(await tryQuery(cl, INS, []), null);
    });
  });
});
