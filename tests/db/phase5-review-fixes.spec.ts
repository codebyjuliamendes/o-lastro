// Achados dos revisores independentes sobre 0050/0051, tratados em 0052/0053/0054 (A1, A2, M1-M8 e baixos). Postgres REAL; dados sintéticos.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra o banco em 0051 antes de aplicar 0052). Refs: RI-1, RI-5, RI-7, SEC-LGPD-018..021, PEND-V-95.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
const ADMIN_M = 'a1000000-0000-4000-8000-0000000000ad';
const ADMIN_U = 'a0000000-0000-4000-8000-0000000000ad';
const adminCtx: Ctx = { tenant: T.A, membership: ADMIN_M, role: 'admin', kind: 'staff', type: 'user', user: ADMIN_U };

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
});
after(async () => db.dispose());

async function as<T>(ctx: Ctx, fn: (c: Client) => Promise<T>, login: string = LOGINS.api): Promise<T> {
  const c = await db.connect(login);
  try {
    return await withCtx(c, ctx, fn);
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
const addItem = (c: Client, req: string, type: string, id: string, caseId: string | null, impediments = "'{}'") =>
  c.query(
    `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, case_id, match_basis, retention_impediments)
     values ($1,$2,$3,$4,$5,'document',${impediments}::text[]) returning id`,
    [T.A, req, type, id, caseId],
  );
const verify = (c: Client, req: string) =>
  c.query(
    `update app.data_subject_requests set identity_method = 'document_check', identity_evidence_ref = 'conferência-sintética-01', status = 'in_analysis' where id = $1`,
    [req],
  );

describe('A1: impedimentos de retenção recalculados pelo banco', () => {
  it('impedimento forjado vazio é substituído; eligible_for_erasure com caso ativo é recusado mesmo quando o ator "não enxerga"', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c);
      const it = (await addItem(c, req, 'client', P1.A.client, null)).rows[0].id;
      const r = await c.query(`select retention_impediments from app.data_subject_request_items where id = $1`, [it]);
      assert.deepEqual(r.rows[0].retention_impediments, ['active_case']);
      const e = await tryQuery(c, `update app.data_subject_request_items set disposition = 'eligible_for_erasure' where id = $1`, [it]);
      assert.match(e?.message ?? 'sem erro', /impedimento de retenção/);
    });
  });

  it('elegibilidade à eliminação só em pedido de eliminação', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c, 'access');
      const it = (await addItem(c, req, 'document', P1.A.doc, P1.A.kase)).rows[0].id;
      const e = await tryQuery(c, `update app.data_subject_request_items set disposition = 'eligible_for_erasure' where id = $1`, [it]);
      assert.match(e?.message ?? 'sem erro', /eliminação|impedimento/);
    });
  });
});

describe('A2: "cumprido" exige busca e itens decididos', () => {
  it('sem itens ou sem localização posterior à verificação o banco recusa fulfilled/partially_fulfilled', async () => {
    await as(adminCtx, async (c) => {
      const req = await mkReq(c, 'confirmation', ADMIN_M);
      await verify(c, req);
      const e1 = await tryQuery(c, `update app.data_subject_requests set status='answered', outcome='fulfilled', response_summary='x' where id=$1`, [req]);
      assert.match(e1?.message ?? 'sem erro', /localização|item decidido/);
      const it = (await addItem(c, req, 'client', P1.A.client, null)).rows[0].id;
      await c.query(`update app.data_subject_request_items set disposition='included_in_response' where id=$1`, [it]);
      const e2 = await tryQuery(c, `update app.data_subject_requests set status='answered', outcome='fulfilled', response_summary='x' where id=$1`, [req]);
      assert.match(e2?.message ?? 'sem erro', /localização|item decidido/, 'sem evento located após a verificação');
      await c.query(
        `insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail) values ($1,$2,'located',$3,'{"added":1,"total":1}')`,
        [T.A, req, ADMIN_M],
      );
      const ok = await tryQuery(c, `update app.data_subject_requests set status='answered', outcome='fulfilled', response_summary='x' where id=$1`, [req]);
      assert.equal(ok, null);
    });
  });

  it('negativa por retenção exige item retido', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c);
      const e = await tryQuery(c, `update app.data_subject_requests set status='rejected', outcome='denied_retention', response_summary='x' where id=$1`, [
        req,
      ]);
      assert.match(e?.message ?? 'sem erro', /retido/);
    });
  });
});

describe('M7: linha do tempo gerada pelo banco', () => {
  it('evento forjado, retrodatado, incoerente ou com chave solta é recusado; created/identity/item/answered nascem do gatilho', async () => {
    await as(adminCtx, async (c) => {
      const req = await mkReq(c, 'objection', ADMIN_M);
      const forge = (type: string, detail = '{}') =>
        tryQuery(
          c,
          `insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id, detail, created_at) values ($1,$2,$3,$4,$5::jsonb,'2020-01-01')`,
          [T.A, req, type, ADMIN_M, detail],
        );
      assert.match((await forge('answered'))?.message ?? 'sem erro', /gerado pelo banco/);
      assert.match((await forge('created'))?.message ?? 'sem erro', /gerado pelo banco/);
      assert.match((await forge('located', '{"cpf":"x"}'))?.message ?? 'sem erro', /dsr_events_detail_keys|check/);
      assert.equal(await forge('located', '{"added":0,"total":0}'), null);
      const row = await c.query(
        `select created_at > now() - interval '1 minute' as fresh from app.data_subject_request_events where request_id=$1 and event_type='located'`,
        [req],
      );
      assert.equal(row.rows[0].fresh, true, 'created_at é do banco');
      await verify(c, req);
      const types = (await c.query(`select event_type from app.data_subject_request_events where request_id=$1 order by created_at, id`, [req])).rows.map(
        (r) => r.event_type,
      );
      assert.deepEqual(types, ['created', 'located', 'identity_verified', 'in_analysis']);
    });
  });

  it('solicitação encerrada não recebe evento; TRUNCATE barrado nas 3 tabelas', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c, 'objection');
      await c.query(`update app.data_subject_requests set status='rejected', outcome='denied_other', response_summary='x' where id=$1`, [req]);
      const e = await tryQuery(
        c,
        `insert into app.data_subject_request_events (tenant_id, request_id, event_type, actor_membership_id) values ($1,$2,'located',$3)`,
        [T.A, req, M.ownerA],
      );
      assert.match(e?.message ?? 'sem erro', /encerrada/);
      const ev = (await c.query(`select event_type from app.data_subject_request_events where request_id=$1 order by created_at, id`, [req])).rows.map(
        (r) => r.event_type,
      );
      assert.deepEqual(ev, ['created', 'rejected']);
    });
    for (const t of ['data_subject_requests', 'data_subject_request_items', 'data_subject_request_events'])
      await assert.rejects(() => db.admin.query(`truncate app.${t} cascade`), /imutável|truncate/i);
  });
});

describe('M4/M8: carimbos do banco, teto de prazo, identidade com método e quatro olhos', () => {
  it('received_at e identidade são carimbados pelo banco; prazo acima do teto é recusado', async () => {
    await as(adminCtx, async (c) => {
      const id = (
        await c.query(
          `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, received_at, due_at, created_by) values ($1,'access','Titular Sintético','email', '2020-01-01', now() + interval '10 days', $2) returning id`,
          [T.A, ADMIN_M],
        )
      ).rows[0].id;
      const r = await c.query(`select received_at > now() - interval '1 minute' as fresh from app.data_subject_requests where id=$1`, [id]);
      assert.equal(r.rows[0].fresh, true, 'recebimento retrodatado é ignorado');
      const far = await tryQuery(
        c,
        `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by) values ($1,'access','X','email', now() + interval '400 days', $2)`,
        [T.A, ADMIN_M],
      );
      assert.match(far?.message ?? 'sem erro', /dsr_due_ceiling|check/);
    });
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c, 'objection');
      await c.query(`update app.data_subject_requests set identity_method='in_person', identity_evidence_ref='livro-de-atendimento-12' where id = $1`, [req]);
      const r = await c.query(
        `select identity_verified_at > now() - interval '1 minute' as fresh, identity_verified_by from app.data_subject_requests where id=$1`,
        [req],
      );
      assert.equal(r.rows[0].fresh, true, 'carimbo de verificação é do banco');
      assert.equal(r.rows[0].identity_verified_by, M.ownerA);
    });
  });

  it('verificação exige método e evidência (sem CPF em claro) e quatro olhos em access/portability/erasure/anonymization', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c, 'access');
      const noEvidence = await tryQuery(c, `update app.data_subject_requests set identity_method='document_check' where id=$1`, [req]);
      assert.match(noEvidence?.message ?? 'sem erro', /método|dsr_identity_evidence|check/);
      const self = await tryQuery(c, `update app.data_subject_requests set identity_method='document_check', identity_evidence_ref='ref-ok-01' where id=$1`, [
        req,
      ]);
      assert.match(self?.message ?? 'sem erro', /quatro olhos/);
      const req2 = await mkReq(c, 'objection'); // sem quatro olhos: a recusa vem da CHECK de evidência
      const cpf = await tryQuery(c, `update app.data_subject_requests set identity_method='document_check', identity_evidence_ref='52998224725' where id=$1`, [
        req2,
      ]);
      assert.match(cpf?.message ?? 'sem erro', /dsr_evidence_no_cpf|check|constraint/);
    });
    await db.admin.query('begin');
    await db.admin.query(
      `select set_config('app.tenant_id',$1,true), set_config('app.membership_id',$2,true), set_config('app.member_role','owner',true), set_config('app.actor_kind','staff',true), set_config('app.actor_type','user',true), set_config('app.user_id',$3,true)`,
      [T.A, M.ownerA, ctxFor.ownerA.user],
    );
    const req = (
      await db.admin.query(
        `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by) values ($1,'erasure','Quatro Olhos','email', now()+interval '10 days', $2) returning id`,
        [T.A, M.ownerA],
      )
    ).rows[0].id;
    await db.admin.query('commit');
    await as(adminCtx, async (c) => {
      assert.equal(
        await tryQuery(c, `update app.data_subject_requests set identity_method='video_call', identity_evidence_ref='chamada-sintética-7' where id=$1`, [req]),
        null,
      );
    });
  });
});

describe('M5/M6/baixos: grants, FK/entidade, checks', () => {
  it('colunas de carimbo não estão no GRANT de UPDATE do runtime', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c);
      const it = (await addItem(c, req, 'client', P1.A.client, null)).rows[0].id;
      const e1 = await tryQuery(c, `update app.data_subject_request_items set decided_by = $2 where id = $1`, [it, M.ownerA]);
      assert.match(e1?.message ?? 'sem erro', /permission denied/);
      const e2 = await tryQuery(c, `update app.data_subject_requests set row_version = 99, answered_by = $2 where id = $1`, [req, M.ownerA]);
      assert.match(e2?.message ?? 'sem erro', /permission denied/);
    });
  });

  it('entity_id inexistente e case_id divergente são recusados; FK composta de case_id existe', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const req = await mkReq(c);
      const ghost = await tryQuery(
        c,
        `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, match_basis) values ($1,$2,'client',gen_random_uuid(),'name')`,
        [T.A, req],
      );
      assert.match(ghost?.message ?? 'sem erro', /inexistente/);
      const wrong = await tryQuery(
        c,
        `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, case_id, match_basis) values ($1,$2,'document',$3,gen_random_uuid(),'linked')`,
        [T.A, req, P1.A.doc],
      );
      assert.match(wrong?.message ?? 'sem erro', /diverge|foreign key|case_id/);
    });
    const fk = await db.admin.query(`select 1 from pg_constraint where conname = 'dsr_items_case_fk' and convalidated`);
    assert.equal(fk.rowCount, 1);
    const ix = await db.admin.query(`select 1 from pg_indexes where indexname = 'dsr_items_case_idx'`);
    assert.equal(ix.rowCount, 1);
  });

  it('hmac do documento com 32 bytes e last4 só com hmac', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const e1 = await tryQuery(
        c,
        `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by, subject_document_kind, subject_document_hmac) values ($1,'access','X','email', now()+interval '5 days', $2,'cpf','\\x00')`,
        [T.A, M.ownerA],
      );
      assert.match(e1?.message ?? 'sem erro', /dsr_subject_hmac_len|check/);
      const e2 = await tryQuery(
        c,
        `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by, subject_document_last4) values ($1,'access','X','email', now()+interval '5 days', $2,'1234')`,
        [T.A, M.ownerA],
      );
      assert.match(e2?.message ?? 'sem erro', /dsr_last4_needs_hmac|check/);
    });
  });
});

describe('M1/M2/M3: veredito, login do verificador e política de quatro olhos', () => {
  it('M1: política de INSERT do veredito exige actor_type system', async () => {
    const r = await db.admin.query(`select with_check from pg_policies where policyname = 'citation_verdicts_insert'`);
    assert.match(String(r.rows[0].with_check), /ctx_actor_type/);
  });

  it('M2: login do verificador não se declara staff/user nem ai', async () => {
    const c = await db.connect(LOGINS.verifier);
    try {
      for (const ctx of [ctxFor.ownerA, { ...ctxFor.workerA }] as Ctx[]) {
        await c.query('begin');
        const e = await tryQuery(c, `select app.begin_request($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,null,null,null)`, [
          ctx.tenant,
          ctx.membership ?? null,
          ctx.role ?? null,
          ctx.kind,
          ctx.type,
          ctx.user ?? null,
        ]);
        await c.query('rollback');
        assert.match(e?.message ?? 'sem erro', /verificador/, `${ctx.kind}/${ctx.type}`);
      }
      await c.query('begin');
      assert.equal(await tryQuery(c, `select app.begin_request($1::uuid,null,null,'system','system',null,null,null,null)`, [T.A]), null);
      await c.query('rollback');
    } finally {
      await c.end();
    }
  });

  it('M3: approvalPolicy.fourEyes só aceita booleano', async () => {
    await db.admin.query('begin');
    await db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [T.A],
    );
    const bad = await tryQuery(
      db.admin,
      `update app.tenants set settings = jsonb_build_object('approvalPolicy', jsonb_build_object('fourEyes','yes')) where id = $1`,
      [T.A],
    );
    assert.match(bad?.message ?? 'sem erro', /tenants_four_eyes_boolean|check/);
    const ok = await tryQuery(
      db.admin,
      `update app.tenants set settings = jsonb_build_object('approvalPolicy', jsonb_build_object('fourEyes',true)) where id = $1`,
      [T.A],
    );
    assert.equal(ok, null);
    await db.admin.query('rollback');
  });
});
