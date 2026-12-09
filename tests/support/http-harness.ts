// Harness HTTP + Postgres REAL para testes de integração (Nest completo, JWT ES256 de teste, doubles de Storage/OCR/LLM). Dados sintéticos.
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { InMemoryObjectStorage } from '../../src/modules/documents/storage.double';
import { OBJECT_STORAGE } from '../../src/modules/documents/storage.port';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { DatabaseModule } from '../../src/shared/database.module';
import { configureApp, HttpOptions } from '../../src/shared/http';
import { createTestDb, LOGINS, seedFixtures, T, TestDb, U } from './pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';

export interface Harness {
  db: TestDb;
  app: INestApplication;
  storage: InMemoryObjectStorage;
  tokens: { owner: string; lawyer: string; paralegal: string; ownerB: string };
  token(sub: string, tenant: string): Promise<string>;
  url(p: string): string;
  send(method: string, p: string, tk: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  post(p: string, tk: string, body?: unknown, h?: Record<string, string>): Promise<Response>;
  get(p: string, tk: string): Promise<Response>;
  /** ETag atual de uma versão de minuta (W/"<versionNo>"), para If-Match */
  etag(versionId: string, tk: string): Promise<string>;
  /** POST submit-review com o If-Match lido da versão (S5) */
  submit(versionId: string, tk: string): Promise<Response>;
  close(): Promise<void>;
}
export const J = async <T>(r: Response): Promise<T> => (await r.json()) as T;
export const etag = (v: number) => ({ 'if-match': `"${v}"` });

export async function startHarness(opts: { http?: HttpOptions; extraImports?: Type[] } = {}): Promise<Harness> {
  const kp = await generateKeyPair('ES256', { extractable: true });
  const priv = kp.privateKey as CryptoKey;
  const pub = await exportJWK(kp.publicKey);
  const db = await createTestDb();
  await seedFixtures(db.admin);
  const mod = await Test.createTestingModule({
    imports: [
      DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
      TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD)),
      DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
      AppModule,
      ...(opts.extraImports ?? []),
    ],
  }).compile();
  const app = mod.createNestApplication({ logger: false });
  configureApp(app, { rateLimitPerMin: 0, ...opts.http });
  await app.listen(0);
  const token = (sub: string, tenant: string) =>
    new SignJWT({ app_metadata: { tenant_id: tenant } })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setSubject(sub)
      .setIssuer(ISS)
      .setAudience(AUD)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(priv);
  const url = (p: string) => `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}${p}`;
  let n = 0;
  const send: Harness['send'] = (method, p, tk, body, headers = {}) =>
    fetch(url(p), {
      method,
      headers: { authorization: `Bearer ${tk}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const post: Harness['post'] = (p, tk, body, h = {}) =>
    send('POST', p, tk, body ?? {}, { 'idempotency-key': `idem-h-${String(++n).padStart(6, '0')}-${randomBytes(3).toString('hex')}`, ...h });
  return {
    db,
    app,
    storage: app.get(OBJECT_STORAGE, { strict: false }) as InMemoryObjectStorage,
    tokens: {
      owner: await token(U.ownerA, T.A),
      lawyer: await token(U.lawyerA, T.A),
      paralegal: await token(U.paralegalA, T.A),
      ownerB: await token(U.ownerB, T.B),
    },
    token,
    url,
    send,
    post,
    get: (p, tk) => send('GET', p, tk),
    etag: async (id, tk) => (await send('GET', `/v1/draft-versions/${id}`, tk)).headers.get('etag') ?? '',
    submit: async (id, tk) =>
      post(`/v1/draft-versions/${id}/submit-review`, tk, {}, { 'if-match': (await send('GET', `/v1/draft-versions/${id}`, tk)).headers.get('etag') ?? '' }),
    close: async () => {
      await app.close();
      await db.dispose();
    },
  };
}
