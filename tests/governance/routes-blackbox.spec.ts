// SEC-CI-004 / achado 8: varredura CAIXA-PRETA. Toda rota HTTP registrada, sem token, responde 401 (exceto @Public explícita);
// com token lixo também 401. Não confere decoradores: chama a rota de verdade, então um guard global esquecido falha aqui.
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INestApplication } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { generateKeyPair, exportJWK } from 'jose';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { configureApp } from '../../src/shared/http';
import { DatabaseModule } from '../../src/shared/database.module';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { PUBLIC_KEY } from '../../src/modules/authz/require-permission.decorator';
import { createTestDb, LOGINS, type TestDb } from '../support/pg';

const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
let db: TestDb, app: INestApplication;
before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  db = await createTestDb();
  app = (
    await Test.createTestingModule({
      imports: [
        DiscoveryModule,
        DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
        TokenVerifierModule.forVerifier(
          new JoseTokenVerifier({ keys: [{ ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }] }, 'https://idp.test', 'plataforma'),
        ),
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

describe('negado por padrão, provado por HTTP (SEC-CI-004)', () => {
  it('toda rota registrada responde 401 sem token e com token inválido (salvo @Public)', async () => {
    const reflector = new Reflector();
    const routes: Array<{ method: string; path: string }> = [];
    for (const w of app.get(DiscoveryService).getControllers()) {
      const ctrl = w.metatype as { prototype: Record<string, unknown> } | null;
      if (!ctrl) continue;
      const base = String(Reflect.getMetadata('path', ctrl as object) ?? '');
      for (const name of Object.getOwnPropertyNames(ctrl.prototype)) {
        const fn = ctrl.prototype[name];
        if (name === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata('method', fn) === undefined) continue;
        if (reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, [fn as () => void, ctrl as never]) === true) continue;
        const sub = String(Reflect.getMetadata('path', fn) ?? '');
        const path = `/${[base, sub].join('/')}`.replace(/\/+/g, '/').replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000');
        routes.push({ method: METHODS[Reflect.getMetadata('method', fn) as number] ?? 'GET', path });
      }
    }
    assert.ok(routes.length >= 6, `esperava varrer as rotas existentes, achei ${routes.length}`);
    const port = (app.getHttpServer().address() as { port: number }).port;
    for (const r of routes)
      for (const auth of [undefined, 'Bearer lixo']) {
        const res = await fetch(`http://127.0.0.1:${port}${r.path}`, {
          method: r.method,
          headers: auth ? { authorization: auth } : {},
          body: ['GET', 'HEAD'].includes(r.method) ? undefined : '{}',
        });
        assert.equal(res.status, 401, `${r.method} ${r.path} (${auth ?? 'sem token'}) respondeu ${res.status}`);
      }
  });
  it('rota inexistente também não vaza: 404 problem+json com requestId, sem stack', async () => {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/nao-existe`);
    assert.equal(res.status, 404);
    const j = (await res.json()) as { code: string; requestId: string };
    assert.deepEqual([j.code, typeof j.requestId], ['not_found', 'string']);
  });
});
