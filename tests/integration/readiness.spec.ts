// Integração HTTP + Postgres REAL: EP-CAS-013 GET /v1/cases/{caseId}/readiness (RI-6, ADR-019, T2-015). Dados sintéticos.
// Leitura do índice persistido (fórmula versionada, "n de m", itens que faltam); 404 idêntico para caso de outro tenant (RI-7).
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { DatabaseModule } from '../../src/shared/database.module';
import { configureApp } from '../../src/shared/http';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { createTestDb, LOGINS, P1, seedFixtures, T, TestDb, U } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
let db: TestDb;
let priv: CryptoKey;
let app: INestApplication;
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
const get = (p: string, tk: string) => fetch(url(p), { headers: { authorization: `Bearer ${tk}` } });

let owner: string, ownerB: string;
before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey as CryptoKey;
  const pub = await exportJWK(kp.publicKey);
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
  owner = await token(U.ownerA, T.A);
  ownerB = await token(U.ownerB, T.B);
});
after(async () => {
  await app.close();
  await db.dispose();
});

type Report = {
  caseId: string;
  pct: string;
  formulaVersion: number;
  stepsCounted: number;
  stepsCompleted: number;
  computedAt: string | null;
  missingItems: Array<{ part: string; completed: number; counted: number }>;
};

describe('EP-CAS-013: Índice de Preparação', () => {
  test('200 com fórmula versionada, n de m e o que falta (seed: 2 de 4)', async () => {
    const r = await get(`/v1/cases/${P1.A.kase}/readiness`, owner);
    assert.equal(r.status, 200);
    const b = (await r.json()) as Report;
    assert.equal(b.caseId, P1.A.kase);
    assert.equal(b.pct, '50.00');
    assert.equal(b.formulaVersion, 1);
    assert.equal(b.stepsCounted, 4);
    assert.equal(b.stepsCompleted, 2);
    assert.match(b.computedAt ?? '', /Z$/);
    assert.deepEqual(b.missingItems.map((m) => m.part).sort(), ['documents', 'facts']);
  });

  test('caso de outro tenant: 404 idêntico ao inexistente', async () => {
    const other = await get(`/v1/cases/${P1.A.kase}/readiness`, ownerB);
    const none = await get(`/v1/cases/00000000-0000-4000-8000-0000000000ff/readiness`, ownerB);
    assert.equal(other.status, 404);
    assert.equal(none.status, 404);
    const strip = (x: Record<string, unknown>) => ({ ...x, requestId: undefined, instance: undefined });
    assert.deepEqual(strip((await other.json()) as Record<string, unknown>), strip((await none.json()) as Record<string, unknown>));
  });

  test('sem token: 401', async () => {
    assert.equal((await fetch(url(`/v1/cases/${P1.A.kase}/readiness`))).status, 401);
  });
});
