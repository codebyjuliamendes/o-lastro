// Integração HTTP + Postgres REAL da Fase 3: revisão do CASO (T3-012): divergência de qualificação de parte ENTRE documentos, com citação dos dois (RI-2).
// Comparação por tabela de regras (igual/variante/divergente), nunca por LLM; o revisor só PROPÕE achado; reexecução não duplica.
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
import { ReviewHandler, compareNames } from '../../src/modules/drafts/review.handler';
import { DraftingLlmDouble } from '../../src/modules/drafts/drafting-llm.double';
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

let worker: Database;
type Fnd = { id: string; ruleCode: string; severity: string; status: string; category: string; draftVersionId: string | null };
const addDoc = async (text: string, party: string) => {
  const bytes = fakePdf(text);
  const u = await J<{ uploadId: string; signedUploadUrl: string }>(
    await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
      fileName: `d${++n}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }),
  );
  storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
  assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 201);
  const llm = new FactExtractionLlmDouble([{ factType: 'party_qualification', label: 'autor', valueText: party, confidence: 0.9, pageNo: 1, quote: party }]);
  const ext = new ExtractionHandler(
    storage,
    new TextOcrDouble(),
    llm,
    new OutboxPublisher(),
    new OperationsService(worker),
    new ApprovedPolicyDouble(),
    new MeteringService(new OutboxPublisher()),
  );
  await new JobConsumer(worker, `extraction-${n}`).on('document_version.scanned', ext.handle).runOnce(50);
};

describe('T3-012: divergência entre documentos (revisão do caso)', () => {
  before(async () => {
    worker = new Database(db.pool(LOGINS.worker));
    await addDoc('Petição inicial.\nAutor: Maria da Silva\nFim.', 'Maria da Silva');
    await addDoc('Procuração.\nAutor: Maria Silva\nFim.', 'Maria Silva');
    await addDoc('Contrato.\nAutor: Joao Pereira\nFim.', 'Joao Pereira');
  });
  test('regras de comparação: igual, variante (abreviação/ruído) e divergente', () => {
    assert.equal(compareNames('Maria da Silva', 'MARIA SILVA'), 'equal');
    assert.equal(compareNames('Maria da Silva', 'Maria S. Silva'), 'variant');
    assert.equal(compareNames('Maria da Silva', 'Joao Pereira'), 'divergent');
  });
  test('revisão do caso: divergente vira achado com as DUAS citações; igual não vira achado; reexecução não duplica; IDOR/permissão', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/reviews`, ownerB, {})).status, 404);
    const rev = new ReviewHandler(
      new AiTaskRunnerService(new ApprovedPolicyDouble(), new OutboxPublisher(), new MeteringService(new OutboxPublisher())),
      new DraftingLlmDouble(),
      new OperationsService(worker),
    );
    for (let i = 0; i < 2; i++) {
      assert.equal((await post(`/v1/cases/${caseId}/reviews`, lawyer, {})).status, 202);
      const r = await new JobConsumer(worker, 'review').on('review.requested', rev.handle).runOnce(50);
      assert.ok(r.done >= 1, JSON.stringify(r));
    }
    const f = (await J<{ data: Fnd[] }>(await send('GET', `/v1/cases/${caseId}/findings`, paralegal))).data.filter((x) => x.category === 'document_divergence');
    assert.equal(f.length, 2, 'Maria da Silva x Joao Pereira e Maria Silva x Joao Pereira; Maria da Silva = Maria Silva não gera achado');
    assert.ok(f.every((x) => x.ruleCode === 'party_name_divergent' && x.status === 'open' && x.draftVersionId === null));
    for (const x of f) {
      const c = (await db.admin.query(`select count(*)::int n, count(distinct document_version_id)::int d from app.citations where finding_id = $1`, [x.id]))
        .rows[0];
      assert.deepEqual([c.n, c.d], [2, 2], 'cita os dois documentos (documento+página)');
    }
    assert.equal((await send('GET', `/v1/cases/${caseId}/findings`, ownerB)).status, 404);
  });
  test('o banco recusa divergência com uma só citação (constraint no COMMIT) e o worker não decide o achado', async () => {
    const run = (await db.admin.query(`select id from app.ai_runs where case_id = $1 limit 1`, [caseId])).rows[0].id as string;
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await w.query(
      `insert into app.review_findings (tenant_id, case_id, category, severity, rule_code, message, ai_run_id) values ($1,$2,'document_divergence','warning','sem_citacao','sem citações',$3)`,
      [T.A, caseId, run],
    );
    await assert.rejects(w.query('commit'), /citar os dois documentos/);
    await w.end();
    const w2 = await db.connect(LOGINS.worker);
    await w2.query('begin');
    await w2.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await assert.rejects(w2.query(`update app.review_findings set status = 'resolved'`), /permission denied/);
    await w2.query('rollback');
    await w2.end();
  });
});
