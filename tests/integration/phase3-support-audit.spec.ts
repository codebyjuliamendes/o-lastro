// Integração HTTP + Postgres REAL da Fase 3: acesso de suporte (EP-SUP-001..003, T3-005), registro de uso de IA exportável (EP-AUD-005, T3-025) e
// auditoria por chamada de IA (T3-013). Concessão é ato humano temporário e auditado; export sem conteúdo; IDOR 404.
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
import { SummaryHandler } from '../../src/modules/summaries/summary.handler';
import { SummaryLlmDouble } from '../../src/modules/summaries/summary-llm.double';
import { canonicalJson } from '../../src/modules/extraction/ai-usage-export.service';
import { AiTaskRunnerService } from '../../src/modules/ai-gateway/ai-task-runner.service';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { FactExtractionLlmDouble } from '../../src/modules/extraction/fact-extraction.double';
import { TextOcrDouble } from '../../src/modules/extraction/ocr.double';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OutboxPublisher } from '../../src/modules/jobs/outbox.publisher';
import { DatabaseModule } from '../../src/shared/database.module';
import { Database } from '../../src/shared/database';
import { configureApp } from '../../src/shared/http';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { createTestDb, LOGINS, M, seedFixtures, T, TestDb, U } from '../support/pg';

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

let owner: string, lawyer: string, ownerB: string;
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
  ownerB = await token(U.ownerB, T.B);
  clientId = (await J<{ id: string }>(await post('/v1/clients', owner, { kind: 'company', name: 'Cliente Fase2 Sintético' }))).id;
  caseId = (await J<{ id: string }>(await post('/v1/cases', owner, { clientId, title: 'Caso Fase2 Sintético' }))).id;
  await db.admin.query(`update ops.outbox_events set status='published'`);
});
after(async () => {
  await app.close();
  await db.dispose();
});

let worker: Database;
const nowIso = (ms: number) => new Date(Date.now() + ms).toISOString();

describe('T3-005: acesso de suporte (EP-SUP-001..003)', () => {
  let gid = '';
  test('só quem tem support.grant (owner/admin) concede; advogado 403; Idempotency-Key obrigatório; validações', async () => {
    const b = { reason: 'Diagnóstico de falha de importação', expiresAt: nowIso(24 * 3600 * 1000), scope: ['diagnostics'] };
    assert.equal((await post('/v1/support/grants', lawyer, b)).status, 403);
    assert.equal((await send('POST', '/v1/support/grants', owner, b)).status, 400);
    assert.equal((await post('/v1/support/grants', owner, { ...b, expiresAt: nowIso(-1000) })).status, 422);
    assert.equal((await post('/v1/support/grants', owner, { ...b, expiresAt: nowIso(8 * 24 * 3600 * 1000) })).status, 422, 'máximo 7 dias');
    assert.equal((await post('/v1/support/grants', owner, { ...b, reason: 'x' })).status, 422);
    assert.equal((await post('/v1/support/grants', owner, { ...b, scope: ['tudo'] })).status, 422);
    const k = idem();
    const r = await post('/v1/support/grants', owner, b, { 'idempotency-key': k });
    assert.equal(r.status, 201);
    const g = await J<{ id: string; grantedBy: string; active: boolean; scope: string[]; revokedAt: string | null }>(r);
    gid = g.id;
    assert.deepEqual([g.grantedBy, g.active, g.scope, g.revokedAt], [M.ownerA, true, ['diagnostics'], null]);
    assert.equal(r.headers.get('location'), `/v1/support/grants/${g.id}`);
    assert.equal((await post('/v1/support/grants', owner, b, { 'idempotency-key': k })).headers.get('idempotency-replayed'), 'true');
  });
  test('listagem do escritório; outro tenant não vê (IDOR); advogado 403', async () => {
    const l = await J<{ data: Array<{ id: string }> }>(await send('GET', '/v1/support/grants', owner));
    assert.ok(l.data.some((x) => x.id === gid));
    assert.equal((await send('GET', '/v1/support/grants', lawyer)).status, 403);
    const lb = await J<{ data: Array<{ id: string }> }>(await send('GET', '/v1/support/grants', ownerB));
    assert.ok(!lb.data.some((x) => x.id === gid));
    assert.equal((await send('DELETE', `/v1/support/grants/${gid}`, ownerB)).status, 404);
  });
  test('revogação: 204; segunda revogação 409; campos da concessão imutáveis; trilha registra concessão e revogação', async () => {
    assert.equal((await send('DELETE', `/v1/support/grants/${gid}`, lawyer)).status, 403);
    assert.equal((await send('DELETE', `/v1/support/grants/${gid}`, owner)).status, 204);
    assert.equal((await send('DELETE', `/v1/support/grants/${gid}`, owner)).status, 409);
    const row = (await db.admin.query(`select revoked_by, revoked_at is not null as rv from app.support_access_grants where id = $1`, [gid])).rows[0];
    assert.deepEqual([row.revoked_by, row.rv], [M.ownerA, true]);
    await assert.rejects(db.admin.query(`update app.support_access_grants set expires_at = expires_at + interval '1 day' where id = $1`, [gid]));
    const from = nowIso(-3600 * 1000),
      to = nowIso(3600 * 1000);
    const ev = await J<{ data: Array<{ action: string; entityType: string; entityId: string | null; changedFields: string[] | null }> }>(
      await send('GET', `/v1/audit/events?filter[from]=${encodeURIComponent(from)}&filter[to]=${encodeURIComponent(to)}&filter[entityId]=${gid}`, owner),
    );
    assert.ok(ev.data.length >= 2, 'concessão e revogação visíveis ao escritório');
    assert.ok(
      ev.data.every((e) => !('reason' in e)),
      'sem o motivo em claro na API de auditoria',
    );
    const l = await J<{ data: Array<{ id: string; active: boolean }> }>(await send('GET', '/v1/support/grants', owner));
    assert.equal(l.data.find((x) => x.id === gid)!.active, false);
  });
});

describe('T3-025/T3-013: registro de uso de IA por caso, exportável e sem conteúdo', () => {
  before(async () => {
    worker = new Database(db.pool(LOGINS.worker));
    const bytes = fakePdf('Contrato.\nValor total: R$ 1.500,00\nFim.');
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(
      await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
        fileName: 'c.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }),
    );
    storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 201);
    const ext = new ExtractionHandler(
      storage,
      new TextOcrDouble(),
      new FactExtractionLlmDouble(),
      new OutboxPublisher(),
      new OperationsService(worker),
      new ApprovedPolicyDouble(),
      new MeteringService(new OutboxPublisher()),
    );
    await new JobConsumer(worker, 'extraction').on('document_version.scanned', ext.handle).runOnce(50);
    assert.equal((await post(`/v1/cases/${caseId}/summaries`, lawyer, {})).status, 202);
    const h = new SummaryHandler(
      new AiTaskRunnerService(new ApprovedPolicyDouble(), new OutboxPublisher(), new MeteringService(new OutboxPublisher())),
      new SummaryLlmDouble(),
      new OperationsService(worker),
    );
    await new JobConsumer(worker, 'summary').on('case_summary.requested', h.handle).runOnce(50);
  });
  type Row = Record<string, unknown> & { purpose: string; requestedBy: string | null; documentVersionId: string | null; pages: number[] | null };
  type Op = { status: string; result: { rowCount: number; sha256: string; rows: Row[]; truncated: boolean } };

  test('exportação (202 + operação concluída): quem, quando, finalidade, documento/páginas, modelo; sem conteúdo; sha256 do relatório', async () => {
    assert.equal((await post('/v1/audit/exports', lawyer, { caseId })).status, 403, 'audit.read');
    assert.equal((await post('/v1/audit/exports', ownerB, { caseId })).status, 404, 'IDOR');
    assert.equal((await send('POST', '/v1/audit/exports', owner, { caseId })).status, 400);
    assert.equal((await post('/v1/audit/exports', owner, {})).status, 422);
    const k = idem();
    const r = await post('/v1/audit/exports', owner, { caseId }, { 'idempotency-key': k });
    assert.equal(r.status, 202);
    assert.match(r.headers.get('location') ?? '', /^\/v1\/operations\//);
    assert.equal((await post('/v1/audit/exports', owner, { caseId }, { 'idempotency-key': k })).headers.get('idempotency-replayed'), 'true');
    const op = await J<Op>(r);
    assert.equal(op.status, 'succeeded');
    const rows = op.result.rows;
    assert.equal(op.result.rowCount, rows.length);
    assert.ok(
      rows.some((x) => x.purpose === 'extraction' && x.documentVersionId && Array.isArray(x.pages)),
      'documento/páginas da extração',
    );
    const sm = rows.find((x) => x.purpose === 'summary');
    assert.equal(sm?.requestedBy, M.lawyerA, 'quem pediu');
    assert.ok(rows.every((x) => x['model'] && x['createdAt'] && x['zdrAttested'] === true));
    const raw = JSON.stringify(op.result);
    assert.ok(!/1\.500|R\$|Contrato/.test(raw), 'nenhum conteúdo de documento no relatório');
    assert.equal(op.result.sha256, createHash('sha256').update(canonicalJson(rows)).digest('hex'));
    const g = await J<{ data: Array<{ purpose: string }> }>(await send('GET', `/v1/cases/${caseId}/ai-runs`, lawyer));
    assert.ok(g.data.length >= rows.length - 0, 'consultável pelo ledger (AIX-009)');
    assert.equal((await send('GET', `/v1/cases/${caseId}/ai-runs`, ownerB)).status, 404);
  });
  test('janela futura devolve relatório vazio; a operação do export só é lida por quem pode (IDOR 404)', async () => {
    const r = await post('/v1/audit/exports', owner, { caseId, from: nowIso(3600 * 1000) });
    const op = await J<Op & { id: string }>(r);
    assert.equal(op.result.rowCount, 0);
    assert.equal((await send('GET', `/v1/operations/${op.id}`, ownerB)).status, 404);
  });
});
