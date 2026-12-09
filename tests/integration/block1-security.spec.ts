// Bloco 1 (PEND-V-75 S1/S2/S3/S5/S7 + B1 + CONSIDERAR): testes HTTP em Postgres real. Dados sintéticos. Refs: RI-1, RI-5, RI-7; SEC-*.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fakePdf } from '../support/files';
import { etag, Harness, J, startHarness } from '../support/http-harness';
import { T } from '../support/pg';

let h: Harness;
let caseId = '',
  clientId = '';
before(async () => {
  h = await startHarness({ http: { corsOrigins: ['https://app.example.test'] } });
  clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Bloco1 Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Bloco1 Sintético' }))).id;
});
after(async () => h.close());

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const upBody = (b: Buffer, over: Record<string, unknown> = {}) => ({
  fileName: 'peticao.pdf',
  mimeType: 'application/pdf',
  sizeBytes: b.length,
  sha256: sha(b),
  ...over,
});
const pathOf = (url: string) => decodeURIComponent(new URL(url).pathname.split('/put/')[1] ?? '');
type Init = { uploadId: string; signedUploadUrl: string; expiresAt: string };

describe('S2: upload com chave final imutável, magic bytes, Content-Length e URL invalidada', () => {
  const bytes = fakePdf('conteúdo sintético 1');
  test('a resposta da idempotência NÃO guarda a URL assinada; replay reassina e revalida', async () => {
    const key = 'idem-b1-init-0001';
    const r1 = await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes), { 'idempotency-key': key });
    assert.equal(r1.status, 201);
    const a = await J<Init>(r1);
    assert.ok(a.signedUploadUrl.startsWith('https://'));
    const row = (await h.db.admin.query(`select response_body::text b from ops.idempotency_keys where tenant_id = $1 and key = $2`, [T.A, key])).rows[0];
    assert.ok(!row.b.includes('signedUploadUrl') && !row.b.includes('storage.double'), 'URL assinada persistida na idempotência');
    const r2 = await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes), { 'idempotency-key': key });
    assert.equal(r2.status, 201);
    assert.equal(r2.headers.get('idempotency-replayed'), 'true');
    const b = await J<Init>(r2);
    assert.equal(b.uploadId, a.uploadId);
    assert.ok(b.signedUploadUrl.startsWith('https://'));
  });
  test('Content-Length e tipo assinados: PUT com tamanho diferente é recusado pelo storage', async () => {
    const u = await J<Init>(await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes)));
    assert.equal(h.storage.putSigned(u.signedUploadUrl, Buffer.concat([bytes, Buffer.from('x')])), 400);
    assert.equal(h.storage.putSigned(u.signedUploadUrl, bytes, { contentType: 'text/html' }), 403);
    assert.equal(h.storage.putSigned(u.signedUploadUrl, bytes, { contentLength: bytes.length, contentType: 'application/pdf' }), 200);
  });
  test('complete promove a chave final; a URL de upload deixa de valer e regravar o caminho antigo não altera a versão', async () => {
    const u = await J<Init>(await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes)));
    const up = pathOf(u.signedUploadUrl);
    assert.equal(h.storage.putSigned(u.signedUploadUrl, bytes), 200);
    const c = await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner);
    assert.equal(c.status, 201);
    const v = await J<{ id: string; sha256: string; scanStatus: string }>(c);
    const row = (await h.db.admin.query(`select storage_path p from app.document_versions where id = $1`, [v.id])).rows[0];
    assert.notEqual(row.p, up);
    assert.match(row.p, new RegExp(`^${T.A}/${caseId}/v/`));
    assert.equal(h.storage.has(up), false, 'objeto de upload deve ser removido');
    assert.equal(h.storage.putSigned(u.signedUploadUrl, fakePdf('trocado depois da checagem')), 403, 'URL de upload deve ficar inválida');
    h.storage.put(up, fakePdf('atacante grava no caminho antigo')); // mesmo escrevendo direto, a chave final não muda
    assert.equal(sha(h.storage.bytes(row.p)!), v.sha256);
  });
  test('magic bytes: PNG declarado como PDF => 422 content_type_mismatch, nada é criado e o objeto é descartado', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const u = await J<Init>(await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(png)));
    h.storage.put(pathOf(u.signedUploadUrl), png);
    const before = (await h.db.admin.query('select count(*)::int c from app.document_versions')).rows[0].c;
    const r = await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner);
    assert.equal(r.status, 422);
    assert.ok(JSON.stringify(await r.json()).includes('content_type_mismatch'));
    assert.equal((await h.db.admin.query('select count(*)::int c from app.document_versions')).rows[0].c, before);
    assert.equal(h.storage.has(`${T.A}/${caseId}/v/${u.uploadId}`), false);
  });
  test('nome de arquivo com bidi/controle é recusado; download sai como attachment + nosniff com filename* RFC 5987', async () => {
    for (const fileName of ['doc‮gpj.exe', 'a\r\nSet-Cookie: x=1.pdf', 'arquivo.'])
      assert.equal((await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes, { fileName }))).status, 422, JSON.stringify(fileName));
    const name = 'Petição "inicial" ç.pdf';
    const u = await J<Init>(await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes, { fileName: name })));
    h.storage.put(pathOf(u.signedUploadUrl), bytes);
    const v = await J<{ id: string }>(await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner));
    const d = await J<{ url: string }>(await h.post(`/v1/document-versions/${v.id}/download-url`, h.tokens.owner));
    const q = new URL(d.url).searchParams;
    assert.match(q.get('response-content-disposition')!, /^attachment; filename="[^"]*"; filename\*=UTF-8''/);
    assert.ok(q.get('response-content-disposition')!.includes('Peti%C3%A7%C3%A3o%20%22inicial%22%20%C3%A7.pdf'));
    assert.equal(q.get('response-content-type'), 'application/octet-stream');
    assert.equal(q.get('x-content-type-options'), 'nosniff');
  });
});

describe('S3: replay refaz o escopo do caso e respeita o TTL', () => {
  test('usuário que perdeu acesso ao caso recebe 404 no replay (sem a resposta gravada)', async () => {
    const c2 = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso restrito Bloco1' }))).id;
    const key = 'idem-b1-replay-0001';
    const body = { title: 'Tarefa sintética replay', priority: 'normal' };
    const r1 = await h.post(`/v1/cases/${c2}/tasks`, h.tokens.paralegal, body, { 'idempotency-key': key });
    assert.equal(r1.status, 201);
    await h.db.admin.query(`update app.cases set visibility = 'restricted' where id = $1`, [c2]);
    const r2 = await h.post(`/v1/cases/${c2}/tasks`, h.tokens.paralegal, body, { 'idempotency-key': key });
    assert.equal(r2.status, 404);
  });
  test('replay de upload fora da janela (TTL) é recusado com 409', async () => {
    const bytes = fakePdf('ttl');
    const key = 'idem-b1-ttl-000001';
    assert.equal((await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes), { 'idempotency-key': key })).status, 201);
    await h.db.admin.query(`update ops.idempotency_keys set created_at = now() - interval '20 minutes' where tenant_id = $1 and key = $2`, [T.A, key]);
    const r = await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes), { 'idempotency-key': key });
    assert.equal(r.status, 409);
    assert.ok(JSON.stringify(await r.json()).includes('idempotency_replay_expired'));
  });
});

describe('B1: hash de idempotência nunca contém CPF em claro; chave expirada é purgada e não reutilizada', () => {
  const cpf = '529.982.247-25';
  test('request_hash de POST /v1/clients não é o hash do corpo com o CPF em claro', async () => {
    const key = 'idem-b1-cpf-000001';
    const body = { kind: 'individual', name: 'Pessoa Sintética B1', documentKind: 'cpf', document: cpf };
    assert.equal((await h.post('/v1/clients', h.tokens.owner, body, { 'idempotency-key': key })).status, 201);
    const row = (
      await h.db.admin.query(
        `select encode(request_hash,'hex') hx, scope, response_body::text rb from ops.idempotency_keys where tenant_id = $1 and key = $2`,
        [T.A, key],
      )
    ).rows[0];
    assert.ok(!row.rb.includes('52998224725') && !row.rb.includes(cpf), 'resposta gravada traz CPF');
    // tentativa de "reverter" o hash: canonical(escopo+membro+corpo com CPF) em várias normalizações NÃO pode coincidir
    const canon = (v: unknown): string =>
      Array.isArray(v)
        ? `[${v.map(canon).join(',')}]`
        : v && typeof v === 'object'
          ? `{${Object.keys(v)
              .sort()
              .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
              .join(',')}}`
          : JSON.stringify(v);
    for (const doc of [cpf, '52998224725'])
      for (const m of ['a1000000-0000-4000-8000-000000000001'])
        assert.notEqual(
          createHash('sha256')
            .update(canon({ s: row.scope, m, r: { ...body, document: doc } }))
            .digest('hex'),
          row.hx,
        );
    assert.ok(
      !(
        await h.db.admin.query(`select 1 from ops.idempotency_keys where tenant_id = $1 and request_hash = $2`, [
          T.A,
          createHash('sha256').update(cpf).digest(),
        ])
      ).rowCount,
    );
  });
  test('chave expirada: purgada na próxima chamada e NÃO reutilizada (mesma chave com outro corpo vira pedido novo)', async () => {
    const key = 'idem-b1-exp-000001';
    assert.equal((await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Empresa Sintética Exp 1' }, { 'idempotency-key': key })).status, 201);
    await h.db.admin.query(`update ops.idempotency_keys set expires_at = now() - interval '1 minute' where tenant_id = $1 and key = $2`, [T.A, key]);
    const r = await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Empresa Sintética Exp 2' }, { 'idempotency-key': key });
    assert.equal(r.status, 201);
    assert.equal(r.headers.get('idempotency-replayed'), null);
    assert.equal((await J<{ name: string }>(r)).name, 'Empresa Sintética Exp 2');
  });
});

describe('S1/CONSIDERAR: humano, visibleToClient, If-Match na classificação, fees consistentes', () => {
  test('visibleToClient exige document.validate (paralegal 403; advogado 200); demais campos seguem com document.upload', async () => {
    const bytes = fakePdf('visivel');
    const u = await J<Init>(await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, upBody(bytes)));
    h.storage.put(pathOf(u.signedUploadUrl), bytes);
    const v = await J<{ documentId: string }>(await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner));
    const doc = async () => J<{ rowVersion: number }>(await h.get(`/v1/documents/${v.documentId}`, h.tokens.owner));
    assert.equal(
      (await h.send('PATCH', `/v1/documents/${v.documentId}`, h.tokens.paralegal, { visibleToClient: true }, etag((await doc()).rowVersion))).status,
      403,
    );
    assert.equal(
      (await h.send('PATCH', `/v1/documents/${v.documentId}`, h.tokens.paralegal, { title: 'Novo título' }, etag((await doc()).rowVersion))).status,
      200,
    );
    assert.equal(
      (await h.send('PATCH', `/v1/documents/${v.documentId}`, h.tokens.lawyer, { visibleToClient: true }, etag((await doc()).rowVersion))).status,
      200,
    );
  });
  test('confirmação de classificação exige If-Match (428 sem ele)', async () => {
    const c = await J<{ rowVersion: number }>(await h.get(`/v1/cases/${caseId}`, h.tokens.owner));
    const put = await h.send('PUT', `/v1/cases/${caseId}/classification`, h.tokens.owner, { demandType: 'acao_cobranca' }, etag(c.rowVersion));
    assert.ok([200, 422].includes(put.status), String(put.status));
    if (put.status === 200) {
      assert.equal((await h.post(`/v1/cases/${caseId}/classification/confirm`, h.tokens.owner)).status, 428);
    }
  });
  test('honorário: clientId deve ser o do caso e termsDocumentId deve ser documento do MESMO caso', async () => {
    const other = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Outro Cliente B1' }))).id;
    const ok = { clientId, kind: 'fixed', totalAmount: '1000.00', startsOn: '2026-01-10' };
    const r1 = await h.post(`/v1/cases/${caseId}/fee-agreements`, h.tokens.owner, { ...ok, clientId: other });
    assert.equal(r1.status, 422);
    assert.ok(JSON.stringify(await r1.json()).includes('client_mismatch'));
    const case2 = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso 2 B1' }))).id;
    const bytes = fakePdf('termos');
    const u = await J<Init>(await h.post(`/v1/cases/${case2}/documents/uploads`, h.tokens.owner, upBody(bytes)));
    h.storage.put(pathOf(u.signedUploadUrl), bytes);
    const v = await J<{ documentId: string }>(await h.post(`/v1/documents/uploads/${u.uploadId}/complete`, h.tokens.owner));
    const r2 = await h.post(`/v1/cases/${caseId}/fee-agreements`, h.tokens.owner, { ...ok, termsDocumentId: v.documentId });
    assert.equal(r2.status, 422);
    assert.ok(JSON.stringify(await r2.json()).includes('terms_document_case_mismatch'));
    assert.equal((await h.post(`/v1/cases/${caseId}/fee-agreements`, h.tokens.owner, ok)).status, 201);
  });
  test('documento "other": API nunca devolve last4; CPF devolve só os 4 finais', async () => {
    const o = await J<{ documentLast4: string | null }>(
      await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: 'Pessoa RG Sintética', documentKind: 'other', document: 'RG-1234567' }),
    );
    assert.equal(o.documentLast4, null);
    const c = await J<{ documentLast4: string | null }>(
      await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: 'Pessoa CPF Sintética 2', documentKind: 'cpf', document: '111.444.777-35' }),
    );
    assert.equal(c.documentLast4, '7735');
  });
});

describe('S7: CORS por allowlist', () => {
  test('origem permitida => ACAO exato; outra => sem cabeçalho; preflight negado 403; preflight permitido 204 sem token', async () => {
    const ok = await fetch(h.url('/v1/session'), { headers: { authorization: `Bearer ${h.tokens.owner}`, origin: 'https://app.example.test' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://app.example.test');
    const no = await fetch(h.url('/v1/session'), { headers: { authorization: `Bearer ${h.tokens.owner}`, origin: 'https://evil.test' } });
    assert.equal(no.headers.get('access-control-allow-origin'), null);
    const pf = (origin: string) =>
      fetch(h.url('/v1/cases'), {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' },
      });
    assert.equal((await pf('https://app.example.test')).status, 204);
    assert.equal((await pf('https://evil.test')).status, 403);
  });
});
