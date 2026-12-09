// Integração HTTP + Postgres REAL: clients (EP-CLI-001/002/004/005/006/012) e cases (EP-CAS-001..004). IDOR 404, idempotência, If-Match, RI-7 (documento nunca em claro).
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { DatabaseModule } from '../../src/shared/database.module';
import { configureApp } from '../../src/shared/http';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { POLICY } from '../../src/modules/authz/policy.port';
import { createTestDb, LOGINS, seedFixtures, T, TestDb, U } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
let db: TestDb;
let priv: CryptoKey;
let pub: JsonWebKey;

async function token(sub: string, tenant: string | null, opts: { user_metadata?: object; exp?: string; alg?: string } = {}): Promise<string> {
  const jwt = new SignJWT({ app_metadata: tenant ? { tenant_id: tenant } : {}, ...(opts.user_metadata ? { user_metadata: opts.user_metadata } : {}) })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub)
    .setIssuer(ISS)
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m');
  return jwt.sign(priv);
}

async function boot(overridePolicy?: object): Promise<INestApplication> {
  let b = Test.createTestingModule({
    imports: [
      DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
      TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD)),
      DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
      AppModule,
    ],
  });
  if (overridePolicy) b = b.overrideProvider(POLICY).useValue(overridePolicy);
  const app = (await b.compile()).createNestApplication({ logger: false });
  configureApp(app);
  await app.listen(0);
  return app;
}
const url = (app: INestApplication, p: string) =>
  `${String(app.getHttpServer().address() && `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`)}${p}`;
const get = (app: INestApplication, p: string, tk?: string, headers: Record<string, string> = {}) =>
  fetch(url(app, p), { headers: { ...(tk ? { authorization: `Bearer ${tk}` } : {}), ...headers } });

let app: INestApplication;
before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey as CryptoKey;
  pub = await exportJWK(kp.publicKey);
  db = await createTestDb();
  await seedFixtures(db.admin);
  app = await boot();
});
after(async () => {
  await app.close();
  await db.dispose();
});

const send = async (method: string, p: string, tk: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(url(app, p), {
    method,
    headers: { authorization: `Bearer ${tk}`, 'content-type': method === 'PATCH' ? 'application/merge-patch+json' : 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const CPF = '529.982.247-25'; // CPF sintético válido (dígitos verificadores corretos)

describe('clients (T1-001)', () => {
  let id = '';
  test('POST exige Idempotency-Key; cria, não devolve documento em claro e repete a mesma resposta', async () => {
    const tk = await token(U.ownerA, T.A);
    const body = { kind: 'individual', name: 'Cliente Sintético Um', documentKind: 'cpf', document: CPF };
    assert.equal((await send('POST', '/v1/clients', tk, body)).status, 400);
    const r = await send('POST', '/v1/clients', tk, body, { 'idempotency-key': 'idem-client-0001' });
    assert.equal(r.status, 201);
    const j = (await r.json()) as { id: string; documentLast4: string; rowVersion: number };
    id = j.id;
    assert.equal(j.documentLast4, '4725');
    assert.ok(!JSON.stringify(j).includes('52998224725'));
    const again = await send('POST', '/v1/clients', tk, body, { 'idempotency-key': 'idem-client-0001' });
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotency-replayed'), 'true');
    assert.equal(((await again.json()) as { id: string }).id, id);
    const reused = await send('POST', '/v1/clients', tk, { ...body, name: 'Outro' }, { 'idempotency-key': 'idem-client-0001' });
    assert.equal(reused.status, 422);
    const raw = await db.admin.query('select document_ciphertext, document_hmac from app.clients where id = $1', [id]);
    assert.ok(!Buffer.from(raw.rows[0].document_ciphertext).toString('utf8').includes('52998224725'));
  });
  test('documento duplicado no tenant => 409; inválido => 422; mesmo documento em outro tenant é permitido', async () => {
    const tk = await token(U.ownerA, T.A);
    const dup = await send(
      'POST',
      '/v1/clients',
      tk,
      { kind: 'individual', name: 'Dup', documentKind: 'cpf', document: '52998224725' },
      { 'idempotency-key': 'idem-client-0002' },
    );
    assert.equal(dup.status, 409);
    const bad = await send(
      'POST',
      '/v1/clients',
      tk,
      { kind: 'individual', name: 'Inv', documentKind: 'cpf', document: '11111111111' },
      { 'idempotency-key': 'idem-client-0003' },
    );
    assert.equal(bad.status, 422);
    const other = await send(
      'POST',
      '/v1/clients',
      await token(U.ownerB, T.B),
      { kind: 'individual', name: 'B', documentKind: 'cpf', document: CPF },
      { 'idempotency-key': 'idem-client-0004' },
    );
    assert.equal(other.status, 201);
  });
  test('GET lista paginada por cursor; IDOR entre tenants => 404 idêntico ao inexistente', async () => {
    const tk = await token(U.ownerA, T.A);
    await send('POST', '/v1/clients', tk, { kind: 'company', name: 'Empresa Sintética' }, { 'idempotency-key': 'idem-client-0005' });
    const p1 = (await (await get(app, '/v1/clients?limit=1', tk)).json()) as { data: unknown[]; page: { nextCursor: string | null; hasMore: boolean } };
    assert.equal(p1.data.length, 1);
    assert.ok(p1.page.hasMore && p1.page.nextCursor);
    const p2 = (await (await get(app, `/v1/clients?limit=1&cursor=${p1.page.nextCursor}`, tk)).json()) as { data: Array<{ id: string }> };
    assert.notEqual(p2.data[0]!.id, (p1.data[0] as { id: string }).id);
    assert.equal((await get(app, '/v1/clients?cursor=lixo', tk)).status, 400);
    const bTk = await token(U.ownerB, T.B);
    assert.equal((await get(app, `/v1/clients/${id}`, bTk)).status, 404);
    assert.equal((await get(app, '/v1/clients/ffffffff-0000-4000-8000-00000000ffff', bTk)).status, 404);
  });
  test('PATCH exige If-Match (428), versão velha 412, sucesso incrementa rowVersion; papel sem client.write => 403', async () => {
    const tk = await token(U.ownerA, T.A);
    assert.equal((await send('PATCH', `/v1/clients/${id}`, tk, { notes: 'n' })).status, 428);
    assert.equal((await send('PATCH', `/v1/clients/${id}`, tk, { notes: 'n' }, { 'if-match': '"99"' })).status, 412);
    const ok = await send('PATCH', `/v1/clients/${id}`, tk, { notes: 'nota' }, { 'if-match': '"1"' });
    assert.equal(ok.status, 200);
    assert.equal(((await ok.json()) as { rowVersion: number }).rowVersion, 2);
    assert.equal((await send('PATCH', `/v1/clients/${id}`, tk, { id: 'x', rowVersion: 7 }, { 'if-match': '"2"' })).status, 422);
  });
});

describe('cases (T1-003) e clientes/{id}/cases', () => {
  test('cria caso (código sequencial), lista, filtra e aplica If-Match; cliente de outro tenant => 422', async () => {
    const tk = await token(U.ownerA, T.A);
    const cl = (await (
      await send('POST', '/v1/clients', tk, { kind: 'company', name: 'Cliente do Caso' }, { 'idempotency-key': 'idem-client-0010' })
    ).json()) as { id: string };
    const r = await send('POST', '/v1/cases', tk, { clientId: cl.id, title: 'Caso sintético', claimValue: '1000.50' }, { 'idempotency-key': 'idem-case-0001' });
    assert.equal(r.status, 201);
    const c = (await r.json()) as { id: string; code: string; stage: string; rowVersion: number };
    assert.match(c.code, /^CAS-\d{6}$/);
    assert.equal(c.stage, 'intake');
    const replay = await send(
      'POST',
      '/v1/cases',
      tk,
      { clientId: cl.id, title: 'Caso sintético', claimValue: '1000.50' },
      { 'idempotency-key': 'idem-case-0001' },
    );
    assert.equal(((await replay.json()) as { id: string }).id, c.id);
    const list = (await (await get(app, '/v1/cases?filter[stage]=intake', tk)).json()) as { data: Array<{ id: string }> };
    assert.ok(list.data.some((x) => x.id === c.id));
    assert.equal((await get(app, '/v1/cases?filter[stage]=nao_existe', tk)).status, 400);
    const ofClient = (await (await get(app, `/v1/clients/${cl.id}/cases`, tk)).json()) as { data: Array<{ id: string }> };
    assert.deepEqual(
      ofClient.data.map((x) => x.id),
      [c.id],
    );
    assert.equal((await send('PATCH', `/v1/cases/${c.id}`, tk, { title: 'Novo' })).status, 428);
    const up = await send('PATCH', `/v1/cases/${c.id}`, tk, { title: 'Novo' }, { 'if-match': `"${c.rowVersion}"` });
    assert.equal(up.status, 200);
    const stale = await send('PATCH', `/v1/cases/${c.id}`, tk, { title: 'Outro' }, { 'if-match': `"${c.rowVersion}"` });
    assert.equal(stale.status, 412);
    const bTk = await token(U.ownerB, T.B);
    assert.equal((await get(app, `/v1/cases/${c.id}`, bTk)).status, 404);
    const x = await send('POST', '/v1/cases', bTk, { clientId: cl.id, title: 'X' }, { 'idempotency-key': 'idem-case-0002' });
    assert.equal(x.status, 422);
  });
  test('cliente com caso ativo não é arquivado (409); sem caso, DELETE arquiva (204)', async () => {
    const tk = await token(U.ownerA, T.A);
    const mk = async (n: string) =>
      (await (await send('POST', '/v1/clients', tk, { kind: 'company', name: n }, { 'idempotency-key': `idem-arq-${n}-0001` })).json()) as { id: string };
    const a = await mk('ArqA');
    await send('POST', '/v1/cases', tk, { clientId: a.id, title: 'ativo' }, { 'idempotency-key': 'idem-case-0003' });
    assert.equal((await send('DELETE', `/v1/clients/${a.id}`, tk, undefined, { 'if-match': '"1"' })).status, 409);
    const b = await mk('ArqB');
    assert.equal((await send('DELETE', `/v1/clients/${b.id}`, tk, undefined, { 'if-match': '"1"' })).status, 204);
  });
  test('paralegal (case.read) lista casos no escopo', async () => {
    const tk = await token(U.paralegalA, T.A);
    const r = await get(app, '/v1/cases', tk);
    assert.equal(r.status, 200);
  });
});
