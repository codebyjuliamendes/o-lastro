// Integração HTTP + Postgres REAL da Fase 3: minuta (DRF), aprovação (APR), achados do revisor (AIX-006..008), pesquisa com verificador de citação.
// RI-1 (IA propõe, humano decide; worker sem privilégio em approvals), RI-2 (afirmação com fato citado; citação jurídica verificada ou descartada), RI-3 (hash por versão; edição invalida), IDOR 404.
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
import { DraftGenerationHandler } from '../../src/modules/drafts/draft-generation.handler';
import { DraftingLlmDouble } from '../../src/modules/drafts/drafting-llm.double';
import { ReviewHandler } from '../../src/modules/drafts/review.handler';
import { AiTaskRunnerService } from '../../src/modules/ai-gateway/ai-task-runner.service';
import { CitationVerifierService } from '../../src/modules/research/citation-verifier.service';
import { SyntheticLegalResearch } from '../../src/modules/research/legal-research.double';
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
const submit = async (id: string, tk: string) =>
  post(`/v1/draft-versions/${id}/submit-review`, tk, {}, { 'if-match': (await send('GET', `/v1/draft-versions/${id}`, tk)).headers.get('etag') ?? '' });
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

type Ver = {
  id: string;
  draftId: string;
  versionNo: number;
  reviewState: string;
  storedReviewState: string;
  contentHash: string;
  isLatest: boolean;
  approvalValid: boolean;
  createdByActor: string;
  content: { blocks: Array<Record<string, unknown>> };
  findingsSummary?: { open: number; openCritical: number };
};
type Fnd = { id: string; draftVersionId: string | null; severity: string; status: string; treated: boolean; ruleCode: string };
let draftId = '';
let factIds: string[] = [];
let worker: Database;
const LEI = 'Lei Sintética nº 1/2000, art. 5º';
const runWorker = async (ev: 'draft.generation_requested' | 'review.requested', gen: DraftGenerationHandler, rev: ReviewHandler) => {
  const c = new JobConsumer(worker, 'f3');
  c.on('draft.generation_requested', gen.handle).on('review.requested', rev.handle);
  const r = await c.runOnce(50);
  assert.ok(r.done >= 1, `${ev}: ${JSON.stringify(r)}`);
};
const mkHandlers = (llm: DraftingLlmDouble) => {
  const verifier = new CitationVerifierService(new SyntheticLegalResearch());
  const runner = new AiTaskRunnerService(new ApprovedPolicyDouble(), new OutboxPublisher(), new MeteringService(new OutboxPublisher()));
  const ops = new OperationsService(worker);
  return {
    gen: new DraftGenerationHandler(runner, llm, verifier, ops, new OutboxPublisher(), undefined, new Database(db.pool(LOGINS.verifier))),
    rev: new ReviewHandler(runner, llm, ops),
  };
};

describe('Fase 3: minuta, aprovação e revisor', () => {
  before(async () => {
    worker = new Database(db.pool(LOGINS.worker));
    const text = 'Contrato.\nValor total: R$ 1.500,00\nData do contrato: 10/03/2026\nFim.';
    const bytes = fakePdf(text);
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(
      await post(`/v1/cases/${caseId}/documents/uploads`, owner, {
        fileName: 'contrato.pdf',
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
    const facts = (await J<{ data: Array<{ id: string; status: string; rowVersion: number }> }>(await send('GET', `/v1/cases/${caseId}/facts`, lawyer))).data;
    assert.ok(facts.length >= 2, 'fatos propostos');
    // só um fato é CONFERIDO por pessoa; o outro fica proposto (não entra na minuta)
    assert.equal((await post(`/v1/facts/${facts[0]!.id}/review`, lawyer, { decision: 'confirmed' }, { 'if-match': `"${facts[0]!.rowVersion}"` })).status, 200);
    factIds = [facts[0]!.id, facts[1]!.id];
  });

  test('criar minuta (draft.create); IDOR 404; Idempotency-Key', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/drafts`, ownerB, { title: 'Minuta X' })).status, 404);
    assert.equal((await send('POST', `/v1/cases/${caseId}/drafts`, lawyer, { title: 'Minuta X' })).status, 400);
    const k = idem();
    const r = await post(`/v1/cases/${caseId}/drafts`, lawyer, { title: 'Minuta de teste' }, { 'idempotency-key': k });
    assert.equal(r.status, 201);
    const d = await J<{ id: string; templateVersionId: null }>(r);
    draftId = d.id;
    assert.equal(r.headers.get('location'), `/v1/drafts/${d.id}`);
    assert.equal(
      (await post(`/v1/cases/${caseId}/drafts`, lawyer, { title: 'Minuta de teste' }, { 'idempotency-key': k })).headers.get('idempotency-replayed'),
      'true',
    );
    assert.equal((await send('GET', `/v1/drafts/${d.id}`, ownerB)).status, 404);
  });

  let v1: Ver;
  test('geração (worker/double): versão ai_draft; só fato CONFERIDO vira afirmação; fato proposto fica de fora; hash presente', async () => {
    const r = await post(`/v1/drafts/${draftId}/generate`, lawyer, {});
    assert.equal(r.status, 202);
    assert.match(r.headers.get('location') ?? '', /^\/v1\/operations\//);
    const { gen, rev } = mkHandlers(new DraftingLlmDouble());
    await runWorker('draft.generation_requested', gen, rev);
    const list = await J<{ data: Ver[] }>(await send('GET', `/v1/drafts/${draftId}/versions`, paralegal));
    assert.equal(list.data.length, 1);
    v1 = await J<Ver>(await send('GET', `/v1/draft-versions/${list.data[0]!.id}`, paralegal));
    assert.deepEqual([v1.storedReviewState, v1.createdByActor, v1.versionNo], ['ai_draft', 'ai', 1]);
    assert.match(v1.contentHash, /^[0-9a-f]{64}$/);
    const assertions = v1.content.blocks.filter((b) => b['type'] === 'assertion');
    assert.equal(assertions.length, 1, 'só o fato conferido');
    assert.deepEqual(assertions[0]!['factIds'], [factIds[0]]);
    const cit = await J<{ data: unknown[] }>(await send('GET', `/v1/draft-versions/${v1.id}/citations`, paralegal));
    assert.ok(cit.data.length >= 1, 'RI-2: citações da minuta');
    assert.equal((await send('GET', `/v1/draft-versions/${v1.id}`, ownerB)).status, 404);
  });

  test('IA alucinada: afirmação sem fato e citação jurídica inexistente são DESCARTADAS (placeholder); nada sem fonte entra', async () => {
    const d2 = await J<{ id: string }>(await post(`/v1/cases/${caseId}/drafts`, lawyer, { title: 'Minuta alucinada' }));
    await post(`/v1/drafts/${d2.id}/generate`, lawyer, {});
    const { gen, rev } = mkHandlers(
      new DraftingLlmDouble([
        { type: 'assertion', id: 'x1', text: 'O réu deve R$ 999,00', factIds: ['00000000-0000-4000-8000-000000000999'] },
        { type: 'legal_citation', id: 'x2', text: 'Conforme precedente', citation: { kind: 'precedent', reference: 'Acórdão Inexistente 123/2099' } },
        { type: 'legal_citation', id: 'x3', text: 'Conforme lei', citation: { kind: 'statute', reference: LEI } },
      ]),
    );
    await runWorker('draft.generation_requested', gen, rev);
    const vs = await J<{ data: Ver[] }>(await send('GET', `/v1/drafts/${d2.id}/versions`, lawyer));
    const v = await J<Ver>(await send('GET', `/v1/draft-versions/${vs.data[0]!.id}`, lawyer));
    const ids = v.content.blocks.map((b) => b['id']);
    assert.ok(!ids.includes('x1'), 'afirmação sem fato não entra');
    assert.ok(!ids.includes('x2'), 'citação inexistente não entra');
    assert.ok(ids.includes('x3'), 'citação verificada entra');
    assert.ok(v.content.blocks.filter((b) => b['type'] === 'placeholder').length >= 2);
    const ref = (await db.admin.query(`select verification from app.draft_version_references where draft_version_id = $1 and ref_kind = 'legal'`, [v.id])).rows;
    assert.deepEqual(
      ref.map((x) => x.verification),
      ['verified'],
    );
  });

  test('pesquisa: só resultado verificado na fonte; consulta fora do corpus não devolve nada; IDOR 404', async () => {
    const r = await J<{ data: Array<{ verification: string; citation: string }>; discarded: number }>(
      await post(`/v1/cases/${caseId}/legal-research`, lawyer, { query: 'prazos' }),
    );
    assert.ok(r.data.length >= 1);
    assert.ok(r.data.every((x) => x.verification === 'verified'));
    assert.equal((await post(`/v1/cases/${caseId}/legal-research`, ownerB, { query: 'prazos' })).status, 404);
  });

  test('worker/IA sem privilégio: não insere aprovação nem muda estado da versão (RI-1)', async () => {
    const w = await db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await w.query('savepoint a');
    await assert.rejects(w.query(`select 1 from app.approvals`), /permission denied/);
    await w.query('rollback to savepoint a');
    await assert.rejects(w.query(`update app.draft_versions set review_state = 'approved'`), /permission denied/);
    await w.query('rollback');
    await w.end();
  });

  test('revisor: achados por versão (placeholder/valor) com dedupe na reexecução; tratados x não tratados', async () => {
    // v1 sem lacuna; edição humana cria v2 com lacuna + afirmação que NÃO reproduz o valor do fato (achado crítico)
    const r2 = await post(`/v1/drafts/${draftId}/versions`, lawyer, {
      parentVersionId: v1.id,
      changeNote: 'ajuste humano',
      content: {
        blocks: [
          { type: 'text', id: 't1', text: 'Minuta' },
          { type: 'assertion', id: 'a1', text: 'valor: R$ 2.000,00', factIds: [factIds[0]] },
          { type: 'placeholder', id: 'p1', name: 'comarca' },
        ],
      },
    });
    assert.equal(r2.status, 201);
    const v2 = await J<Ver>(r2);
    assert.equal(v2.versionNo, 2);
    assert.equal(v2.createdByActor, 'user');
    const { gen, rev } = mkHandlers(new DraftingLlmDouble([], [{ anchor: 't1', message: 'Contradição sugerida pela IA' }]));
    for (let i = 0; i < 2; i++) {
      assert.equal((await post(`/v1/cases/${caseId}/reviews`, lawyer, { draftVersionId: v2.id })).status, 202);
      await runWorker('review.requested', gen, rev);
    }
    const f = await J<{ data: Fnd[] }>(await send('GET', `/v1/cases/${caseId}/findings?filter[draftVersionId]=${v2.id}`, paralegal));
    const codes = f.data.map((x) => x.ruleCode).sort();
    assert.deepEqual(codes, ['llm_contradiction', 'placeholder_unfilled', 'reference_value_mismatch'], 'sem duplicata na reexecução');
    assert.ok(f.data.every((x) => x.status === 'open' && x.treated === false && x.draftVersionId === v2.id));
    const f1 = await J<{ data: Fnd[] }>(await send('GET', `/v1/cases/${caseId}/findings?filter[draftVersionId]=${v1.id}`, paralegal));
    assert.equal(f1.data.length, 0, 'achados são por versão');
    assert.equal((await send('GET', `/v1/cases/${caseId}/findings`, ownerB)).status, 404);
    // o revisor não aprova nem edita: v2 segue no estado original
    const cur = await J<Ver>(await send('GET', `/v1/draft-versions/${v2.id}`, lawyer));
    assert.notEqual(cur.storedReviewState, 'approved');
    v2Id = v2.id;
  });

  let v2Id = '';
  test('aprovação: bloqueada com crítico aberto; tratar; só humano com draft.approve; hash conferido; replay; IDOR', async () => {
    // v2 tem lacuna (variável em aberto): o banco recusa aprovar. Humano preenche a lacuna em nova versão (valor segue divergente do fato = crítico)
    const r2b = await post(`/v1/drafts/${draftId}/versions`, lawyer, {
      parentVersionId: v2Id,
      changeNote: 'lacuna preenchida',
      content: {
        blocks: [
          { type: 'text', id: 't1', text: 'Minuta' },
          { type: 'assertion', id: 'a1', text: 'valor: R$ 2.000,00', factIds: [factIds[0]] },
          { type: 'text', id: 'p1', text: 'comarca: São Luís' },
        ],
      },
    });
    assert.equal(r2b.status, 201);
    v2Id = (await J<Ver>(r2b)).id;
    const { gen, rev } = mkHandlers(new DraftingLlmDouble());
    assert.equal((await post(`/v1/cases/${caseId}/reviews`, lawyer, { draftVersionId: v2Id })).status, 202);
    await runWorker('review.requested', gen, rev);
    const sub = await submit(v2Id, lawyer);
    assert.equal(sub.status, 200);
    const v = await J<Ver>(await send('GET', `/v1/draft-versions/${v2Id}`, lawyer));
    assert.equal(v.storedReviewState, 'in_review');
    let hash = v.contentHash;
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, paralegal, { contentHash: hash })).status, 403);
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, ownerB, { contentHash: hash })).status, 404);
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, {})).status, 422);
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: 'a'.repeat(64) })).status >= 400, true, 'hash errado');
    const blocked = await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: hash });
    assert.equal(blocked.status, 409, 'crítico em aberto');
    const f = (await J<{ data: Fnd[] }>(await send('GET', `/v1/cases/${caseId}/findings?filter[draftVersionId]=${v2Id}&filter[severity]=critical`, lawyer)))
      .data;
    assert.equal(f.length, 1);
    assert.equal((await post(`/v1/findings/${f[0]!.id}/resolve`, paralegal, { resolution: 'resolved', note: 'tratado' })).status, 403);
    const rs = await post(`/v1/findings/${f[0]!.id}/resolve`, lawyer, { resolution: 'dismissed', note: 'Valor conferido no original' });
    assert.equal(rs.status, 200);
    const fr = await J<Fnd>(rs);
    assert.deepEqual([fr.status, fr.treated], ['dismissed', true]);
    // S1 (PEND-V-88): achado dispensado NÃO supera a reconferência do valor do fato na aprovação; a pessoa corrige o texto em nova versão
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: hash })).status, 409, 'texto diverge do valor do fato');
    const fv = await J<{ label: string; valueText: string | null; valueNumeric: string | null; valueDate: string | null }>(
      await send('GET', `/v1/facts/${factIds[0]}`, lawyer),
    );
    const fixed = await post(`/v1/drafts/${draftId}/versions`, lawyer, {
      parentVersionId: v2Id,
      changeNote: 'valor conforme o fato',
      content: {
        blocks: [
          { type: 'text', id: 't1', text: 'Minuta' },
          { type: 'assertion', id: 'a1', text: `${fv.label}: ${fv.valueText ?? fv.valueNumeric ?? fv.valueDate}`, factIds: [factIds[0]] },
          { type: 'text', id: 'p1', text: 'comarca: São Luís' },
        ],
      },
    });
    assert.equal(fixed.status, 201);
    const fixedV = await J<Ver>(fixed);
    v2Id = fixedV.id;
    hash = fixedV.contentHash;
    assert.equal((await submit(v2Id, lawyer)).status, 200);
    const k = idem();
    const ok = await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: hash }, { 'idempotency-key': k });
    assert.equal(ok.status, 201);
    const ap = await J<{ decision: string; decidedBy: string; contentHash: string }>(ok);
    assert.deepEqual([ap.decision, ap.decidedBy, ap.contentHash], ['approved', M.lawyerA, hash]);
    assert.equal(
      (await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: hash }, { 'idempotency-key': k })).headers.get('idempotency-replayed'),
      'true',
    );
    const after = await J<Ver>(await send('GET', `/v1/draft-versions/${v2Id}`, lawyer));
    assert.deepEqual([after.storedReviewState, after.approvalValid], ['approved', true]);
    const d = await J<{ currentApprovedVersionId: string | null }>(await send('GET', `/v1/drafts/${draftId}`, lawyer));
    assert.equal(d.currentApprovedVersionId, v2Id);
    const list = await J<{ data: unknown[] }>(await send('GET', `/v1/draft-versions/${v2Id}/approvals`, paralegal));
    assert.equal(list.data.length, 1);
  });

  test('RI-3: edição após aprovação cria nova versão e INVALIDA a aprovação; aprovação é imutável; nova versão precisa de nova aprovação', async () => {
    const r3 = await post(`/v1/drafts/${draftId}/versions`, lawyer, {
      parentVersionId: v2Id,
      content: { blocks: [{ type: 'text', id: 't1', text: 'Minuta editada depois de aprovada' }] },
    });
    assert.equal(r3.status, 201);
    const v3 = await J<Ver>(r3);
    assert.equal(v3.versionNo, 5);
    assert.notEqual(v3.contentHash, '');
    const old = await J<Ver>(await send('GET', `/v1/draft-versions/${v2Id}`, lawyer));
    assert.deepEqual([old.approvalValid, old.reviewState], [false, 'superseded']);
    const d = await J<{ currentApprovedVersionId: string | null }>(await send('GET', `/v1/drafts/${draftId}`, lawyer));
    assert.equal(d.currentApprovedVersionId, null, 'sem versão aprovada vigente');
    assert.equal((await post(`/v1/draft-versions/${v3.id}/approve`, lawyer, { contentHash: v3.contentHash })).status, 409, 'v3 não foi enviada à revisão');
    assert.equal((await post(`/v1/draft-versions/${v2Id}/approve`, lawyer, { contentHash: old.contentHash })).status, 409);
    // edição com pai que não é a última versão
    assert.equal(
      (await post(`/v1/drafts/${draftId}/versions`, lawyer, { parentVersionId: v2Id, content: { blocks: [{ type: 'text', id: 't', text: 'x' }] } })).status,
      409,
    );
    // versão imutável: nem admin do banco altera conteúdo
    await assert.rejects(db.admin.query(`update app.draft_versions set content = '{"blocks":[]}'::jsonb where id = $1`, [v2Id]));
    await assert.rejects(db.admin.query(`update app.approvals set reason = 'x' where draft_version_id = $1`, [v2Id]));
    const diff = await send('GET', `/v1/draft-versions/${v3.id}/diff/${v2Id}`, lawyer);
    assert.equal(diff.status, 200);
  });

  test('citação jurídica sem fonte verificada impede aprovação (RI-2)', async () => {
    const d = await J<{ id: string }>(await post(`/v1/cases/${caseId}/drafts`, lawyer, { title: 'Minuta com citação' }));
    const v = await J<Ver>(
      await post(`/v1/drafts/${d.id}/versions`, lawyer, {
        parentVersionId: null,
        content: { blocks: [{ type: 'legal_citation', id: 'l1', text: 'Conforme', citation: { kind: 'statute', reference: 'Lei Inexistente 9/1900' } }] },
      }),
    );
    // humano pode registrar a citação, mas ela fica MARCADA sem fonte; revisor acusa e aprovação é barrada
    assert.equal((await submit(v.id, lawyer)).status, 200);
    const bad = await post(`/v1/draft-versions/${v.id}/approve`, lawyer, { contentHash: v.contentHash });
    assert.equal(bad.status, 409);
    const rej = await post(`/v1/draft-versions/${v.id}/request-changes`, lawyer, { reason: 'Citação sem fonte' });
    assert.equal(rej.status, 201);
  });
});
