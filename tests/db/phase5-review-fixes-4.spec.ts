// 4ª rodada (revisão independente de 0060-0062/reaper/DLQ/audit-verify): reaper genérico com piso e atividade (updated_at), índice INVALID/duplicatas, regra de CPF
// na evidência do DSR, lint do papel do reaper, `mode` preservado em operations.progress. Postgres REAL; dados sintéticos.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra 0062). Refs: RI-1, RI-5, RI-7, PEND-V-99.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import { migrate, MIGRATIONS_DIR } from '../../tools/migrate';
import { catalogViolations } from '../../tools/catalog-lint';
import { beginRequestSql, createTestDb, ctxFor, LOGINS, M, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';
import { randomUUID } from 'node:crypto';

let db: TestDb;
const workerCtx: Ctx = { tenant: T.A, membership: null, role: null, kind: 'system', type: 'system' };
const workerNoTenant: Ctx = { tenant: null, membership: null, role: null, kind: 'system', type: 'system' };

before(async () => {
  db = await createTestDb();
  await seedFixtures(db.admin);
});
after(async () => db.dispose());

async function as<R>(ctx: Ctx, fn: (c: Client) => Promise<R>, login: string = LOGINS.api): Promise<R> {
  const c = await db.connect(login);
  try {
    return await withCtx(c, ctx, fn);
  } finally {
    await c.end();
  }
}
async function commitAs<R>(ctx: Ctx, fn: (c: Client) => Promise<R>, login: string = LOGINS.worker): Promise<R> {
  const c = await db.connect(login);
  try {
    await c.query('begin');
    const q = beginRequestSql(ctx);
    await c.query(q.text, q.values);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}
/** insere operação em voo de qualquer tipo (superusuário: o gatilho do audit_verify só vale para o tipo audit_verify, que não usamos aqui) */
const newOp = async (type: string, status = 'queued') =>
  (
    await db.admin.query(
      `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress) values ($1,$2,$3,'x',$4,'{}') returning id`,
      [T.A, type, status, randomUUID()],
    )
  ).rows[0].id as string;
/** retrocede updated_at (o gatilho de toque o reescreveria: desligado só aqui) */
const backdate = async (id: string, minutes: number) => {
  await db.admin.query('begin');
  await db.admin.query('alter table app.operations disable trigger operations_touch');
  await db.admin.query(
    `update app.operations set updated_at = now() - make_interval(mins => $2), created_at = now() - make_interval(mins => $2) where id = $1`,
    [id, minutes],
  );
  await db.admin.query('alter table app.operations enable always trigger operations_touch');
  await db.admin.query('commit');
};
const drop = (id: string) => db.admin.query(`delete from app.operations where id = $1`, [id]);

describe('3/4/8: reaper genérico (todos os tipos), piso de 5 min, atividade por updated_at e teto por ciclo', () => {
  it('piso: limite < 5 minutos é recusado na enumeração e no fechamento (verificação legítima de ~85 s nunca é fechada)', async () => {
    for (const age of ["interval '1 minute'", "interval '4 minutes 59 seconds'"]) {
      const a = await as(workerNoTenant, (c) => tryQuery(c, `select * from app.stuck_operation_tenants('audit_verify', ${age}, 10)`), LOGINS.worker);
      assert.match(a?.message ?? 'sem erro', /parâmetros|limite/i, age);
      const b = await as(workerCtx, (c) => tryQuery(c, `select app.reap_stuck_operations('audit_verify', ${age})`), LOGINS.worker);
      assert.match(b?.message ?? 'sem erro', /parâmetros|limite/i, age);
    }
  });

  it('tipos desconhecidos são recusados; draft_generation/review/summary/extraction presos são enumerados e fechados como failed(timeout)', async () => {
    const bad = await as(workerNoTenant, (c) => tryQuery(c, `select * from app.stuck_operation_tenants('qualquer', interval '10 minutes', 10)`), LOGINS.worker);
    assert.match(bad?.message ?? 'sem erro', /parâmetros|tipo/i);
    const ids: string[] = [];
    try {
      for (const t of ['draft_generation', 'review', 'summary', 'extraction']) {
        const id = await newOp(t);
        ids.push(id);
        await backdate(id, 90);
        const tenants = await as(
          workerNoTenant,
          async (c) => (await c.query(`select t from app.stuck_operation_tenants($1, interval '60 minutes', 10) as t`, [t])).rows,
          LOGINS.worker,
        );
        assert.deepEqual(
          tenants.map((r) => r.t),
          [T.A],
          t,
        );
        const n = await commitAs(workerCtx, async (c) =>
          Number((await c.query(`select app.reap_stuck_operations($1, interval '60 minutes') as n`, [t])).rows[0].n),
        );
        assert.equal(n, 1, t);
        const r = (await db.admin.query(`select status, error_code from app.operations where id = $1`, [id])).rows[0];
        assert.deepEqual(r, { status: 'failed', error_code: 'timeout' }, t);
      }
    } finally {
      for (const id of ids) await drop(id);
    }
  });

  it('atividade recente (updated_at) protege a operação mesmo com created_at antigo; o fechamento é só do tipo pedido', async () => {
    const live = await newOp('summary', 'running');
    const other = await newOp('review');
    try {
      await db.admin.query(`update app.operations set created_at = now() - interval '5 hours' where id = $1`, [live]); // updated_at = agora (gatilho de toque)
      await backdate(other, 90);
      const n = await commitAs(workerCtx, async (c) =>
        Number((await c.query(`select app.reap_stuck_operations('summary', interval '60 minutes') as n`)).rows[0].n),
      );
      assert.equal(n, 0, 'summary com atividade recente não é fechada, mesmo criada há 5 h');
      assert.equal(
        (await db.admin.query(`select status from app.operations where id = $1`, [other])).rows[0].status,
        'queued',
        'review não é tocada pelo reaper de summary',
      );
    } finally {
      await drop(live);
      await drop(other);
    }
  });

  it('teto de tenants por ciclo (p_limit) e limite fora de faixa recusado', async () => {
    const bad = await as(workerNoTenant, (c) => tryQuery(c, `select * from app.stuck_operation_tenants('summary', interval '10 minutes', 0)`), LOGINS.worker);
    assert.match(bad?.message ?? 'sem erro', /parâmetros|limite/i);
  });

  it('só ator system enumera/fecha (staff recusado); as funções antigas só de audit_verify (limite 1 min) deixaram de existir', async () => {
    const st = await as(ctxFor.ownerA, (c) => tryQuery(c, `select * from app.stuck_operation_tenants('summary', interval '10 minutes', 10)`));
    assert.match(st?.message ?? 'sem erro', /system|worker|P0403|permiss|denied/i);
    const old = await db.admin.query(
      `select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('stuck_audit_verify_tenants','reap_stuck_audit_verify')`,
    );
    assert.equal(old.rows[0].n, 0);
  });
});

describe('2: índice único do audit_verify — INVALID nunca fica silencioso e duplicatas abortam com mensagem', () => {
  const upTo = (dir: string, before: string) => {
    for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x < before)) cpSync(join(MIGRATIONS_DIR, f), join(dir, f));
  };
  it('banco em 0062 com o índice INVALID => 0063 o recria VÁLIDO e UNIQUE (e termina afirmando isso)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-c2-'));
    const d2 = await createTestDb({ migrations: false });
    try {
      upTo(dir, '0063');
      await migrate(d2.admin, dir, () => undefined);
      await d2.admin.query(`update pg_index set indisvalid = false where indexrelid = 'app.operations_audit_verify_inflight_uq'::regclass`);
      await migrate(d2.admin, undefined, () => undefined);
      const r = await d2.admin.query(
        `select i.indisvalid, i.indisunique from pg_index i where i.indexrelid = 'app.operations_audit_verify_inflight_uq'::regclass`,
      );
      assert.deepEqual(r.rows, [{ indisvalid: true, indisunique: true }]);
      assert.equal((await catalogViolations(d2.admin)).filter((x) => x.rule === 'ENV-IDX-001').length, 0);
    } finally {
      await d2.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('duplicatas em voo (índice ausente) => 0063 ABORTA com mensagem clara, sem deixar índice INVALID', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-c2b-'));
    const d2 = await createTestDb({ migrations: false });
    try {
      upTo(dir, '0063');
      await migrate(d2.admin, dir, () => undefined);
      await seedFixtures(d2.admin);
      await d2.admin.query('drop index app.operations_audit_verify_inflight_uq');
      await d2.admin.query('alter table app.operations disable trigger user');
      for (let i = 0; i < 2; i++)
        await d2.admin.query(
          `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress) values ($1,'audit_verify','queued','audit',$1,'{}')`,
          [T.A],
        );
      await d2.admin.query('alter table app.operations enable trigger user');
      await assert.rejects(() => migrate(d2.admin, undefined, () => undefined), /duplicad/i);
      const r = await d2.admin.query(`select count(*)::int n from pg_class where relname = 'operations_audit_verify_inflight_uq'`);
      assert.equal(r.rows[0].n, 0, 'sem índice (nem INVALID) após a recusa');
    } finally {
      await d2.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('5: evidência do DSR sem CPF (separadores variados, colado a dígitos) e COM nº CNJ/protocolo longo', () => {
  it('recusa CPF com 1-2 separadores quaisquer e CPF colado; aceita CNJ (formatado/20 dígitos), protocolo longo e identificadores comuns', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const id = (
        await c.query(
          `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by)
           values ($1,'objection','Titular Sintético','email', now() + interval '15 days', $2) returning id`,
          [T.A, M.ownerA],
        )
      ).rows[0].id as string;
      const test = async (ref: string) => {
        await c.query('savepoint s');
        const e = await tryQuery(c, `update app.data_subject_requests set identity_method = 'document_check', identity_evidence_ref = $2 where id = $1`, [
          id,
          ref,
        ]);
        await c.query('rollback to savepoint s');
        return e;
      };
      const bad = [
        'cpf 123.456.789-09 conferido',
        'doc 123 456 789 09',
        'cpf 12345678909 ok',
        'ref 123.456.78909',
        'cpf 123-456-789-09',
        'cpf 123,456,789,09',
        'cpf 123/456/789/09',
        'cpf 123_456_789_09',
        'cpf 123  456  789  09',
        'cpf 123 456 789 09',
        'cpf 123.456.789 - 09',
        'ref0012345678909',
        'ref 1234567890912',
      ];
      for (const b of bad) assert.match((await test(b))?.message ?? 'sem erro', /dsr_evidence_no_cpf/, JSON.stringify(b));
      const good = [
        'processo 0001234-56.2024.8.10.0001 anexo',
        'cnj 00012345620248100001',
        'protocolo 2024123456789012345 do balcão',
        'livro-de-atendimento-12',
        'atendimento-sintetico-0001',
        'oficio 123/2024 folha 45',
      ];
      for (const g of good) assert.equal((await test(g))?.message ?? null, null, JSON.stringify(g));
    });
  });
});

describe('6: lint:catalog do papel operation_reaper exige SELECT, qual esperado e EXECUTE só do worker', () => {
  it('controles negativos: política permissiva `for all using (true)`, qual diferente e EXECUTE a app_backend são violações', async () => {
    const d2 = await createTestDb();
    try {
      assert.equal((await catalogViolations(d2.admin)).length, 0, 'base limpa');
      await d2.admin.query(`create policy reaper_all on app.operations for all to operation_reaper using (true) with check (true)`);
      assert.ok(
        (await catalogViolations(d2.admin)).some((x) => x.object === 'app.operations' && /operation_reaper|reaper/.test(x.detail)),
        'for all/true recusada',
      );
      await d2.admin.query(`drop policy reaper_all on app.operations`);
      await d2.admin.query(`create policy reaper_wide on app.operations for select to operation_reaper using (tenant_id is not null)`);
      assert.ok(
        (await catalogViolations(d2.admin)).some((x) => /reaper/.test(x.detail)),
        'qual fora do esperado recusado',
      );
      await d2.admin.query(`drop policy reaper_wide on app.operations`);
      assert.equal((await catalogViolations(d2.admin)).length, 0, 'de volta ao limpo');
      await d2.admin.query(`grant execute on function app.stuck_operation_tenants(text, interval, integer) to app_backend`);
      assert.ok(
        (await catalogViolations(d2.admin)).some((x) => /stuck_operation_tenants/.test(x.object)),
        'EXECUTE fora do app_worker recusado',
      );
    } finally {
      await d2.dispose();
    }
  });
});

describe('1: cooldown do full precisa do `mode` em operations.progress (o gatilho o preserva, só full|incremental)', () => {
  it('INSERT de audit_verify com progress.mode=full mantém mode; valor inválido vira incremental; demais chaves seguem forçadas', async () => {
    const mk = async (mode: unknown) =>
      as(ctxFor.ownerA, async (c) => {
        const r = await c.query(
          `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress, created_by)
           values ($1,'audit_verify','queued','audit',$1,$2::jsonb,$3) returning progress`,
          [T.A, JSON.stringify({ stage: 'x', done: 9, total: 9, mode }), M.ownerA],
        );
        return r.rows[0].progress as Record<string, unknown>;
      });
    assert.deepEqual(await mk('full'), { stage: 'audit_verify', done: 0, total: 1, mode: 'full' });
    assert.deepEqual(await mk('xyz'), { stage: 'audit_verify', done: 0, total: 1, mode: 'incremental' });
  });
});
