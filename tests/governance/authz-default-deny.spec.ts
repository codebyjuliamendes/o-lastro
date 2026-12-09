// RI-1 / ARQ-CI-011 / ARQ-CI-016 (parte existente na Fase 0): autorização NEGADA POR PADRÃO e ator não-humano nunca exerce permissão pela API.
// Sem banco: caminhos de decisão são exercitados nos próprios guards/serviço (a decisão de ator ocorre ANTES de qualquer consulta).
import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutionContext } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { DatabaseModule } from '../../src/shared/database.module';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { AUTHENTICATED_ONLY_KEY, PERMISSION_KEY, PORTAL_ONLY_KEY, PUBLIC_KEY } from '../../src/modules/authz/require-permission.decorator';
import { PermissionsGuard } from '../../src/modules/authz/permissions.guard';
import { DbPolicyService } from '../../src/modules/authz/policy.service';
import { Database } from '../../src/shared/database';
import type { RequestContext } from '../../src/shared/request-context';

process.env.PORTAL_LINK_SECRET ??= 'segredo-sintetico-de-teste-portal-0123456789abcdef';
const HTTP_METHOD_KEY = 'method'; // metadado do @Get/@Post... do Nest (RequestMapping)

const ctxBase: RequestContext = {
  tenantId: 'aaaaaaaa-0000-4000-8000-000000000000',
  membershipId: 'a1000000-0000-4000-8000-000000000001',
  role: 'owner',
  kind: 'staff',
  type: 'user',
  userId: 'a0000000-0000-4000-8000-000000000001',
  contactId: null,
  requestId: '00000000-0000-4000-8000-000000000001',
  ip: null,
};

describe('toda rota HTTP declara a autorização (negado por padrão)', () => {
  it('cada handler de cada controller tem @RequirePermission ou @AuthenticatedOnly', async () => {
    const mod = await Test.createTestingModule({
      imports: [
        DiscoveryModule,
        DatabaseModule.forPool(new Pool()),
        TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [] }, 'https://idp.test', 'plataforma')),
        DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
        AppModule,
      ],
    }).compile();
    const reflector = new Reflector();
    const unprotected: string[] = [];
    let handlers = 0;
    for (const w of mod.get(DiscoveryService).getControllers()) {
      const proto = w.metatype?.prototype as Record<string, unknown> | undefined;
      if (!proto) continue;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const fn = proto[name];
        if (name === 'constructor' || typeof fn !== 'function' || Reflect.getMetadata(HTTP_METHOD_KEY, fn) === undefined) continue;
        handlers++;
        const portalOnly = reflector.get<boolean | undefined>(PORTAL_ONLY_KEY, fn);
        const isPublic = reflector.get<boolean | undefined>(PUBLIC_KEY, fn);
        const base = String(Reflect.getMetadata('path', w.metatype as object) ?? '');
        // @PortalOnly só em /v1/portal/* (sessão de cliente); @Public só no resgate do link (AUTH-004).
        if (portalOnly) assert.ok(base.includes('portal'), `@PortalOnly fora do portal: ${w.metatype?.name}.${name}`);
        if (isPublic) assert.equal(name, 'redeem', `@Public inesperado: ${w.metatype?.name}.${name}`);
        const declared =
          reflector.get<string | undefined>(PERMISSION_KEY, fn) ?? reflector.get<boolean | undefined>(AUTHENTICATED_ONLY_KEY, fn) ?? portalOnly ?? isPublic;
        if (declared === undefined) unprotected.push(`${w.metatype?.name}.${name}`);
      }
    }
    assert.ok(handlers >= 5, `esperava descobrir as rotas da Fase 0, achei ${handlers}`);
    assert.deepEqual(unprotected, []);
    await mod.close();
  });

  it('PermissionsGuard recusa (403) handler sem declaração e não consulta o banco', async () => {
    let touched = false;
    const guard = new PermissionsGuard(new Reflector(), { can: () => ((touched = true), Promise.resolve(true)) }, {
      inContext: () => ((touched = true), Promise.reject(new Error('não deveria tocar o banco'))),
    } as unknown as Database);
    class Probe {
      undeclared(): void {}
    }
    const c = {
      getHandler: () => Probe.prototype.undeclared,
      getClass: () => Probe,
      switchToHttp: () => ({ getRequest: () => ({ ctx: ctxBase }) }),
    } as unknown as ExecutionContext;
    await assert.rejects(guard.canActivate(c), (e: { getStatus(): number }) => e.getStatus() === 403);
    assert.equal(touched, false);
  });
});

describe('ator que não é pessoa da equipe nunca exerce permissão pela API (RI-1, ARQ-CI-011)', () => {
  const noDb = { inContext: () => Promise.reject(new Error('o banco não pode ser consultado para esses atores')) } as unknown as Database;
  const svc = new DbPolicyService(noDb);
  const sensitive = ['member.manage', 'permission.manage', 'audit.read', 'tenant.manage', 'draft.approve', 'procedural_deadline.confirm', 'document.validate'];
  const actors: Array<[string, Partial<RequestContext>]> = [
    ['ai (system)', { kind: 'system', type: 'ai', membershipId: null, role: null }],
    ['ai com papel owner forjado', { kind: 'system', type: 'ai', role: 'owner' }],
    ['system', { kind: 'system', type: 'system', membershipId: null, role: null }],
    ['integration', { kind: 'staff', type: 'integration' }],
    ['client', { kind: 'client', type: 'client', membershipId: null, role: null }],
    ['staff sem papel', { role: null }],
  ];
  for (const [name, patch] of actors)
    it(`${name}: nega todas as permissões sensíveis, mesmo com papel owner`, async () => {
      for (const p of sensitive) assert.equal(await svc.can({ ...ctxBase, ...patch }, p), false, `${name} obteve ${p}`);
    });
});
