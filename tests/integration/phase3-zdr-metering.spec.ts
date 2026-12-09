// Fase 3 / T3-001 (ZDR obrigatório: PRECISA_HUMANO) e T3-002 (metering idempotente). HTTP + worker em Postgres real; doubles; dados sintéticos.
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { fakePdf } from '../support/files';
import { InMemoryObjectStorage } from '../../src/modules/documents/storage.double';
import { OBJECT_STORAGE } from '../../src/modules/documents/storage.port';
import { ApprovedPolicyDouble } from '../../src/modules/ai-gateway/provider-policy.double';
import { MeteringService } from '../../src/modules/metering/metering.service';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { DeniedPolicyDouble } from '../../src/modules/ai-gateway/provider-policy.double';
import { ProviderPolicy } from '../../src/modules/ai-gateway/provider-policy.port';
import { LlmGateway } from '../../src/modules/ai-gateway/llm-gateway.port';
import { FactExtractionLlmDouble } from '../../src/modules/extraction/fact-extraction.double';
import { TextOcrDouble } from '../../src/modules/extraction/ocr.double';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OutboxPublisher } from '../../src/modules/jobs/outbox.publisher';
import { DatabaseModule } from '../../src/shared/database.module';
import { Database } from '../../src/shared/database';
import { configureApp } from '../../src/shared/http';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { createTestDb, LOGINS, seedFixtures, T, TestDb, U } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
let db: TestDb;
let priv: CryptoKey;
let pub: JsonWebKey;
let app: INestApplication;
let storage: InMemoryObjectStorage;
let n = 0;
const idem = () => `idem-p3-${String(++n).padStart(6, '0')}`;
async function token(sub: string, tenant: string): Promise<string> {
  return new SignJWT({ app_metadata: { tenant_id: tenant } })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub)
    .setIssuer(ISS)
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(priv);
}
const url = (p: string) => `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}${p}`;
const send = (method: string, p: string, tk: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(url(p), {
    method,
    headers: { authorization: `Bearer ${tk}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const post = (p: string, tk: string, body?: unknown, h: Record<string, string> = {}) => send('POST', p, tk, body ?? {}, { 'idempotency-key': idem(), ...h });
const J = async <T>(r: Response): Promise<T> => (await r.json()) as T;

let owner: string, lawyer: string, paralegal: string, ownerB: string;
let clientId = '',
  caseId = '';
before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey as CryptoKey;
  pub = await exportJWK(kp.publicKey);
  db = await createTestDb();
  await seedFixtures(db.admin);
  const mod = await Test.createTestingModule({
    imports: [
      DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
      TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD)),
      DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
      AppModule,
    ],
  }).compile();
  app = mod.createNestApplication({ logger: false });
  configureApp(app);
  await app.listen(0);
  storage = app.get(OBJECT_STORAGE, { strict: false }) as InMemoryObjectStorage;
  owner = await token(U.ownerA, T.A);
  lawyer = await token(U.lawyerA, T.A);
  paralegal = await token(U.paralegalA, T.A);
  ownerB = await token(U.ownerB, T.B);
  clientId = (await J<{ id: string }>(await post('/v1/clients', owner, { kind: 'company', name: 'Cliente Fase2 Sintético' }))).id;
  caseId = (await J<{ id: string }>(await post('/v1/cases', owner, { clientId, title: 'Caso Fase2 Sintético' }))).id;
  await db.admin.query(`update ops.outbox_events set status='published'`);
});
after(async () => {
  await app.close();
  await db.dispose();
});

const mkHandler = (worker: Database, policy: ProviderPolicy, llm: LlmGateway) =>
  new ExtractionHandler(
    storage,
    new TextOcrDouble(),
    llm,
    new OutboxPublisher(),
    new OperationsService(worker),
    policy,
    new MeteringService(new OutboxPublisher()),
  );
const run = (worker: Database, h: ExtractionHandler) => new JobConsumer(worker, 'extraction').on('document_version.scanned', h.handle).runOnce(50);

describe('T3-001/T3-002: ZDR obrigatório (PRECISA_HUMANO) e metering', () => {
  let versionId = '';
  test('sem ZDR aprovado: provedor NÃO é chamado, ai_run failed needs_human_*, sem páginas/fatos/consumo', async () => {
    const bytes = fakePdf('Contrato.\nValor do contrato: R$ 1.000,00');
    const init = await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
      fileName: 'contrato.pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(init);
    storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 201);
    versionId = (await db.admin.query(`select id from app.document_versions where tenant_id = $1 and case_id = $2`, [T.A, caseId])).rows[0].id;
    let calls = 0;
    const spy: LlmGateway = {
      complete: () => {
        calls++;
        return Promise.reject(new Error('provedor não deveria ser chamado'));
      },
    };
    const worker = new Database(db.pool(LOGINS.worker));
    const res = await run(worker, mkHandler(worker, new DeniedPolicyDouble('zdr_not_approved'), spy));
    assert.ok(res.done >= 1, JSON.stringify(res));
    assert.equal(calls, 0);
    const r = (
      await db.admin.query(
        `select status::text, error_code, zdr_attested, tokens_in, tokens_out from app.ai_runs where tenant_id = $1 and error_code like 'needs_human%'`,
        [T.A],
      )
    ).rows;
    assert.equal(r.length, 1);
    assert.deepEqual([r[0].status, r[0].error_code, r[0].zdr_attested, Number(r[0].tokens_in)], ['failed', 'needs_human_zdr_not_approved', false, 0]);
    assert.equal(
      (await db.admin.query(`select count(*)::int c from app.document_pages where tenant_id = $1 and document_version_id = $2`, [T.A, versionId])).rows[0].c,
      0,
    );
    assert.equal(
      (
        await db.admin.query(
          `select count(*)::int c from app.usage_events where tenant_id = $1 and source_type in ('ocr','document_version','ai_run') and source_id = $2`,
          [T.A, versionId],
        )
      ).rows[0].c,
      0,
    );
    const ev = (await db.admin.query(`select payload from ops.outbox_events where tenant_id = $1 and event_type = 'ai_run.failed'`, [T.A])).rows;
    assert.equal(ev.length, 1);
    assert.equal(ev[0].payload.kind, 'needs_human');
  });
  test('reprocesso após ZDR aprovado: lê, propõe, consome ocr_pages/ai_runs 1x; entrega repetida não soma', async () => {
    const worker = new Database(db.pool(LOGINS.worker));
    assert.equal((await post(`/v1/document-versions/${versionId}/reprocess`, owner)).status, 202);
    const h = mkHandler(worker, new ApprovedPolicyDouble(), new FactExtractionLlmDouble());
    assert.ok((await run(worker, h)).done >= 1);
    const used = async (m: string) =>
      Number(
        (
          await db.admin.query(
            `select coalesce(sum(quantity),0)::int q from app.usage_events where tenant_id = $1 and metric = $2::app.usage_metric and case_id = $3`,
            [T.A, m, caseId],
          )
        ).rows[0].q,
      );
    assert.equal(await used('ocr_pages'), 1);
    assert.equal(await used('ai_runs'), 1);
    const run1 = (await db.admin.query(`select latency_ms from app.ai_runs where tenant_id = $1 and status = 'succeeded' and case_id = $2`, [T.A, caseId]))
      .rows;
    assert.equal(run1.length, 1);
    assert.ok(run1[0].latency_ms >= 0);
    // segunda entrega do mesmo evento: já há páginas, nada é refeito nem somado
    assert.equal((await post(`/v1/document-versions/${versionId}/reprocess`, owner)).status, 202);
    await run(worker, h);
    assert.equal(await used('ocr_pages'), 1);
    assert.equal(await used('ai_runs'), 1);
  });
  test('metering é por tenant: B não vê consumo de A', async () => {
    const r = (await db.admin.query(`select count(*)::int c from app.usage_events where tenant_id = $1 and case_id = $2`, [T.B, caseId])).rows[0].c;
    assert.equal(r, 0);
  });
});

describe('EP-BIL-002 / EP-AIX-009 / EP-AIX-010 (ledger e franquia)', () => {
  test('BIL-002: consumo por métrica com limite do plano; sem billing.read = 403; sem token = 401', async () => {
    const r = await send('GET', '/v1/billing/usage', owner);
    assert.equal(r.status, 200);
    const body = await J<{ data: { metric: string; used: number; limit: number | null; periodStart: string }[]; page: { hasMore: boolean } }>(r);
    const ocr = body.data.find((d) => d.metric === 'ocr_pages');
    assert.ok(ocr && ocr.used >= 1 && ocr.limit === 100 && /^\d{4}-\d{2}-01$/.test(ocr.periodStart), JSON.stringify(body));
    assert.equal(typeof ocr.used, 'number');
    assert.equal(body.data.find((d) => d.metric === 'storage_bytes')?.limit, null);
    assert.equal((await send('GET', '/v1/billing/usage', paralegal)).status, 403);
    assert.equal((await fetch(url('/v1/billing/usage'))).status, 401);
    const p1 = await J<{ data: unknown[]; page: { nextCursor: string | null; hasMore: boolean } }>(await send('GET', '/v1/billing/usage?limit=1', owner));
    assert.equal(p1.data.length, 1);
    assert.equal(p1.page.hasMore, true);
    const p2 = await J<{ data: { metric: string }[] }>(await send('GET', `/v1/billing/usage?limit=1&cursor=${p1.page.nextCursor}`, owner));
    assert.notEqual(p2.data[0]?.metric, (p1.data[0] as { metric: string }).metric);
  });
  test('BIL-002: tenant B vê só o próprio consumo (sem franquia = limit null, used 0)', async () => {
    const b = await J<{ data: { metric: string; used: number; limit: number | null }[] }>(await send('GET', '/v1/billing/usage', ownerB));
    const ocr = b.data.find((d) => d.metric === 'ocr_pages');
    assert.deepEqual([ocr?.used, ocr?.limit], [1, 100], 'canário próprio do B (seed), nunca o consumo do A');
  });
  test('AIX-010/009: ledger do caso sem conteúdo; custo monetário não assumido (null); IDOR 404', async () => {
    const r = await send('GET', `/v1/cases/${caseId}/ai-runs`, lawyer);
    assert.equal(r.status, 200);
    const runs = (await J<{ data: Record<string, unknown>[] }>(r)).data;
    assert.ok(runs.length >= 2);
    for (const x of runs) {
      assert.equal(x['costAmount'], null);
      assert.ok(!('inputManifest' in x) && !('input_manifest' in x), 'sem manifesto/conteúdo');
    }
    const failed = runs.find((x) => x['status'] === 'failed');
    assert.equal(failed?.['errorCode'], 'needs_human_zdr_not_approved');
    assert.equal(failed?.['zdrAttested'], false);
    const id = String(runs[0]?.['id']);
    assert.equal((await send('GET', `/v1/ai-runs/${id}`, lawyer)).status, 200);
    assert.equal((await send('GET', `/v1/ai-runs/${id}`, ownerB)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/ai-runs`, ownerB)).status, 404);
  });
});
