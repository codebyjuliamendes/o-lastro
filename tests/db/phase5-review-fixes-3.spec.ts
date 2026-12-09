// 3ª rodada (revisão independente de 0057-0059 e audit-verify): A1 (reaper, DLQ, timeout), M1 (ator system/ai), M2 (cobertura), M4 (permissão de escopo),
// B1 (índice INVALID), B2/B3 (DSR). Postgres REAL; dados sintéticos. TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado contra 0059). Refs: RI-1, RI-5, PEND-V-98.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import { migrate, MIGRATIONS_DIR } from '../../tools/migrate';
import { catalogViolations } from '../../tools/catalog-lint';
import { beginRequestSql, createTestDb, ctxFor, LOGINS, M, P1, seedFixtures, T, tryQuery, withCtx, type Ctx, type TestDb } from '../support/pg';

let db: TestDb;
const workerCtx: Ctx = { tenant: T.A, membership: null, role: null, kind: 'system', type: 'system' };
const workerNoTenant: Ctx = { tenant: null, membership: null, role: null, kind: 'system', type: 'system' };
const aiWorkerCtx: Ctx = { tenant: T.A, membership: null, role: null, kind: 'system', type: 'ai' };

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
async function commitAs<R>(ctx: Ctx, fn: (c: Client) => Promise<R>, login: string = LOGINS.api): Promise<R> {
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
const newVerifyOp = () =>
  commitAs(
    ctxFor.ownerA,
    async (c) =>
      (
        await c.query(
          `insert into app.operations (tenant_id, type, status, resource_type, resource_id, progress, created_by) values ($1,'audit_verify','queued','audit',$1,'{}',$2) returning id`,
          [T.A, M.ownerA],
        )
      ).rows[0].id as string,
  );
/** retrocede created_at (superusuário em contexto system, como o worker faria) */
const backdate = async (id: string, minutes: number) => {
  await db.admin.query('begin');
  await db.admin.query(`select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [
    T.A,
  ]);
  await db.admin.query('alter table app.operations disable trigger operations_touch'); // o toque reescreveria updated_at (atividade medida pelo reaper, 0064)
  await db.admin.query(
    `update app.operations set created_at = now() - make_interval(mins => $2), updated_at = now() - make_interval(mins => $2) where id = $1`,
    [id, minutes],
  );
  await db.admin.query('alter table app.operations enable always trigger operations_touch');
  await db.admin.query('commit');
};
const drop = (id: string) => db.admin.query(`delete from app.operations where id = $1`, [id]);

describe('M1: só ator system (nunca ai) conclui audit_verify ou calcula a cadeia', () => {
  it('worker com ator system/ai não atualiza a operação nem chama audit.verify_chain_current', async () => {
    const id = await newVerifyOp();
    try {
      const upd = await as(
        aiWorkerCtx,
        (c) => tryQuery(c, `update app.operations set status = 'succeeded', result = '{"verified":true}' where id = $1`, [id]),
        LOGINS.worker,
      );
      assert.match(upd?.message ?? 'sem erro', /system|worker|P0403|permiss/i, 'ator ai não conclui a verificação');
      const call = await as(aiWorkerCtx, (c) => tryQuery(c, `select audit.verify_chain_current(0, 50)`), LOGINS.worker);
      assert.match(call?.message ?? 'sem erro', /system|worker|P0403|permiss/i, 'ator ai não calcula a cadeia');
      const ok = await as(workerCtx, (c) => tryQuery(c, `update app.operations set status = 'running' where id = $1`, [id]), LOGINS.worker);
      assert.equal(ok, null, 'controle positivo: system/system segue podendo');
    } finally {
      await drop(id);
    }
  });
});

describe('A1/M2: verify_chain_current sem a ilusão do statement_timeout, particionada por selos e com cobertura', () => {
  it('nenhuma função verify_chain_current carrega SET statement_timeout (não afeta o statement em curso)', async () => {
    const r = await db.admin.query(
      `select p.oid::regprocedure::text as sig, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'audit' and p.proname = 'verify_chain_current'`,
    );
    assert.ok(r.rows.length >= 1);
    for (const f of r.rows) assert.ok(!(f.proconfig ?? []).some((x: string) => x.startsWith('statement_timeout')), `${f.sig} tem SET statement_timeout`);
  });

  it('p_max_seals limita o lote (complete=false), continua do último selo e expõe cobertura (cauda não selada)', async () => {
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    await commitAs(ctxFor.ownerA, (c) => c.query(`update app.clients set name = name || ' x' where tenant_id = $1 and id = $2`, [T.A, P1.A.client]));
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
    await commitAs(ctxFor.ownerA, (c) => c.query(`update app.clients set name = name || ' y' where tenant_id = $1 and id = $2`, [T.A, P1.A.client]));
    const total = Number((await db.admin.query(`select count(*) n from audit.seals where tenant_id = $1`, [T.A])).rows[0].n);
    assert.ok(total >= 2);
    const part = await as(
      workerCtx,
      async (c) => (await c.query(`select audit.verify_chain_current(0, 50, 1) as r`)).rows[0].r as Record<string, unknown>,
      LOGINS.worker,
    );
    assert.equal(part['sealsChecked'], 1);
    assert.equal(part['complete'], false);
    assert.ok(Number(part['tailUnsealedEvents']) >= 1, 'a cauda não selada (evento posterior ao último selo) aparece no resultado');
    const rest = await as(
      workerCtx,
      async (c) => (await c.query(`select audit.verify_chain_current($1, 50, 1000) as r`, [part['lastSeal']])).rows[0].r as Record<string, unknown>,
      LOGINS.worker,
    );
    assert.equal(rest['complete'], true);
    assert.equal(rest['verified'], true);
    assert.equal(Number(rest['sealsChecked']) + 1, total);
    const bad = await as(workerCtx, (c) => tryQuery(c, `select audit.verify_chain_current(0, 50, 0)`), LOGINS.worker);
    assert.match(bad?.message ?? 'sem erro', /parâmetros/);
  });
});

describe('A1: reaper de verificação presa (por tenant, só ator system)', () => {
  it('lista tenants com audit_verify queued/running mais antiga que o limite e a fecha como failed(timeout); a recente fica', async () => {
    const old = await newVerifyOp();
    try {
      await backdate(old, 45);
      const tenants = await as(
        workerNoTenant,
        async (c) => (await c.query(`select * from app.stuck_operation_tenants('audit_verify', interval '10 minutes', 10) as t`)).rows,
        LOGINS.worker,
      );
      assert.deepEqual(
        tenants.map((r) => r.t),
        [T.A],
      );
      const none = await as(
        workerNoTenant,
        async (c) => (await c.query(`select * from app.stuck_operation_tenants('audit_verify', interval '24 hours', 10) as t`)).rows,
        LOGINS.worker,
      );
      assert.equal(none.length, 0, 'abaixo do limite não é presa');
      const n = await commitAs(
        workerCtx,
        async (c) => Number((await c.query(`select app.reap_stuck_operations('audit_verify', interval '10 minutes') as n`)).rows[0].n),
        LOGINS.worker,
      );
      assert.equal(n, 1);
      const r = (await db.admin.query(`select status, error_code, finished_at from app.operations where id = $1`, [old])).rows[0];
      assert.equal(r.status, 'failed');
      assert.equal(r.error_code, 'timeout');
      assert.ok(r.finished_at);
      // liberou o tenant: nova verificação em voo é aceita pelo unique parcial
      const again = await newVerifyOp();
      await drop(again);
    } finally {
      await drop(old);
    }
  });

  it('operação recente não é fechada; staff e ator ai são recusados; sem contexto de tenant o reaper recusa', async () => {
    const fresh = await newVerifyOp();
    try {
      const n = await as(
        workerCtx,
        async (c) => Number((await c.query(`select app.reap_stuck_operations('audit_verify', interval '10 minutes') as n`)).rows[0].n),
        LOGINS.worker,
      );
      assert.equal(n, 0);
      assert.equal((await db.admin.query(`select status from app.operations where id = $1`, [fresh])).rows[0].status, 'queued');
      await backdate(fresh, 60);
      const st = await as(ctxFor.ownerA, (c) => tryQuery(c, `select app.reap_stuck_operations('audit_verify', interval '10 minutes')`));
      assert.match(st?.message ?? 'sem erro', /system|worker|P0403|permiss|denied/i);
      const ai = await as(aiWorkerCtx, (c) => tryQuery(c, `select app.reap_stuck_operations('audit_verify', interval '10 minutes')`), LOGINS.worker);
      assert.match(ai?.message ?? 'sem erro', /system|worker|P0403|permiss|denied/i);
      const lst = await as(ctxFor.ownerA, (c) => tryQuery(c, `select * from app.stuck_operation_tenants('audit_verify', interval '10 minutes', 10)`));
      assert.match(lst?.message ?? 'sem erro', /system|worker|P0403|permiss|denied/i);
      const tiny = await as(workerCtx, (c) => tryQuery(c, `select app.reap_stuck_operations('audit_verify', interval '1 second')`), LOGINS.worker);
      assert.match(tiny?.message ?? 'sem erro', /parâmetros|limite/i, 'limite mínimo: nunca fecha operação recém-criada');
    } finally {
      await drop(fresh);
    }
  });
});

describe('M4: permissão de escopo "todos os membros" da produtividade', () => {
  it('indicator.productivity_all existe, é sensível e vai só a owner/admin', async () => {
    const p = await db.admin.query(`select is_sensitive from app.permissions where code = 'indicator.productivity_all'`);
    assert.equal(p.rows[0]?.is_sensitive, true);
    const roles = (
      await db.admin.query(`select role::text from app.default_role_permissions where permission_code = 'indicator.productivity_all' order by 1`)
    ).rows.map((r) => r.role);
    assert.deepEqual(roles, ['admin', 'owner']);
  });
});

describe('B1: índice INVALID (CONCURRENTLY interrompido) é detectado pelo lint:catalog e a 0060 não deixa nenhum', () => {
  it('banco migrado sem índice INVALID; um índice INVALID forçado vira violação ENV-IDX-001', async () => {
    assert.equal(
      (
        await db.admin.query(
          `select count(*)::int n from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('app','audit','ops') and not i.indisvalid`,
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (
        await db.admin.query(
          `select i.indisvalid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 'operations_audit_verify_inflight_uq'`,
        )
      ).rows[0]?.indisvalid,
      true,
    );
    await db.admin.query(`create table app.tt_inv (a int)`);
    await db.admin.query(`insert into app.tt_inv values (1), (1)`);
    const e = await db.admin.query(`create unique index concurrently tt_inv_uq on app.tt_inv (a)`).then(
      () => null,
      (x: Error) => x,
    );
    assert.ok(e, 'a criação concorrente falha por duplicidade e deixa o índice INVALID');
    try {
      const v = await catalogViolations(db.admin);
      assert.ok(
        v.some((x) => x.rule === 'ENV-IDX-001' && x.object.includes('tt_inv_uq')),
        'lint:catalog acusa o índice INVALID',
      );
    } finally {
      await db.admin.query(`drop table app.tt_inv`);
    }
  });
});

describe('B2: um único UPDATE que informa identidade E encerra a solicitação', () => {
  it('rejeição (denied_other) junto com método+evidência: sem 55000, e a linha do tempo sai na ordem identity_verified -> rejected', async () => {
    await as(ctxFor.ownerA, async (c) => {
      const id = (
        await c.query(
          `insert into app.data_subject_requests (tenant_id, kind, subject_name, channel, due_at, created_by)
           values ($1,'objection','Titular Sintético','email', now() + interval '15 days', $2) returning id`,
          [T.A, M.ownerA],
        )
      ).rows[0].id as string;
      const e = await tryQuery(
        c,
        `update app.data_subject_requests set identity_method = 'in_person', identity_evidence_ref = 'livro-de-atendimento-12', status = 'rejected',
                outcome = 'denied_other', response_summary = 'Pedido fora do escopo (sintético)' where id = $1`,
        [id],
      );
      assert.equal(e, null, `não deveria falhar: ${e?.message}`);
      const ev = (await c.query(`select event_type from app.data_subject_request_events where request_id = $1 order by created_at, id`, [id])).rows.map(
        (x) => x.event_type,
      );
      assert.deepEqual(ev, ['created', 'identity_verified', 'rejected']);
    });
  });
});

describe('B3: referência de evidência sem CPF, mas aceita nº CNJ e identificadores longos', () => {
  it('recusa CPF formatado/isolado; aceita nº CNJ (formatado e só dígitos) e protocolo com muitos dígitos', async () => {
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
      for (const bad of ['cpf 123.456.789-09 conferido', 'doc 123 456 789 09', 'cpf 12345678909 ok', 'ref 123.456.78909'])
        assert.match((await test(bad))?.message ?? 'sem erro', /dsr_evidence_no_cpf/, bad);
      for (const good of [
        'processo 0001234-56.2024.8.10.0001 anexo',
        'cnj 00012345620248100001',
        'protocolo 2024123456789012345 do balcão',
        'livro-de-atendimento-12',
      ])
        assert.equal((await test(good))?.message ?? null, null, good);
    });
  });
});

describe('B1: caminho de migração sobre banco com o índice do audit_verify INVALID (CONCURRENTLY interrompido na 0059)', () => {
  it('migrado até 0059 + índice INVALID => as migrações seguintes o recriam VÁLIDO (e o lint:catalog fecha em 0 violações ENV-IDX-001)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-b1-'));
    const d2 = await createTestDb({ migrations: false });
    try {
      for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x < '0060')) cpSync(join(MIGRATIONS_DIR, f), join(dir, f));
      await migrate(d2.admin, dir, () => undefined);
      await d2.admin.query(`update pg_index set indisvalid = false where indexrelid = 'app.operations_audit_verify_inflight_uq'::regclass`);
      assert.ok(
        (await catalogViolations(d2.admin)).some((x) => x.rule === 'ENV-IDX-001'),
        'pré-condição: índice INVALID detectado',
      );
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
});
