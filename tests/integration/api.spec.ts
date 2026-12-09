// Integração HTTP + Postgres REAL (sem mock de banco). REQ-API-007, ARQ-CI-004/011/013, SEC-CI-001, EP-AUTH-001, EP-TEN-001, EP-MEM-001/002, EP-AUD-001.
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
import { DbPolicyService } from '../../src/modules/authz/policy.service';
import { DB, RequestContext } from '../../src/shared/request-context';
import { createTestDb, LOGINS, M, seedFixtures, sealFixtures, T, TestDb, U } from '../support/pg';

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

describe('autenticação (EP-AUTH-001)', () => {
  test('sem token, token lixo, expirado e alg=none => 401 problem+json', async () => {
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: U.ownerA, iss: ISS, aud: AUD, exp: 9999999999, app_metadata: { tenant_id: T.A } })).toString('base64url')}.`;
    for (const tk of [undefined, 'lixo', await token(U.ownerA, T.A, { exp: '-1m' }), none]) {
      const r = await get(app, '/v1/session', tk);
      assert.equal(r.status, 401);
      assert.match(r.headers.get('content-type') ?? '', /application\/problem\+json/);
    }
  });
  test('sessão devolve o tenant do TOKEN e o papel do BANCO', async () => {
    const r = await get(app, '/v1/session', await token(U.ownerA, T.A));
    assert.equal(r.status, 200);
    const j = (await r.json()) as {
      tenant: { id: string };
      role: string;
      membership: { id: string };
      user: { id: string; email: string };
      permissions: string[];
    };
    assert.deepEqual([j.tenant.id, j.role, j.membership.id, j.user.id], [T.A, 'owner', M.ownerA, U.ownerA]);
    assert.ok(j.permissions.includes('audit.read') && j.permissions.includes('member.manage'));
    assert.match(r.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
  });
});

describe('tenant derivado do token (REQ-API-007, ARQ-TEN-002)', () => {
  test('cabeçalho/query/user_metadata com outro tenant são ignorados', async () => {
    const tk = await token(U.ownerA, T.A, { user_metadata: { tenant_id: T.B } });
    const r = await get(app, `/v1/tenant?tenant_id=${T.B}`, tk, { 'x-tenant-id': T.B });
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { id: string }).id, T.A);
  });
  test('usuário do tenant A com token apontando para B => 403 (sem vínculo)', async () => {
    assert.equal((await get(app, '/v1/tenant', await token(U.ownerA, T.B))).status, 403);
  });
  test('token sem tenant => 403 permission_denied', async () => {
    const r = await get(app, '/v1/tenant', await token(U.ownerA, null));
    assert.equal(r.status, 403);
    assert.equal(((await r.json()) as { code: string }).code, 'permission_denied');
  });
  test('membro de A não vê membro de B: 404 idêntico ao inexistente (IDOR, ARQ-CI-004)', async () => {
    const tk = await token(U.ownerA, T.A);
    const other = await get(app, `/v1/members/${M.ownerB}`, tk);
    const none = await get(app, '/v1/members/ffffffff-0000-4000-8000-00000000ffff', tk);
    assert.equal(other.status, 404);
    assert.equal(none.status, 404);
    const strip = (x: unknown) => ({ ...(x as object), requestId: undefined });
    assert.deepEqual(strip(await other.json()), strip(await none.json()));
  });
  test('listagem contém só membros do tenant do token', async () => {
    const j = (await (await get(app, '/v1/members', await token(U.ownerA, T.A))).json()) as { data: Array<{ id: string }>; page: { hasMore: boolean } };
    assert.deepEqual(j.data.map((x) => x.id).sort(), [M.ownerA, M.lawyerA, M.paralegalA].sort());
    assert.equal(j.page.hasMore, false);
  });
  test('tenant suspenso não opera (achado 10): 403 idêntico ao de sem vínculo', async () => {
    await db.admin.query(`update app.tenants set status = 'suspended' where id = $1`, [T.C]);
    await db.admin.query(`update app.tenants set status = 'suspended' where id = $1`, [T.B]);
    const r = await get(app, '/v1/tenant', await token(U.ownerB, T.B));
    const sem = await get(app, '/v1/tenant', await token(U.ownerA, T.C));
    assert.equal(r.status, 403);
    assert.equal(sem.status, 403);
    const [pr, ps] = [(await r.json()) as { code: string; title: string }, (await sem.json()) as { code: string; title: string }];
    assert.deepEqual([pr.code, pr.title], [ps.code, ps.title]);
    await db.admin.query(`update app.tenants set status = 'active' where id = any($1)`, [[T.B, T.C]]);
  });
});

describe('autorização (MOD-02) e auditoria (MOD-03)', () => {
  test('paralegal sem audit.read => 403 e permission.denied auditado sem conteúdo', async () => {
    const r = await get(app, '/v1/audit/events', await token(U.paralegalA, T.A));
    assert.equal(r.status, 403);
    const ev = await db.admin.query(`select metadata from audit.events where tenant_id=$1 and action='permission.denied'`, [T.A]);
    assert.equal(ev.rowCount, 1);
    assert.deepEqual(ev.rows[0].metadata, { permission: 'audit.read' });
  });
  test('audit.read: owner lê (200, sem before/after), paralegal não', async () => {
    const ok = await get(app, '/v1/audit/events?limit=5&filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', await token(U.ownerA, T.A));
    assert.equal(ok.status, 200);
    const rows = ((await ok.json()) as { data: Array<Record<string, unknown>> }).data;
    assert.ok(rows.length > 0 && rows.length <= 5);
    for (const x of rows) {
      assert.ok(!('before_data' in x) && !('after_data' in x) && !('beforeData' in x) && !('afterData' in x));
      assert.match(String(x['rowHash']), /^[0-9a-f]{64}$/);
    }
    assert.equal(
      (await get(app, '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', await token(U.paralegalA, T.A))).status,
      403,
    );
    // REQ-API-056: sem janela => 400 invalid_filter
    const semJanela = await get(app, '/v1/audit/events', await token(U.ownerA, T.A));
    assert.equal(semJanela.status, 400);
    assert.equal(((await semJanela.json()) as { code: string }).code, 'invalid_filter');
  });
  test('trilha do tenant A só traz eventos de A', async () => {
    const rows = (
      (await (
        await get(app, '/v1/audit/events?limit=100&filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', await token(U.ownerA, T.A))
      ).json()) as { data: Array<{ id: number }> }
    ).data;
    const ids = rows.map((x) => String(x.id));
    const foreign = await db.admin.query(`select id::text from audit.events where tenant_id=$1`, [T.B]);
    for (const f of foreign.rows) assert.ok(!ids.includes(f.id));
  });
  test('IA/integração/cliente/sistema nunca passam pela política (RI-1, ARQ-CI-011)', async () => {
    const svc = new DbPolicyService(app.get(DB));
    const base: RequestContext = {
      tenantId: T.A,
      membershipId: null,
      role: null,
      kind: 'system',
      type: 'ai',
      userId: null,
      contactId: null,
      requestId: '11111111-1111-4111-8111-111111111111',
      ip: null,
    };
    for (const c of [
      base,
      { ...base, type: 'system' as const },
      { ...base, kind: 'client' as const, type: 'client' as const },
      { ...base, kind: 'staff' as const, type: 'integration' as const, role: 'owner' as const },
    ]) {
      assert.equal(await svc.can(c, 'audit.read'), false);
    }
    assert.equal(await svc.can({ ...base, kind: 'staff', type: 'user', role: 'owner', membershipId: M.ownerA, userId: U.ownerA }, 'audit.read'), true);
  });
});

describe('controle negativo da checagem de autorização (SEC-CI-012)', () => {
  const viewerDenied = async (a: INestApplication) =>
    (await get(a, '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', await token(U.paralegalA, T.A))).status === 403;
  test('com a política real o teste de negação passa; com política permissiva ele DETECTA a falha', async () => {
    assert.equal(await viewerDenied(app), true);
    const mutant = await boot({ can: async () => true });
    try {
      assert.equal(await viewerDenied(mutant), false, 'mutação não foi detectada');
    } finally {
      await mutant.close();
    }
  });
});

describe('selos da trilha (EP-AUD-003, T0-018, RI-5)', () => {
  type Seal = { sealNo: number; rowsCount: number; rowsHash: string; chainHash: string; sealedAt: string; anchoredAt: string | null };
  type Page = { data: Seal[]; page: { nextCursor: string | null; hasMore: boolean } };
  before(async () => {
    await sealFixtures(db.admin);
    // segundo selo do tenant A (novo evento por gatilho) para exercitar a paginação
    await db.admin.query(`update app.tenants set display_name = display_name || ' II' where id = $1`, [T.A]);
    await db.admin.query('select audit.seal_tenant($1)', [T.A]);
  });
  test('owner lê os selos do PRÓPRIO tenant no formato do contrato (data/page, camelCase), em ordem crescente', async () => {
    const r = await get(app, '/v1/audit/seals', await token(U.ownerA, T.A));
    assert.equal(r.status, 200);
    const j = (await r.json()) as Page;
    assert.deepEqual(
      j.data.map((x) => x.sealNo),
      [1, 2],
    );
    assert.deepEqual(j.page, { nextCursor: null, hasMore: false });
    for (const x of j.data) {
      assert.match(x.rowsHash, /^[0-9a-f]{64}$/);
      assert.match(x.chainHash, /^[0-9a-f]{64}$/);
      assert.ok(x.rowsCount > 0 && x.anchoredAt === null);
    }
    const foreign = await db.admin.query(`select encode(chain_hash,'hex') h from audit.seals where tenant_id=$1`, [T.B]);
    for (const f of foreign.rows) assert.ok(!j.data.some((x) => x.chainHash === f.h), 'selo de outro tenant vazou');
  });
  test('paginação por cursor opaco: limit=1 => hasMore e nextCursor; segunda página termina', async () => {
    const tk = await token(U.ownerA, T.A);
    const p1 = (await (await get(app, '/v1/audit/seals?limit=1', tk)).json()) as Page;
    assert.deepEqual([p1.data.length, p1.page.hasMore, p1.data[0]?.sealNo], [1, true, 1]);
    assert.ok(p1.page.nextCursor);
    const p2 = (await (await get(app, `/v1/audit/seals?limit=1&cursor=${encodeURIComponent(p1.page.nextCursor!)}`, tk)).json()) as Page;
    assert.deepEqual([p2.data.length, p2.page.hasMore, p2.data[0]?.sealNo], [1, false, 2]);
  });
  test('cursor/limit inválidos => 400 problem+json; paralegal sem audit.read => 403; sem token => 401', async () => {
    const tk = await token(U.ownerA, T.A);
    for (const q of ['cursor=lixo!!', 'limit=0', 'limit=abc', 'limit=1000', 'limit=101']) {
      const r = await get(app, `/v1/audit/seals?${q}`, tk);
      assert.equal(r.status, 400, q);
      assert.match(r.headers.get('content-type') ?? '', /application\/problem\+json/);
    }
    assert.equal((await get(app, '/v1/audit/seals', await token(U.paralegalA, T.A))).status, 403);
    assert.equal((await get(app, '/v1/audit/seals')).status, 401);
  });
});
