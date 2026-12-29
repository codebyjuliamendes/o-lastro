// Governança no banco, GERADA DO CATÁLOGO (RI-1, RI-4, RI-5; ARQ-CI-011/012/016; QLT-GOV): tabela nova entra sozinha na verificação.
// Cada regra tem controle negativo (mutação em transação revertida): se a mutação passar sem violação, a suíte está quebrada.
// O que depende de tabelas da Fase 1+ (approvals, exportação, prazos, assinatura) está marcado `todo` com a pendência (PEND-V-57), sem criar tabela.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => {
  await db.dispose();
});

const SENSITIVE = /(approval|export|deadline|signature|protocol|sign)/i; // RI-1/RI-3/RI-4: IA/worker nunca escreve aqui (salvo allowlist abaixo)
const AI_RUNTIME_ROLE = 'app_worker'; // atores `ai` e `system` operam por login membro deste papel (ADR-003)

// ALLOWLIST EXPLÍCITA de escrita do worker (RI-1): tabela + privilégio exato + justificativa. Qualquer outra escrita reprova.
// Estender exige nova linha AQUI, com justificativa RI-1/RI-4 revisada; nunca por regex.
interface WriteGrant {
  insert: boolean;
  /** `'*'` = UPDATE em nível de tabela; lista = só estas colunas; `false` = nenhum UPDATE. */
  update: '*' | string[] | false;
  /** tabela cujo nome casa SENSITIVE mas cuja escrita pelo worker é aceita (a justificativa diz por quê). */
  sensitiveNameOk?: boolean;
  justification: string;
}
const WRITE_ALLOWLIST = new Map<string, WriteGrant>([
  [
    'audit.events',
    {
      insert: true,
      update: false,
      justification: 'RI-5: o worker grava a PRÓPRIA trilha (INSERT); proveniência forçada por trigger (0012); sem UPDATE/DELETE',
    },
  ],
  [
    'app.internal_deadlines',
    {
      insert: true,
      update: '*',
      sensitiveNameOk: true,
      justification:
        'RI-1/RI-4: prazo INTERNO é gestão operacional (lembrete, revisão, tarefa), não decisão jurídica nem prazo processual/fatal. ' +
        'Trava: CHECK kind só admite tipos internos (sem processual); RLS: ator system só insere source=rule e created_by_actor system/ai; ' +
        'prazo processual é OUTRA tabela, sem privilégio para o worker (verificado abaixo).',
    },
  ],
  [
    'app.document_versions',
    {
      insert: false,
      update: ['scan_status', 'page_count', 'updated_at', 'row_version'],
      justification:
        'RI-5: o worker só atualiza ESTADO de varredura/processamento; bytes, sha256 e demais colunas são imutáveis (trigger document_versions_immutable)',
    },
  ],
  [
    'app.ai_runs',
    { insert: true, update: false, justification: 'RI-2/RI-5: o worker registra a PRÓPRIA execução (manifesto, ZDR); imutável (trigger); sem UPDATE' },
  ],
  [
    'app.usage_events',
    {
      insert: true,
      update: false,
      justification: 'Metering (T3-002): o worker registra consumo medido (OCR/IA) de forma idempotente; imutável (trigger); não é decisão',
    },
  ],
  [
    'app.usage_rollups',
    {
      insert: true,
      update: ['used', 'warned_at', 'exceeded_at', 'updated_at'],
      justification: 'Metering (T3-002): contador mensal só cresce (trigger usage_rollups_guard); nunca bloqueia nem decide; sem DELETE',
    },
  ],
  ['app.document_pages', { insert: true, update: false, justification: 'OCR (double) grava páginas da versão limpa; imutável; não é decisão' }],
  [
    'app.document_page_texts',
    { insert: true, update: false, justification: 'OCR (double) grava revisão de texto; imutável (trigger); base literal das citações' },
  ],
  [
    'app.extracted_facts',
    {
      insert: true,
      update: false,
      justification:
        'RI-1/RI-2: o worker SÓ PROPÕE (RLS exige status proposed, sem carimbo de revisão, original_value nulo); decisão = UPDATE de staff humano com fact.review (gatilho); ' +
        'fato sem citação não commita (constraint trigger)',
    },
  ],
  [
    'app.outbound_messages',
    {
      insert: false,
      update: [
        'attempts',
        'blocked_reason',
        'body_ciphertext',
        'body_sha256',
        'error_code',
        'provider_message_id',
        'row_version',
        'sent_at',
        'status',
        'updated_at',
      ],
      justification:
        'RI-1: o worker só atualiza o ESTADO de envio de mensagem já enfileirada pela API (sem INSERT; conteúdo/destinatário imutáveis por gatilho; corpo cifrado+hash gravado UMA vez, trigger outbound_messages_body_once); não é decisão',
    },
  ],
  [
    'app.operations',
    {
      insert: false,
      update: ['error_code', 'finished_at', 'progress', 'result', 'row_version', 'status', 'updated_at'],
      justification: 'RI-1: o worker só avança o ESTADO/resultado de operação assíncrona criada pela API (sem INSERT); não decide nada',
    },
  ],
  [
    'app.procedural_deadline_suggestions',
    {
      insert: true,
      update: false,
      sensitiveNameOk: true,
      justification:
        'RI-1/RI-4: o worker só PROPÕE sugestão ligada a fato citado (RLS exige proposed, sem carimbo/prazo); sugestão não é prazo nem gera alerta; decidir = UPDATE de staff humano ' +
        '(gatilho pd_suggestions_guard); prazo processual é OUTRA tabela, sem privilégio para o worker (verificado acima)',
    },
  ],
  ['app.citations', { insert: true, update: false, justification: 'RI-2: citação documento+página+trecho literal validada por gatilho; imutável' }],
  [
    'app.case_summaries',
    {
      insert: true,
      update: false,
      justification: 'RI-1/RI-2: o worker (IA) só PROPÕE resumo; imutável (trigger); item `fact` sem citação não commita; nada decide',
    },
  ],
  ['app.case_summary_items', { insert: true, update: false, justification: 'RI-2: item do resumo cita documento+página (constraint trigger); imutável' }],
  [
    'app.draft_versions',
    {
      insert: true,
      update: false,
      justification:
        'RI-1/RI-3: o worker só cria versão `ai_draft` (RLS exige ator system/ai + execução de IA); sem UPDATE: o ESTADO só muda por staff humano (gatilho draft_versions_state_guard + approvals); conteúdo/hash imutáveis',
    },
  ],
  [
    'app.draft_version_references',
    { insert: true, update: false, justification: 'RI-2: fonte da afirmação (fato citado/citação jurídica verificada), só na transação da versão; imutável' },
  ],
  [
    'app.review_findings',
    {
      insert: true,
      update: false,
      justification: 'RI-1: o revisor (IA) só propõe achado `open`; tratar (resolver/dispensar) é UPDATE de staff humano com finding.resolve (gatilho)',
    },
  ],
]);
// Tabelas processuais: o worker/cron NÃO tem NENHUM privilégio (RI-1 "ai_worker sem acesso a prazos processuais"; RI-4 "cron sem privilégio sobre processual").
const PROCEDURAL_TABLES = ['app.procedural_deadlines'];

interface V {
  rule: string;
  object: string;
}

async function governanceViolations(c: Client): Promise<V[]> {
  const out: V[] = [];
  // RI-1: worker/IA sem escrita em nada além da allowlist (privilégio EXATO, inclusive em nível de coluna); jamais em tabela de aprovação/exportação/
  // prazo processual/assinatura (nem leitura); DELETE/TRUNCATE nunca.
  const w = (
    await c.query<{ fq: string; ins: boolean; upd: boolean; del: boolean; trunc: boolean; sel: boolean; ins_any: boolean; upd_cols: string[] }>(
      `select n.nspname||'.'||c.relname as fq,
              has_table_privilege($2, c.oid, 'insert') as ins, has_table_privilege($2, c.oid, 'update') as upd,
              has_table_privilege($2, c.oid, 'delete') as del, has_table_privilege($2, c.oid, 'truncate') as trunc,
              has_table_privilege($2, c.oid, 'select') as sel,
              has_any_column_privilege($2, c.oid, 'insert') as ins_any,
              coalesce((select array_agg(a.attname::text order by a.attname) from pg_attribute a
                         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege($2, c.oid, a.attnum, 'update')), '{}') as upd_cols
         from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where c.relkind in ('r','p') and not c.relispartition and n.nspname = any($1)`,
      [['app', 'audit', 'ops'], AI_RUNTIME_ROLE],
    )
  ).rows;
  for (const t of w) {
    const grant = WRITE_ALLOWLIST.get(t.fq);
    const sensitive = SENSITIVE.test(t.fq);
    if (t.del || t.trunc) out.push({ rule: 'RI-1', object: `${t.fq} (worker com DELETE/TRUNCATE)` });
    if (!grant) {
      if (t.ins_any || t.upd_cols.length > 0) out.push({ rule: 'RI-1', object: t.fq });
    } else {
      if (t.ins_any && !grant.insert) out.push({ rule: 'RI-1', object: `${t.fq} (INSERT fora da allowlist)` });
      if (grant.update === false && t.upd_cols.length > 0) out.push({ rule: 'RI-1', object: `${t.fq} (UPDATE fora da allowlist)` });
      if (Array.isArray(grant.update)) {
        if (t.upd) out.push({ rule: 'RI-1', object: `${t.fq} (UPDATE em nível de tabela; allowlist admite só colunas ${grant.update.join(',')})` });
        const extra = t.upd_cols.filter((x) => !(grant.update as string[]).includes(x));
        if (extra.length > 0) out.push({ rule: 'RI-1', object: `${t.fq} (UPDATE em colunas fora da allowlist: ${extra.join(',')})` });
      }
      if (sensitive && !grant.sensitiveNameOk && (t.ins_any || t.upd_cols.length > 0 || t.sel))
        out.push({ rule: 'RI-1', object: `${t.fq} (acesso do worker a tabela sensível)` });
    }
    if (!grant && sensitive && t.sel) out.push({ rule: 'RI-1', object: `${t.fq} (acesso do worker a tabela sensível)` });
    // RI-4: prazo processual: nenhum privilégio algum ao worker (nem SELECT), independentemente do nome.
    if (PROCEDURAL_TABLES.includes(t.fq) && (t.sel || t.ins_any || t.upd_cols.length > 0 || t.del || t.trunc))
      out.push({ rule: 'RI-4', object: `${t.fq} (worker/cron com privilégio sobre prazo processual)` });
    if (t.fq === 'audit.events' && (t.upd || t.del || t.trunc)) out.push({ rule: 'RI-5', object: `${t.fq} (worker com UPDATE/DELETE/TRUNCATE)` });
  }
  // A allowlist não pode apontar para tabela inexistente (evita entrada morta que mascara renomeação).
  for (const k of WRITE_ALLOWLIST.keys())
    if (!w.some((t) => t.fq === k)) out.push({ rule: 'RI-1', object: `${k} (entrada da allowlist sem tabela correspondente)` });
  for (const k of PROCEDURAL_TABLES)
    if (!w.some((t) => t.fq === k)) out.push({ rule: 'RI-4', object: `${k} (tabela processual esperada ausente do catálogo)` });
  // RI-5: nenhum papel de runtime com UPDATE/DELETE/TRUNCATE na trilha (eventos e selos de aplicação).
  const aud = (
    await c.query<{ fq: string; r: string }>(
      `select n.nspname||'.'||c.relname as fq, r.rolname as r
         from pg_class c join pg_namespace n on n.oid=c.relnamespace, pg_roles r
        where n.nspname='audit' and c.relkind in ('r','p') and r.rolname in ('app_backend','app_worker')
          and (has_table_privilege(r.oid, c.oid, 'update') or has_table_privilege(r.oid, c.oid, 'delete') or has_table_privilege(r.oid, c.oid, 'truncate'))`,
    )
  ).rows;
  for (const a of aud) out.push({ rule: 'RI-5', object: `${a.fq} (${a.r} com escrita destrutiva)` });
  // RI-5: gatilhos de imutabilidade (proteção contra UPDATE/DELETE/TRUNCATE) ENABLE ALWAYS em eventos, selos e TODAS as partições.
  const trg = (
    await c.query<{ tbl: string; tgname: string; en: string }>(
      `select t.tgrelid::regclass::text as tbl, t.tgname, t.tgenabled::text as en
         from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='audit' and not t.tgisinternal and t.tgname ~ '(no_mutation|no_truncate|no_delete|seals_guard|hash)'`,
    )
  ).rows;
  if (trg.length < 6) out.push({ rule: 'RI-5', object: `poucos gatilhos de imutabilidade encontrados (${trg.length})` });
  for (const t of trg) if (t.en !== 'A') out.push({ rule: 'RI-5', object: `${t.tbl}.${t.tgname} não é ENABLE ALWAYS (${t.en})` });
  return out;
}

async function mutated(ddl: string): Promise<V[]> {
  await db.admin.query('begin');
  try {
    await db.admin.query(ddl);
    return await governanceViolations(db.admin);
  } finally {
    await db.admin.query('rollback');
  }
}

describe('RI-1 / RI-5 gerados do catálogo (ARQ-CI-011/012/016)', () => {
  it('esquema real: zero violações', async () => {
    assert.deepEqual(await governanceViolations(db.admin), []);
  });
  const neg: Array<[string, string, RegExp]> = [
    ['worker com INSERT em tabela de negócio', `grant insert on app.memberships to app_worker`, /app\.memberships/],
    ['worker lendo/escrevendo tabela de aprovação', `grant select, insert on app.approvals to app_worker`, /approvals/],
    ['worker com UPDATE na trilha', `grant update on audit.events to app_worker`, /audit\.events/],
    ['backend com DELETE na trilha', `grant delete on audit.events to app_backend`, /audit\.events/],
    ['backend com TRUNCATE nos selos', `grant truncate on audit.seals to app_backend`, /audit\.seals/],
    ['gatilho de imutabilidade desligado', `alter table audit.events disable trigger events_no_mutation`, /events_no_mutation/],
    ['gatilho de imutabilidade só ENABLE (não ALWAYS)', `alter table audit.events enable trigger events_no_truncate`, /events_no_truncate/],
    // allowlist: a exceção vale SÓ para o privilégio listado (RI-1/RI-4)
    [
      'worker com DELETE em prazo interno (allowlist cobre só INSERT/UPDATE)',
      `grant delete on app.internal_deadlines to app_worker`,
      /internal_deadlines.*DELETE/,
    ],
    ['worker com TRUNCATE em prazo interno', `grant truncate on app.internal_deadlines to app_worker`, /internal_deadlines.*DELETE\/TRUNCATE/],
    ['worker com INSERT em prazo processual', `grant insert on app.procedural_deadlines to app_worker`, /procedural_deadlines/],
    ['worker com UPDATE em coluna de prazo processual', `grant update (title) on app.procedural_deadlines to app_worker`, /procedural_deadlines/],
    ['worker com SELECT em prazo processual', `grant select on app.procedural_deadlines to app_worker`, /procedural_deadlines/],
    [
      'worker com INSERT em versão de documento (allowlist só UPDATE de estado)',
      `grant insert on app.document_versions to app_worker`,
      /document_versions.*INSERT/,
    ],
    ['worker com UPDATE de sha256 em versão de documento', `grant update (sha256) on app.document_versions to app_worker`, /document_versions.*sha256/],
    ['worker com UPDATE em tabela de negócio fora da allowlist (coluna)', `grant update (title) on app.cases to app_worker`, /app\.cases/],
    [
      'worker com INSERT em tabela de exportação (nome sensível)',
      `create table app.exports_probe (id uuid primary key); grant insert on app.exports_probe to app_worker`,
      /exports/,
    ],
    ['entrada da allowlist aponta para tabela inexistente', `alter table app.internal_deadlines rename to internal_deadlines_x`, /entrada da allowlist/],
  ];
  for (const [nome, ddl, re] of neg)
    it(`controle negativo FALHA: ${nome}`, async () => {
      const vs = await mutated(ddl);
      assert.ok(
        vs.some((v) => re.test(v.object)),
        `a mutação "${nome}" não foi detectada: ${JSON.stringify(vs)}`,
      );
    });
});

describe('RI-4 / ARQ-CI-014: o worker nunca escreve (nem lê) prazo processual; só prazo INTERNO (T1-012/T1-013)', () => {
  const PROC = `insert into app.procedural_deadlines (tenant_id, case_id, title, due_date, counting_notes, responsible_membership_id, confirmed_by)
                values ($1,$2,'forjado pelo worker', current_date + 5, 'contagem forjada', $3, $3)`;
  const INTERNAL = (kind: string, source: string, by: string) =>
    `insert into app.internal_deadlines (tenant_id, case_id, kind, title, due_at, source, created_by_actor)
     values ('${T.A}','${P1.A.kase}','${kind}','lembrete interno', now() + interval '2 days', '${source}', '${by}')`;

  it('worker/ai: INSERT, UPDATE e SELECT em prazo processual negados por PRIVILÉGIO (42501)', async () => {
    const w = await db.connect(LOGINS.worker);
    await withCtx(w, ctxFor.workerA, async (c) => {
      assert.equal((await tryQuery(c, PROC, [T.A, P1.A.kase, M.lawyerA]))?.code, '42501');
      assert.equal((await tryQuery(c, `update app.procedural_deadlines set title = 'x'`))?.code, '42501');
      assert.equal((await tryQuery(c, `select count(*) from app.procedural_deadlines`))?.code, '42501');
      assert.equal((await tryQuery(c, `delete from app.procedural_deadlines`))?.code, '42501');
    });
  });
  it('defesa em profundidade: MESMO com privilégio concedido por engano, RLS/trigger impedem o worker (ai e system) de escrever prazo processual', async () => {
    const a = db.admin;
    for (const type of ['ai', 'system'] as const) {
      await a.query('begin');
      try {
        await a.query(`grant select, insert, update on app.procedural_deadlines to app_worker`);
        await a.query('set local role app_worker');
        const q = ctxFor.workerA;
        await a.query('select app.begin_request($1,null,null,$2,$3,null,null,$4,null)', [T.A, q.kind, type, '00000000-0000-4000-8000-000000000009']);
        const ins = await tryQuery(a, PROC, [T.A, P1.A.kase, M.lawyerA]);
        assert.ok(ins && ['42501', 'P0403'].includes(ins.code ?? ''), `${type}: INSERT passou ou erro inesperado: ${JSON.stringify(ins)}`);
        // existente (A): UPDATE não afeta linha alguma (RLS esconde) ou é recusado
        const upd = await tryQuery(a, `update app.procedural_deadlines set due_date = current_date + 90`);
        assert.ok(
          upd !== null || (await a.query(`select count(*)::int n from app.procedural_deadlines where due_date = current_date + 90`)).rows[0].n === 0,
          `${type}: UPDATE alterou prazo`,
        );
        // READ também fechado por política (só equipe humana lê)
        assert.equal((await a.query('select count(*)::int n from app.procedural_deadlines')).rows[0].n, 0, `${type}: worker leu prazo processual`);
      } finally {
        await a.query('rollback');
      }
    }
  });
  it('humano da equipe SEM procedural_deadline.write (paralegal) e ator ai/integração com membership de staff não gravam prazo processual', async () => {
    const api = await db.connect(LOGINS.api);
    await withCtx(api, ctxFor.paralegalA, async (c) => {
      assert.ok(['42501', 'P0403'].includes((await tryQuery(c, PROC, [T.A, P1.A.kase, M.paralegalA]))?.code ?? ''));
    });
    // ator ai/integração/sistema com membership de staff: combinação nem sequer é aceita pelo contexto (22023)
    for (const type of ['ai', 'system'] as const) {
      const ctx: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type };
      await assert.rejects(
        withCtx(api, ctx, async () => undefined),
        (e: { code?: string }) => e.code === '22023',
        type,
      );
    }
    // integração com membership de staff é aceita pelo contexto, mas recusada pelo trigger RI-4 / permissão
    const integ: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'integration' };
    await withCtx(api, integ, async (c) => {
      const e = await tryQuery(c, PROC, [T.A, P1.A.kase, M.lawyerA]);
      assert.ok(e && ['42501', 'P0403'].includes(e.code ?? ''), JSON.stringify(e));
    });
  });
  it('controle positivo: advogado humano grava e fica carimbado como confirmador (confirmed_by = próprio membership)', async () => {
    const api = await db.connect(LOGINS.api);
    const lawyer: Ctx = { tenant: T.A, membership: M.lawyerA, role: 'lawyer', kind: 'staff', type: 'user' };
    await withCtx(api, lawyer, async (c) => {
      const r = await c.query(`${PROC} returning confirmed_by::text as by`, [T.A, P1.A.kase, M.lawyerA]);
      assert.equal(r.rows[0].by, M.lawyerA);
    });
  });
  it('prazo interno pelo worker: só tipos internos (CHECK), só source=rule, só created_by_actor system/ai (RLS)', async () => {
    const w = await db.connect(LOGINS.worker);
    await withCtx(w, ctxFor.workerA, async (c) => {
      assert.equal(await tryQuery(c, INTERNAL('custom', 'rule', 'system')), null);
      assert.equal((await tryQuery(c, INTERNAL('procedural', 'rule', 'system')))?.code, '23514', 'kind processual não cabe na tabela interna (CHECK)');
      assert.equal((await tryQuery(c, INTERNAL('fatal_deadline', 'rule', 'system')))?.code, '23514');
      assert.equal((await tryQuery(c, INTERNAL('custom', 'manual', 'system')))?.code, '42501', 'worker não finge origem manual');
      assert.equal((await tryQuery(c, INTERNAL('custom', 'rule', 'user')))?.code, '42501', 'worker não finge autoria humana');
    });
  });
});

describe('piso técnico de permissões (RI-1, RI-4; doc 04 §6.2)', () => {
  it('papéis sem habilitação profissional nunca recebem aprovar/confirmar prazo/validar, nem por matriz do escritório', async () => {
    const c = db.admin;
    for (const role of ['paralegal', 'finance', 'viewer'])
      for (const perm of ['draft.approve', 'procedural_deadline.confirm', 'document.validate']) {
        await c.query('begin');
        const e = await tryQuery(c, `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,$2,$3,true)`, [
          T.A,
          role,
          perm,
        ]);
        await c.query('rollback');
        assert.equal(e?.code, '23514', `${role}/${perm}: ${JSON.stringify(e)}`);
      }
  });
  it('permissões sensíveis do piso: só papéis com habilitação profissional (owner/lawyer) as têm por padrão; draft.approve existe desde a 0041 (owner/lawyer)', async () => {
    const r = await db.admin.query(
      `select permission_code, array_agg(role::text order by role::text) as roles from app.default_role_permissions
        where permission_code in ('draft.approve','procedural_deadline.confirm','document.validate') group by 1 order by 1`,
    );
    for (const row of r.rows) assert.deepEqual(row.roles, ['lawyer', 'owner'], row.permission_code);
    assert.ok(r.rows.some((x) => x.permission_code === 'draft.approve'));
  });
});

describe('BLOQUEADO: depende de tabelas da Fase 1+ (PEND-V-57); sem criar tabela fora da fase', () => {
  const todo = (nome: string) => it(nome, { todo: 'PEND-V-57: exige approvals/exportação/prazos (Fase 1+)' }, () => {});
  todo('ARQ-CI-011: ator ai não faz INSERT/UPDATE em approvals (por privilégio e por política)');
  todo('ARQ-CI-011: ator ai não acessa exportação, prazos processuais, assinatura e protocolo');
  todo('ARQ-CI-013 / RI-3: approvals é a ÚNICA porta ao estado approved (UPDATE direto de status falha; transição só via approvals)');
  todo('ARQ-CI-013 / RI-3: edição após aprovação invalida a aprovação; exportação só da última versão aprovada, idêntica por hash');
  todo('ARQ-CI-014 / RI-4: cron sem privilégio sobre dados processuais; captura gera só CANDIDATO a prazo');
});

describe('ARQ-CI-015 / RI-2: fato sem citação (documento+página+trecho) não persiste (0027)', () => {
  it('constraint trigger diferido em extracted_facts + validação literal do trecho em citations + imutabilidade', async () => {
    const r = await db.admin.query<{ tgname: string; deferrable: boolean; initdef: boolean; ctype: string }>(
      `select t.tgname, t.tgdeferrable as deferrable, t.tginitdeferred as initdef, t.tgrelid::regclass::text as ctype from pg_trigger t
        where not t.tgisinternal and t.tgname in ('extracted_facts_need_citation','citations_validate','citations_immutable')`,
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.tgname, x]));
    assert.ok(by['extracted_facts_need_citation']?.deferrable && by['extracted_facts_need_citation']?.initdef);
    assert.equal(by['citations_validate']?.ctype, 'app.citations');
    assert.equal(by['citations_immutable']?.ctype, 'app.citations');
  });
  it('controle negativo: sem o gatilho, fato sem citação commitaria (o teste tem dente)', async () => {
    await db.admin.query('begin');
    try {
      await db.admin.query('alter table app.extracted_facts disable trigger extracted_facts_need_citation');
      const run = (await db.admin.query(`select id from app.ai_runs where tenant_id = $1 limit 1`, [T.A])).rows[0].id;
      const k = (await db.admin.query(`select id from app.cases where tenant_id = $1 limit 1`, [T.A])).rows[0].id;
      await db.admin.query(
        `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_text, ai_run_id) values ($1,$2,'other','sem citação','x',$3)`,
        [T.A, k, run],
      );
      await db.admin.query('set constraints all immediate'); // sem o gatilho, não há erro: prova que é ele quem barra
    } finally {
      await db.admin.query('rollback');
    }
  });
});
