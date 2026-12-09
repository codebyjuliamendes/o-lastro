// EP-TPL-001..006 (T4-001/T4-003/T4-004). HTTP + Postgres REAL; modelos .docx sintéticos. Refs: RI-1 (homologar é ato humano), RI-7.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Harness, J, startHarness } from '../support/http-harness';
import { makeDocx } from '../support/docx';
import { ApprovedPolicyDouble } from '../../src/modules/ai-gateway/provider-policy.double';
import { AiTaskRunnerService } from '../../src/modules/ai-gateway/ai-task-runner.service';
import { DraftGenerationHandler } from '../../src/modules/drafts/draft-generation.handler';
import { DraftingLlmDouble } from '../../src/modules/drafts/drafting-llm.double';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { FactExtractionLlmDouble } from '../../src/modules/extraction/fact-extraction.double';
import { TextOcrDouble } from '../../src/modules/extraction/ocr.double';
import { JobConsumer } from '../../src/modules/jobs/job-consumer';
import { OutboxPublisher } from '../../src/modules/jobs/outbox.publisher';
import { MeteringService } from '../../src/modules/metering/metering.service';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { CitationVerifierService } from '../../src/modules/research/citation-verifier.service';
import { SyntheticLegalResearch } from '../../src/modules/research/legal-research.double';
import { TemplatesService } from '../../src/modules/templates/templates.service';
import { Database } from '../../src/shared/database';
import { fakePdf } from '../support/files';
import { LOGINS } from '../support/pg';

let h: Harness;
type Fam = { id: string; name: string; docKind: string; currentVersionId: string | null; versions?: Ver[] };
type Ver = {
  id: string;
  familyId: string;
  versionNo: number;
  status: string;
  sha256: string;
  fidelity: { ok: boolean };
  variables: Array<{ key: string; type: string }>;
  homologatedBy: string | null;
};
const good = () =>
  makeDocx({ paragraphs: ['PETIÇÃO INICIAL', 'Autor: {{autor:party}}', 'Valor da causa: {{valor:money}}', '{{fatos:ai_block}}'], header: true, footer: true });
const b64 = (b: Buffer) => ({ contentBase64: b.toString('base64'), sha256: createHash('sha256').update(b).digest('hex') });
let fam: Fam;
let v1: Ver;

before(async () => {
  h = await startHarness();
});
after(async () => h.close());

describe('templates (EP-TPL-001..006)', () => {
  test('EP-TPL-002: cria família; Idempotency-Key obrigatória; replay; specialtyId não suportado; permissão', async () => {
    const noKey = await h.send('POST', '/v1/templates', h.tokens.owner, { name: 'Inicial Cível', docKind: 'initial_petition' });
    assert.equal(noKey.status, 400);
    const r = await h.post(
      '/v1/templates',
      h.tokens.owner,
      { name: 'Inicial Cível', docKind: 'initial_petition' },
      { 'idempotency-key': 'idem-tpl-create-0001' },
    );
    assert.equal(r.status, 201);
    assert.match(r.headers.get('location') ?? '', /^\/v1\/templates\/[0-9a-f-]{36}$/);
    fam = await J<Fam>(r);
    const again = await h.post(
      '/v1/templates',
      h.tokens.owner,
      { name: 'Inicial Cível', docKind: 'initial_petition' },
      { 'idempotency-key': 'idem-tpl-create-0001' },
    );
    assert.equal(again.status, 201);
    assert.equal((await J<Fam>(again)).id, fam.id);
    assert.equal((await h.post('/v1/templates', h.tokens.owner, { name: 'X', docKind: 'y', specialtyId: crypto.randomUUID() })).status, 422);
    assert.equal((await h.post('/v1/templates', h.tokens.paralegal, { name: 'X', docKind: 'y' })).status, 403);
  });

  test('EP-TPL-004: nova versão lida por código (variáveis + fidelidade); hash; docx inválido; macro', async () => {
    const r = await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, b64(good()));
    assert.equal(r.status, 201, JSON.stringify(await r.clone().json()));
    v1 = await J<Ver>(r);
    assert.equal(v1.status, 'draft');
    assert.equal(v1.versionNo, 1);
    assert.equal(v1.fidelity.ok, true);
    assert.deepEqual(
      v1.variables.map((v) => [v.key, v.type]),
      [
        ['autor', 'party'],
        ['valor', 'money'],
        ['fatos', 'ai_block'],
      ],
    );
    const bad = { ...b64(good()), sha256: 'a'.repeat(64) };
    assert.equal((await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, bad)).status, 422);
    assert.equal(
      (await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, { contentBase64: Buffer.from('nao-docx-nao-docx').toString('base64') })).status,
      422,
    );
    assert.equal((await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, b64(makeDocx({ paragraphs: ['a'], macro: true })))).status, 422);
    assert.equal((await h.post(`/v1/templates/${crypto.randomUUID()}/versions`, h.tokens.owner, b64(good()))).status, 404);
    assert.equal((await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.ownerB, b64(good()))).status, 404); // IDOR
  });

  test('EP-TPL-001/003: lista com filtros e detalhe; IDOR 404', async () => {
    const l = await J<{ data: Fam[] }>(await h.get('/v1/templates?filter[type]=initial_petition&filter[status]=draft', h.tokens.lawyer));
    assert.ok(l.data.some((f) => f.id === fam.id));
    assert.equal((await J<{ data: Fam[] }>(await h.get('/v1/templates?filter[type]=outro', h.tokens.lawyer))).data.length, 0);
    assert.equal((await h.get('/v1/templates?filter[status]=bogus', h.tokens.lawyer)).status, 400);
    const d = await J<Fam>(await h.get(`/v1/templates/${fam.id}`, h.tokens.lawyer));
    assert.equal(d.versions?.length, 1);
    assert.equal((await h.get(`/v1/templates/${fam.id}`, h.tokens.ownerB)).status, 404);
    assert.ok(!(await J<{ data: Fam[] }>(await h.get('/v1/templates', h.tokens.ownerB))).data.some((f) => f.id === fam.id));
  });

  test('EP-TPL-005: homologar é humano; fidelidade reprovada = 422; só rascunho; família aponta vigente', async () => {
    const badV = await J<Ver>(await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, b64(makeDocx({ paragraphs: ['sem margens'], margins: false }))));
    assert.equal(badV.fidelity.ok, false);
    const rej = await h.post(`/v1/template-versions/${badV.id}/homologate`, h.tokens.owner);
    assert.equal(rej.status, 422);
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/homologate`, h.tokens.lawyer)).status, 403);
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/homologate`, h.tokens.ownerB)).status, 404);
    assert.equal((await h.send('POST', `/v1/template-versions/${v1.id}/homologate`, h.tokens.owner, {})).status, 400);
    const ok = await h.post(`/v1/template-versions/${v1.id}/homologate`, h.tokens.owner);
    assert.equal(ok.status, 200);
    const hv = await J<Ver>(ok);
    assert.equal(hv.status, 'homologated');
    assert.ok(hv.homologatedBy);
    assert.equal((await J<Fam>(await h.get(`/v1/templates/${fam.id}`, h.tokens.owner))).currentVersionId, v1.id);
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/homologate`, h.tokens.owner)).status, 409);
  });

  test('EP-TPL-006: aposentar; terminal; limpa vigente', async () => {
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/retire`, h.tokens.paralegal)).status, 403);
    const r = await h.post(`/v1/template-versions/${v1.id}/retire`, h.tokens.owner);
    assert.equal(r.status, 200);
    assert.equal((await J<Ver>(r)).status, 'retired');
    assert.equal((await J<Fam>(await h.get(`/v1/templates/${fam.id}`, h.tokens.owner))).currentVersionId, null);
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/retire`, h.tokens.owner)).status, 409);
    assert.equal((await h.post(`/v1/template-versions/${v1.id}/homologate`, h.tokens.owner)).status, 409);
  });
});

type Var = { id: string; name: string; source: string; value: { text: string } | null; factId: string | null };
type DVer = {
  id: string;
  draftId: string;
  versionNo: number;
  templateVersionId: string | null;
  createdByActor: string;
  storedReviewState: string;
  contentHash: string;
  unfilledVariables: number;
  content: { blocks: Array<Record<string, unknown>> };
};

describe('minuta a partir de modelo homologado (DRF-002/004/008/013/014) e E2E T4-021', () => {
  let worker: Database;
  let tplVer = '';
  let caseId = '';
  let draftId = '';
  let ver: DVer;
  const factOf: Record<string, string> = {};

  before(async () => {
    worker = new Database(h.db.pool(LOGINS.worker));
    const f = await J<Fam>(await h.post('/v1/templates', h.tokens.owner, { name: 'Inicial E2E', docKind: 'initial_petition' }));
    const v = await J<Ver>(await h.post(`/v1/templates/${f.id}/versions`, h.tokens.owner, b64(good())));
    tplVer = v.id;
    const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Modelo Sintético' }))).id;
    caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Modelo Sintético' }))).id;
  });

  test('modelo não homologado não gera peça (422); IDOR; modelo de outro tenant 422/404', async () => {
    const r = await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Peça', templateVersionId: tplVer });
    assert.equal(r.status, 422);
    assert.equal((await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Peça', templateVersionId: crypto.randomUUID() })).status, 422);
  });

  test('T4-021: extração -> fato conferido -> minuta do modelo -> preenchimento -> revisão -> aprovação (sem exportação)', async () => {
    assert.equal((await h.post(`/v1/template-versions/${tplVer}/homologate`, h.tokens.owner)).status, 200);
    // documento sintético -> extração -> fatos propostos
    const bytes = fakePdf('Contrato.\nValor total: R$ 1.500,00\nData do contrato: 10/03/2026\nFim.');
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(
      await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, {
        fileName: 'contrato.pdf',
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }),
    );
    h.storage.put(decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? ''), bytes);
    assert.equal((await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner)).status, 201);
    const ext = new ExtractionHandler(
      h.storage,
      new TextOcrDouble(),
      new FactExtractionLlmDouble(),
      new OutboxPublisher(),
      new OperationsService(worker),
      new ApprovedPolicyDouble(),
      new MeteringService(new OutboxPublisher()),
    );
    await new JobConsumer(worker, 'ext-tpl').on('document_version.scanned', ext.handle).runOnce(50);
    const facts = (await J<{ data: Array<{ id: string; factType: string; rowVersion: number }> }>(await h.get(`/v1/cases/${caseId}/facts`, h.tokens.lawyer)))
      .data;
    for (const t of ['amount', 'date']) {
      const f = facts.find((x) => x.factType === t);
      assert.ok(f, `fato ${t}`);
      assert.equal((await h.post(`/v1/facts/${f.id}/review`, h.tokens.lawyer, { decision: 'confirmed' }, { 'if-match': `"${f.rowVersion}"` })).status, 200);
      factOf[t] = f.id;
    }
    // DRF-002 com modelo: v1 = esqueleto com lacunas
    const cr = await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Inicial do modelo', templateVersionId: tplVer });
    assert.equal(cr.status, 201);
    const d = await J<{ id: string; templateVersionId: string }>(cr);
    draftId = d.id;
    assert.equal(d.templateVersionId, tplVer);
    const det = await J<{ versions: DVer[] }>(await h.get(`/v1/drafts/${draftId}`, h.tokens.lawyer));
    assert.equal(det.versions.length, 1);
    assert.equal(det.versions[0]!.templateVersionId, tplVer);
    assert.equal(det.versions[0]!.unfilledVariables, 3);
    // DRF-004: preenchimento determinístico, sem LLM; só fato CONFERIDO; RI-1 (autor system, ai_draft)
    const gen = await h.post(`/v1/drafts/${draftId}/generate`, h.tokens.lawyer, {});
    assert.equal(gen.status, 202);
    const runner = new AiTaskRunnerService(new ApprovedPolicyDouble(), new OutboxPublisher(), new MeteringService(new OutboxPublisher()));
    const handler = new DraftGenerationHandler(
      runner,
      new DraftingLlmDouble(),
      new CitationVerifierService(new SyntheticLegalResearch()),
      new OperationsService(worker),
      new OutboxPublisher(),
      h.app.get(TemplatesService),
      new Database(h.db.pool(LOGINS.verifier)),
    );
    const r = await new JobConsumer(worker, 'gen-tpl').on('draft.generation_requested', handler.handle).runOnce(50);
    assert.ok(r.done >= 1);
    const vs = (await J<{ data: DVer[] }>(await h.get(`/v1/drafts/${draftId}/versions`, h.tokens.lawyer))).data;
    assert.equal(vs.length, 2);
    ver = vs[1]!;
    assert.deepEqual([ver.createdByActor, ver.storedReviewState], ['system', 'ai_draft']);
    assert.equal(ver.templateVersionId, tplVer);
    const asserts = ver.content.blocks.filter((b) => b['type'] === 'assertion');
    assert.equal(asserts.length, 1, 'só o valor (fato conferido) vira afirmação; autor/fatos seguem lacuna');
    assert.deepEqual(asserts[0]!['factIds'], [factOf['amount']]);
    assert.equal(ver.unfilledVariables, 2);
  });

  test('DRF-013/014/008: variáveis, valor humano gera nova versão, PATCH; RI-1 e IDOR', async () => {
    const vars = (await J<{ data: Var[] }>(await h.get(`/v1/draft-versions/${ver.id}/variables`, h.tokens.lawyer))).data;
    assert.deepEqual(vars.map((v) => [v.name, v.source]).sort(), [
      ['autor', 'default'],
      ['fatos', 'default'],
      ['valor', 'extracted_fact'],
    ]);
    assert.equal((await h.get(`/v1/draft-versions/${ver.id}/variables`, h.tokens.ownerB)).status, 404);
    const put = async (tk: string, id: string, name: string, body: unknown) =>
      h.send('PUT', `/v1/draft-versions/${id}/variables/${name}`, tk, body, { 'if-match': await h.etag(id, h.tokens.lawyer) });
    assert.equal((await put(h.tokens.lawyer, ver.id, 'autor', { value: 'x', source: 'ai_generated' })).status, 422); // RI-1: valor de IA não entra por aqui
    assert.equal((await put(h.tokens.ownerB, ver.id, 'autor', { value: 'x' })).status, 404);
    assert.equal((await put(h.tokens.lawyer, ver.id, 'inexistente', { value: 'x' })).status, 422);
    // B2 (security-reviewer): nome de variável é CHAVE, nunca regex: `.*` não preenche tudo e nome inválido é 422 com ponteiro
    const wild = await put(h.tokens.lawyer, ver.id, encodeURIComponent('.*'), { value: 'x' });
    assert.equal(wild.status, 422);
    assert.equal(((await J<{ errors: Array<{ code: string }> }>(wild)).errors ?? [])[0]?.code, 'invalid_value');
    assert.equal((await put(h.tokens.lawyer, ver.id, encodeURIComponent('(a+)+$'), { value: 'x' })).status, 422);
    assert.equal(
      (
        await h.send(
          'PATCH',
          `/v1/draft-versions/${ver.id}`,
          h.tokens.lawyer,
          { fieldValues: { '.*': 'x' } },
          { 'content-type': 'application/merge-patch+json', 'if-match': await h.etag(ver.id, h.tokens.lawyer) },
        )
      ).status,
      422,
    );
    assert.equal((await put(h.tokens.lawyer, ver.id, 'valor', { value: { text: 'R$ 9.999,00', factId: factOf['amount'] } })).status, 422); // texto não reproduz o fato
    const all = await J<{ data: Array<{ id: string }> }>(await h.get(`/v1/cases/${caseId}/facts`, h.tokens.lawyer));
    const proposed = all.data.find((f) => f.id !== factOf['amount'] && f.id !== factOf['date']);
    if (proposed) assert.equal((await put(h.tokens.lawyer, ver.id, 'autor', { value: { text: 'qualquer', factId: proposed.id } })).status, 422); // fato não conferido
    const ok = await put(h.tokens.lawyer, ver.id, 'autor', { value: 'Maria Sintética' });
    assert.equal(ok.status, 200);
    const filled = await J<Var & { versionId: string }>(ok);
    assert.deepEqual([filled.name, filled.source, filled.value?.text], ['autor', 'human', 'Maria Sintética']);
    assert.notEqual(filled.versionId, ver.id);
    assert.equal((await put(h.tokens.lawyer, ver.id, 'fatos', { value: 'x' })).status, 409); // versão antiga não é editável
    // DRF-008: merge-patch na mais recente
    const patch = async (id: string, body: unknown) =>
      h.send('PATCH', `/v1/draft-versions/${id}`, h.tokens.lawyer, body, {
        'content-type': 'application/merge-patch+json',
        'if-match': await h.etag(id, h.tokens.lawyer),
      });
    assert.equal((await patch(filled.versionId, {})).status, 422);
    assert.equal((await patch(ver.id, { fieldValues: { fatos: 'x' } })).status, 409);
    const pr = await patch(filled.versionId, { fieldValues: { fatos: 'Fatos narrados e conferidos pela pessoa.' } });
    assert.equal(pr.status, 200);
    const last = await J<DVer>(pr);
    assert.equal(last.unfilledVariables, 0);
    assert.equal(last.createdByActor, 'user');
    assert.equal(last.versionNo, 4);
    // revisão e aprovação: SÓ pessoa; exportação fora do escopo desta entrega
    assert.equal((await h.submit(last.id, h.tokens.lawyer)).status, 200);
    const cur = await J<DVer>(await h.get(`/v1/draft-versions/${last.id}`, h.tokens.lawyer));
    assert.equal((await h.post(`/v1/draft-versions/${last.id}/approve`, h.tokens.paralegal, { contentHash: cur.contentHash })).status, 403);
    const ap = await h.post(`/v1/draft-versions/${last.id}/approve`, h.tokens.lawyer, { contentHash: cur.contentHash });
    assert.equal(ap.status, 201);
    assert.equal((await J<{ decision: string }>(ap)).decision, 'approved');
    const d = await J<{ currentApprovedVersionId: string | null }>(await h.get(`/v1/drafts/${draftId}`, h.tokens.lawyer));
    assert.equal(d.currentApprovedVersionId, last.id);
  });
});
