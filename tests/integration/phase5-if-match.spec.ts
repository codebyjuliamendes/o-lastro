// S5 (PEND-V-95): If-Match em patchVersion/putVariable/submit-review e parentVersionId obrigatório em createVersion. HTTP + Postgres REAL; dados sintéticos.
// Refs: REQ-API-008, EP-DRF-006/008/011/014, RI-3, RI-5.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS } from '../support/pg';
import { LEGAL_RESEARCH } from '../../src/modules/research/legal-research.port';
import { CITATION_VERIFIER } from '../../src/modules/research/citation-verifier.port';

let h: Harness;
let caseId = '';
type Ver = { id: string; versionNo: number; rowVersion: number };
const PATCH = { 'content-type': 'application/merge-patch+json' };
const blocks = (t: string) => [{ type: 'text', id: 'b1', text: t }];
before(async () => {
  h = await startHarness();
  const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente IfMatch Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso IfMatch Sintético' }))).id;
});
after(async () => h.close());

const newDraft = async () => (await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Minuta IfMatch' }))).id;
const first = async (d: string) =>
  J<Ver>(await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: blocks('um') } }));

describe('S5: If-Match e parentVersionId', () => {
  test('createVersion exige parentVersionId (null só na primeira); pai velho = 409', async () => {
    const d = await newDraft();
    const r0 = await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { content: { blocks: blocks('um') } });
    assert.equal(r0.status, 422);
    const v1 = await first(d);
    const again = await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: blocks('dois') } });
    assert.equal(again.status, 409, 'null com versões existentes');
    const v2 = await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: v1.id, content: { blocks: blocks('dois') } });
    assert.equal(v2.status, 201);
    const stale = await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: v1.id, content: { blocks: blocks('tres') } });
    assert.equal(stale.status, 409);
  });

  test('GET da versão devolve ETag W/"<versionNo>"', async () => {
    const v = await first(await newDraft());
    const g = await h.get(`/v1/draft-versions/${v.id}`, h.tokens.lawyer);
    assert.equal(g.headers.get('etag'), `W/"${v.versionNo}"`);
  });

  test('submit-review: 428 sem If-Match, 412 divergente, 200 correto; IDOR 404', async () => {
    const v = await first(await newDraft());
    const p = `/v1/draft-versions/${v.id}/submit-review`;
    assert.equal((await h.post(p, h.tokens.lawyer)).status, 428);
    assert.equal((await h.post(p, h.tokens.lawyer, {}, { 'if-match': 'W/"99"' })).status, 412);
    assert.equal((await h.post(p, h.tokens.ownerB, {}, { 'if-match': `W/"${v.versionNo}"` })).status, 404);
    assert.equal((await h.post(p, h.tokens.lawyer, {}, { 'if-match': `W/"${v.versionNo}"` })).status, 200);
  });

  test('patchVersion: 428 / 412 / 200 (nova versão)', async () => {
    const v = await first(await newDraft());
    const p = `/v1/draft-versions/${v.id}`;
    const body = { content: { blocks: blocks('editado') } };
    assert.equal((await h.send('PATCH', p, h.tokens.lawyer, body, PATCH)).status, 428);
    assert.equal((await h.send('PATCH', p, h.tokens.lawyer, body, { ...PATCH, 'if-match': 'W/"99"' })).status, 412);
    const ok = await h.send('PATCH', p, h.tokens.lawyer, body, { ...PATCH, 'if-match': `W/"${v.versionNo}"` });
    assert.equal(ok.status, 200);
    assert.equal((await J<Ver>(ok)).versionNo, v.versionNo + 1);
  });

  test('putVariable: 428 / 412 / 200', async () => {
    const d = await newDraft();
    const v = await J<Ver>(
      await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, {
        parentVersionId: null,
        content: { blocks: [{ type: 'placeholder', id: 'p1.v1.nome_cliente', name: 'nome_cliente', hint: 'Nome' }] },
      }),
    );
    const p = `/v1/draft-versions/${v.id}/variables/nome_cliente`;
    const body = { value: 'Fulano Sintético' };
    assert.equal((await h.send('PUT', p, h.tokens.lawyer, body)).status, 428);
    assert.equal((await h.send('PUT', p, h.tokens.lawyer, body, { 'if-match': 'W/"99"' })).status, 412);
    assert.equal((await h.send('PUT', p, h.tokens.lawyer, body, { 'if-match': `W/"${v.versionNo}"` })).status, 200);
  });

  test('userVersion (patch/put): fonte jurídica consultada FORA da transação', async () => {
    (h.app.get(CITATION_VERIFIER, { strict: false }) as unknown as { clearCache(): void }).clearCache(); // cache de veredito: o teste mede a consulta externa
    const research = h.app.get(LEGAL_RESEARCH, { strict: false }) as { resolve: (k: never, r: string) => Promise<unknown> };
    const orig = research.resolve.bind(research);
    let calls = 0;
    let inTx = 0;
    research.resolve = async (k, r) => {
      calls++;
      const q = await h.db.admin.query(`select count(*)::int as n from pg_stat_activity where usename = $1 and state like 'idle in transaction%'`, [
        LOGINS.api,
      ]);
      inTx += (q.rows[0] as { n: number }).n;
      return orig(k, r);
    };
    try {
      const cit = { type: 'legal_citation', id: 'c0', text: '', citation: { kind: 'statute', reference: 'Lei Sintética nº 1/2000, art. 5º' } };
      const v = await J<Ver>(await h.post(`/v1/drafts/${await newDraft()}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: [cit] } }));
      const before = calls;
      (h.app.get(CITATION_VERIFIER, { strict: false }) as unknown as { clearCache(): void }).clearCache();
      const r = await h.send(
        'PATCH',
        `/v1/draft-versions/${v.id}`,
        h.tokens.lawyer,
        { fieldValues: {}, content: { blocks: [cit, ...blocks('x')] } },
        { ...PATCH, 'if-match': `W/"${v.versionNo}"` },
      );
      assert.equal(r.status, 200);
      assert.ok(calls > before, 'verificador chamado no patch');
    } finally {
      research.resolve = orig as never;
    }
    assert.equal(inTx, 0, 'nenhuma transação aberta durante a verificação externa');
  });
});
