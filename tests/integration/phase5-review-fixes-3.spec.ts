// 3ª rodada de revisão (0057-0059 e audit-verify): A1 (operação presa: DLQ/handler ausente/reaper/timeout), M2 (full periódico + cobertura), M3 (submit-review atômico),
// M4 (produtividade). HTTP + Postgres REAL; dados sintéticos. TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra 0059 e o código anterior). Refs: RI-1, RI-5, PEND-V-98.
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, M, T } from '../support/pg';
import { COSTLY_KEY } from '../../src/modules/authz/costly-route.guard';
import { AuditVerifyHandler } from '../../src/modules/audit/audit-verify.handler';
import { Database } from '../../src/shared/database';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { OperationReaperJob } from '../../src/modules/operations/operation-reaper.job';
import { InsightsController } from '../../src/modules/insights/insights.controller';
import { InsightsService } from '../../src/modules/insights/insights.service';
import { ProblemError } from '../../src/shared/problem';
import { RequestContext } from '../../src/shared/request-context';
import { DraftsService } from '../../src/modules/drafts/drafts.service';
import * as W from '../../src/worker.module';

// o cooldown do full (PEND-V-99) tem prova própria em phase5-review-fixes-4; aqui vários full seguidos são parte do cenário
process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] = '0';
let h: Harness;
let wdb: Database;
type Op = {
  id: string;
  status: string;
  error: { code: string } | null;
  result: {
    verified?: boolean;
    mode?: string;
    requestedMode?: string;
    fromSeal?: number;
    complete?: boolean;
    lastSeal?: number;
    sealsChecked?: number;
    escalatedReason?: string;
  } | null;
};
const opOf = async (id: string) => J<Op>(await h.get(`/v1/operations/${id}`, h.tokens.owner));
const noop = { handle: async () => undefined };
const seal = () => h.db.admin.query('select audit.seal_tenant($1)', [T.A]);
const touchClient = async () => {
  // gera evento de auditoria novo (o próximo selo cobre ao menos um evento)
  const c = (await J<{ data: Array<{ id: string; rowVersion?: number }> }>(await h.get('/v1/clients?limit=1', h.tokens.owner))).data[0]!;
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query(`update app.clients set name = name || '.' where tenant_id = $1 and id = $2`, [T.A, c.id]);
  await h.db.admin.query('commit');
};
const backdate = async (opId: string, minutes: number, col = 'created_at') => {
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query('alter table app.operations disable trigger operations_touch'); // updated_at é a atividade medida pelo reaper (0064)
  await h.db.admin.query(`update app.operations set ${col} = now() - make_interval(mins => $2), updated_at = now() - make_interval(mins => $2) where id = $1`, [
    opId,
    minutes,
  ]);
  await h.db.admin.query('alter table app.operations enable always trigger operations_touch');
  await h.db.admin.query('commit');
};
const agePass = async (days: number) => {
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query(
    `update app.operations set result = jsonb_set(result, '{passStartedAt}', to_jsonb((now() - make_interval(days => $1))::text)) where type = 'audit_verify' and result ? 'passStartedAt'`,
    [days],
  );
  await h.db.admin.query('commit');
};
const clearInflight = () =>
  h.db.admin.query(`update ops.outbox_events set status = 'published' where event_type = 'audit.verify_requested' and status not in ('published','dead')`);
const closeInflight = async () => {
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query(
    `update app.operations set status = 'failed', error_code = 'test_cleanup' where type = 'audit_verify' and status in ('queued','running')`,
  );
  await h.db.admin.query('commit');
  await clearInflight();
};

before(async () => {
  h = await startHarness();
  wdb = new Database(h.db.pool(LOGINS.worker));
});
after(async () => h.close());

describe('A1: operação audit_verify nunca fica presa para sempre', () => {
  test('handler pendurado (timeout) até esgotar as tentativas: DLQ fecha a operação como failed e libera o tenant (antes: queued + 409 permanente)', async () => {
    await closeInflight();
    const op = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, {}));
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, {})).status, 409);
    const c = new JobConsumer(wdb, 'a1-hang', 1, 100);
    c.on('audit.verify_requested', () => new Promise<void>(() => undefined));
    (c as unknown as { onDead: (f: unknown) => JobConsumer }).onDead(
      (W as unknown as { closeOperationOnDead: (o: unknown) => unknown }).closeOperationOnDead(new OperationsService(wdb)),
    );
    const r = await c.runOnce(10);
    assert.ok(r.failed >= 1);
    const done = await opOf(op.id);
    assert.equal(done.status, 'failed', 'DLQ fecha a operação');
    assert.equal(done.error?.code, 'handler_timeout');
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, {})).status, 202, 'tenant liberado: nova verificação aceita');
    await closeInflight();
  });

  test('worker SEM handler de audit.verify_requested (PermanentJobError no_handler): buildConsumer fecha a operação via DLQ', async () => {
    await closeInflight();
    const op = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, {}));
    const consumer = W.buildConsumer(
      wdb,
      'a1-nohandler',
      noop as never,
      noop as never,
      new OperationsService(wdb) as never,
      { generation: noop, review: noop } as never,
    );
    await consumer.runOnce(10);
    const done = await opOf(op.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error?.code, 'no_handler');
    await closeInflight();
  });

  test('todo evento de HANDLED_EVENTS tem handler registrado quando o worker é montado completo (audit.verify_requested não é opcional)', async () => {
    const f3 = { generation: noop, review: noop, summary: noop, auditVerify: noop } as never;
    const consumer = W.buildConsumer(wdb, 'a1-all', noop as never, noop as never, new OperationsService(wdb) as never, f3);
    const handlers = Reflect.get(consumer, 'handlers') as Map<string, unknown>;
    for (const e of W.HANDLED_EVENTS) assert.ok(handlers.has(e), `sem handler para ${e}`);
  });

  test('reaper: operação queued/running mais antiga que o limite vira failed(timeout), por tenant, sem tocar a recente; depois o tenant aceita nova verificação', async () => {
    await closeInflight();
    const op = await J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, {}));
    const job = new OperationReaperJob(wdb);
    assert.deepEqual(await job.runOnce(10), { tenants: 0, reaped: 0, errors: 0 }, 'recente: nada a fechar');
    assert.equal((await opOf(op.id)).status, 'queued');
    await backdate(op.id, 45);
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, {})).status, 409, 'antes do reaper o tenant está travado');
    assert.deepEqual(await job.runOnce(10), { tenants: 1, reaped: 1, errors: 0 });
    const done = await opOf(op.id);
    assert.equal(done.status, 'failed');
    assert.equal(done.error?.code, 'timeout');
    assert.equal((await h.post('/v1/audit/verify', h.tokens.owner, {})).status, 202);
    await closeInflight();
  });
});

describe('A1/M2: verificação em lotes por selo (retomável), full periódico e cobertura', () => {
  const run = async (opts: ConstructorParameters<typeof AuditVerifyHandler>[1]) => {
    const handler = new AuditVerifyHandler(new OperationsService(wdb), opts);
    return new JobConsumer(wdb, 'm2').on('audit.verify_requested', handler.handle).runOnce(10);
  };
  const request = async (mode?: 'full') => J<Op>(await h.post('/v1/audit/verify', h.tokens.owner, mode ? { mode } : {}));

  test('orçamento esgotado: operação conclui com complete=false e lastSeal parcial; o próximo pedido CONTINUA do último selo e completa', async () => {
    await closeInflight();
    for (let i = 0; i < 3; i++) {
      await touchClient();
      await seal();
    }
    const a = await request('full');
    await run({ chunkSeals: 1, budgetMs: 0 });
    const pa = await opOf(a.id);
    assert.equal(pa.status, 'succeeded');
    assert.equal(pa.result?.complete, false, 'não cobriu todos os selos neste orçamento');
    assert.equal(pa.result?.sealsChecked, 1);
    const b = await request();
    await run({ chunkSeals: 500, budgetMs: 20_000 });
    const pb = await opOf(b.id);
    assert.equal(pb.result?.complete, true);
    assert.equal(pb.result?.fromSeal, pa.result?.lastSeal, 'continua de onde parou');
    assert.equal(pb.result?.verified, true);
  });

  test('full periódico: incremental sem full completo recente é escalado a full (mode/requestedMode/escalatedReason expostos); com full recente segue incremental', async () => {
    await closeInflight();
    const full = await request('full');
    await run({ chunkSeals: 500, budgetMs: 20_000, fullEveryDays: 7 });
    const pf = await opOf(full.id);
    assert.equal(pf.result?.complete, true);
    const inc1 = await request();
    await run({ chunkSeals: 500, budgetMs: 20_000, fullEveryDays: 7 });
    const p1 = await opOf(inc1.id);
    assert.equal(p1.result?.mode, 'incremental', 'full recente: incremental permanece');
    assert.ok((p1.result?.fromSeal ?? 0) > 0);
    await agePass(30); // a passada desde o selo 0 é de 30 dias atrás
    const inc2 = await request();
    await run({ chunkSeals: 500, budgetMs: 20_000, fullEveryDays: 7 });
    const p2 = await opOf(inc2.id);
    assert.equal(p2.result?.mode, 'full', 'escalado: refaz a cadeia desde o selo 0');
    assert.equal(p2.result?.requestedMode, 'incremental');
    assert.equal(p2.result?.escalatedReason, 'periodic_full');
    assert.equal(p2.result?.fromSeal, 0);
    assert.equal(typeof (p2.result as { tailUnsealedEvents?: unknown } | null)?.tailUnsealedEvents, 'number', 'cobertura: cauda não selada exposta');
  });
});

describe('M3: submit-review atômico (lock da minuta, estado relido e 55000 => 409)', () => {
  let caseId = '';
  before(async () => {
    const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Submit Sintético' }))).id;
    caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Submit Sintético' }))).id;
  });
  test('submit-review espera o lock da minuta (decisão sobre "sou a mais recente" é atômica) e nunca devolve 500 ao concorrer com nova versão', async () => {
    const d = (await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Minuta Submit' }))).id;
    const v1 = await J<{ id: string }>(
      await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: [{ type: 'text', id: 'b1', text: 'um' }] } }),
    );
    const et = await h.etag(v1.id, h.tokens.lawyer);
    const holder = h.db.admin;
    await holder.query('begin');
    await holder.query('select pg_advisory_xact_lock(hashtextextended($1::uuid::text, 41))', [d]);
    let settled = false;
    const p = h.post(`/v1/draft-versions/${v1.id}/submit-review`, h.tokens.lawyer, {}, { 'if-match': et }).then((r) => {
      settled = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 400));
    const heldWhileLocked = !settled;
    await holder.query('commit');
    const r = await p;
    assert.equal(heldWhileLocked, true, 'a decisão espera o lock da minuta (antes: leitura sem lock e UPDATE incondicional)');
    assert.equal(r.status, 200);
  });

  test('errcode 55000 do draft_versions_state_guard (corrida) vira 409 invalid_state, nunca 500', async () => {
    const err = Object.assign(new Error('há versão mais recente: estado desta versão não muda'), { code: '55000' });
    const db = { inContext: async () => Promise.reject(err) } as unknown as Database;
    const svc = new DraftsService(db, null, null as never, null as never, null as never, null as never);
    const ctx: RequestContext = {
      tenantId: T.A,
      membershipId: M.lawyerA,
      role: 'lawyer',
      kind: 'staff',
      type: 'user',
      userId: null,
      contactId: null,
      requestId: '33333333-3333-4333-8333-333333333333',
      ip: null,
    };
    await assert.rejects(
      svc.submitReview(ctx, 'ffffffff-0000-4000-8000-00000000ffff', 1, 'k'),
      (e: unknown) => e instanceof ProblemError && (e as ProblemError).getStatus() === 409,
    );
  });
});

describe('M4: produtividade — membership nulo, @Costly, escopo por permissão dedicada', () => {
  const ctxNoMember: RequestContext = {
    tenantId: T.A,
    membershipId: null,
    role: 'lawyer',
    kind: 'staff',
    type: 'user',
    userId: null,
    contactId: null,
    requestId: '44444444-4444-4444-8444-444444444444',
    ip: null,
  };
  test('sem membershipId e sem escopo "todos": 403 (antes: null virava TODOS os membros)', async () => {
    const svc = h.app.get(InsightsService, { strict: false });
    await assert.rejects(svc.productivity(ctxNoMember), (e: unknown) => e instanceof ProblemError && (e as ProblemError).getStatus() === 403);
  });
  test('a rota é @Costly e o escopo "todos" vem da permissão indicator.productivity_all (não do papel): owner/admin sim; lawyer só a si, até receber a permissão', async () => {
    assert.equal(Reflect.getMetadata(COSTLY_KEY, InsightsController.prototype.productivity), true);
    type P = { members: Array<{ membershipId: string }> };
    const own = await J<P>(await h.get('/v1/dashboards/productivity', h.tokens.lawyer));
    assert.deepEqual(
      own.members.map((m) => m.membershipId),
      [M.lawyerA],
    );
    assert.ok((await J<P>(await h.get('/v1/dashboards/productivity', h.tokens.owner))).members.length >= 2);
    await h.db.admin.query('begin');
    await h.db.admin.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
      [T.A],
    );
    await h.db.admin.query(
      `insert into app.tenant_role_permissions (tenant_id, role, permission_code, granted) values ($1,'lawyer','indicator.productivity_all', true)`,
      [T.A],
    );
    await h.db.admin.query('commit');
    try {
      assert.ok((await J<P>(await h.get('/v1/dashboards/productivity', h.tokens.lawyer))).members.length >= 2, 'permissão dedicada concede o escopo');
    } finally {
      await h.db.admin.query(`delete from app.tenant_role_permissions where tenant_id = $1 and permission_code = 'indicator.productivity_all'`, [T.A]);
    }
  });
});
