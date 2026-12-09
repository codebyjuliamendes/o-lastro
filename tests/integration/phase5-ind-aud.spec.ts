// T5-026 (EP-AUD-004: verificação INTERNA da cadeia; âncora externa segue bloqueada por PEND-B03) e T5-009/010/011 (EP-IND-001..004).
// HTTP + Postgres REAL; dados sintéticos. Refs: RI-5, RI-6 (contagem determinística, sem IA, sem avaliação individual), RI-7 (IDOR/escopo).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, M, T } from '../support/pg';
import 'reflect-metadata';
import { PERMISSION_KEY } from '../../src/modules/authz/require-permission.decorator';
import { InsightsController } from '../../src/modules/insights/insights.controller';
import { Database } from '../../src/shared/database';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { AuditVerifyHandler } from '../../src/modules/audit/audit-verify.handler';
import { AuditController } from '../../src/modules/audit/audit.controller';
import { COSTLY_KEY } from '../../src/modules/authz/costly-route.guard';

// o cooldown do full (PEND-V-99) tem prova própria em phase5-review-fixes-4; aqui vários full seguidos são parte do cenário
process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] = '0';
let h: Harness;
type Op = {
  id: string;
  type: string;
  status: string;
  result: { verified?: boolean; sealsChecked?: number; mode?: string; fromSeal?: number; broken?: Array<{ sealNo: number; reason: string }> } | null;
};
type Item = {
  code: string;
  name: string;
  description: string;
  measures: string;
  individualAssessment: boolean;
  supportsSeries: boolean;
  catalogVersion: string;
};
type Val = { code: string; value: number };

before(async () => {
  h = await startHarness();
});
after(async () => h.close());

describe('EP-AUD-004: verificação da cadeia do tenant (worker; 1 em voo por tenant)', () => {
  let wdb: Database;
  const runWorker = async () => {
    wdb ??= new Database(h.db.pool(LOGINS.worker));
    const handler = new AuditVerifyHandler(new OperationsService(wdb));
    return new JobConsumer(wdb, 'audit-verify').on('audit.verify_requested', handler.handle).runOnce(50);
  };
  const opOf = async (id: string, tk = h.tokens.owner) => J<Op>(await h.get(`/v1/operations/${id}`, tk));

  test('Idempotency-Key obrigatória; audit.read; 202 NA FILA (sem resultado calculado na requisição); worker conclui; replay; IDOR 404', async () => {
    await h.db.admin.query('select audit.seal_tenant($1)', [T.A]);
    assert.equal((await h.send('POST', '/v1/audit/verify', h.tokens.owner, {})).status, 400, 'sem Idempotency-Key');
    assert.equal((await h.post('/v1/audit/verify', h.tokens.lawyer, {})).status, 403, 'lawyer não tem audit.read');
    const key = 'idem-audit-verify-0001';
    const r = await h.post('/v1/audit/verify', h.tokens.owner, {}, { 'idempotency-key': key });
    assert.equal(r.status, 202);
    const op = await J<Op>(r);
    assert.match(r.headers.get('location') ?? '', new RegExp(`/v1/operations/${op.id}$`));
    assert.equal(op.type, 'audit_verify');
    assert.equal(op.status, 'queued', 'a requisição não executa a verificação');
    assert.equal(op.result, null);
    assert.equal((await h.get(`/v1/operations/${op.id}`, h.tokens.lawyer)).status, 404, 'ai.run sem audit.read não lê a operação de verificação');
    await runWorker();
    const done = await opOf(op.id);
    assert.equal(done.status, 'succeeded');
    assert.equal(done.result?.verified, true);
    assert.ok((done.result?.sealsChecked ?? 0) >= 1);
    assert.deepEqual(done.result?.broken, []);
    const rp = await h.post('/v1/audit/verify', h.tokens.owner, {}, { 'idempotency-key': key });
    assert.equal(rp.headers.get('idempotency-replayed'), 'true');
    assert.equal((await J<Op>(rp)).id, op.id);
    assert.equal((await h.get(`/v1/operations/${op.id}`, h.tokens.ownerB)).status, 404);
  });

  test('incremental parte do último selo verificado; mode=full refaz a cadeia; mode inválido = 400', async () => {
    const first = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, {}));
    await runWorker();
    const a = await opOf(first.id);
    assert.equal(a.result?.mode, 'incremental');
    const second = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, {}));
    await runWorker();
    const b = await opOf(second.id);
    assert.equal(b.result?.sealsChecked, 0, 'nada novo desde o último selo verificado');
    const full = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, { mode: 'full' }));
    await runWorker();
    const c = await opOf(full.id);
    assert.equal(c.result?.mode, 'full');
    assert.equal(c.result?.fromSeal, 0);
    assert.ok((c.result?.sealsChecked ?? 0) >= 1);
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, { mode: 'x' })).status, 400);
  });

  test('1 em voo por tenant: 10 POSTs concorrentes => 1 aceito (202) e 9 recusados (409), sem segurar o pool; a rota é @Costly', async () => {
    assert.equal(Reflect.getMetadata(COSTLY_KEY, AuditController.prototype.verify), true, 'rota deve ser @Costly');
    const t0 = Date.now();
    const rs = await Promise.all(Array.from({ length: 10 }, () => h.post('/v1/audit/verify', h.tokens.owner, {})));
    const codes = rs.map((x) => x.status).sort();
    assert.deepEqual(codes, [202, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
    assert.ok(Date.now() - t0 < 5_000, 'nenhuma requisição fica presa na verificação');
    assert.equal((await h.get('/v1/audit/seals?limit=1', h.tokens.owner)).status, 200, 'o pool segue livre');
    await runWorker();
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, {})).status, 202, 'concluída a anterior, nova é aceita');
    await runWorker();
  });

  test('cadeia adulterada (superusuário, ignorando o gatilho do selo) é DETECTADA pelo worker: verified=false com o selo e o motivo; broken limitado', async () => {
    // controle negativo: adultera o selo diretamente (a trava normal impede; aqui é prova de que a verificação enxerga)
    await h.db.admin.query('begin');
    await h.db.admin.query(`alter table audit.seals disable trigger seals_guard`);
    await h.db.admin.query(
      `update audit.seals set rows_count = rows_count + 1 where tenant_id = $1 and seal_no = (select max(seal_no) from audit.seals where tenant_id = $1)`,
      [T.A],
    );
    await h.db.admin.query('commit');
    try {
      const op = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, { mode: 'full' }));
      await runWorker();
      const done = await opOf(op.id);
      assert.equal(done.result?.verified, false);
      assert.ok((done.result?.broken ?? []).length >= 1 && (done.result?.broken ?? []).length <= 50);
      assert.ok((done.result?.broken ?? []).every((b) => typeof b.reason === 'string' && b.reason.length > 0));
    } finally {
      await h.db.admin.query(
        `update audit.seals set rows_count = rows_count - 1 where tenant_id = $1 and seal_no = (select max(seal_no) from audit.seals where tenant_id = $1)`,
        [T.A],
      );
      await h.db.admin.query(`alter table audit.seals enable trigger seals_guard`);
      await h.db.admin.query(`alter table audit.seals enable always trigger seals_guard`);
    }
  });
});

describe('EP-IND-001..004: indicadores administrativos (contagens determinísticas)', () => {
  const ovr = async (tk: string, q = '') => J<{ catalogVersion: string; indicators: Val[] }>(await h.get(`/v1/dashboards/overview${q}`, tk));
  const v = (o: { indicators: Val[] }, c: string) => o.indicators.find((x) => x.code === c)!.value;
  let base: { catalogVersion: string; indicators: Val[] };
  let baseB: { catalogVersion: string; indicators: Val[] };
  let clientId = '';

  before(async () => {
    base = await ovr(h.tokens.owner);
    baseB = await ovr(h.tokens.ownerB);
    clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Indicadores Sintético' }))).id;
    const mk = (b: Record<string, unknown>) => h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso indicador sintético', ...b });
    assert.equal((await mk({})).status, 201); // sem responsável
    assert.equal((await mk({ responsibleId: M.lawyerA })).status, 201);
    assert.equal((await mk({ visibility: 'restricted' })).status, 201); // só owner/admin enxergam (lawyer não é responsável nem membro)
  });

  test('catálogo: descrição do que é medido, sem avaliação individual, versionado; permissão indicator.read; paginação', async () => {
    const r = await h.get('/v1/indicators', h.tokens.lawyer);
    assert.equal(r.status, 200);
    const p = await J<{ data: Item[] }>(r);
    const codes = p.data.map((i) => i.code);
    for (const c of [
      'active_cases',
      'new_cases',
      'cases_without_responsible',
      'cases_awaiting_documents',
      'cases_in_analysis',
      'drafts_awaiting_approval',
      'overdue_tasks',
      'requests_due_soon',
      'completed_tasks',
    ])
      assert.ok(codes.includes(c), c);
    assert.ok(
      p.data.every((i) => i.description.length > 10 && i.measures.length > 5 && i.individualAssessment === false && i.catalogVersion === 'ind-catalog-v1'),
    );
    assert.equal((await h.get('/v1/indicators', h.tokens.paralegal)).status, 403);
    const one = await J<{ data: Item[]; page?: { hasMore?: boolean } }>(await h.get('/v1/indicators?limit=2', h.tokens.owner));
    assert.equal(one.data.length, 2);
  });

  test('painel: números batem com os registros PERMITIDOS ao papel (restricted fora do lawyer) e não vazam entre tenants', async () => {
    const o = await ovr(h.tokens.owner);
    const l = await ovr(h.tokens.lawyer);
    assert.equal(o.catalogVersion, 'ind-catalog-v1');
    assert.equal(v(o, 'active_cases') - v(base, 'active_cases'), 3);
    assert.equal(v(l, 'active_cases') - v(base, 'active_cases'), 2, 'lawyer não vê o caso restrito');
    assert.equal(v(o, 'cases_without_responsible') - v(base, 'cases_without_responsible'), 2);
    assert.equal(v(l, 'cases_without_responsible') - v(base, 'cases_without_responsible'), 1);
    const b = await ovr(h.tokens.ownerB);
    assert.equal(v(b, 'active_cases'), v(baseB, 'active_cases'), 'outro tenant não é afetado');
    assert.equal((await h.get('/v1/dashboards/overview', h.tokens.paralegal)).status, 403);
    const mine = await ovr(h.tokens.owner, `?filter[responsibleId]=${M.lawyerA}`);
    assert.equal(v(mine, 'cases_without_responsible'), 0);
    assert.equal((await h.get('/v1/dashboards/overview?filter[responsibleId]=nao-uuid', h.tokens.owner)).status, 400);
  });

  test('série: janela e granularidade validadas; indicador sem série = 422; código inexistente = 404', async () => {
    const from = new Date(Date.now() - 86400_000).toISOString();
    const to = new Date(Date.now() + 86400_000).toISOString();
    const r = await h.get(`/v1/indicators/new_cases?filter[from]=${from}&filter[to]=${to}&granularity=day`, h.tokens.owner);
    assert.equal(r.status, 200);
    const s = await J<{ code: string; granularity: string; points: Array<{ start: string; value: number }> }>(r);
    assert.equal(s.granularity, 'day');
    assert.equal(s.points.reduce((a, p) => a + p.value, 0) - v(base, 'new_cases') >= 0, true);
    assert.ok(s.points.reduce((a, p) => a + p.value, 0) >= 3);
    assert.equal((await h.get(`/v1/indicators/new_cases?filter[from]=${from}&filter[to]=${to}&granularity=century`, h.tokens.owner)).status, 400);
    assert.equal((await h.get(`/v1/indicators/new_cases?filter[from]=${to}&filter[to]=${from}`, h.tokens.owner)).status, 400);
    assert.equal(
      (await h.get(`/v1/indicators/new_cases?filter[from]=2026-01-01T00:00:00&filter[to]=2026-02-01T00:00:00`, h.tokens.owner)).status,
      400,
      'instante sem fuso é recusado (REQ-API-056)',
    );
    assert.equal((await h.get(`/v1/indicators/new_cases?filter[from]=2026-01-01&filter[to]=2026-02-01`, h.tokens.owner)).status, 400, 'data sem fuso');
    assert.equal((await h.get(`/v1/indicators/active_cases?filter[from]=${from}&filter[to]=${to}`, h.tokens.owner)).status, 422);
    assert.equal((await h.get(`/v1/indicators/nao_existe`, h.tokens.owner)).status, 404);
  });

  test('produtividade: owner vê todos; lawyer só a PRÓPRIA linha (sem ranking de colegas); viewer/paralegal negados; sem nota de qualidade', async () => {
    const o = await J<{ members: Array<{ membershipId: string; activeCases: number; overdueTasks: number }>; individualAssessment: boolean; notice: string }>(
      await h.get('/v1/dashboards/productivity', h.tokens.owner),
    );
    assert.equal(o.individualAssessment, false);
    assert.ok(o.notice.length > 20);
    assert.ok(o.members.length >= 2);
    assert.equal(o.members.find((m) => m.membershipId === M.lawyerA)!.activeCases >= 1, true);
    const l = await J<{ members: Array<{ membershipId: string }> }>(await h.get('/v1/dashboards/productivity', h.tokens.lawyer));
    assert.deepEqual(
      l.members.map((m) => m.membershipId),
      [M.lawyerA],
    );
    assert.equal((await h.get('/v1/dashboards/productivity', h.tokens.paralegal)).status, 403);
    assert.ok(!JSON.stringify(o).match(/score|ranking|nota|quality/i), 'sem pontuação/ranking individual');
  });
});

describe('Insights: sem ranking individual por filtro (RI-6/DEC-DS-007)', () => {
  test('lawyer com filter[responsibleId]=<colega> recebe 403; com o PRÓPRIO id, 200; owner pode filtrar por qualquer membro', async () => {
    const q = (id: string) => `/v1/dashboards/overview?filter[responsibleId]=${id}`;
    const r = await h.get(q(M.paralegalA), h.tokens.lawyer);
    assert.equal(r.status, 403, 'contagem por colega é ranking individual');
    assert.equal((await h.get(q(M.lawyerA), h.tokens.lawyer)).status, 200);
    assert.equal(
      (await h.get(q(M.lawyerA), h.tokens.lawyer).then((x) => x.json() as Promise<{ filters: { responsibleId: string } }>)).filters.responsibleId,
      M.lawyerA,
    );
    assert.equal((await h.get(q(M.paralegalA), h.tokens.owner)).status, 200);
    assert.equal((await h.get('/v1/dashboards/overview', h.tokens.lawyer)).status, 200);
  });
  test('a rota de produtividade exige a permissão própria indicator.productivity (viewer nunca; sem papel hardcoded no serviço)', async () => {
    assert.equal(Reflect.getMetadata(PERMISSION_KEY, InsightsController.prototype.productivity), 'indicator.productivity');
    const perms = await h.db.admin.query(`select count(*)::int as n from app.permissions where code = 'indicator.productivity'`);
    assert.equal(perms.rows[0].n, 1);
  });
});
