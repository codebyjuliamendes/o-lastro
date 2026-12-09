// Fase 2 / portal (0034): resgate de código de uso único por DEFINER cujo dono NÃO é superusuário/BYPASSRLS; sessão do contato restrita a tenant/caso;
// RI-1 (cliente nunca decide), worker só registra resultado do envio. Banco real, dados sintéticos.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
let contactA: string, requestA: string, itemA: string, contactB: string;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest();
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
  contactA = (await db.admin.query(`select id from app.client_contacts where tenant_id = $1`, [T.A])).rows[0].id;
  contactB = (await db.admin.query(`select id from app.client_contacts where tenant_id = $1`, [T.B])).rows[0].id;
  requestA = (await db.admin.query(`select id from app.document_requests where tenant_id = $1`, [T.A])).rows[0].id;
  itemA = (await db.admin.query(`select id from app.document_request_items where tenant_id = $1`, [T.A])).rows[0].id;
  // a solicitação do canário precisa estar enviada para o cliente enxergá-la
  await db.admin.query(`update app.document_requests set status = 'sent', sent_at = now() where id = $1`, [requestA]);
});
after(async () => db.dispose());
const clientA = (): Ctx => ({ tenant: T.A, membership: null, role: null, kind: 'client', type: 'client', contact: contactA });
const newLink = async (o: { maxUses?: number; expires?: string; revoked?: boolean } = {}) => {
  const tok = randomBytes(24).toString('base64url');
  const r = await db.admin.query(
    `insert into app.portal_links (tenant_id, contact_id, token_hash, purpose, expires_at, max_uses, revoked_at)
     values ($1,$2,$3,'portal_access', now() + $4::interval, $5, $6) returning id`,
    [T.A, contactA, sha(tok), o.expires?.startsWith('-') ? '1 hour' : (o.expires ?? '1 hour'), o.maxUses ?? 1, o.revoked ? new Date().toISOString() : null],
  );
  if (o.expires?.startsWith('-'))
    await db.admin.query(`update app.portal_links set created_at = now() - interval '2 hours', expires_at = now() + $2::interval where id = $1`, [
      r.rows[0].id,
      o.expires,
    ]);
  return { tok, id: r.rows[0].id as string };
};
const rawErr = async (c: Awaited<ReturnType<TestDb['connect']>>, text: string, v: unknown[] = []) => {
  await c.query('begin');
  try {
    await c.query(text, v);
    return null;
  } catch (e) {
    return e as { code?: string };
  } finally {
    await c.query('rollback');
  }
};
const redeem = async (tok: string, ses = randomBytes(24).toString('base64url')) => {
  const c = await db.connect(LOGINS.api);
  const r = await c.query('select * from app.portal_redeem($1,$2,$3,$4::interval)', [sha(tok), sha(ses), '203.0.113.9', '1 hour']);
  return { rows: r.rows, ses };
};

describe('dono dos DEFINER do portal (sem superusuário/BYPASSRLS)', () => {
  it('portal_owner é nosuperuser/nobypassrls e dono das 3 funções; demais papéis sem privilégio direto nas tabelas de sessão/link', async () => {
    const r = await db.admin.query(`select rolsuper, rolbypassrls from pg_roles where rolname = 'portal_owner'`);
    assert.deepEqual([r.rows[0].rolsuper, r.rows[0].rolbypassrls], [false, false]);
    const f = await db.admin.query(
      `select p.proname, pg_get_userbyid(p.proowner) as owner, p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname like 'portal\\_%' order by 1`,
    );
    assert.deepEqual(
      f.rows.map((x) => [x.proname, x.owner, x.prosecdef]),
      [
        ['portal_redeem', 'portal_owner', true],
        ['portal_session_resolve', 'portal_owner', true],
        ['portal_session_revoke', 'portal_owner', true],
      ],
    );
    const c = await db.connect(LOGINS.api);
    assert.equal((await rawErr(c, `select 1 from app.portal_sessions`))?.code, '42501', 'portal_sessions legível pelo backend');
    // portal_links: backend só com contexto de equipe/worker; cliente enxerga ZERO linhas
    await withCtx(c, clientA(), async (x) => assert.equal((await x.query('select 1 from app.portal_links')).rowCount, 0));
    const w = await db.connect(LOGINS.worker);
    assert.equal((await rawErr(w, `select * from app.portal_redeem($1,$2,null,'1 hour')`, [sha('x'), sha('y')]))?.code, '42501', 'worker não resgata link');
  });
});

describe('resgate do código de uso único (EP-AUTH-004)', () => {
  it('resgata uma vez; segunda vez, expirado, revogado e inexistente falham iguais (nenhuma linha)', async () => {
    const a = await newLink();
    const ok = await redeem(a.tok);
    assert.equal(ok.rows.length, 1);
    assert.equal(ok.rows[0].tenant_id, T.A);
    assert.equal(ok.rows[0].contact_id, contactA);
    assert.equal((await redeem(a.tok)).rows.length, 0, 'uso único');
    assert.equal((await db.admin.query('select failed_attempts from app.portal_links where id = $1', [a.id])).rows[0].failed_attempts, 1);
    assert.equal((await redeem((await newLink({ expires: '-1 minute' })).tok)).rows.length, 0, 'expirado');
    assert.equal((await redeem((await newLink({ revoked: true })).tok)).rows.length, 0, 'revogado');
    assert.equal((await redeem(randomBytes(24).toString('base64url'))).rows.length, 0, 'inexistente');
  });
  it('só o hash é guardado: o token e o token de sessão não aparecem no banco', async () => {
    const l = await newLink();
    const s = await redeem(l.tok);
    assert.equal(s.rows.length, 1);
    const dump =
      JSON.stringify((await db.admin.query('select * from app.portal_links')).rows) +
      JSON.stringify((await db.admin.query('select * from app.portal_sessions')).rows);
    assert.ok(!dump.includes(l.tok) && !dump.includes(s.ses));
  });
  it('trava o link após 10 falhas', async () => {
    const l = await newLink({ maxUses: 1 });
    await redeem(l.tok);
    for (let i = 0; i < 10; i++) await redeem(l.tok);
    assert.ok((await db.admin.query('select locked_until from app.portal_links where id = $1', [l.id])).rows[0].locked_until, 'locked_until');
  });
  it('sessão: resolve, expira e revoga; token errado não resolve', async () => {
    const l = await newLink();
    const s = await redeem(l.tok);
    const c = await db.connect(LOGINS.api);
    assert.equal((await c.query('select * from app.portal_session_resolve($1)', [sha(s.ses)])).rows[0].contact_id, contactA);
    assert.equal((await c.query('select * from app.portal_session_resolve($1)', [sha('outro')])).rowCount, 0);
    assert.equal((await c.query('select app.portal_session_revoke($1) as r', [sha(s.ses)])).rows[0].r, true);
    assert.equal((await c.query('select * from app.portal_session_resolve($1)', [sha(s.ses)])).rowCount, 0, 'revogada');
    const l2 = await newLink();
    const s2 = await redeem(l2.tok);
    await db.admin.query(`update app.portal_sessions set expires_at = now() - interval '1 second' where token_hash = $1`, [sha(s2.ses)]);
    assert.equal((await c.query('select * from app.portal_session_resolve($1)', [sha(s2.ses)])).rowCount, 0, 'expirada');
  });
});

describe('sessão do contato: restrita ao tenant e aos casos autorizados; nunca decide (RI-1)', () => {
  it('vê só o caso concedido do próprio tenant; sem concessão revogada vê nada', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, clientA(), async (x) => {
      const r = await x.query('select id, tenant_id from app.cases');
      assert.deepEqual(
        r.rows.map((y) => [y.id, y.tenant_id]),
        [[P1.A.kase, T.A]],
      );
      assert.equal((await x.query('select 1 from app.clients')).rowCount, 0, 'clients não é do cliente');
      assert.equal((await x.query('select 1 from app.extracted_facts')).rowCount, 0);
      assert.equal((await x.query('select 1 from app.documents')).rowCount, 0, 'documentos da equipe não aparecem');
    });
    await db.admin.query(`update app.case_client_access set revoked_at = now() where tenant_id = $1`, [T.A]);
    await withCtx(c, clientA(), async (x) => assert.equal((await x.query('select 1 from app.cases')).rowCount, 0));
    await db.admin.query(`update app.case_client_access set revoked_at = null where tenant_id = $1`, [T.A]);
    // contato do tenant B com sessão do tenant A: nada
    await withCtx(c, { ...clientA(), contact: contactB }, async (x) => assert.equal((await x.query('select 1 from app.cases')).rowCount, 0));
  });
  it('item: cliente só marca recebido; aprovar/rejeitar/dispensar e editar campos é negado', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, clientA(), async (x) => {
      assert.equal((await x.query('select 1 from app.document_request_items where id = $1', [itemA])).rowCount, 1);
      for (const st of ['approved', 'rejected', 'waived', 'under_review'])
        assert.ok(await tryQuery(x, `update app.document_request_items set status = '${st}' where id = $1`, [itemA]), `cliente decidiu ${st}`);
      assert.ok(await tryQuery(x, `update app.document_request_items set name = 'trocado', status = 'received' where id = $1`, [itemA]), 'campo alterado');
      assert.equal(await tryQuery(x, `update app.document_request_items set status = 'received' where id = $1`, [itemA]), null);
    });
  });
  it('cliente não escreve fatos, aprovações, casos nem mensagens; não lê mensagens da equipe', async () => {
    const c = await db.connect(LOGINS.api);
    await withCtx(c, clientA(), async (x) => {
      assert.equal((await x.query(`update app.cases set title = 'x'`)).rowCount, 0, 'cliente alterou caso');
      assert.ok(await tryQuery(x, `insert into app.tasks (tenant_id, case_id, title) values ('${T.A}','${P1.A.kase}','x')`));
      assert.ok(
        await tryQuery(
          x,
          `insert into app.outbound_messages (tenant_id, case_id, contact_id, channel, purpose, status) values ('${T.A}','${P1.A.kase}','${contactA}','whatsapp','generic_utility','queued')`,
        ),
      );
      assert.ok(
        await tryQuery(
          x,
          `insert into app.case_client_access (tenant_id, case_id, contact_id, granted_by) values ('${T.A}','${P1.A.kase}','${contactA}','${M.ownerA}')`,
        ),
      );
      assert.equal((await x.query('select 1 from app.outbound_messages')).rowCount, 0, 'mensagem bloqueada da equipe é invisível ao cliente');
      assert.equal((await x.query('select 1 from app.operations')).rowCount, 0);
    });
  });
  it('upload do cliente exige can_upload; documento nasce origin client_portal e com o contato; nunca visível ao cliente por padrão', async () => {
    const c = await db.connect(LOGINS.api);
    const up = `insert into app.document_uploads (tenant_id, case_id, file_name, mime_type, size_bytes, sha256, storage_path, expires_at, created_by_contact_id, request_item_id)
                values ('${T.A}','${P1.A.kase}','a.pdf','application/pdf',10,decode('${'ab'.repeat(32)}','hex'),'${T.A}/${P1.A.kase}/up-' || gen_random_uuid(), now() + interval '1 hour','${contactA}','${itemA}')`;
    await withCtx(c, clientA(), async (x) => assert.equal(await tryQuery(x, up), null));
    await db.admin.query(`update app.case_client_access set can_upload = false where tenant_id = $1`, [T.A]);
    await withCtx(c, clientA(), async (x) => assert.ok(await tryQuery(x, up), 'sem can_upload'));
    await db.admin.query(`update app.case_client_access set can_upload = true where tenant_id = $1`, [T.A]);
    await withCtx(c, clientA(), async (x) => {
      assert.ok(
        await tryQuery(
          x,
          `insert into app.documents (tenant_id, case_id, title, origin, created_by_actor, received_from_contact_id) values ('${T.A}','${P1.A.kase}','t','staff_upload','user','${contactA}')`,
        ),
        'origem forjada',
      );
      assert.ok(
        await tryQuery(
          x,
          `insert into app.documents (tenant_id, case_id, title, origin, created_by_actor, received_from_contact_id, visible_to_client) values ('${T.A}','${P1.A.kase}','t','client_portal','client','${contactA}', true)`,
        ),
        'visible_to_client',
      );
      assert.equal(
        await tryQuery(
          x,
          `insert into app.documents (tenant_id, case_id, title, origin, created_by_actor, received_from_contact_id) values ('${T.A}','${P1.A.kase}','t','client_portal','client','${contactA}')`,
        ),
        null,
      );
    });
  });
});

describe('worker: só registra o resultado do envio (RI-1)', () => {
  it('worker atualiza status/provedor da mensagem enfileirada, mas não muda destinatário nem cria mensagem', async () => {
    const m = (
      await db.admin.query(
        `insert into app.outbound_messages (tenant_id, case_id, contact_id, channel, purpose, status, created_by) values ($1,$2,$3,'whatsapp','document_request','queued',$4) returning id`,
        [T.A, P1.A.kase, contactA, M.ownerA],
      )
    ).rows[0].id;
    const w = await db.connect(LOGINS.worker);
    await withCtx(w, ctxFor.workerA, async (x) => {
      assert.ok(await tryQuery(x, `update app.outbound_messages set contact_id = '${contactB}' where id = '${m}'`), 'destinatário alterado');
      assert.ok(
        await tryQuery(
          x,
          `insert into app.outbound_messages (tenant_id, case_id, contact_id, channel, purpose, status) values ('${T.A}','${P1.A.kase}','${contactA}','whatsapp','generic_utility','queued')`,
        ),
      );
      assert.ok(await tryQuery(x, `update app.document_requests set status = 'complete'`), 'worker decidiu solicitação');
      assert.equal(
        await tryQuery(x, `update app.outbound_messages set status = 'sent', provider_message_id = 'dbl-1', sent_at = now() where id = '${m}'`),
        null,
      );
    });
  });
  it('mensagem enviada não volta à fila nem muda de novo (worker)', async () => {
    const w = await db.connect(LOGINS.worker);
    const m = (
      await db.admin.query(
        `insert into app.outbound_messages (tenant_id, case_id, contact_id, channel, purpose, status, created_by) values ($1,$2,$3,'email','document_request','sent',$4) returning id`,
        [T.A, P1.A.kase, contactA, M.ownerA],
      )
    ).rows[0].id;
    await withCtx(w, ctxFor.workerA, async (x) => {
      assert.ok(await tryQuery(x, `update app.outbound_messages set status = 'failed' where id = '${m}'`));
    });
  });
});

describe('equipe: permissões novas message.send / ai.run', () => {
  it('papéis padrão: paralegal tem; viewer e finance não', async () => {
    const r = await db.admin.query(
      `select role::text, permission_code from app.default_role_permissions where permission_code in ('message.send','ai.run') order by 1,2`,
    );
    const set = new Set(r.rows.map((x) => `${x.role}:${x.permission_code}`));
    for (const role of ['owner', 'admin', 'lawyer', 'paralegal'])
      for (const p of ['message.send', 'ai.run']) assert.ok(set.has(`${role}:${p}`), `${role}:${p}`);
    for (const role of ['viewer', 'finance']) for (const p of ['message.send', 'ai.run']) assert.ok(!set.has(`${role}:${p}`));
  });
});
