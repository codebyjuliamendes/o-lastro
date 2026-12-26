// Segredo SINTÉTICO do token do link do portal (só testes) e limite de resgate folgado (o limite em si é testado à parte).
process.env['PORTAL_LINK_SECRET'] ??= 'teste-portal-link-secret-sintetico-0123456789';
process.env['PORTAL_REDEEM_RATE_PER_MIN'] ??= '1000';
process.env['PORTAL_REDEEM_RATE_PER_LINK_PER_MIN'] ??= '1000';
// S5/S6: o padrão fora de teste é NEGAR; os doubles só valem com NODE_ENV=test.
process.env['NODE_ENV'] ??= 'test';
// Apoio de testes com Postgres REAL (sem mocks de banco). Dados exclusivamente sintéticos.
// Cada arquivo de teste cria um banco efêmero a partir das migrações (do zero) e o remove ao final.
import { createHash, randomBytes } from 'node:crypto';
import { Client, Pool } from 'pg';
import { migrate } from '../../tools/migrate';

export const LOGINS = {
  api: 'api_login', // membro de app_backend (NestJS)
  worker: 'worker_login', // membro de app_worker
  sealer: 'sealer_login', // membro de audit_sealer
  verifier: 'verifier_login', // membro de citation_verifier (único com EXECUTE em record_citation_verdict)
} as const;

export interface Ctx {
  tenant: string | null;
  membership?: string | null;
  role?: string | null;
  kind: 'staff' | 'client' | 'system';
  type: 'user' | 'client' | 'system' | 'ai' | 'integration';
  user?: string | null;
  contact?: string | null;
  requestId?: string;
  ip?: string | null;
}

function baseConfig(database: string, user?: string) {
  return { database, user: user ?? process.env.PGUSER ?? 'postgres' };
}

export async function admin(database = 'postgres'): Promise<Client> {
  const c = new Client(baseConfig(database));
  await c.connect();
  return c;
}

export interface TestDb {
  name: string;
  admin: Client;
  connect(login: string): Promise<Client>;
  pool(login: string, max?: number): Pool;
  dispose(): Promise<void>;
}

const LOGIN_SQL = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'api_login')    then create role api_login    login in role app_backend; end if;
  if not exists (select 1 from pg_roles where rolname = 'worker_login') then create role worker_login login in role app_worker;  end if;
  if not exists (select 1 from pg_roles where rolname = 'sealer_login') then create role sealer_login login in role audit_sealer; end if;
  if not exists (select 1 from pg_roles where rolname = 'verifier_login') then create role verifier_login login in role citation_verifier; end if;
end $$;
alter role api_login    set idle_in_transaction_session_timeout = '15s';
alter role api_login    set statement_timeout = '30s';
alter role api_login    set lock_timeout = '5s';
alter role worker_login set idle_in_transaction_session_timeout = '30s';
alter role worker_login set statement_timeout = '120s';
alter role worker_login set lock_timeout = '5s';
alter role sealer_login set idle_in_transaction_session_timeout = '30s';
alter role sealer_login set statement_timeout = '120s';
alter role sealer_login set lock_timeout = '5s';`;

export async function createTestDb(opts: { migrations?: boolean } = {}): Promise<TestDb> {
  const name = `pj_test_${randomBytes(5).toString('hex')}`;
  const root = await admin('postgres');
  await root.query(`create database ${name}`);
  await root.end();
  const a = await admin(name);
  await a.query(await shimSql());
  if (opts.migrations !== false) {
    await migrate(a, undefined, () => undefined);
    await a.query(LOGIN_SQL);
  }
  const pools: Pool[] = [];
  const clients: Client[] = [];
  return {
    name,
    admin: a,
    async connect(login) {
      const c = new Client(baseConfig(name, login));
      await c.connect();
      clients.push(c);
      return c;
    },
    pool(login, max = 4) {
      const p = new Pool({ ...baseConfig(name, login), max });
      pools.push(p);
      return p;
    },
    async dispose() {
      await Promise.all(pools.map((p) => p.end().catch(() => undefined)));
      await Promise.all(clients.map((c) => c.end().catch(() => undefined)));
      await a.end().catch(() => undefined);
      const r = await admin('postgres');
      await r.query(`drop database if exists ${name} with (force)`);
      await r.end();
    },
  };
}

async function shimSql(): Promise<string> {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  return readFileSync(join(__dirname, '..', '..', '..', 'db', 'local', 'supabase_shim.sql'), 'utf8');
}

export function beginRequestSql(ctx: Ctx): { text: string; values: unknown[] } {
  return {
    text: 'select app.begin_request($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,$7::uuid,$8::uuid,$9::inet)',
    values: [
      ctx.tenant,
      ctx.membership ?? null,
      ctx.role ?? null,
      ctx.kind,
      ctx.type,
      ctx.user ?? null,
      ctx.contact ?? null,
      ctx.requestId ?? '00000000-0000-4000-8000-000000000001',
      ctx.ip ?? null,
    ],
  };
}

/** Abre transação, define contexto de requisição, executa e SEMPRE faz rollback (testes não persistem). */
export async function withCtx<T>(c: Client, ctx: Ctx, fn: (c: Client) => Promise<T>): Promise<T> {
  await c.query('begin');
  try {
    const q = beginRequestSql(ctx);
    await c.query(q.text, q.values);
    return await fn(c);
  } finally {
    await c.query('rollback');
  }
}

/** Executa e devolve o erro (ou null) dentro de savepoint, para asserções de falha esperada. */
export async function tryQuery(c: Client, text: string, values: unknown[] = []): Promise<{ code?: string; message?: string } | null> {
  await c.query('savepoint t');
  try {
    await c.query(text, values);
    await c.query('release savepoint t');
    return null;
  } catch (e) {
    await c.query('rollback to savepoint t');
    const err = e as { code?: string; message?: string };
    return { code: err.code, message: err.message };
  }
}

// ---------- Fixtures sintéticas (SEC-CI-000): tenants A e B com todos os papéis; C vazio ----------
export const T = {
  A: 'aaaaaaaa-0000-4000-8000-000000000000',
  B: 'bbbbbbbb-0000-4000-8000-000000000000',
  C: 'cccccccc-0000-4000-8000-000000000000',
};
export const U = {
  ownerA: 'a0000000-0000-4000-8000-000000000001',
  lawyerA: 'a0000000-0000-4000-8000-000000000002',
  paralegalA: 'a0000000-0000-4000-8000-000000000003',
  ownerB: 'b0000000-0000-4000-8000-000000000001',
  lawyerB: 'b0000000-0000-4000-8000-000000000002',
};
export const M = {
  ownerA: 'a1000000-0000-4000-8000-000000000001',
  lawyerA: 'a1000000-0000-4000-8000-000000000002',
  paralegalA: 'a1000000-0000-4000-8000-000000000003',
  ownerB: 'b1000000-0000-4000-8000-000000000001',
  lawyerB: 'b1000000-0000-4000-8000-000000000002',
};

export const ctxFor = {
  ownerA: { tenant: T.A, membership: M.ownerA, role: 'owner', kind: 'staff', type: 'user', user: U.ownerA } as Ctx,
  paralegalA: { tenant: T.A, membership: M.paralegalA, role: 'paralegal', kind: 'staff', type: 'user', user: U.paralegalA } as Ctx,
  ownerB: { tenant: T.B, membership: M.ownerB, role: 'owner', kind: 'staff', type: 'user', user: U.ownerB } as Ctx,
  workerA: { tenant: T.A, membership: null, role: null, kind: 'system', type: 'ai' } as Ctx,
  workerB: { tenant: T.B, membership: null, role: null, kind: 'system', type: 'ai' } as Ctx,
};

/** Semeia como superusuário (ignora RLS) passando pelos gatilhos de auditoria; cada tenant com marcador-canário. */
export async function seedFixtures(a: Client): Promise<void> {
  await a.query(`insert into auth.users (id, email) values
    ('${U.ownerA}','owner@a.test'),('${U.lawyerA}','adv@a.test'),('${U.paralegalA}','par@a.test'),
    ('${U.ownerB}','owner@b.test'),('${U.lawyerB}','adv@b.test')`);
  await a.query(`insert into app.user_profiles (user_id, email, full_name)
    select id, email, 'Sintético ' || email from auth.users`);
  // tenants via contexto de servidor (superusuário é "sessão de servidor") para auditar com tenant correto
  for (const [tid, slug, uf] of [
    [T.A, 'esc-a', 'MA'],
    [T.B, 'esc-b', 'RJ'],
    [T.C, 'esc-c', 'SP'],
  ] as const) {
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      tid,
    ]);
    await a.query(
      `insert into app.tenants (id, slug, legal_name, display_name, oab_seccional_uf, status)
      values ($1, $2, $3, $3, $4, 'active')`,
      [tid, slug, `Canário ${slug.toUpperCase()}`, uf],
    );
    await a.query('commit');
  }
  const mem: Array<[string, string, string, string, string]> = [
    [M.ownerA, T.A, U.ownerA, 'owner', 'active'],
    [M.lawyerA, T.A, U.lawyerA, 'lawyer', 'active'],
    [M.paralegalA, T.A, U.paralegalA, 'paralegal', 'active'],
    [M.ownerB, T.B, U.ownerB, 'owner', 'active'],
    [M.lawyerB, T.B, U.lawyerB, 'lawyer', 'active'],
  ];
  for (const [id, tid, uid, role, st] of mem) {
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      tid,
    ]);
    await a.query(`insert into app.memberships (id, tenant_id, user_id, role, status) values ($1,$2,$3,$4,$5)`, [id, tid, uid, role, st]);
    await a.query('commit');
  }
  for (const tid of [T.A, T.B]) {
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
      tid,
    ]);
    await a.query(`insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'viewer','member.read',true)`, [tid]);
    await a.query(`select ops.emit_event('tenant', $1, 'tenant.created', '{"canary":"${tid}"}'::jsonb)`, [tid]);
    await a.query(`insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,'canary-key-${tid.slice(0, 4)}','POST /v1/x', '\\x00')`, [
      tid,
    ]);
    await a.query('commit');
  }
  await seedPhase1(a);
}

/** Linhas-canário da Fase 1 por tenant (matriz de isolamento exige uma linha em B em TODA tabela de tenant). */
export const P1 = {
  A: {
    client: 'a2000000-0000-4000-8000-000000000001',
    kase: 'a3000000-0000-4000-8000-000000000001',
    doc: 'a4000000-0000-4000-8000-000000000001',
    ver: 'a5000000-0000-4000-8000-000000000001',
  },
  B: {
    client: 'b2000000-0000-4000-8000-000000000001',
    kase: 'b3000000-0000-4000-8000-000000000001',
    doc: 'b4000000-0000-4000-8000-000000000001',
    ver: 'b5000000-0000-4000-8000-000000000001',
  },
};
async function seedPhase1(a: Client): Promise<void> {
  // bancos migrados só até a Fase 0 (ex.: fk-delete.spec) não têm as tabelas da Fase 1
  if (!(await a.query(`select to_regclass('app.document_uploads') as t`)).rows[0].t) return;
  for (const [tid, mem, uid, p] of [
    [T.A, M.lawyerA, U.lawyerA, P1.A],
    [T.B, M.lawyerB, U.lawyerB, P1.B],
  ] as const) {
    await a.query('begin');
    // sessão de servidor humana (staff/user): necessária ao carimbo do prazo processual (RI-4) mesmo no seed
    await a.query(
      `select set_config('app.tenant_id',$1,true), set_config('app.membership_id',$2,true), set_config('app.member_role','lawyer',true),
              set_config('app.actor_kind','staff',true), set_config('app.actor_type','user',true), set_config('app.user_id',$3,true)`,
      [tid, mem, uid],
    );
    const sha = Buffer.alloc(32, 7);
    await a.query(`insert into app.clients (id, tenant_id, kind, name, created_by) values ($1,$2,'individual','Cliente Sintético',$3)`, [p.client, tid, mem]);
    await a.query(`insert into app.parties (tenant_id, kind, name, linked_client_id) values ($1,'company','Parte Sintética',$2)`, [tid, p.client]);
    await a.query(`select app.next_counter($1, 'case_code')`, [tid]);
    await a.query(
      `insert into app.cases (id, tenant_id, client_id, code, title, responsible_membership_id, created_by) values ($1,$2,$3,'2026-000001','Caso Sintético',$4,$4)`,
      [p.kase, tid, p.client, mem],
    );
    await a.query(`insert into app.proceedings (tenant_id, case_id, cnj_number, is_primary) values ($1,$2,'0000001-00.2026.8.10.0001',true)`, [tid, p.kase]);
    await a.query(`insert into app.case_members (tenant_id, case_id, membership_id, granted_by) values ($1,$2,$3,$3)`, [tid, p.kase, mem]);
    await a.query(
      `insert into app.internal_deadlines (tenant_id, case_id, kind, title, due_at, created_by) values ($1,$2,'custom','Prazo interno sintético', now() + interval '3 days', $3)`,
      [tid, p.kase, mem],
    );
    await a.query(
      `insert into app.procedural_deadlines (tenant_id, case_id, title, due_date, counting_notes, responsible_membership_id, confirmed_by)
       values ($1,$2,'Prazo processual sintético', current_date + 15, 'contagem sintética: 15 dias úteis', $3, $3)`,
      [tid, p.kase, mem],
    );
    await a.query(`insert into app.documents (id, tenant_id, case_id, title, created_by) values ($1,$2,$3,'Documento Sintético',$4)`, [
      p.doc,
      tid,
      p.kase,
      mem,
    ]);
    await a.query(
      `insert into app.document_versions (id, tenant_id, document_id, case_id, version_no, storage_path, sha256, size_bytes, mime_type, uploaded_by_actor, uploaded_by)
       values ($1,$2,$3,$4,1,$5,$6,10,'application/pdf','user',$7)`,
      [p.ver, tid, p.doc, p.kase, `${tid}/${p.kase}/${p.doc}/v1`, sha, mem],
    );
    await a.query(`update app.documents set current_version_id = $1 where id = $2`, [p.ver, p.doc]);
    await a.query(
      `insert into app.document_uploads (tenant_id, case_id, file_name, mime_type, size_bytes, sha256, storage_path, expires_at, created_by)
       values ($1,$2,'a.pdf','application/pdf',10,$3,$4, now() + interval '1 hour', $5)`,
      [tid, p.kase, sha, `${tid}/${p.kase}/upload-canary`, mem],
    );
    // Fase 1 (migração 0020): linhas-canário
    await a.query(`insert into app.case_parties (tenant_id, case_id, party_id, role) select $1, $2, id, 'defendant' from app.parties where tenant_id = $1`, [
      tid,
      p.kase,
    ]);
    await a.query(`insert into app.tasks (tenant_id, case_id, title, created_by) values ($1,$2,'Tarefa sintética',$3)`, [tid, p.kase, mem]);
    await a.query(`insert into app.notifications (tenant_id, recipient_membership_id, kind, title) values ($1,$2,'task.assigned','Aviso sintético')`, [
      tid,
      mem,
    ]);
    await a.query(`insert into app.notification_preferences (tenant_id, membership_id, kind, in_app, email) values ($1,$2,'task.assigned',true,false)`, [
      tid,
      mem,
    ]);
    const fee = await a.query(
      `insert into app.fee_agreements (tenant_id, case_id, client_id, kind, total_amount, starts_on, created_by) values ($1,$2,$3,'fixed',3000.00,current_date,$4) returning id`,
      [tid, p.kase, p.client, mem],
    );
    const rec = await a.query(
      `insert into app.receivables (tenant_id, agreement_id, case_id, client_id, description, installment_no, due_on, amount, created_by)
       values ($1,$2,$3,$4,'Parcela sintética',1,current_date + 30,1000.00,$5) returning id`,
      [tid, fee.rows[0].id, p.kase, p.client, mem],
    );
    await a.query(`insert into app.payments (tenant_id, receivable_id, amount, paid_on, method, recorded_by) values ($1,$2,100.00,current_date,'pix',$3)`, [
      tid,
      rec.rows[0].id,
      mem,
    ]);
    if ((await a.query(`select to_regclass('app.document_requests') as t`)).rows[0].t) {
      // Fase 2 (migração 0027): linhas-canário
      const ct = await a.query(`insert into app.client_contacts (tenant_id, client_id, name) values ($1,$2,'Contato Sintético') returning id`, [tid, p.client]);
      const rq = await a.query(
        `insert into app.document_requests (tenant_id, case_id, contact_id, title, created_by) values ($1,$2,$3,'Solicitação sintética',$4) returning id`,
        [tid, p.kase, ct.rows[0].id, mem],
      );
      await a.query(
        `insert into app.document_request_items (tenant_id, request_id, case_id, doc_type, name) values ($1,$2,$3,'rg','Documento de identidade sintético')`,
        [tid, rq.rows[0].id, p.kase],
      );
      const run = await a.query(
        `insert into app.ai_runs (tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, retention_policy, zdr_attested)
         values ($1,$2,'extraction','double','deterministic-double','extract-facts','v0','zdr-double',true) returning id`,
        [tid, p.kase],
      );
      const pg = await a.query(`insert into app.document_pages (tenant_id, document_version_id, case_id, page_no) values ($1,$2,$3,1) returning id`, [
        tid,
        p.ver,
        p.kase,
      ]);
      const txt = 'Valor do contrato: R$ 1.000,00';
      const pt = await a.query(
        `insert into app.document_page_texts (tenant_id, page_id, document_version_id, case_id, page_no, revision, source, engine, text, text_sha256, ai_run_id)
         values ($1,$2,$3,$4,1,1,'ocr','ocr-double',$5,$6,$7) returning id`,
        [tid, pg.rows[0].id, p.ver, p.kase, txt, Buffer.alloc(32, 3), run.rows[0].id],
      );
      const ft = await a.query(
        `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_numeric, confidence, ai_run_id) values ($1,$2,'amount','valor do contrato',1000,0.9,$3) returning id`,
        [tid, p.kase, run.rows[0].id],
      );
      await a.query(
        `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
         values ($1,$2,$3,$4,$5,1,$6,19,$7)`,
        [tid, p.kase, ft.rows[0].id, p.ver, pt.rows[0].id, 'R$ 1.000,00', txt.length],
      );
      if ((await a.query(`select to_regclass('app.procedural_deadline_suggestions') as t`)).rows[0].t)
        await a.query(
          `insert into app.procedural_deadline_suggestions (tenant_id, case_id, fact_id, hint_text, ai_run_id) values ($1,$2,$3,'prazo canário sintético',$4)`,
          [tid, p.kase, ft.rows[0].id, run.rows[0].id],
        );
      if ((await a.query(`select to_regclass('app.drafts') as t`)).rows[0].t) {
        // Fase 3 (migração 0041): resumo, minuta (versão + referência), achado, aprovação e concessão de suporte (linhas-canário sintéticas)
        const sm = await a.query(
          `insert into app.case_summaries (tenant_id, case_id, version_no, ai_run_id, validated_facts, pending_facts) values ($1,$2,1,$3,1,0) returning id`,
          [tid, p.kase, run.rows[0].id],
        );
        const si = await a.query(
          `insert into app.case_summary_items (tenant_id, summary_id, case_id, section, position, kind, text, fact_id)
           values ($1,$2,$3,'facts',0,'fact','valor do contrato: R$ 1.000,00',$4) returning id`,
          [tid, sm.rows[0].id, p.kase, ft.rows[0].id],
        );
        await a.query(
          `insert into app.citations (tenant_id, case_id, summary_item_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
           values ($1,$2,$3,$4,$5,1,$6,19,$7)`,
          [tid, p.kase, si.rows[0].id, p.ver, pt.rows[0].id, 'R$ 1.000,00', txt.length],
        );
        // só fato CONFERIDO por pessoa fundamenta minuta (migração 0045, RI-2): segundo fato canário, confirmado no contexto humano do seed
        const ft2 = await a.query(
          `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_numeric, confidence, ai_run_id) values ($1,$2,'amount','valor conferido do contrato',1000,0.9,$3) returning id`,
          [tid, p.kase, run.rows[0].id],
        );
        await a.query(
          `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
           values ($1,$2,$3,$4,$5,1,$6,19,$7)`,
          [tid, p.kase, ft2.rows[0].id, p.ver, pt.rows[0].id, 'R$ 1.000,00', txt.length],
        );
        await a.query(`update app.extracted_facts set status = 'confirmed' where id = $1`, [ft2.rows[0].id]);
        const dr = await a.query(`insert into app.drafts (tenant_id, case_id, title, created_by) values ($1,$2,'Minuta sintética',$3) returning id`, [
          tid,
          p.kase,
          mem,
        ]);
        const dv = await a.query(
          `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state)
           values ($1,$2,$3,1,$4::jsonb,'user',$5,'ai_draft') returning id, content_sha256`,
          [
            tid,
            dr.rows[0].id,
            p.kase,
            JSON.stringify({ blocks: [{ type: 'assertion', id: 'a1', text: 'valor do contrato: R$ 1.000,00', factIds: [ft2.rows[0].id] }] }),
            mem,
          ],
        );
        await a.query(
          `insert into app.draft_version_references (tenant_id, draft_version_id, case_id, anchor, ref_kind, fact_id) values ($1,$2,$3,'a1','fact',$4)`,
          [tid, dv.rows[0].id, p.kase, ft2.rows[0].id],
        );
        await a.query(
          `insert into app.review_findings (tenant_id, case_id, draft_version_id, category, severity, rule_code, message, anchor, ai_run_id)
           values ($1,$2,$3,'structural','info','canary_rule','Achado sintético','a1',$4)`,
          [tid, p.kase, dv.rows[0].id, run.rows[0].id],
        );
        await a.query(`update app.draft_versions set review_state = 'in_review' where id = $1`, [dv.rows[0].id]);
        const apr = await a.query(
          `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, content_sha256) values ($1,$2,$3,'approved',$4,$5) returning id`,
          [tid, p.kase, dv.rows[0].id, mem, dv.rows[0].content_sha256],
        );
        if ((await a.query(`select to_regclass('app.exports') as t`)).rows[0].t)
          // Fase 4 (migração 0068): exportação canário da versão aprovada (hash/caminho sintéticos; nenhum arquivo real)
          await a.query(
            `insert into app.exports (tenant_id, case_id, draft_id, draft_version_id, approval_id, format, content_sha256, artifact_sha256, size_bytes, storage_path, renderer, exported_by)
             values ($1,$2,$3,$4,$5,'docx',$6,$7,10,$8,'docx-writer@1',$9)`,
            [
              tid,
              p.kase,
              dr.rows[0].id,
              dv.rows[0].id,
              apr.rows[0].id,
              dv.rows[0].content_sha256,
              Buffer.alloc(32, 5),
              `${tid}/${p.kase}/exports/canario.docx`,
              mem,
            ],
          );
        await a.query(
          `insert into app.support_access_grants (tenant_id, reason, scope, granted_by, expires_at) values ($1,'Concessão sintética de suporte',array['diagnostics'], $2, now() + interval '1 day')`,
          [tid, mem],
        );
      }
      if ((await a.query(`select to_regclass('app.citation_verdicts') as t`)).rows[0].t) {
        // Fase 4 (migração 0049): veredito do verificador de citação (linha-canário sintética)
        await a.query(
          `insert into app.citation_verdicts (tenant_id, legal_kind, reference_text, canonical_citation, source_ref, source_sha256, verifier)
           values ($1,'statute','Lei Sintética canário','Lei Sintética canário','SINT-LEI-CANARIO',$2,'citation-verifier@v0')`,
          [tid, Buffer.alloc(32, 9)],
        );
      }
      if ((await a.query(`select to_regclass('app.template_families') as t`)).rows[0].t) {
        // Fase 4 (migração 0044): modelo (família, versão homologada, variável) e vínculo da minuta canário (linhas-canário sintéticas)
        const tf = await a.query(
          `insert into app.template_families (tenant_id, name, doc_kind, created_by) values ($1,'Modelo canário sintético','petição',$2) returning id`,
          [tid, mem],
        );
        const tv = await a.query(
          `insert into app.template_versions (tenant_id, family_id, version_no, storage_path, sha256, size_bytes, created_by) values ($1,$2,1,$3,$4,10,$5) returning id`,
          [tid, tf.rows[0].id, `${tid}/templates/canario/1.docx`, Buffer.alloc(32, 7), mem],
        );
        await a.query(`insert into app.template_variables (tenant_id, template_version_id, key, label, type) values ($1,$2,'valor','Valor','money')`, [
          tid,
          tv.rows[0].id,
        ]);
        await a.query(`select set_config('app.member_role','owner',true)`); // homologar exige template.homologate (owner/admin)
        await a.query(`update app.template_versions set status = 'homologated' where id = $1`, [tv.rows[0].id]);
        await a.query(`select set_config('app.member_role','lawyer',true)`);
        await a.query(`insert into app.draft_templates (tenant_id, draft_id, template_version_id, linked_by) values ($1,$2,$3,$4)`, [
          tid,
          (await a.query(`select id from app.drafts where tenant_id = $1 order by created_at limit 1`, [tid])).rows[0].id,
          tv.rows[0].id,
          mem,
        ]);
      }
      if ((await a.query(`select to_regclass('app.data_subject_requests') as t`)).rows[0].t) {
        // Fase 5 (migração 0051): solicitação de titular, item e evento (linhas-canário sintéticas; privacy.manage = owner)
        await a.query(`select set_config('app.member_role','owner',true)`);
        const dr = await a.query(
          `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by) values ($1,'access','Titular canário sintético','email', now() + interval '15 days', $2) returning id`,
          [tid, mem],
        );
        await a.query(
          `insert into app.data_subject_request_items (tenant_id, request_id, entity_type, entity_id, match_basis) values ($1,$2,'client',$3,'name')`,
          [tid, dr.rows[0].id, p.client],
        );
        // o evento `created` nasce do gatilho dsr_emit_events (0052)
        await a.query(`select set_config('app.member_role','lawyer',true)`);
      }
      if ((await a.query(`select to_regclass('app.portal_links') as t`)).rows[0].t) {
        // Fase 2 / portal (migração 0034): linhas-canário (hash aleatório; nenhum token real)
        await a.query(`insert into app.case_client_access (tenant_id, case_id, contact_id, granted_by) values ($1,$2,$3,$4)`, [
          tid,
          p.kase,
          ct.rows[0].id,
          mem,
        ]);
        const lk = await a.query(
          `insert into app.portal_links (tenant_id, contact_id, token_hash, purpose, document_request_id, expires_at, created_by)
           values ($1,$2,$3,'document_request',$4, now() + interval '1 day', $5) returning id`,
          [tid, ct.rows[0].id, createHash('sha256').update(randomBytes(16)).digest(), rq.rows[0].id, mem],
        );
        await a.query(
          `insert into app.portal_sessions (tenant_id, contact_id, link_id, token_hash, expires_at) values ($1,$2,$3,$4, now() + interval '1 hour')`,
          [tid, ct.rows[0].id, lk.rows[0].id, createHash('sha256').update(randomBytes(16)).digest()],
        );
        await a.query(
          `insert into app.outbound_messages (tenant_id, case_id, document_request_id, contact_id, channel, purpose, status, blocked_reason, created_by)
           values ($1,$2,$3,$4,'whatsapp','document_request','blocked','no_consent',$5)`,
          [tid, p.kase, rq.rows[0].id, ct.rows[0].id, mem],
        );
        await a.query(
          `insert into app.operations (tenant_id, case_id, type, status, resource_type, resource_id, created_by) values ($1,$2,'extraction','queued','case',$2,$3)`,
          [tid, p.kase, mem],
        );
        if ((await a.query(`select to_regclass('app.usage_rollups') as t`)).rows[0].t) {
          // Fase 3 (migração 0038): metering, franquia e canal do contato (linhas-canário; endereço sintético cifrado = bytes aleatórios)
          await a.query(
            `insert into app.plan_entitlements (tenant_id, plan_key, plan_name, metric, period_limit, valid_from) values ($1,'piloto','Plano piloto sintético','ocr_pages',100,current_date - 1)`, // -1 dia: consume_usage lê a data no fuso do tenant (BRT); current_date lê o fuso do servidor (UTC) e entre 21h-24h BRT fica 1 dia à frente
            [tid],
          );
          await a.query(
            `insert into app.usage_events (tenant_id, metric, quantity, source_type, case_id, idempotency_key) values ($1,'ocr_pages',1,'canary',$2,$3)`,
            [tid, p.kase, `canary-${tid}`],
          );
          await a.query(
            `insert into app.usage_rollups (tenant_id, metric, period_start, used) values ($1,'ocr_pages',date_trunc('month', clock_timestamp() at time zone 'America/Sao_Paulo')::date,1)`,
            [tid],
          );
          await a.query(`insert into app.contact_channels (tenant_id, contact_id, channel, address_ciphertext, address_hmac) values ($1,$2,'email',$3,$4)`, [
            tid,
            ct.rows[0].id,
            randomBytes(32),
            randomBytes(32),
          ]);
        }
      }
    }
    await a.query('commit');
  }
}

/** Sela a trilha dos tenants A e B (linha-canário em audit.seals). Chamar após seedFixtures. */
export async function sealFixtures(a: Client): Promise<void> {
  for (const tid of [T.A, T.B]) await a.query('select audit.seal_tenant($1)', [tid]);
}
