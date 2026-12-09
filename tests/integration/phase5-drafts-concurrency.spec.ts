// 2ª rodada dos revisores (PEND-V-97) em minutas: edição concorrente atômica (lost update), If-Match antes do verificador externo,
// cache de veredito por (kind, reference) e @Costly nas rotas que chamam o verificador. HTTP + Postgres REAL; dados sintéticos.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO. Refs: RI-3, RI-5, REQ-API-008, EP-DRF-006/008/014.
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LEGAL_RESEARCH } from '../../src/modules/research/legal-research.port';
import { CITATION_VERIFIER } from '../../src/modules/research/citation-verifier.port';
import { COSTLY_KEY } from '../../src/modules/authz/costly-route.guard';
import { DraftsController } from '../../src/modules/drafts/drafts.controller';

let h: Harness;
let caseId = '';
type Ver = { id: string; versionNo: number; rowVersion: number };
const PATCH = { 'content-type': 'application/merge-patch+json' };
const blocks = (t: string) => [{ type: 'text', id: 'b1', text: t }];
const LEI = 'Lei Sintética nº 1/2000, art. 5º';
before(async () => {
  h = await startHarness();
  const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Concorrência Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Concorrência Sintético' }))).id;
});
after(async () => h.close());
const newDraft = async () => (await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Minuta Concorrência' }))).id;
const first = async (d: string) =>
  J<Ver>(await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: blocks('um') } }));
const spyResearch = () => {
  const research = h.app.get(LEGAL_RESEARCH, { strict: false }) as { resolve: (k: never, r: string) => Promise<unknown> };
  const orig = research.resolve.bind(research);
  (h.app.get(CITATION_VERIFIER, { strict: false }) as unknown as { clearCache(): void }).clearCache();
  const st = { calls: 0 };
  research.resolve = async (k, r) => {
    st.calls++;
    return orig(k, r);
  };
  return { st, restore: () => void (research.resolve = orig) };
};

describe('edição concorrente é atômica (sem lost update)', () => {
  test('N createVersion com o MESMO pai: exatamente um 201, os demais 409', async () => {
    for (let round = 0; round < 3; round++) {
      const d = await newDraft();
      const v1 = await first(d);
      const rs = await Promise.all(
        ['a', 'b', 'c'].map((t) => h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: v1.id, content: { blocks: blocks(`edição ${t}`) } })),
      );
      assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409], `rodada ${round}`);
    }
  });

  test('N PATCH concorrentes da MESMA versão: exatamente um 200, os demais 409', async () => {
    for (let round = 0; round < 3; round++) {
      const v = await first(await newDraft());
      const rs = await Promise.all(
        ['a', 'b', 'c'].map((t) =>
          h.send(
            'PATCH',
            `/v1/draft-versions/${v.id}`,
            h.tokens.lawyer,
            { content: { blocks: blocks(`patch ${t}`) } },
            { ...PATCH, 'if-match': `W/"${v.versionNo}"` },
          ),
        ),
      );
      assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409, 409], `rodada ${round}`);
    }
  });
});

describe('verificador externo: If-Match antes, cache por (kind, reference), @Costly', () => {
  const cit = (id: string) => ({ type: 'legal_citation', id, text: '', citation: { kind: 'statute', reference: LEI } });

  test('If-Match divergente => 412 SEM consultar a fonte externa (PATCH e PUT)', async () => {
    const d = await newDraft();
    const v = await J<Ver>(
      await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, {
        parentVersionId: null,
        content: { blocks: [cit('c1'), { type: 'placeholder', id: 'p1.v1.nome', name: 'nome', hint: 'Nome' }] },
      }),
    );
    const spy = spyResearch();
    try {
      const r1 = await h.send('PATCH', `/v1/draft-versions/${v.id}`, h.tokens.lawyer, { content: { blocks: [cit('c1')] } }, { ...PATCH, 'if-match': 'W/"99"' });
      assert.equal(r1.status, 412);
      const r2 = await h.send('PUT', `/v1/draft-versions/${v.id}/variables/nome`, h.tokens.lawyer, { value: 'X' }, { 'if-match': 'W/"99"' });
      assert.equal(r2.status, 412);
      assert.equal(spy.st.calls, 0, 'nenhuma consulta externa antes da checagem do If-Match');
    } finally {
      spy.restore();
    }
  });

  test('a mesma citação repetida na requisição é consultada UMA vez; a repetição entre requisições vem do cache', async () => {
    const d = await newDraft();
    const spy = spyResearch();
    try {
      const v = await J<Ver>(
        await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: null, content: { blocks: [cit('c1'), cit('c2'), cit('c3'), cit('c4')] } }),
      );
      assert.ok(v.id);
      assert.equal(spy.st.calls, 1, 'dedupe por (kind, reference) dentro da requisição');
      const before = spy.st.calls;
      const v2 = await h.post(`/v1/drafts/${d}/versions`, h.tokens.lawyer, { parentVersionId: v.id, content: { blocks: [cit('c1'), cit('c2')] } });
      assert.equal(v2.status, 201);
      assert.equal(spy.st.calls, before, 'cache de veredito verificado entre requisições');
    } finally {
      spy.restore();
    }
  });

  test('createVersion, patchVersion e putVariable são @Costly', () => {
    for (const m of ['createVersion', 'patchVersion', 'putVariable'] as const)
      assert.equal(Reflect.getMetadata(COSTLY_KEY, DraftsController.prototype[m]), true, `${m} deve ser @Costly`);
  });
});
