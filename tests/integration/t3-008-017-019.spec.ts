// Fase 3 / T3-008 (leitura nativa-primeiro), T3-017 (fato -> página citada), T3-018 (conferido por / original preservado), T3-019 (proporção conferida).
// HTTP + worker em Postgres real; doubles; dados sintéticos. RI-1 (só pessoa decide), RI-2 (citação literal na página).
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
import { InMemoryObjectStorage } from '../../src/modules/documents/storage.double';
import { OBJECT_STORAGE } from '../../src/modules/documents/storage.port';
import { ApprovedPolicyDouble } from '../../src/modules/ai-gateway/provider-policy.double';
import { MeteringService } from '../../src/modules/metering/metering.service';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { FactExtractionLlmDouble } from '../../src/modules/extraction/fact-extraction.double';
import { TextOcrDouble } from '../../src/modules/extraction/ocr.double';
import { OcrEngine } from '../../src/modules/extraction/ocr.port';
import { NativePdfTextDouble } from '../../src/modules/extraction/native-text.double';
import { LEGIBILITY_MIN } from '../../src/modules/extraction/page-reader';
import { factReviewCoverage } from '../../src/modules/extraction/fact-review-coverage';
import { Tx } from '../../src/shared/database';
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
const idem = () => `idem-t38-${String(++n).padStart(6, '0')}`;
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

const etag = (v: number) => ({ 'if-match': `"${v}"` });
const mkHandler = (worker: Database, llm: FactExtractionLlmDouble, ocr: OcrEngine = new TextOcrDouble()) =>
  new ExtractionHandler(
    storage,
    ocr,
    llm,
    new OutboxPublisher(),
    new OperationsService(worker),
    new ApprovedPolicyDouble(),
    new MeteringService(new OutboxPublisher()),
    new NativePdfTextDouble(),
  );
const run = (worker: Database, h: ExtractionHandler) => new JobConsumer(worker, 'extraction').on('document_version.scanned', h.handle).runOnce(50);
async function upload(name: string, bytes: Buffer, mimeType = 'application/pdf'): Promise<string> {
  const init = await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
    fileName: name,
    mimeType,
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  assert.equal(init.status, 201, await init.clone().text());
  const u = await J<{ uploadId: string; signedUploadUrl: string }>(init);
  storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
  return (await J<{ id: string }>(await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner))).id;
}
type Fact = {
  id: string;
  label: string;
  status: string;
  rowVersion: number;
  reviewedBy: string | null;
  reviewedAt: string | null;
  valueNumeric: string | null;
  citations: Array<{ documentVersionId: string; pageNo: number; quote: string; charStart: number; charEnd: number }>;
};

describe('T3-008 leitura nativa-primeiro no pipeline', () => {
  let versionId = '';
  test('PDF misto: página nativa sem OCR, página sem camada por OCR; método/motor por página; franquia de OCR só da página OCR', async () => {
    versionId = await upload(
      'misto.pdf',
      Buffer.from('%PDF-1.7 %native-text\nContrato nativo.\nValor do contrato: R$ 3.100,00\fImagem %no-text-layer\nData do fato: 05/02/2026', 'utf8'),
    );
    const worker = new Database(db.pool(LOGINS.worker));
    const res = await run(worker, mkHandler(worker, new FactExtractionLlmDouble()));
    assert.ok(res.done >= 1, JSON.stringify(res));
    const pages = (
      await db.admin.query(`select page_no, source::text s, engine from app.document_page_texts where document_version_id = $1 order by page_no`, [versionId])
    ).rows;
    assert.deepEqual(
      pages.map((p) => [p.page_no, p.s, p.engine]),
      [
        [1, 'native_pdf', 'native-text-double'],
        [2, 'ocr', 'text-ocr-double'],
      ],
    );
    const ocr = (await db.admin.query(`select quantity::int q from app.usage_events where tenant_id = $1 and idempotency_key = $2`, [T.A, `ocr:${versionId}`]))
      .rows;
    assert.deepEqual(
      ocr.map((r) => r.q),
      [1],
    );
    const p1 = await J<{ source: string; engine: string }>(await send('GET', `/v1/document-versions/${versionId}/pages/1`, owner));
    assert.deepEqual([p1.source, p1.engine], ['native_pdf', 'native-text-double']); // EP-DOC-010 expõe o método
    assert.equal((await run(worker, mkHandler(worker, new FactExtractionLlmDouble()))).done, 0); // reentrega: idempotente
  });

  test('página de baixa qualidade: gravada com a qualidade (aviso), NÃO vai ao LLM e não gera fato', async () => {
    const vid = await upload('foto.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from('Valor do contrato: R$ 7.777,00')]), 'image/jpeg');
    const low: OcrEngine = {
      read: async () => ({ engine: 'low-ocr', pages: [{ pageNo: 1, text: 'Valor do contrato: R$ 7.777,00', confidence: LEGIBILITY_MIN - 0.2 }] }),
    };
    const llm = new FactExtractionLlmDouble();
    const worker = new Database(db.pool(LOGINS.worker));
    await run(worker, mkHandler(worker, llm, low));
    assert.equal(llm.calls.length, 0);
    const pg = (await db.admin.query(`select legibility_score::float8 l from app.document_pages where document_version_id = $1`, [vid])).rows;
    assert.equal(pg.length, 1);
    assert.ok(pg[0].l < LEGIBILITY_MIN);
    const facts = (
      await db.admin.query(`select count(*)::int c from app.extracted_facts f where f.tenant_id = $1 and f.case_id = $2 and f.value_numeric = 7777`, [
        T.A,
        caseId,
      ])
    ).rows;
    assert.equal(facts[0].c, 0);
  });

  test('T3-017: cada fato leva ao documento e à página citada; o trecho está nos offsets do texto da página (inclusive nativa)', async () => {
    const l = await J<{ data: Fact[] }>(await send('GET', `/v1/cases/${caseId}/facts`, owner));
    const mine = l.data.filter((f) => f.citations.some((c) => c.documentVersionId === versionId));
    assert.equal(mine.length, 2);
    for (const f of mine) {
      const c = f.citations[0]!;
      const pt = await J<{ text: string; pageNo: number }>(await send('GET', `/v1/document-versions/${c.documentVersionId}/pages/${c.pageNo}`, owner));
      assert.equal(pt.text.slice(c.charStart, c.charEnd), c.quote);
    }
    assert.equal((await send('GET', `/v1/document-versions/${versionId}/pages/1`, ownerB)).status, 404); // RI-7
  });

  test('T3-018/T3-019: conferido por + data; correção preserva o original; proporção 1 conferido de 2 com o pendente listado', async () => {
    const l = (await J<{ data: Fact[] }>(await send('GET', `/v1/cases/${caseId}/facts`, owner))).data.filter((f) =>
      f.citations.some((c) => c.documentVersionId === versionId),
    );
    const amount = l.find((f) => f.label === 'valor')!;
    const date = l.find((f) => f.label === 'data')!;
    const before0 = await factReviewCoverage(db.admin as unknown as Tx, T.A, [amount.id, date.id]);
    assert.deepEqual([before0.total, before0.verified, before0.pending.length], [2, 0, 2]);
    const r = await send('PATCH', `/v1/facts/${amount.id}`, lawyer, { valueNumeric: '3100.50' }, etag(amount.rowVersion));
    assert.equal(r.status, 200, await r.clone().text());
    const f = await J<Fact>(r);
    assert.equal(f.status, 'corrected');
    assert.ok(f.reviewedBy && f.reviewedAt, 'conferido por [pessoa, data]');
    const orig = (await db.admin.query(`select original_value from app.extracted_facts where id = $1`, [amount.id])).rows[0].original_value;
    assert.equal(Number(orig.value_numeric), 3100); // versão anterior preservada
    const cov = await factReviewCoverage(db.admin as unknown as Tx, T.A, [amount.id, date.id]);
    assert.deepEqual([cov.total, cov.verified], [2, 1]);
    assert.deepEqual(
      cov.pending.map((p) => p.factId),
      [date.id],
    );
    assert.equal((await send('PATCH', `/v1/facts/${amount.id}`, paralegal, { valueNumeric: '1' }, etag(f.rowVersion))).status, 403); // RI-1: sem fact.review
  });
});
