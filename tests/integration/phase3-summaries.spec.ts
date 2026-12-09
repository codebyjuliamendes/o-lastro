// Integração HTTP + Postgres REAL da Fase 3: resumo processual (T3-021) e linha do tempo (EP-CAS-014, T3-022).
// RI-2: cada item do resumo cita documento+página; item sem fonte não aparece como fato; fato não conferido vira pendência marcada; IDOR 404.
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
const runSummary = async (llm: SummaryLlmDouble) => {
  const h = new SummaryHandler(
    new AiTaskRunnerService(new ApprovedPolicyDouble(), new OutboxPublisher(), new MeteringService(new OutboxPublisher())),
    llm,
    new OperationsService(worker),
  );
  const r = await new JobConsumer(worker, 'summary').on('case_summary.requested', h.handle).runOnce(50);
  assert.ok(r.done >= 1, JSON.stringify(r));
};
type Item = {
  id: string;
  section: string;
  kind: string;
  text: string;
  factId: string | null;
  eventDate: string | null;
  dateAmbiguous: boolean;
  citation: { documentVersionId: string; pageNo: number } | null;
};
type Summ = { versionNo: number; validatedFacts: number; pendingFacts: number; droppedUnsourced: number; items: Item[] };

describe('T3-021/022: resumo e linha do tempo', () => {
  before(async () => {
    worker = new Database(db.pool(LOGINS.worker));
    const text = 'Contrato.\nValor total: R$ 1.500,00\nData do contrato: 03/04/2026\nData de entrega: 20/05/2026\nFim.';
    const bytes = fakePdf(text);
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
    const facts = (
      await J<{ data: Array<{ id: string; label: string; rowVersion: number; valueDate: string | null }> }>(
        await send('GET', `/v1/cases/${caseId}/facts`, lawyer),
      )
    ).data;
    assert.equal(facts.length, 3);
    // confere valor e a primeira data; a segunda data fica PROPOSTA
    for (const f of facts.filter((x) => x.label !== 'data').concat(facts.filter((x) => x.valueDate === '2026-04-03')))
      assert.equal((await post(`/v1/facts/${f.id}/review`, lawyer, { decision: 'confirmed' }, { 'if-match': `"${f.rowVersion}"` })).status, 200);
  });

  test('resumo: itens conferidos citam documento+página; fato proposto vira pendência marcada; sem trecho no payload; IDOR; permissão', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/summaries`, ownerB, {})).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/summaries/latest`, lawyer)).status, 404, 'ainda sem resumo');
    const k = idem();
    const r = await post(`/v1/cases/${caseId}/summaries`, lawyer, {}, { 'idempotency-key': k });
    assert.equal(r.status, 202);
    assert.match(r.headers.get('location') ?? '', /^\/v1\/operations\//);
    assert.equal((await post(`/v1/cases/${caseId}/summaries`, lawyer, {}, { 'idempotency-key': k })).headers.get('idempotency-replayed'), 'true');
    await runSummary(new SummaryLlmDouble());
    const s = await J<Summ>(await send('GET', `/v1/cases/${caseId}/summaries/latest`, paralegal));
    assert.deepEqual([s.versionNo, s.validatedFacts, s.pendingFacts, s.droppedUnsourced], [1, 2, 1, 0]);
    const facts = s.items.filter((i) => i.kind === 'fact');
    assert.equal(facts.length, 2);
    for (const i of facts) {
      assert.ok(i.citation && i.citation.pageNo >= 1 && i.citation.documentVersionId, 'RI-2: documento+página');
      assert.ok(!('quote' in i.citation!), 'sem trecho do documento no resumo');
    }
    const pend = s.items.filter((i) => i.kind === 'pending');
    assert.equal(pend.length, 1);
    assert.equal(pend[0]!.factId, null);
    assert.match(pend[0]!.text, /Depende de conferência/);
    assert.ok(!/20\/05|2026-05-20/.test(pend[0]!.text), 'pendência não revela o valor não conferido');
    const dt = facts.find((i) => i.eventDate)!;
    assert.deepEqual([dt.eventDate, dt.dateAmbiguous, dt.section], ['2026-04-03', true, 'timeline'], 'data dd/mm ambígua marcada');
    assert.equal((await send('GET', `/v1/cases/${caseId}/summaries/latest`, ownerB)).status, 404);
  });

  test('IA alucinada: item sem fato, com fato não conferido ou valor trocado é DESCARTADO e contado; novo resumo = nova versão', async () => {
    const proposed = (await db.admin.query(`select id from app.extracted_facts where case_id = $1 and status = 'proposed'`, [caseId])).rows[0].id as string;
    await post(`/v1/cases/${caseId}/summaries`, lawyer, {});
    await runSummary(
      new SummaryLlmDouble([
        { section: 'facts', factId: '00000000-0000-4000-8000-000000000999', text: 'valor: R$ 9,00' },
        { section: 'facts', factId: proposed, text: 'data: 2026-05-20' },
        {
          section: 'facts',
          factId: (await db.admin.query(`select id from app.extracted_facts where case_id = $1 and label = 'valor'`, [caseId])).rows[0].id,
          text: 'valor: R$ 9.999,00',
        },
      ]),
    );
    const s = await J<Summ>(await send('GET', `/v1/cases/${caseId}/summaries/latest`, lawyer));
    assert.deepEqual([s.versionNo, s.validatedFacts, s.droppedUnsourced], [2, 2, 3]);
    assert.ok(!s.items.some((i) => /9\.999|9,00|2026-05-20/.test(i.text)));
  });

  test('worker/IA não escreve fora do resumo: sem UPDATE/DELETE em resumo e itens (imutáveis); item fact sem citação não commita', async () => {
    await assert.rejects(db.admin.query(`update app.case_summary_items set text = 'x'`), /imutáv|immutable|mutation|não/i);
    const c = await db.connect(LOGINS.worker);
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await c.query('savepoint a');
    await assert.rejects(c.query(`update app.case_summaries set validated_facts = 0`), /permission denied/);
    await c.query('rollback to savepoint a');
    await c.query('rollback');
    await c.end();
    const fid = (await db.admin.query(`select id from app.extracted_facts where case_id = $1 and status = 'confirmed' limit 1`, [caseId])).rows[0].id as string;
    const sid = (await db.admin.query(`select id from app.case_summaries where case_id = $1 limit 1`, [caseId])).rows[0].id as string;
    const a = await db.connect(LOGINS.worker);
    await a.query('begin');
    await a.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    // achado 8 (0045): item NÃO entra em resumo de transação anterior (resumo é imutável)
    await a.query('savepoint late');
    await assert.rejects(
      a.query(
        `insert into app.case_summary_items (tenant_id, summary_id, case_id, section, position, kind, text, fact_id) values ($1,$2,$3,'facts',99,'fact','item tardio',$4)`,
        [T.A, sid, caseId, fid],
      ),
      /transação que criou o resumo/,
    );
    await a.query('rollback');
    await a.end();
    // item `fact` sem citação, na MESMA transação do resumo: não commita (RI-2)
    const run = (await db.admin.query(`select id from app.ai_runs where case_id = $1 limit 1`, [caseId])).rows[0].id as string;
    const b = await db.connect(LOGINS.worker);
    await b.query('begin');
    await b.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    const ns = (
      await b.query(
        `insert into app.case_summaries (tenant_id, case_id, version_no, ai_run_id, validated_facts, pending_facts) values ($1,$2,99,$3,1,0) returning id`,
        [T.A, caseId, run],
      )
    ).rows[0].id as string;
    await b.query(
      `insert into app.case_summary_items (tenant_id, summary_id, case_id, section, position, kind, text, fact_id) values ($1,$2,$3,'facts',0,'fact','item sem citacao',$4)`,
      [T.A, ns, caseId, fid],
    );
    await assert.rejects(b.query('commit'), /cita|RI-2/i);
    await b.end();
  });

  test('linha do tempo (EP-CAS-014): só fato conferido com data, em ordem, com documento+página; paginação; IDOR', async () => {
    const t = await J<{ data: Array<{ date: string; citation: { pageNo: number } | null; status: string }>; page: unknown }>(
      await send('GET', `/v1/cases/${caseId}/timeline?limit=1`, paralegal),
    );
    assert.equal(t.data.length, 1);
    const t2 = await J<{ data: Array<{ date: string }>; page: { nextCursor?: string | null } }>(await send('GET', `/v1/cases/${caseId}/timeline`, paralegal));
    assert.deepEqual(
      t2.data.map((e) => e.date),
      ['2026-04-03'],
      'a data proposta (não conferida) não aparece',
    );
    assert.ok(t.data[0]!.citation && t.data[0]!.citation.pageNo >= 1);
    assert.equal((await send('GET', `/v1/cases/${caseId}/timeline`, ownerB)).status, 404);
  });
});
