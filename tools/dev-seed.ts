// Seed SINTÉTICO de desenvolvimento local (scripts/dev-api.sh). NUNCA roda fora de banco local: dados obviamente fictícios.
// Idempotente: ids determinísticos; se o tenant de dev já existe, não insere de novo (auditoria é append-only: nada é apagado).
// Roda como superusuário local (PG*), passando pelos gatilhos de auditoria com contexto de servidor, como tests/support/pg.ts.
// Uso: node dist/tools/dev-seed.js <arquivo-de-saida.json>
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Client } from 'pg';

const TENANT = 'de000000-0000-4000-8000-000000000001';
const USER = 'de100000-0000-4000-8000-000000000001';
const MEMBERSHIP = 'de200000-0000-4000-8000-000000000001';
const API_LOGIN = 'lastro_dev_api';

interface CaseSeed {
  id: string;
  client: number;
  title: string;
  cnj: string;
  docs: Array<{ id: string; ver: string; title: string; pages: string[] }>;
  facts: Array<{ type: string; label: string; doc: number; page: number; quote: string; numeric?: number; confirmed?: boolean }>;
}

const CLIENTS = [
  { id: 'de300000-0000-4000-8000-000000000001', kind: 'individual', name: 'Fulana de Tal Fictícia' },
  { id: 'de300000-0000-4000-8000-000000000002', kind: 'company', name: 'Empresa Exemplo Fictícia Ltda.' },
  { id: 'de300000-0000-4000-8000-000000000003', kind: 'individual', name: 'Beltrano Sintético da Silva' },
];

const CASES: CaseSeed[] = [
  {
    id: 'de400000-0000-4000-8000-000000000001',
    client: 0,
    title: 'Ação de cobrança fictícia (exemplo)',
    cnj: '0000101-00.2026.8.10.0001',
    docs: [
      {
        id: 'de500000-0000-4000-8000-000000000011',
        ver: 'de600000-0000-4000-8000-000000000011',
        title: 'Contrato de prestação de serviços (fictício)',
        pages: [
          'CONTRATO FICTÍCIO. Contratante: Fulana de Tal Fictícia. Valor do contrato: R$ 12.500,00.',
          'Cláusula 5. Vencimento da obrigação em 10/03/2026. Foro da comarca de São Luís/MA.',
        ],
      },
      {
        id: 'de500000-0000-4000-8000-000000000012',
        ver: 'de600000-0000-4000-8000-000000000012',
        title: 'Notificação extrajudicial (fictícia)',
        pages: ['Notificação enviada em 01/04/2026 cobrando o saldo de R$ 12.500,00 (documento sintético).'],
      },
    ],
    facts: [
      { type: 'amount', label: 'valor do contrato', doc: 0, page: 1, quote: 'R$ 12.500,00', numeric: 12500, confirmed: true },
      { type: 'date', label: 'vencimento da obrigação', doc: 0, page: 2, quote: '10/03/2026' },
      { type: 'date', label: 'data da notificação', doc: 1, page: 1, quote: '01/04/2026' },
    ],
  },
  {
    id: 'de400000-0000-4000-8000-000000000002',
    client: 1,
    title: 'Reclamação trabalhista fictícia (exemplo)',
    cnj: '0000202-00.2026.5.16.0001',
    docs: [
      {
        id: 'de500000-0000-4000-8000-000000000021',
        ver: 'de600000-0000-4000-8000-000000000021',
        title: 'Termo de rescisão (fictício)',
        pages: ['TERMO FICTÍCIO. Admissão em 02/01/2024. Desligamento em 30/06/2026. Saldo de salário R$ 3.100,00.'],
      },
    ],
    facts: [
      { type: 'date', label: 'data de admissão', doc: 0, page: 1, quote: '02/01/2024' },
      { type: 'amount', label: 'saldo de salário', doc: 0, page: 1, quote: 'R$ 3.100,00', numeric: 3100 },
    ],
  },
  {
    id: 'de400000-0000-4000-8000-000000000003',
    client: 2,
    title: 'Revisional de aluguel fictícia (exemplo)',
    cnj: '0000303-00.2026.8.10.0001',
    docs: [
      {
        id: 'de500000-0000-4000-8000-000000000031',
        ver: 'de600000-0000-4000-8000-000000000031',
        title: 'Contrato de locação (fictício)',
        pages: ['LOCAÇÃO FICTÍCIA. Aluguel mensal de R$ 2.000,00, reajuste anual pelo índice sintético.'],
      },
    ],
    facts: [{ type: 'amount', label: 'aluguel mensal', doc: 0, page: 1, quote: 'R$ 2.000,00', numeric: 2000 }],
  },
];

async function ctx(a: Client, role = 'owner'): Promise<void> {
  await a.query(
    `select set_config('app.tenant_id',$1,true), set_config('app.membership_id',$2,true), set_config('app.member_role',$3,true),
            set_config('app.actor_kind','staff',true), set_config('app.actor_type','user',true), set_config('app.user_id',$4,true)`,
    [TENANT, MEMBERSHIP, role, USER],
  );
}

async function seed(a: Client): Promise<void> {
  await a.query(`insert into auth.users (id, email) values ($1,'advogada@exemplo.invalid') on conflict do nothing`, [USER]);
  await a.query(
    `insert into app.user_profiles (user_id, email, full_name) values ($1,'advogada@exemplo.invalid','Dra. Ficticia Exemplo') on conflict do nothing`,
    [USER],
  );
  await a.query('begin');
  await a.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [TENANT]);
  await a.query(
    `insert into app.tenants (id, slug, legal_name, display_name, oab_seccional_uf, status)
     values ($1,'escritorio-ficticio','Escritório Fictício de Exemplo','Escritório Fictício','MA','active')`,
    [TENANT],
  );
  await a.query(`insert into app.memberships (id, tenant_id, user_id, role, status) values ($1,$2,$3,'owner','active')`, [MEMBERSHIP, TENANT, USER]);
  await a.query('commit');

  await a.query('begin');
  await ctx(a, 'lawyer');
  const mem = MEMBERSHIP;
  for (const c of CLIENTS)
    await a.query(`insert into app.clients (id, tenant_id, kind, name, created_by) values ($1,$2,$3,$4,$5)`, [c.id, TENANT, c.kind, c.name, mem]);
  const run = await a.query<{ id: string }>(
    `insert into app.ai_runs (tenant_id, purpose, provider, model, prompt_template, prompt_version, retention_policy, zdr_attested)
     values ($1,'extraction','double','deterministic-double','extract-facts','v0','zdr-double',true) returning id`,
    [TENANT],
  );
  let n = 0;
  for (const k of CASES) {
    const code = (await a.query<{ v: string }>(`select app.next_counter($1,'case_code')::text as v`, [TENANT])).rows[0]!.v;
    await a.query(`insert into app.cases (id, tenant_id, client_id, code, title, responsible_membership_id, created_by) values ($1,$2,$3,$4,$5,$6,$6)`, [
      k.id,
      TENANT,
      CLIENTS[k.client]!.id,
      `2026-${code.padStart(6, '0')}`,
      k.title,
      mem,
    ]);
    await a.query(`insert into app.proceedings (tenant_id, case_id, cnj_number, is_primary) values ($1,$2,$3,true)`, [TENANT, k.id, k.cnj]);
    await a.query(`insert into app.case_members (tenant_id, case_id, membership_id, granted_by) values ($1,$2,$3,$3)`, [TENANT, k.id, mem]);
    await a.query(
      `insert into app.internal_deadlines (tenant_id, case_id, kind, title, due_at, created_by) values ($1,$2,'custom','Revisar documentos (fictício)', now() + interval '5 days', $3)`,
      [TENANT, k.id, mem],
    );
    await a.query(
      `insert into app.procedural_deadlines (tenant_id, case_id, title, due_date, counting_notes, responsible_membership_id, confirmed_by)
       values ($1,$2,'Prazo de contestação (fictício)', current_date + 15, 'contagem fictícia: 15 dias úteis', $3, $3)`,
      [TENANT, k.id, mem],
    );
    const pageTexts: string[][] = [];
    for (const d of k.docs) {
      const ids: string[] = [];
      const bytes = Buffer.from(d.pages.join('\n'), 'utf8');
      await a.query(`insert into app.documents (id, tenant_id, case_id, title, created_by) values ($1,$2,$3,$4,$5)`, [d.id, TENANT, k.id, d.title, mem]);
      await a.query(
        `insert into app.document_versions (id, tenant_id, document_id, case_id, version_no, storage_path, sha256, size_bytes, mime_type, uploaded_by_actor, uploaded_by)
         values ($1,$2,$3,$4,1,$5,$6,$7,'application/pdf','user',$8)`,
        [d.ver, TENANT, d.id, k.id, `${TENANT}/${k.id}/${d.id}/v1`, createHash('sha256').update(bytes).digest(), bytes.length, mem],
      );
      await a.query(`update app.documents set current_version_id = $1 where id = $2`, [d.ver, d.id]);
      for (const [i, text] of d.pages.entries()) {
        const pg = await a.query<{ id: string }>(
          `insert into app.document_pages (tenant_id, document_version_id, case_id, page_no) values ($1,$2,$3,$4) returning id`,
          [TENANT, d.ver, k.id, i + 1],
        );
        const pt = await a.query<{ id: string }>(
          `insert into app.document_page_texts (tenant_id, page_id, document_version_id, case_id, page_no, revision, source, engine, text, text_sha256, ai_run_id)
           values ($1,$2,$3,$4,$5,1,'ocr','ocr-double',$6,$7,$8) returning id`,
          [TENANT, pg.rows[0]!.id, d.ver, k.id, i + 1, text, createHash('sha256').update(text).digest(), run.rows[0]!.id],
        );
        ids.push(pt.rows[0]!.id);
      }
      pageTexts.push(ids);
    }
    let confirmedFact: string | undefined;
    for (const f of k.facts) {
      const d = k.docs[f.doc]!;
      const text = d.pages[f.page - 1]!;
      const start = text.indexOf(f.quote);
      if (start < 0) throw new Error(`citação não encontrada no texto da página: ${f.quote}`);
      const ft = await a.query<{ id: string }>(
        `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_text, value_numeric, confidence, ai_run_id)
         values ($1,$2,$3,$4,$5,$6,0.9,$7) returning id`,
        [TENANT, k.id, f.type, f.label, f.quote, f.numeric ?? null, run.rows[0]!.id],
      );
      // RI-2: todo fato cita documento + página (sem citação não persiste como fato)
      await a.query(
        `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [TENANT, k.id, ft.rows[0]!.id, d.ver, pageTexts[f.doc]![f.page - 1], f.page, f.quote, start, start + f.quote.length],
      );
      if (f.confirmed) {
        await a.query(`update app.extracted_facts set status = 'confirmed' where id = $1`, [ft.rows[0]!.id]);
        confirmedFact = ft.rows[0]!.id;
      }
    }
    if (confirmedFact && n === 0) {
      const dr = await a.query<{ id: string }>(
        `insert into app.drafts (id, tenant_id, case_id, title, created_by) values ('de700000-0000-4000-8000-000000000001',$1,$2,'Petição inicial (minuta fictícia)',$3) returning id`,
        [TENANT, k.id, mem],
      );
      await a.query(
        `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state)
         values ($1,$2,$3,1,$4::jsonb,'user',$5,'ai_draft') returning id`,
        [
          TENANT,
          dr.rows[0]!.id,
          k.id,
          JSON.stringify({ blocks: [{ type: 'assertion', id: 'a1', text: 'O valor do contrato é de R$ 12.500,00.', factIds: [confirmedFact] }] }),
          mem,
        ],
      );
      await a.query(
        `insert into app.draft_version_references (tenant_id, draft_version_id, case_id, anchor, ref_kind, fact_id)
         select $1, id, $2, 'a1', 'fact', $3 from app.draft_versions where draft_id = $4`,
        [TENANT, k.id, confirmedFact, dr.rows[0]!.id],
      );
    }
    n++;
  }
  await a.query('commit');
}

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('uso: node dist/tools/dev-seed.js <saida.json>');
  if (process.env['NODE_ENV'] !== 'development') throw new Error('dev-seed só roda com NODE_ENV=development');
  const a = new Client();
  await a.connect();
  try {
    // login da API local: membro só de app_backend (main.ts confere no boot)
    await a.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = '${API_LOGIN}') then create role ${API_LOGIN} login in role app_backend; end if;
    end $$`);
    const exists = await a.query(`select 1 from app.tenants where id = $1`, [TENANT]);
    if (exists.rowCount) console.log('seed já aplicado (tenant de dev existe); nada inserido');
    else {
      try {
        await seed(a);
      } catch (e) {
        await a.query('rollback').catch(() => undefined);
        throw e;
      }
      console.log('seed sintético aplicado');
    }
  } finally {
    await a.end();
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify({ tenantId: TENANT, userId: USER, membershipId: MEMBERSHIP, apiLogin: API_LOGIN, caseIds: CASES.map((c) => c.id) }, null, 2) + '\n',
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
