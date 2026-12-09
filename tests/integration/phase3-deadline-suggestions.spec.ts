// Integração HTTP + Postgres REAL da Fase 3 (T3-024; EP-DLN-008..010): sugestão de prazo processual proposta pela IA (double) com citação documento+página.
// RI-1 (IA propõe, humano decide), RI-2 (citação), RI-4 (prazo processual só por pessoa com confirm; sugestão não é prazo nem alerta), IDOR 404.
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

let owner: string, lawyer: string, paralegal: string, ownerB: string;
let clientId = '',
  caseId = '';
type Sug = { id: string; caseId: string; factId: string; hintText: string; status: string; citationIds: string[]; decidedBy: string | null };
let base = 0;
const procDb = async () => (await procAll()) - base;
const procAll = async () => (await db.admin.query(`select count(*)::int c from app.procedural_deadlines where tenant_id = $1`, [T.A])).rows[0].c as number;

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

describe('T3-024: sugestão de prazo (DLN-008..010)', () => {
  let sug: Sug[] = [];
  const text = 'Intimação.\nPrazo para manifestação: 15 dias úteis\fPrazo para recurso: 5 dias\nFim.';
  test('worker (double) gera SUGESTÃO com citação; nenhum prazo processual nem alerta nasce', async () => {
    const bytes = fakePdf(text);
    const init = await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
      fileName: 'intimacao.pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(init);
    storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 201);
    const worker = new Database(db.pool(LOGINS.worker));
    const handler = new ExtractionHandler(
      storage,
      new TextOcrDouble(),
      new FactExtractionLlmDouble(),
      new OutboxPublisher(),
      new OperationsService(worker),
      new ApprovedPolicyDouble(),
      new MeteringService(new OutboxPublisher()),
    );
    const res = await new JobConsumer(worker, 'extraction').on('document_version.scanned', handler.handle).runOnce(50);
    assert.ok(res.done >= 1, JSON.stringify(res));
    const r = await send('GET', `/v1/cases/${caseId}/procedural-deadline-suggestions`, paralegal);
    assert.equal(r.status, 200);
    sug = (await J<{ data: Sug[] }>(r)).data;
    assert.equal(sug.length, 2);
    for (const s of sug) {
      assert.equal(s.status, 'proposed');
      assert.equal(s.citationIds.length, 1, 'RI-2: sugestão ligada a fato com citação documento+página');
      assert.equal(s.decidedBy, null);
    }
    base = await procAll(); // fixtures já trazem prazos canário
    assert.equal(await procDb(), 0, 'RI-4: sugestão não é prazo processual');
    const up = await J<{ data: Array<{ caseId: string }> }>(await send('GET', '/v1/deadlines/upcoming', owner));
    assert.equal(up.data.filter((x) => x.caseId === caseId).length, 0, 'sem alerta/agenda para sugestão');
    assert.equal((await send('GET', `/v1/cases/${caseId}/procedural-deadline-suggestions`, ownerB)).status, 404); // IDOR
  });
  test('worker/IA não decide: sem UPDATE na sugestão e sem INSERT em prazo processual (RI-1/RI-4)', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await w.query('savepoint a');
    await assert.rejects(w.query(`update app.procedural_deadline_suggestions set status = 'accepted'`), /permission denied/);
    await w.query('rollback to savepoint a');
    await assert.rejects(w.query(`select 1 from app.procedural_deadlines`), /permission denied/);
    await w.query('rollback');
    await w.end();
  });
  test('quem não tem procedural_deadline.write não aceita nem descarta (403); sem corpo 422; sem Idempotency-Key 4xx', async () => {
    const s = sug[0]!;
    assert.equal(
      (
        await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, paralegal, {
          dueDate: '2027-04-01',
          countingNotes: 'Contagem conferida',
          responsibleId: M.lawyerA,
        })
      ).status,
      403,
    );
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/dismiss`, paralegal, { reason: 'não procede' })).status, 403);
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, lawyer, {})).status, 422);
    assert.equal(
      (
        await send('POST', `/v1/procedural-deadline-suggestions/${s.id}/accept`, lawyer, {
          dueDate: '2027-04-01',
          countingNotes: 'Contagem conferida',
          responsibleId: M.lawyerA,
        })
      ).status >= 400,
      true,
    );
    assert.equal(await procDb(), 0);
  });
  test('aceitar: advogado informa data e contagem; prazo nasce CONFIRMADO por ele; replay idempotente; segunda decisão 409', async () => {
    const s = sug[0]!;
    const k = idem();
    const b = { dueDate: '2027-04-01', countingNotes: 'Contagem em dias úteis conferida', responsibleId: M.lawyerA };
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, ownerB, b)).status, 404); // IDOR
    const r = await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, lawyer, b, { 'idempotency-key': k });
    assert.equal(r.status, 201);
    const d = await J<{ id: string; status: string; confirmedBy: string }>(r);
    assert.deepEqual([d.status, d.confirmedBy], ['confirmed', M.lawyerA]);
    assert.equal(r.headers.get('location'), `/v1/procedural-deadlines/${d.id}`);
    const rp = await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, lawyer, b, { 'idempotency-key': k });
    assert.equal(rp.headers.get('idempotency-replayed'), 'true');
    assert.equal(await procDb(), 1);
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/accept`, lawyer, b)).status, 409);
    const row = (await db.admin.query(`select status::text s, decided_by, accepted_deadline_id from app.procedural_deadline_suggestions where id = $1`, [s.id]))
      .rows[0];
    assert.deepEqual([row.s, row.decided_by, row.accepted_deadline_id], ['accepted', M.lawyerA, d.id]);
  });
  test('descartar exige motivo; vira dismissed com carimbo; nova decisão 409; nenhum prazo criado', async () => {
    const s = sug[1]!;
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/dismiss`, lawyer, { reason: 'x' })).status, 422);
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/dismiss`, ownerB, { reason: 'não procede' })).status, 404);
    const r = await post(`/v1/procedural-deadline-suggestions/${s.id}/dismiss`, lawyer, { reason: 'Não é prazo processual' });
    assert.equal(r.status, 200);
    const o = await J<Sug>(r);
    assert.deepEqual([o.status, o.decidedBy], ['dismissed', M.lawyerA]);
    assert.equal((await post(`/v1/procedural-deadline-suggestions/${s.id}/dismiss`, lawyer, { reason: 'Não é prazo processual' })).status, 409);
    assert.equal(await procDb(), 1);
  });
});
