// SPK-05 (T0-034), parcial: fila Postgres/SKIP LOCKED (plano B do ADR-005; pgmq NÃO testado: extensão ausente no ambiente).
// Execução manual: node dist/tests/spikes/spk05-queue.js. Dados sintéticos, banco efêmero.
import { Database } from '../../src/shared/database';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OutboxPublisher } from '../../src/modules/jobs/outbox.publisher';
import { RequestContext } from '../../src/shared/request-context';
import { createTestDb, LOGINS, M, seedFixtures, T, U } from '../support/pg';

const ctxOf = (tenant: string, m: string, u: string): RequestContext => ({
  tenantId: tenant,
  membershipId: m,
  role: 'owner',
  kind: 'staff',
  type: 'user',
  userId: u,
  contactId: null,
  requestId: '66666666-6666-4666-8666-666666666666',
  ip: null,
});
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)]!;

async function main(): Promise<void> {
  const db = await createTestDb();
  const out: string[] = [];
  try {
    await seedFixtures(db.admin);
    await db.admin.query(`update ops.outbox_events set status='published'`);
    const api = new Database(db.pool(LOGINS.api, 8)),
      worker = new Database(db.pool(LOGINS.worker, 8));
    const pub = new OutboxPublisher();
    const A = ctxOf(T.A, M.ownerA, U.ownerA),
      B = ctxOf(T.B, M.ownerB, U.ownerB);
    const AGG = 'dddddddd-0000-4000-8000-000000000002';
    const publishMany = async (c: RequestContext, n: number, type: string) => {
      for (let off = 0; off < n; off += 500)
        await api.inContext(c, async (tx) => {
          for (let i = 0; i < Math.min(500, n - off); i++) await pub.publish(tx, 'case', AGG, type, { i: off + i });
        });
    };

    // 1) Carga + 3 consumers concorrentes: sem perda, sem duplicidade de efeito.
    const N = 6000;
    await publishMany(A, N, 'spk.load');
    const handled = new Map<string, number>();
    const mk = (n: string) =>
      new JobConsumer(worker, n).on('spk.load', async (ev) => {
        handled.set(ev.eventId, (handled.get(ev.eventId) ?? 0) + 1);
      });
    const t0 = Date.now();
    const loop = async (c: JobConsumer) => {
      for (;;) {
        const r = await c.runOnce(100);
        if (r.done + r.failed + r.skipped === 0) return;
      }
    };
    // mesmo nome de consumer (grupo): idempotência por (consumer,event) absorve duplicatas
    await Promise.all([loop(mk('grp')), loop(mk('grp')), loop(mk('grp'))]);
    const dt = (Date.now() - t0) / 1000;
    const rem = (await db.admin.query(`select count(*)::int n from ops.outbox_events where status<>'published'`)).rows[0].n;
    out.push(
      `1) carga: ${N} eventos, 3 consumers; ${(N / dt).toFixed(0)} ev/s; efeitos=${handled.size}; duplicados=${[...handled.values()].filter((v) => v > 1).length}; pendentes=${rem}`,
    );

    // 2) Worker morto no meio: claim com lease curta sem concluir; reaper reentrega.
    await publishMany(A, 200, 'spk.kill');
    const claimed = await worker.bare(async (c) => (await c.query(`select event_id from ops.claim_outbox(100, 5, interval '1 second')`)).rows.length);
    await new Promise((r) => setTimeout(r, 1200)); // lease expira (worker "morreu")
    const got = new Map<string, number>();
    const c2 = new JobConsumer(worker, 'kill').on('spk.kill', async (ev) => {
      got.set(ev.eventId, 1);
    });
    await loop(c2);
    out.push(`2) worker morto: reivindicados=${claimed} sem concluir; após lease, processados=${got.size}/200; perdidos=${200 - got.size}`);

    // 3) Veneno: sem handler => permanente => DLQ imediata, fila segue.
    await publishMany(A, 1, 'spk.poison');
    await publishMany(A, 5, 'spk.ok');
    const okc = new JobConsumer(worker, 'poison').on('spk.ok', async () => undefined);
    const r = await okc.runOnce(50);
    const dl = (await db.admin.query(`select count(*)::int n from ops.dead_letters where error like 'sem handler%'`)).rows[0].n;
    out.push(`3) veneno: ok=${r.done} falhou=${r.failed} dead_letters=${dl}`);

    // 4) Justiça entre tenants: A despeja 5000, B publica 20 depois. Quanto B espera?
    await publishMany(A, 5000, 'spk.fair');
    await publishMany(B, 20, 'spk.fair');
    const bDone: number[] = [];
    const start = Date.now();
    let aDone = 0,
      aAtFirstB = -1;
    const cf = new JobConsumer(worker, 'fair').on('spk.fair', async (ev) => {
      if (ev.tenantId === T.B) {
        if (aAtFirstB < 0) aAtFirstB = aDone;
        bDone.push(Date.now() - start);
      } else aDone++;
    });
    for (;;) {
      const rr = await cf.runOnce(100);
      if (rr.done + rr.failed + rr.skipped === 0) break;
    }
    out.push(
      `4) justiça: tenant B (20 ev, publicado DEPOIS) concluiu em p50=${pct(bDone, 0.5)}ms, máx=${Math.max(...bDone)}ms; A (5000) total=${Date.now() - start}ms; eventos de A concluídos antes do 1º de B = ${aAtFirstB}`,
    );

    // 5) Impacto na consulta de usuário durante consumo.
    await publishMany(A, 4000, 'spk.imp');
    const lat = async (n: number) => {
      const t: number[] = [];
      for (let i = 0; i < n; i++) {
        const s = process.hrtime.bigint();
        await api.inContext(A, (tx) => tx.query('select id from app.memberships where tenant_id=$1', [T.A]));
        t.push(Number(process.hrtime.bigint() - s) / 1e6);
      }
      return t;
    };
    const base = await lat(300);
    const ci = new JobConsumer(worker, 'imp').on('spk.imp', async () => undefined);
    const busy = (async () => {
      for (;;) {
        const rr = await ci.runOnce(100);
        if (rr.done + rr.failed + rr.skipped === 0) return;
      }
    })();
    const during = await lat(300);
    await busy;
    out.push(`5) consulta de usuário: p95 sem fila=${pct(base, 0.95).toFixed(2)}ms; com consumo ativo=${pct(during, 0.95).toFixed(2)}ms`);
    console.log(out.join('\n'));
  } finally {
    await db.dispose();
  }
}
void main();
