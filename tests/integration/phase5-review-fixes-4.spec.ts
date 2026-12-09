// 4ª rodada (PEND-V-99): audit-verify sem livelock (baseline = passada mais recente), cooldown do full, `verified` só com complete, operação amarrada ao evento,
// hook de DLQ por tipo (e obrigatório), reaper genérico fechando o que o hook não fechou. HTTP + Postgres REAL; dados sintéticos.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra o código anterior). Refs: RI-1, RI-5, PEND-V-99.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, T } from '../support/pg';
import { AuditVerifyHandler } from '../../src/modules/audit/audit-verify.handler';
import { Database } from '../../src/shared/database';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { PermanentJobError } from '../../src/modules/jobs/job.port';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { OperationReaperJob } from '../../src/modules/operations/operation-reaper.job';
import { RequestContext } from '../../src/shared/request-context';
import * as W from '../../src/worker.module';

let h: Harness;
let wdb: Database;
type Op = {
  id: string;
  status: string;
  error: { code: string } | null;
  result: {
    verified?: boolean;
    noBreakFound?: boolean;
    mode?: string;
    requestedMode?: string;
    fromSeal?: number;
    complete?: boolean;
    lastSeal?: number;
    escalatedReason?: string;
    passStartedAt?: string;
  } | null;
};
const opOf = async (id: string) => J<Op>(await h.get(`/v1/operations/${id}`, h.tokens.owner));
const noop = { handle: async () => undefined };
const sysCtx: RequestContext = {
  tenantId: T.A,
  membershipId: null,
  role: null,
  kind: 'system',
  type: 'system',
  userId: null,
  contactId: null,
  requestId: randomUUID(),
  ip: null,
};
const seal = () => h.db.admin.query('select audit.seal_tenant($1)', [T.A]);
const sysTx = async (sql: string, params: unknown[] = []) => {
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  const r = await h.db.admin.query(sql, params);
  await h.db.admin.query('commit');
  return r;
};
const touchClient = async () => {
  const c = (await J<{ data: Array<{ id: string }> }>(await h.get('/v1/clients?limit=1', h.tokens.owner))).data[0]!;
  await sysTx(`update app.clients set name = name || '.' where tenant_id = $1 and id = $2`, [T.A, c.id]);
};
const agePass = (days: number) =>
  sysTx(
    `update app.operations set result = jsonb_set(result, '{passStartedAt}', to_jsonb((now() - make_interval(days => $1))::text)) where type = 'audit_verify' and result ? 'passStartedAt'`,
    [days],
  );
const closeInflight = async () => {
  await sysTx(`update app.operations set status = 'failed', error_code = 'test_cleanup' where type = 'audit_verify' and status in ('queued','running')`);
  await h.db.admin.query(
    `update ops.outbox_events set status = 'published' where event_type = 'audit.verify_requested' and status not in ('published','dead')`,
  );
};
/** retrocede a atividade (o gatilho de toque reescreveria updated_at: desligado só aqui) */
const backdate = async (id: string, minutes: number) => {
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query('alter table app.operations disable trigger operations_touch');
  await h.db.admin.query(
    `update app.operations set updated_at = now() - make_interval(mins => $2), created_at = now() - make_interval(mins => $2) where id = $1`,
    [id, minutes],
  );
  await h.db.admin.query('alter table app.operations enable always trigger operations_touch');
  await h.db.admin.query('commit');
};
const newOp = async (type: string) =>
  (
    await h.db.admin.query(
      `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress) values ($1,$2,'queued','x',$3,'{}') returning id`,
      [T.A, type, randomUUID()],
    )
  ).rows[0].id as string;
const statusOf = async (id: string) =>
  (await h.db.admin.query(`select status, error_code from app.operations where id = $1`, [id])).rows[0] as { status: string; error_code: string | null };
const request = async (mode?: 'full') => h.post('/v1/audit/verify', h.tokens.owner, mode ? { mode } : {});
const run = async (opts: ConstructorParameters<typeof AuditVerifyHandler>[1]) => {
  const handler = new AuditVerifyHandler(new OperationsService(wdb), opts);
  return new JobConsumer(wdb, `f4-${randomUUID()}`).on('audit.verify_requested', handler.handle).runOnce(10);
};

before(async () => {
  h = await startHarness();
  wdb = new Database(h.db.pool(LOGINS.worker));
  process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] = '0';
});
after(async () => {
  delete process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'];
  await h.close();
});

describe('1: baseline = passada mais recente (sem livelock) e full explícito continua a passada incompleta', () => {
  test('passada A completa antiga + full B parcial nova: o incremental CONTINUA de B (antes: escolhia A, via passAt velho e refazia do 0 para sempre)', async () => {
    await closeInflight();
    for (let i = 0; i < 4; i++) {
      await touchClient();
      await seal();
    }
    const a = J<Op>(await request('full'));
    await run({ chunkSeals: 500, budgetMs: 20_000 });
    const pa = await opOf((await a).id);
    assert.equal(pa.result?.complete, true);
    await agePass(30); // A é de 30 dias atrás
    await closeInflight();
    const b = await J<Op>(await request('full'));
    await run({ chunkSeals: 1, budgetMs: 0 });
    const pb = await opOf(b.id);
    assert.equal(pb.result?.complete, false);
    assert.equal(pb.result?.fromSeal, 0, 'passada nova parte de 0');
    const inc = await J<Op>(await request());
    await run({ chunkSeals: 1, budgetMs: 0 });
    const pi = await opOf(inc.id);
    assert.equal(pi.result?.mode, 'incremental', 'não escala a full: a passada B é recente');
    assert.equal(pi.result?.escalatedReason, undefined);
    assert.equal(pi.result?.fromSeal, pb.result?.lastSeal, 'continua de onde B parou');
    assert.equal(pi.result?.passStartedAt, pb.result?.passStartedAt, 'herda a passada B');
    // progresso real: após alguns ciclos a passada completa (sem livelock)
    let last = pi;
    for (let i = 0; i < 6 && last.result?.complete !== true; i++) {
      const n = await J<Op>(await request());
      await run({ chunkSeals: 1, budgetMs: 0 });
      last = await opOf(n.id);
    }
    assert.equal(last.result?.complete, true);
    assert.equal(last.result?.verified, true);
    await closeInflight();
  });

  test('full explícito após full parcial recente CONTINUA a passada (antes: sempre do 0); após passada completa, recomeça do 0', async () => {
    await closeInflight();
    await agePass(30);
    const b = await J<Op>(await request('full'));
    await run({ chunkSeals: 1, budgetMs: 0 });
    const pb = await opOf(b.id);
    assert.equal(pb.result?.complete, false);
    const f2 = await J<Op>(await request('full'));
    await run({ chunkSeals: 1, budgetMs: 0 });
    const p2 = await opOf(f2.id);
    assert.equal(p2.result?.fromSeal, pb.result?.lastSeal, 'continua a passada full incompleta');
    // completa a passada e pede full de novo: nova passada do 0
    for (let i = 0; i < 6; i++) {
      const n = await J<Op>(await request('full'));
      await run({ chunkSeals: 500, budgetMs: 20_000 });
      if ((await opOf(n.id)).result?.complete === true) break;
    }
    const again = await J<Op>(await request('full'));
    await run({ chunkSeals: 500, budgetMs: 20_000 });
    assert.equal((await opOf(again.id)).result?.fromSeal, 0, 'passada completa anterior: full recomeça');
    await closeInflight();
  });
});

describe('1: cooldown do full por tenant (429) — incremental não é afetado', () => {
  test('segundo full dentro da janela = 429 com Retry-After; incremental segue; com cooldown 0 o full volta', async () => {
    await closeInflight();
    await sysTx(`update app.operations set progress = progress - 'mode' where type = 'audit_verify'`); // zera o histórico de full das outras provas
    process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] = '60';
    try {
      assert.equal((await request('full')).status, 202);
      await closeInflight();
      const r = await request('full');
      assert.equal(r.status, 429);
      assert.ok(Number(r.headers.get('retry-after')) > 0);
      assert.equal((await request()).status, 202, 'incremental não tem cooldown');
      await closeInflight();
    } finally {
      process.env['AUDIT_VERIFY_FULL_COOLDOWN_MINUTES'] = '0';
    }
    assert.equal((await request('full')).status, 202, 'cooldown desligado');
    await closeInflight();
  });
});

describe('9: `verified` só com a cadeia completa; parcial expõe noBreakFound', () => {
  test('parcial: verified=false, noBreakFound=true, complete=false; completo: verified=true', async () => {
    await closeInflight();
    const p = await J<Op>(await request('full'));
    await run({ chunkSeals: 1, budgetMs: 0 });
    const pp = await opOf(p.id);
    assert.equal(pp.result?.complete, false);
    assert.equal(pp.result?.noBreakFound, true);
    assert.equal(pp.result?.verified, false, 'parcial nunca é "verificada"');
    const c = await J<Op>(await request());
    await run({ chunkSeals: 500, budgetMs: 20_000 });
    const pc = await opOf(c.id);
    assert.equal(pc.result?.complete, true);
    assert.equal(pc.result?.verified, true);
    assert.equal(pc.result?.noBreakFound, true);
    await closeInflight();
  });
});

describe('7: operação amarrada ao evento; hook de DLQ por tipo; ops obrigatório', () => {
  const ev = (type: string, opId: string, over: Partial<{ aggregateType: string; aggregateId: string }> = {}) => ({
    eventId: randomUUID(),
    tenantId: T.A,
    type,
    version: 1,
    aggregateType: over.aggregateType ?? 'audit',
    aggregateId: over.aggregateId ?? T.A,
    payload: { operationId: opId },
    attempts: 1,
  });

  test('audit.verify_requested apontando para operação de OUTRO tipo: o handler recusa (PermanentJobError) e não toca a operação', async () => {
    const other = await newOp('summary');
    const handler = new AuditVerifyHandler(new OperationsService(wdb));
    await assert.rejects(() => wdb.inContext(sysCtx, (tx) => handler.process(ev('audit.verify_requested', other), tx)), PermanentJobError);
    assert.equal((await statusOf(other)).status, 'queued');
  });

  test('audit.verify_requested com agregado de outro tenant/tipo: recusado', async () => {
    await closeInflight();
    const op = await J<Op>(await request());
    const handler = new AuditVerifyHandler(new OperationsService(wdb));
    await assert.rejects(
      () => wdb.inContext(sysCtx, (tx) => handler.process(ev('audit.verify_requested', op.id, { aggregateId: randomUUID() }), tx)),
      PermanentJobError,
    );
    assert.equal((await opOf(op.id)).status, 'queued');
    await closeInflight();
  });

  test('closeOperationOnDead fecha SÓ operação do tipo ligado ao evento: audit.verify_requested não fecha summary; message.queued não fecha nada; review.requested fecha review', async () => {
    const hook = W.closeOperationOnDead(new OperationsService(wdb));
    const summary = await newOp('summary');
    const review = await newOp('review');
    await wdb.inContext(sysCtx, (tx) => hook(ev('audit.verify_requested', summary), tx, 'handler_error'));
    assert.equal((await statusOf(summary)).status, 'queued', 'tipo diferente do evento: intocada');
    await wdb.inContext(sysCtx, (tx) => hook(ev('message.queued', review), tx, 'handler_error'));
    assert.equal((await statusOf(review)).status, 'queued', 'evento sem operação associada: intocada');
    await wdb.inContext(sysCtx, (tx) => hook(ev('review.requested', review, { aggregateType: 'case' }), tx, 'handler_error'));
    assert.deepEqual(await statusOf(review), { status: 'failed', error_code: 'handler_error' });
    await wdb.inContext(sysCtx, (tx) => hook(ev('case_summary.requested', summary, { aggregateType: 'case' }), tx, 'no_handler'));
    assert.deepEqual(await statusOf(summary), { status: 'failed', error_code: 'no_handler' });
  });

  test('buildConsumer sem `ops` falha ao montar (o hook de DLQ não pode ficar desligado em silêncio)', () => {
    const build = (ops: unknown) => (W.buildConsumer as unknown as (...a: unknown[]) => unknown)(wdb, 'x', noop, noop, ops, undefined);
    assert.throws(() => build(undefined), /ops|DLQ/i);
    assert.doesNotThrow(() => build(new OperationsService(wdb)));
  });
});

describe('4/3: reaper genérico fecha o que o hook de DLQ não fechou (draft_generation, review, summary, extraction), respeitando atividade recente', () => {
  test('operação presa de qualquer tipo é fechada; a com atividade recente fica; depois do reaper o guardAiLoad não conta mais a presa', async () => {
    const job = new OperationReaperJob(wdb);
    const stuck = await Promise.all(['draft_generation', 'review', 'summary', 'extraction'].map((t) => newOp(t)));
    const fresh = await newOp('summary');
    try {
      for (const id of stuck) await backdate(id, 120);
      const r = await job.runOnce(60);
      assert.ok(r.reaped >= 4, JSON.stringify(r));
      for (const id of stuck) assert.deepEqual(await statusOf(id), { status: 'failed', error_code: 'timeout' });
      assert.equal((await statusOf(fresh)).status, 'queued', 'recente não é fechada');
    } finally {
      await h.db.admin.query(`delete from app.operations where id = any($1)`, [[...stuck, fresh]]);
    }
  });

  test('audit_verify presa há mais de 5 min e menos que o limite do tipo NÃO é fechada; abaixo do piso o job recusa', async () => {
    await closeInflight();
    const op = await J<Op>(await request());
    await backdate(op.id, 10);
    const job = new OperationReaperJob(wdb);
    assert.equal((await job.runOnce({ audit_verify: 15 })).reaped, 0);
    assert.equal((await opOf(op.id)).status, 'queued');
    await assert.rejects(() => job.runOnce({ audit_verify: 1 }), /piso|mínim|>=/i);
    assert.equal((await job.runOnce({ audit_verify: 5 })).reaped, 1);
    assert.equal((await opOf(op.id)).error?.code, 'timeout');
    await closeInflight();
  });
});
