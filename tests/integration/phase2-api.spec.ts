// Integração HTTP + Postgres REAL da Fase 2 (recorte sem portal/consentimento, PEND-V-68): solicitações documentais, pipeline de processamento (OCR/LLM = doubles),
// fatos com citação e conferência humana por campo. RI-1 (IA propõe, humano decide), RI-2 (fonte+proveniência), IDOR 404, Idempotency-Key, If-Match.
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
import { validate, type Schema } from '../support/json-schema-lite';
import { createTestDb, LOGINS, seedFixtures, T, TestDb, U } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
let db: TestDb;
let priv: CryptoKey;
let pub: JsonWebKey;
let app: INestApplication;
let storage: InMemoryObjectStorage;
let n = 0;
const idem = () => `idem-p2-${String(++n).padStart(6, '0')}`;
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
const etag = (v: number) => ({ 'if-match': `"${v}"` });

let owner: string, lawyer: string, paralegal: string, ownerB: string;
let clientId = '',
  caseId = '',
  contactId = '',
  documentId = '',
  versionId = '';
type Fact = {
  id: string;
  status: string;
  label: string;
  factType: string;
  valueNumeric: string | null;
  valueDate: string | null;
  rowVersion: number;
  reviewedBy: string | null;
  citations: Array<{ quote: string; pageNo: number; charStart: number; charEnd: number; documentVersionId: string }>;
};
type Req = { id: string; status: string; rowVersion: number; items: Array<{ id: string; status: string; rowVersion: number; lastDocumentId: string | null }> };
let reqId = '';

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
  contactId = (
    await db.admin.query(`insert into app.client_contacts (tenant_id, client_id, name) values ($1,$2,'Contato Sintético') returning id`, [T.A, clientId])
  ).rows[0].id;
  await db.admin.query(`update ops.outbox_events set status='published'`);
});
after(async () => {
  await app.close();
  await db.dispose();
});

describe('solicitações documentais (REQ-001..005, 007, 008)', () => {
  test('cria com itens; Idempotency-Key obrigatória e replay; contato de outro cliente 422; IDOR 404; paralegal cria (request.write)', async () => {
    const body = {
      contactId,
      title: 'Documentos iniciais',
      items: [
        { docType: 'contrato', name: 'Contrato assinado' },
        { docType: 'rg', name: 'Documento de identidade' },
      ],
    };
    assert.equal((await send('POST', `/v1/cases/${caseId}/document-requests`, owner, body)).status, 400);
    const key = idem();
    const a = await send('POST', `/v1/cases/${caseId}/document-requests`, owner, body, { 'idempotency-key': key });
    assert.equal(a.status, 201);
    const r = await J<Req>(a);
    reqId = r.id;
    assert.equal(r.status, 'draft');
    assert.equal(r.items.length, 2);
    const b = await send('POST', `/v1/cases/${caseId}/document-requests`, owner, body, { 'idempotency-key': key });
    assert.equal(b.headers.get('idempotency-replayed'), 'true');
    assert.equal((await J<Req>(b)).id, reqId);
    assert.equal((await post(`/v1/cases/${caseId}/document-requests`, owner, { ...body, contactId: 'a2000000-0000-4000-8000-0000000000ff' })).status, 422);
    assert.equal((await post(`/v1/cases/${caseId}/document-requests`, ownerB, body)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/document-requests`, ownerB)).status, 404);
    assert.equal((await post(`/v1/cases/${caseId}/document-requests`, paralegal, { ...body, title: 'Outra' })).status, 201);
    const l = await J<{ data: Req[] }>(await send('GET', `/v1/cases/${caseId}/document-requests`, owner));
    assert.ok(l.data.some((x) => x.id === reqId));
  });
  test('PATCH exige If-Match (412 se velho); outro tenant 404', async () => {
    assert.equal((await send('PATCH', `/v1/document-requests/${reqId}`, owner, { title: 'Novo título' })).status, 428);
    assert.equal((await send('PATCH', `/v1/document-requests/${reqId}`, owner, { title: 'Novo título' }, etag(99))).status, 412);
    const ok = await send('PATCH', `/v1/document-requests/${reqId}`, owner, { title: 'Novo título' }, etag(1));
    assert.equal(ok.status, 200);
    assert.equal((await send('PATCH', `/v1/document-requests/${reqId}`, ownerB, { title: 'x' }, etag(2))).status, 404);
  });
  test('adicionar item (REQ-004)', async () => {
    const it = await post(`/v1/document-requests/${reqId}/items`, owner, { docType: 'comprovante', name: 'Comprovante de endereço', isRequired: false });
    assert.equal(it.status, 201);
  });
});

describe('processamento: OCR + extração (doubles) propõe fatos com fonte e proveniência (RI-1/RI-2)', () => {
  const text = 'Contrato de prestação.\nValor do contrato: R$ 2.500,00\fData do fato: 10/03/2026\nOutra linha.';
  test('upload do documento, vínculo ao item e processamento pelo worker', async () => {
    const bytes = fakePdf(text);
    const init = await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
      fileName: 'contrato.pdf',
      mimeType: 'application/pdf',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(init);
    storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
    const v = await J<{ id: string; documentId: string }>(await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner));
    versionId = v.id;
    documentId = v.documentId;
    const r = await J<Req>(
      await send('GET', `/v1/cases/${caseId}/document-requests`, owner).then(
        async (x) => ({ json: async () => (await J<{ data: Req[] }>(x)).data.find((q) => q.id === reqId) }) as Response,
      ),
    );
    const item = r.items[0]!;
    const link = await post(`/v1/document-requests/${reqId}/items/${item.id}/link-document`, owner, { documentId });
    assert.equal(link.status, 200);
    const li = await J<{ status: string; lastDocumentId: string }>(link);
    assert.deepEqual([li.status, li.lastDocumentId], ['received', documentId]);
    assert.equal((await post(`/v1/document-requests/${reqId}/items/${item.id}/link-document`, ownerB, { documentId })).status, 404);

    // worker (ator system): LLM double propõe 2 fatos reais + 1 alucinado (trecho inexistente) que o CÓDIGO deve descartar
    const llm = new FactExtractionLlmDouble([
      { factType: 'amount', label: 'valor inventado', valueNumeric: '9999', confidence: 0.99, pageNo: 1, quote: 'R$ 9.999,99' },
    ]);
    const worker = new Database(db.pool(LOGINS.worker));
    const handler = new ExtractionHandler(
      storage,
      new TextOcrDouble(),
      llm,
      new OutboxPublisher(),
      new OperationsService(worker),
      new ApprovedPolicyDouble(),
      new MeteringService(new OutboxPublisher()),
    );
    const consumer = new JobConsumer(worker, 'extraction').on('document_version.scanned', handler.handle);
    const res = await consumer.runOnce(50);
    assert.ok(res.done >= 1, JSON.stringify(res));
    const facts = (
      await db.admin.query(`select label, status::text s, ai_run_id from app.extracted_facts where tenant_id = $1 and case_id = $2 order by label`, [
        T.A,
        caseId,
      ])
    ).rows;
    assert.deepEqual(
      facts.map((f) => [f.label, f.s]),
      [
        ['data', 'proposed'],
        ['valor', 'proposed'],
      ],
    );
    assert.equal((await db.admin.query(`select count(*)::int c from app.document_pages where document_version_id = $1`, [versionId])).rows[0].c, 2);
    const run = (await db.admin.query(`select input_manifest::text m, zdr_attested z, purpose::text p from app.ai_runs where id = $1`, [facts[0].ai_run_id]))
      .rows[0];
    assert.ok(!run.m.includes('Valor do contrato') && !run.m.includes('2.500'), 'manifesto nunca guarda texto'); // REQ-DAT-022
    assert.deepEqual([run.z, run.p], [true, 'extraction']);
    assert.equal((await consumer.runOnce(50)).done, 0); // entrega repetida: idempotente (sem novas páginas/fatos)
  });
  test('worker nunca grava decisão: sem UPDATE em fato, sem confirmar', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await assert.rejects(() => w.query(`update app.extracted_facts set status = 'confirmed'`), /permission denied/);
    await w.query('rollback');
  });
});

describe('conferência humana por campo (AIX-002..005)', () => {
  let facts: Fact[] = [];
  test('lista com citações (documento+página+trecho literal); IDOR 404', async () => {
    const l = await J<{ data: Fact[] }>(await send('GET', `/v1/cases/${caseId}/facts`, owner));
    facts = l.data;
    assert.equal(facts.length, 2);
    for (const f of facts) {
      assert.equal(f.status, 'proposed');
      assert.equal(f.citations.length, 1);
      const c = f.citations[0]!;
      assert.equal(c.documentVersionId, versionId);
      const pageText = text(c.pageNo);
      assert.equal(pageText.slice(c.charStart, c.charEnd), c.quote);
    }
    const amount = facts.find((f) => f.factType === 'amount')!;
    assert.equal(Number(amount.valueNumeric), 2500);
    assert.equal((await send('GET', `/v1/cases/${caseId}/facts`, ownerB)).status, 404);
    assert.equal((await send('GET', `/v1/facts/${amount.id}`, ownerB)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/facts?filter[status]=xx`, owner)).status, 422);
  });
  const text = (pageNo: number) => ['Contrato de prestação.\nValor do contrato: R$ 2.500,00', 'Data do fato: 10/03/2026\nOutra linha.'][pageNo - 1]!;
  test('paralegal sem fact.review não decide (403); confirmar exige Idempotency-Key e If-Match; replay; decidido não decide de novo (409)', async () => {
    const f = facts.find((x) => x.factType === 'date')!;
    assert.equal((await post(`/v1/facts/${f.id}/review`, paralegal, { decision: 'confirmed' }, etag(f.rowVersion))).status, 403);
    assert.equal((await send('PATCH', `/v1/facts/${f.id}`, paralegal, { valueText: 'x' }, etag(f.rowVersion))).status, 403);
    assert.equal((await send('POST', `/v1/facts/${f.id}/review`, lawyer, { decision: 'confirmed' }, etag(f.rowVersion))).status, 400);
    assert.equal((await post(`/v1/facts/${f.id}/review`, lawyer, { decision: 'confirmed' })).status, 428);
    assert.equal((await post(`/v1/facts/${f.id}/review`, lawyer, { decision: 'rejected' }, etag(f.rowVersion))).status, 422); // motivo obrigatório
    const key = idem();
    const ok = await send('POST', `/v1/facts/${f.id}/review`, lawyer, { decision: 'confirmed' }, { 'idempotency-key': key, ...etag(f.rowVersion) });
    assert.equal(ok.status, 200);
    const done = await J<Fact>(ok);
    assert.deepEqual(
      [done.status, done.reviewedBy],
      ['confirmed', (await db.admin.query(`select id from app.memberships where user_id = $1`, [U.lawyerA])).rows[0].id],
    );
    const rep = await send('POST', `/v1/facts/${f.id}/review`, lawyer, { decision: 'confirmed' }, { 'idempotency-key': key, ...etag(f.rowVersion) });
    assert.equal(rep.headers.get('idempotency-replayed'), 'true');
    assert.equal((await post(`/v1/facts/${f.id}/review`, lawyer, { decision: 'rejected', reason: 'revisão' }, etag(done.rowVersion))).status, 409);
  });
  test('corrigir: preserva o valor proposto (original_value) e mantém a citação; If-Match velho 412', async () => {
    const f = facts.find((x) => x.factType === 'amount')!;
    assert.equal((await send('PATCH', `/v1/facts/${f.id}`, lawyer, { valueNumeric: '2600.00' }, etag(99))).status, 412);
    assert.equal((await send('PATCH', `/v1/facts/${f.id}`, lawyer, {}, etag(f.rowVersion))).status, 422);
    const ok = await send('PATCH', `/v1/facts/${f.id}`, lawyer, { valueNumeric: '2600.00' }, etag(f.rowVersion));
    assert.equal(ok.status, 200);
    const c = await J<Fact>(ok);
    assert.equal(c.status, 'corrected');
    assert.equal(Number(c.valueNumeric), 2600);
    assert.equal(c.citations.length, 1);
    const orig = (await db.admin.query(`select original_value from app.extracted_facts where id = $1`, [f.id])).rows[0].original_value;
    assert.equal(Number(orig.value_numeric), 2500);
  });
});

describe('item de solicitação: decisão humana e situação derivada', () => {
  test('aprovar item exige document.validate (paralegal 403); com todos os obrigatórios aprovados a solicitação conclui e emite evento', async () => {
    await db.admin.query(`update app.document_requests set status = 'sent', sent_at = now() where id = $1`, [reqId]); // EP-REQ-006 (envio) fora do corte: simula estado enviado
    const r = await J<Req>(
      await send('GET', `/v1/cases/${caseId}/document-requests`, owner).then(
        async (x) => ({ json: async () => (await J<{ data: Req[] }>(x)).data.find((q) => q.id === reqId) }) as Response,
      ),
    );
    const [i1, i2] = r.items;
    assert.equal((await send('PATCH', `/v1/document-requests/${reqId}/items/${i1!.id}`, paralegal, { status: 'approved' }, etag(i1!.rowVersion))).status, 403);
    assert.equal((await send('PATCH', `/v1/document-requests/${reqId}/items/${i1!.id}`, owner, { status: 'rejected' }, etag(i1!.rowVersion))).status, 422);
    const a = await send('PATCH', `/v1/document-requests/${reqId}/items/${i1!.id}`, owner, { status: 'approved' }, etag(i1!.rowVersion + 0));
    assert.equal(a.status, 200);
    assert.equal((await db.admin.query(`select status::text s from app.document_requests where id = $1`, [reqId])).rows[0].s, 'partial');
    const b = await send('PATCH', `/v1/document-requests/${reqId}/items/${i2!.id}`, owner, { status: 'waived' }, etag(i2!.rowVersion));
    assert.equal(b.status, 200);
    const fin = (await db.admin.query(`select status::text s, completed_at from app.document_requests where id = $1`, [reqId])).rows[0];
    assert.equal(fin.s, 'complete');
    assert.ok(fin.completed_at);
    assert.equal((await post(`/v1/document-requests/${reqId}/cancel`, owner, undefined, etag(99))).status, 412);
  });
});

describe('eventos emitidos conformes ao contrato (contracts/events/*.schema.json)', () => {
  test('payloads de document_request.created/completed, extraction.completed, fact.reviewed validam contra o schema', async () => {
    const ev = (
      await db.admin.query(`select event_type, payload from ops.outbox_events where tenant_id = $1 and event_type = any($2)`, [
        T.A,
        ['document_request.created', 'document_request.completed', 'extraction.completed', 'fact.reviewed'],
      ])
    ).rows as Array<{ event_type: string; payload: unknown }>;
    const seen = new Set(ev.map((e) => e.event_type));
    for (const t of ['document_request.created', 'document_request.completed', 'extraction.completed', 'fact.reviewed'])
      assert.ok(seen.has(t), `evento ${t} não emitido`);
    for (const e of ev) {
      const sch = JSON.parse(readFileSync(`contracts/events/${e.event_type}.v1.schema.json`, 'utf8')) as {
        properties: { payload: Schema & { additionalProperties?: boolean; properties: Record<string, unknown> } };
      };
      const errs = validate(e.payload, sch.properties.payload);
      assert.deepEqual(errs, [], `${e.event_type}: ${errs.join('; ')}`);
      const extra = Object.keys(e.payload as object).filter((k) => !(k in sch.properties.payload.properties));
      assert.deepEqual(extra, [], `${e.event_type}: campo fora do contrato`);
    }
  });
});
