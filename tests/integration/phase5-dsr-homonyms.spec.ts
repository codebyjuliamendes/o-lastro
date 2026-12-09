// S5/M8 (PEND-V-95): homônimos no DSR e erro de documento sem eco de CPF. HTTP + Postgres REAL; dados sintéticos.
// Refs: T5-025, SEC-LGPD-018..021, OBS-003, RI-5.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, etag, startHarness } from '../support/http-harness';

let h: Harness;
const CPF = '11144477735';
const NOME = 'Josefa Homônima Sintética';
const DSR = '/v1/data-subject-requests';
type Item = { id: string; entityType: string; entityId: string; matchBasis: string; disposition: string; rowVersion: number };
type Detail = { id: string; rowVersion: number; items: Item[] };
let caseTitular = '';
let caseHomonimo = '';
let homonimoClient = '';

before(async () => {
  h = await startHarness();
  const titular = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: NOME, documentKind: 'cpf', document: CPF })))
    .id;
  homonimoClient = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: NOME }))).id;
  caseTitular = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId: titular, title: 'Caso do titular homônimo' }))).id;
  caseHomonimo = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId: homonimoClient, title: 'Caso do OUTRO homônimo' }))).id;
});
after(async () => h.close());

const locate = async (id: string): Promise<Detail> => {
  const d = await J<Detail>(await h.get(`${DSR}/${id}`, h.tokens.owner));
  const r = await h.send(
    'POST',
    `${DSR}/${id}/locate`,
    h.tokens.owner,
    {},
    { ...etag(d.rowVersion), 'idempotency-key': `idem-hom-${Math.random().toString(36).slice(2)}-xx` },
  );
  assert.equal(r.status, 200);
  return J<Detail>(r);
};
const cases = (d: Detail) => d.items.filter((i) => i.entityType === 'case').map((i) => i.entityId);

describe('M8: homônimo por nome não arrasta casos de terceiros', () => {
  test('pendente ou excluído: caso do homônimo NÃO entra; só a decisão humana que o mantém propaga', async () => {
    const c = await h.post(DSR, h.tokens.owner, { kind: 'access', subjectName: NOME, documentKind: 'cpf', document: CPF, channel: 'email' });
    assert.equal(c.status, 201);
    const req = await J<{ id: string }>(c);
    let d = await locate(req.id);
    const hom = d.items.find((i) => i.entityType === 'client' && i.entityId === homonimoClient)!;
    assert.equal(hom.matchBasis, 'name');
    assert.ok(cases(d).includes(caseTitular), 'caso do titular (documento) entra');
    assert.ok(!cases(d).includes(caseHomonimo), 'homônimo pendente não propaga');
    // excluir o homônimo: continua sem propagar, mesmo relocalizando
    const ex = await h.send(
      'POST',
      `${DSR}/${req.id}/items/${hom.id}/decision`,
      h.tokens.owner,
      { disposition: 'excluded_not_subject', justification: 'Outra pessoa (homônimo) sintética' },
      etag(hom.rowVersion),
    );
    assert.equal(ex.status, 200);
    d = await locate(req.id);
    assert.ok(!cases(d).includes(caseHomonimo), 'homônimo excluído não propaga');
  });

  test('pedido só por nome: nada propaga até a pessoa confirmar o item (retained)', async () => {
    const req = await J<{ id: string }>(await h.post(DSR, h.tokens.owner, { kind: 'access', subjectName: NOME, channel: 'email' }));
    let d = await locate(req.id);
    assert.ok(d.items.filter((i) => i.entityType === 'client').length >= 2);
    assert.equal(cases(d).length, 0, 'só nome: nenhum caso sem confirmação humana');
    const hom = d.items.find((i) => i.entityType === 'client' && i.entityId === homonimoClient)!;
    const ok = await h.send(
      'POST',
      `${DSR}/${req.id}/items/${hom.id}/decision`,
      h.tokens.owner,
      { disposition: 'retained', justification: 'Confirmado pela pessoa (sintético)' },
      etag(hom.rowVersion),
    );
    assert.equal(ok.status, 200);
    d = await locate(req.id);
    assert.ok(cases(d).includes(caseHomonimo), 'confirmado por pessoa: propaga');
    assert.ok(!cases(d).includes(caseTitular), 'o outro homônimo continua pendente: não propaga');
  });
});

describe('DocumentInvalidError sem eco do documento', () => {
  test('CPF inválido em DSR, cliente e parte: 422 sem o número (formatado ou não) no corpo', async () => {
    const bad = '123.456.789-00';
    const digits = '12345678900';
    const resps = [
      await h.post(DSR, h.tokens.owner, { kind: 'access', subjectName: 'Fulano Sintético', documentKind: 'cpf', document: bad, channel: 'email' }),
      await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: 'Fulano Sintético 2', documentKind: 'cpf', document: bad }),
      await h.post(`/v1/cases/${caseTitular}/parties`, h.tokens.owner, { name: 'Parte Sintética', role: 'counterparty', documentKind: 'cpf', document: bad }),
    ];
    for (const r of resps) {
      assert.equal(r.status, 422);
      const t = await r.text();
      assert.ok(!t.includes(digits) && !t.includes(bad) && !t.includes('456.789'), `eco do documento: ${t}`);
    }
  });
});
