// Teste de contrato mínimo (QLT-TST-005): as rotas implementadas respondem conforme contracts/openapi/v1.yaml (somente leitura).
// Rotas: GET /v1/session, /v1/tenant, /v1/members, /v1/members/{memberId}, /v1/audit/events, /v1/audit/seals.
// Dois níveis:
//  (1) CONFORMIDADE exigida (falha o CI): status previstos no contrato, tipo de mídia (application/json e application/problem+json),
//      campos RFC 9457 que o código já devolve, 404 idêntico entre "outro tenant" e "inexistente" (REQ-API-032), RI-5 (sem before/after na trilha).
//  (2) DIVERGÊNCIAS CONHECIDAS (PEND-V-58): catraca. O contrato é de outro dono e NÃO é ajustado aqui; o código ainda não o cumpre.
//      O teste falha se a lista mudar (nova divergência OU divergência corrigida => atualizar a lista e a pendência).
import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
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
import { validate, type Schema } from '../support/json-schema-lite';
import { createTestDb, LOGINS, M, P1, seedFixtures, T, U, type TestDb } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
const ROOT = join(__dirname, '..', '..', '..');
const KNOWN = join(ROOT, 'tests', 'contract', 'known-divergences.json'); // registradas em PEND-V-58
const OPS = [
  'GET /v1/session',
  'GET /v1/tenant',
  'GET /v1/members',
  'GET /v1/members/{memberId}',
  'GET /v1/audit/events',
  'GET /v1/audit/seals',
  'GET /v1/clients',
  'GET /v1/clients/{clientId}',
  'GET /v1/clients/{clientId}/cases',
  'GET /v1/cases',
  'GET /v1/cases/{caseId}',
  'GET /v1/tenant/settings',
  'GET /v1/cases/{caseId}/members',
  'GET /v1/cases/{caseId}/summary',
  'GET /v1/cases/{caseId}/parties',
  'GET /v1/tasks',
  'GET /v1/cases/{caseId}/tasks',
  'GET /v1/cases/{caseId}/internal-deadlines',
  'GET /v1/cases/{caseId}/procedural-deadlines',
  'GET /v1/deadlines/upcoming',
  'GET /v1/cases/{caseId}/documents',
  'GET /v1/documents/{documentId}',
  'GET /v1/document-versions/{versionId}',
  'GET /v1/notifications',
  'GET /v1/notification-preferences',
  'GET /v1/cases/{caseId}/fee-agreements',
  'GET /v1/cases/{caseId}/installments',
  'GET /v1/finance/receivables',
  'GET /v1/cases/{caseId}/readiness',
];

interface ContractResponse {
  contentTypes: string[];
  headers: string[];
  schema: Schema | null;
}
interface ContractOp {
  operationId: string;
  responses: Record<string, ContractResponse>;
  parameters: Array<{ name: string; in: string; required?: boolean }>;
}
const contract = JSON.parse(
  execFileSync('python3', ['-I', join(ROOT, 'tests', 'contract', 'dump_contract.py'), join(ROOT, 'contracts', 'openapi', 'v1.yaml'), ...OPS], {
    encoding: 'utf8',
  }),
) as Record<string, ContractOp>;

let db: TestDb, app: INestApplication, priv: CryptoKey, pub: JsonWebKey;
const tokenFor = (sub: string, tenant: string) =>
  new SignJWT({ app_metadata: { tenant_id: tenant } })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub)
    .setIssuer(ISS)
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(priv);
const call = async (path: string, token?: string) => {
  const port = (app.getHttpServer().address() as { port: number }).port;
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const text = await r.text();
  return {
    status: r.status,
    type: r.headers.get('content-type') ?? '',
    requestIdHeader: r.headers.get('x-request-id'),
    etag: r.headers.get('etag'),
    body: text ? (JSON.parse(text) as unknown) : null,
  };
};

before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey as CryptoKey;
  pub = await exportJWK(kp.publicKey);
  db = await createTestDb();
  await seedFixtures(db.admin);
  app = (
    await Test.createTestingModule({
      imports: [
        DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
        TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD)),
        DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
        AppModule,
      ],
    }).compile()
  ).createNestApplication({ logger: false });
  configureApp(app);
  await app.listen(0);
});
after(async () => {
  await app.close();
  await db.dispose();
});

const MISSING = 'ffffffff-0000-4000-8000-00000000ffff';
const scenarios = async () => {
  const owner = await tokenFor(U.ownerA, T.A);
  const paralegal = await tokenFor(U.paralegalA, T.A);
  return [
    { op: 'GET /v1/session', path: '/v1/session', token: owner, want: 200 },
    { op: 'GET /v1/session', path: '/v1/session', token: undefined, want: 401 },
    { op: 'GET /v1/tenant', path: '/v1/tenant', token: owner, want: 200 },
    { op: 'GET /v1/tenant', path: '/v1/tenant', token: undefined, want: 401 },
    { op: 'GET /v1/members', path: '/v1/members', token: owner, want: 200 },
    { op: 'GET /v1/members', path: '/v1/members', token: undefined, want: 401 },
    { op: 'GET /v1/members/{memberId}', path: `/v1/members/${M.lawyerA}`, token: owner, want: 200 },
    { op: 'GET /v1/members/{memberId}', path: `/v1/members/${MISSING}`, token: owner, want: 404 },
    { op: 'GET /v1/members/{memberId}', path: '/v1/members/nao-e-uuid', token: owner, want: 400 },
    { op: 'GET /v1/members/{memberId}', path: `/v1/members/${M.lawyerA}`, token: undefined, want: 401 },
    { op: 'GET /v1/audit/events', path: '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', token: owner, want: 200 },
    { op: 'GET /v1/audit/events', path: '/v1/audit/events', token: owner, want: 400 },
    {
      op: 'GET /v1/audit/events',
      path: '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z',
      token: paralegal,
      want: 403,
    },
    {
      op: 'GET /v1/audit/events',
      path: '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z',
      token: undefined,
      want: 401,
    },
    { op: 'GET /v1/audit/seals', path: '/v1/audit/seals', token: owner, want: 200 },
    { op: 'GET /v1/audit/seals', path: '/v1/audit/seals', token: paralegal, want: 403 },
    { op: 'GET /v1/audit/seals', path: '/v1/audit/seals', token: undefined, want: 401 },
    { op: 'GET /v1/audit/seals', path: '/v1/audit/seals?limit=0', token: owner, want: 400 },
    { op: 'GET /v1/clients', path: '/v1/clients', token: owner, want: 200 },
    { op: 'GET /v1/clients', path: '/v1/clients?limit=0', token: owner, want: 400 },
    { op: 'GET /v1/clients', path: '/v1/clients', token: undefined, want: 401 },
    { op: 'GET /v1/clients/{clientId}', path: `/v1/clients/${P1.A.client}`, token: owner, want: 200 },
    { op: 'GET /v1/clients/{clientId}', path: `/v1/clients/${P1.B.client}`, token: owner, want: 404 },
    { op: 'GET /v1/clients/{clientId}', path: `/v1/clients/${P1.A.client}`, token: undefined, want: 401 },
    { op: 'GET /v1/clients/{clientId}/cases', path: `/v1/clients/${P1.A.client}/cases`, token: owner, want: 200 },
    { op: 'GET /v1/clients/{clientId}/cases', path: `/v1/clients/${P1.A.client}/cases`, token: undefined, want: 401 },
    { op: 'GET /v1/cases', path: '/v1/cases', token: owner, want: 200 },
    { op: 'GET /v1/cases', path: '/v1/cases', token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}', path: `/v1/cases/${P1.A.kase}`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}', path: `/v1/cases/${P1.B.kase}`, token: owner, want: 404 },
    { op: 'GET /v1/cases/{caseId}', path: `/v1/cases/${P1.A.kase}`, token: undefined, want: 401 },
    { op: 'GET /v1/tenant/settings', path: `/v1/tenant/settings`, token: owner, want: 200 },
    { op: 'GET /v1/tenant/settings', path: `/v1/tenant/settings`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/members', path: `/v1/cases/${P1.A.kase}/members`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/members', path: `/v1/cases/${P1.A.kase}/members`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/summary', path: `/v1/cases/${P1.A.kase}/summary`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/readiness', path: `/v1/cases/${P1.A.kase}/readiness`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/readiness', path: `/v1/cases/${P1.B.kase}/readiness`, token: owner, want: 404 },
    { op: 'GET /v1/cases/{caseId}/readiness', path: `/v1/cases/${P1.A.kase}/readiness`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/summary', path: `/v1/cases/${P1.A.kase}/summary`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/parties', path: `/v1/cases/${P1.A.kase}/parties`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/parties', path: `/v1/cases/${P1.A.kase}/parties`, token: undefined, want: 401 },
    { op: 'GET /v1/tasks', path: `/v1/tasks`, token: owner, want: 200 },
    { op: 'GET /v1/tasks', path: `/v1/tasks`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/tasks', path: `/v1/cases/${P1.A.kase}/tasks`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/tasks', path: `/v1/cases/${P1.A.kase}/tasks`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/internal-deadlines', path: `/v1/cases/${P1.A.kase}/internal-deadlines`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/internal-deadlines', path: `/v1/cases/${P1.A.kase}/internal-deadlines`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/procedural-deadlines', path: `/v1/cases/${P1.A.kase}/procedural-deadlines`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/procedural-deadlines', path: `/v1/cases/${P1.A.kase}/procedural-deadlines`, token: undefined, want: 401 },
    { op: 'GET /v1/deadlines/upcoming', path: `/v1/deadlines/upcoming`, token: owner, want: 200 },
    { op: 'GET /v1/deadlines/upcoming', path: `/v1/deadlines/upcoming`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/documents', path: `/v1/cases/${P1.A.kase}/documents`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/documents', path: `/v1/cases/${P1.A.kase}/documents`, token: undefined, want: 401 },
    { op: 'GET /v1/documents/{documentId}', path: `/v1/documents/${P1.A.doc}`, token: owner, want: 200 },
    { op: 'GET /v1/documents/{documentId}', path: `/v1/documents/${P1.A.doc}`, token: undefined, want: 401 },
    { op: 'GET /v1/document-versions/{versionId}', path: `/v1/document-versions/${P1.A.ver}`, token: owner, want: 200 },
    { op: 'GET /v1/document-versions/{versionId}', path: `/v1/document-versions/${P1.A.ver}`, token: undefined, want: 401 },
    { op: 'GET /v1/notifications', path: `/v1/notifications`, token: owner, want: 200 },
    { op: 'GET /v1/notifications', path: `/v1/notifications`, token: undefined, want: 401 },
    { op: 'GET /v1/notification-preferences', path: `/v1/notification-preferences`, token: owner, want: 200 },
    { op: 'GET /v1/notification-preferences', path: `/v1/notification-preferences`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/fee-agreements', path: `/v1/cases/${P1.A.kase}/fee-agreements`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/fee-agreements', path: `/v1/cases/${P1.A.kase}/fee-agreements`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/installments', path: `/v1/cases/${P1.A.kase}/installments`, token: owner, want: 200 },
    { op: 'GET /v1/cases/{caseId}/installments', path: `/v1/cases/${P1.A.kase}/installments`, token: undefined, want: 401 },
    { op: 'GET /v1/finance/receivables', path: `/v1/finance/receivables`, token: owner, want: 200 },
    { op: 'GET /v1/finance/receivables', path: `/v1/finance/receivables`, token: undefined, want: 401 },
    { op: 'GET /v1/cases/{caseId}/parties', path: `/v1/cases/${P1.B.kase}/parties`, token: owner, want: 404 },
    { op: 'GET /v1/documents/{documentId}', path: `/v1/documents/${P1.B.doc}`, token: owner, want: 404 },
    { op: 'GET /v1/cases/{caseId}/fee-agreements', path: `/v1/cases/${P1.A.kase}/fee-agreements`, token: paralegal, want: 403 },
  ];
};

describe('conformidade exigida (status, mídia, RFC 9457, 404 idêntico)', () => {
  it('o contrato declara as operações e os status exercitados', () => {
    assert.deepEqual(Object.keys(contract).sort(), [...OPS].sort());
    for (const op of Object.values(contract)) for (const s of ['200', '401', '403']) assert.ok(s in op.responses, `${op.operationId} sem ${s}`);
  });
  it('cada resposta real usa um status DECLARADO no contrato, com o tipo de mídia declarado', async () => {
    for (const s of await scenarios()) {
      const r = await call(s.path, s.token);
      const declared = contract[s.op]!.responses[String(r.status)];
      assert.equal(r.status, s.want, `${s.op} ${s.path}`);
      assert.ok(declared, `${s.op}: status ${r.status} não declarado no contrato`);
      assert.ok(
        declared.contentTypes.some((c) => r.type.startsWith(c)),
        `${s.op} ${r.status}: mídia "${r.type}" fora de ${declared.contentTypes.join(',')}`,
      );
    }
  });
  it('erros trazem os campos RFC 9457 que o código já devolve (type, title, status, code) e coerentes com o status', async () => {
    for (const s of (await scenarios()).filter((x) => x.want >= 400)) {
      const r = await call(s.path, s.token);
      const p = r.body as Record<string, unknown>;
      for (const f of ['type', 'title', 'status', 'code']) assert.ok(f in p, `${s.op} ${s.want}: falta ${f}`);
      assert.equal(p['status'], r.status);
      assert.equal(typeof p['type'], 'string');
    }
  });
  it('404: objeto de OUTRO tenant e objeto inexistente são indistinguíveis (REQ-API-032, ARQ-CI-004)', async () => {
    const tk = await tokenFor(U.ownerA, T.A);
    const other = await call(`/v1/members/${M.ownerB}`, tk);
    const none = await call(`/v1/members/${MISSING}`, tk);
    assert.equal(other.status, 404);
    const strip = (x: unknown) => ({ ...(x as object), requestId: undefined });
    assert.deepEqual([other.status, other.type, strip(other.body)], [none.status, none.type, strip(none.body)]);
  });
  it('trilha não expõe before/after (RI-5; contrato AuditEvent não os inclui)', async () => {
    const r = await call('/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z', await tokenFor(U.ownerA, T.A));
    const rows = (r.body as { data: Array<Record<string, unknown>> }).data;
    assert.ok(rows.length > 0);
    for (const x of rows) for (const k of ['before_data', 'after_data', 'beforeData', 'afterData']) assert.ok(!(k in x));
  });
});

describe('DIVERGÊNCIAS CONHECIDAS código x contrato (PEND-V-58): catraca; contrato NÃO é alterado aqui', () => {
  it('a lista de divergências é exatamente a registrada', async () => {
    const found = new Set<string>();
    const add = (op: string, msg: string) => found.add(`${op}: ${msg}`);
    const owner = await tokenFor(U.ownerA, T.A);
    const ok: Array<[string, string]> = [
      ['GET /v1/session', '/v1/session'],
      ['GET /v1/tenant', '/v1/tenant'],
      ['GET /v1/members', '/v1/members'],
      ['GET /v1/members/{memberId}', `/v1/members/${M.lawyerA}`],
      ['GET /v1/audit/events', '/v1/audit/events?filter%5Bfrom%5D=2020-01-01T00:00:00Z&filter%5Bto%5D=2100-01-01T00:00:00Z'],
      ['GET /v1/audit/seals', '/v1/audit/seals'],
      ['GET /v1/clients', '/v1/clients'],
      ['GET /v1/clients/{clientId}', `/v1/clients/${P1.A.client}`],
      ['GET /v1/clients/{clientId}/cases', `/v1/clients/${P1.A.client}/cases`],
      ['GET /v1/cases', '/v1/cases'],
      ['GET /v1/cases/{caseId}', `/v1/cases/${P1.A.kase}`],
      ['GET /v1/tenant/settings', `/v1/tenant/settings`],
      ['GET /v1/cases/{caseId}/members', `/v1/cases/${P1.A.kase}/members`],
      ['GET /v1/cases/{caseId}/summary', `/v1/cases/${P1.A.kase}/summary`],
      ['GET /v1/cases/{caseId}/parties', `/v1/cases/${P1.A.kase}/parties`],
      ['GET /v1/tasks', `/v1/tasks`],
      ['GET /v1/cases/{caseId}/tasks', `/v1/cases/${P1.A.kase}/tasks`],
      ['GET /v1/cases/{caseId}/internal-deadlines', `/v1/cases/${P1.A.kase}/internal-deadlines`],
      ['GET /v1/cases/{caseId}/procedural-deadlines', `/v1/cases/${P1.A.kase}/procedural-deadlines`],
      ['GET /v1/deadlines/upcoming', `/v1/deadlines/upcoming`],
      ['GET /v1/cases/{caseId}/documents', `/v1/cases/${P1.A.kase}/documents`],
      ['GET /v1/documents/{documentId}', `/v1/documents/${P1.A.doc}`],
      ['GET /v1/document-versions/{versionId}', `/v1/document-versions/${P1.A.ver}`],
      ['GET /v1/notifications', `/v1/notifications`],
      ['GET /v1/notification-preferences', `/v1/notification-preferences`],
      ['GET /v1/cases/{caseId}/fee-agreements', `/v1/cases/${P1.A.kase}/fee-agreements`],
      ['GET /v1/cases/{caseId}/installments', `/v1/cases/${P1.A.kase}/installments`],
      ['GET /v1/finance/receivables', `/v1/finance/receivables`],
    ];
    for (const [op, path] of ok) {
      const r = await call(path, owner);
      const c = contract[op]!.responses['200']!;
      for (const v of validate(r.body, c.schema)) add(op, `200 ${v.replace(/\[\d+\]/g, '[]')}`);
      if (c.headers.includes('X-Request-Id') && !r.requestIdHeader) add(op, '200 sem cabeçalho X-Request-Id');
      if (c.headers.includes('ETag') && !r.etag) add(op, '200 sem cabeçalho ETag');
    }
    const problem = contract['GET /v1/session']!.responses['401']!.schema;
    for (const s of (await scenarios()).filter((x) => x.want >= 400)) {
      const r = await call(s.path, s.token);
      for (const v of validate(r.body, problem)) add(s.op, `${s.want} problem+json ${v}`);
      if (!r.requestIdHeader) add(s.op, `${s.want} sem cabeçalho X-Request-Id`);
      const code = (r.body as { code?: string }).code;
      if (s.want === 403 && code !== 'permission_denied') add(s.op, `403 code="${code}", contrato: permission_denied`);
    }
    const required = contract['GET /v1/audit/events']!.parameters.filter((p) => p.required && p.in === 'query').map((p) => p.name);
    const semJanela = await call('/v1/audit/events', owner);
    if (semJanela.status !== 400 && required.length > 0)
      add('GET /v1/audit/events', `aceita requisição sem ${required.join(' e ')} (janela obrigatória, REQ-API-056)`);
    const atual = [...found].sort();
    if (process.env['UPDATE_DIVERGENCES'] === '1') writeFileSync(KNOWN, `${JSON.stringify(atual, null, 2)}\n`);
    const esperado = (JSON.parse(readFileSync(KNOWN, 'utf8')) as string[]).sort();
    assert.deepEqual(atual, esperado, 'divergências mudaram: se foi correção, regenerar com UPDATE_DIVERGENCES=1 e atualizar PEND-V-58');
  });
});
