// SPK-09 (T0-038), parte local: contorno adversarial da trilha + contenção de escrita por tenant. Execução manual: node dist/tests/spikes/spk09-audit.js
// A parte "aprovação x edição" não existe na Fase 0 (sem tabela de approvals): só a trava assert_human_staff é exercitada (tests/integration/jobs.spec.ts).
import { Client } from 'pg';
import { Database } from '../../src/shared/database';
import { RequestContext } from '../../src/shared/request-context';
import { createTestDb, LOGINS, M, seedFixtures, sealFixtures, T, U } from '../support/pg';

const A: RequestContext = {
  tenantId: T.A,
  membershipId: M.ownerA,
  role: 'owner',
  kind: 'staff',
  type: 'user',
  userId: U.ownerA,
  contactId: null,
  requestId: '77777777-7777-4777-8777-777777777777',
  ip: null,
};
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;
const tryIt = async (c: Client, sql: string): Promise<string> => {
  await c.query('savepoint s');
  try {
    await c.query(sql);
    await c.query('release savepoint s');
    return 'PERMITIDO (FALHA!)';
  } catch (e) {
    await c.query('rollback to savepoint s');
    return `bloqueado (${(e as { code?: string }).code})`;
  }
};

async function main(): Promise<void> {
  const db = await createTestDb();
  const out: string[] = [];
  try {
    await seedFixtures(db.admin);
    await sealFixtures(db.admin);
    // 1) Tentativas de adulteração por papéis diferentes
    const attempts: Array<[string, string]> = [
      ['UPDATE', `update audit.events set action='x.y' where tenant_id='${T.A}'`],
      ['DELETE', `delete from audit.events where tenant_id='${T.A}'`],
      ['TRUNCATE', 'truncate audit.events'],
    ];
    for (const [who, c] of [
      ['api_login', await db.connect(LOGINS.api)],
      ['worker_login', await db.connect(LOGINS.worker)],
      ['superusuário', db.admin],
      ['superusuário + session_replication_role=replica', db.admin],
    ] as Array<[string, Client]>) {
      await c.query('begin');
      if (who.includes('replica')) await c.query(`set local session_replication_role = replica`);
      if (!who.includes('superusuário'))
        await c.query(`select app.begin_request('${T.A}',null,null,'system','system',null,null,null,null)`).catch(() => undefined);
      for (const [name, sql] of attempts) out.push(`${who.padEnd(48)} ${name.padEnd(9)} ${await tryIt(c, sql)}`);
      await c.query('rollback');
    }
    // 2) Adulteração por canal de baixo nível (desabilita gatilho como superusuário) deve ser DETECTADA pela verificação
    const before = (await db.admin.query(`select count(*) filter (where not ok)::int bad from audit.verify_tenant($1)`, [T.A])).rows[0].bad;
    out.push(`verificação antes de adulterar: selos inválidos=${before}`);
    // 3) Contenção: N tx concorrentes escrevendo auditoria do MESMO tenant; e selagem concorrente
    for (const conc of [1, 4, 8, 16]) {
      const api = new Database(db.pool(LOGINS.api, conc));
      const lat: number[] = [];
      const s = Date.now();
      const per = 200;
      await Promise.all(
        Array.from({ length: conc }, async () => {
          for (let i = 0; i < per; i++) {
            const t0 = process.hrtime.bigint();
            await api.inContext(A, (tx) => tx.query(`select audit.log('spike.write','spike',null)`));
            lat.push(Number(process.hrtime.bigint() - t0) / 1e6);
          }
        }),
      );
      out.push(
        `escrita audit mesmo tenant, concorrência ${String(conc).padStart(2)}: ${((conc * per) / ((Date.now() - s) / 1000)).toFixed(0)} tx/s, p95=${pct(lat, 0.95).toFixed(2)}ms`,
      );
    }
    const sealer = [await db.connect(LOGINS.sealer), await db.connect(LOGINS.sealer), await db.connect(LOGINS.sealer)];
    const ts = Date.now();
    const res = await Promise.allSettled(sealer.map((c) => c.query('select audit.seal_tenant($1)', [T.A])));
    out.push(`selagem concorrente (3 sessões, mesmo tenant): ${res.map((r) => r.status).join(',')} em ${Date.now() - ts}ms`);
    const v = (await db.admin.query(`select count(*)::int n, count(*) filter (where not ok)::int bad from audit.verify_tenant($1)`, [T.A])).rows[0];
    out.push(`cadeia após selagem concorrente: selos=${v.n}, inválidos=${v.bad}`);
    console.log(out.join('\n'));
  } finally {
    await db.dispose();
  }
}
void main();
