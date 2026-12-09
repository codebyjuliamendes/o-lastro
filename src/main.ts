import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { assertLoginRoles, createPool, createVerifierPool } from './shared/pool';
import type { JSONWebKeySet } from 'jose';
import { AppModule } from './app.module';
import { DatabaseModule } from './shared/database.module';
import { configureApp } from './shared/http';
import { JoseTokenVerifier } from './modules/identity-tenancy/jose-token-verifier';
import { AesDocumentVault } from './modules/clients/aes-document-vault';
import { DocumentVaultModule } from './modules/clients/document-vault.module';
import { TokenVerifierModule } from './modules/identity-tenancy/token-verifier.module';
import { assertNoDoubles, isProductionLike, requireNodeEnv } from './shared/production-guard';
import { doublePorts } from './runtime-ports';

// Falha fechada: sem chaves PÚBLICAS do IdP configuradas, não sobe (o IdP real é decisão pendente; nenhum segredo em arquivo).
async function main(): Promise<void> {
  requireNodeEnv(process.env['NODE_ENV']);
  const jwks = process.env['AUTH_JWKS_JSON'];
  const issuer = process.env['AUTH_ISSUER'];
  const audience = process.env['AUTH_AUDIENCE'];
  if (!jwks || !issuer || !audience) throw new Error('AUTH_JWKS_JSON, AUTH_ISSUER e AUTH_AUDIENCE são obrigatórios');
  // PG* do ambiente; o login deve ser membro de app_backend. Limites explícitos (src/shared/pool.ts). TLS exigido fora do local (PGSSLMODE;
  // VERIFICAR o comportamento de sslmode na versão fixada do pg antes do primeiro ambiente real, PEND-V-65).
  const encKey = process.env['PII_ENCRYPTION_KEY'];
  const pepper = process.env['PII_HMAC_PEPPER'];
  if (!encKey || !pepper) throw new Error('PII_ENCRYPTION_KEY e PII_HMAC_PEPPER são obrigatórios (32 bytes base64 cada)');
  // Storage e antivírus reais são pendência (PEND-V-53): só os doubles em memória existem; falha fechada para não simular produção.
  if (isProductionLike(process.env['NODE_ENV'])) throw new Error('NODE_ENV=production proíbe STORAGE_DRIVER=double: adaptador real pendente (PEND-V-53)');
  if (process.env['STORAGE_DRIVER'] !== 'double')
    throw new Error('STORAGE_DRIVER=double é obrigatório (adaptador real de Storage/antivírus pendente: PEND-V-53)');
  if (!process.env['PORTAL_LINK_SECRET']) throw new Error('PORTAL_LINK_SECRET é obrigatório (>= 32 bytes; segredo do token do link do portal)');
  const pool = createPool();
  const verifierPool = createVerifierPool(); // produção: falha aqui se faltar PG_VERIFIER_USER/PASSWORD (S8)
  await assertLoginRoles(pool, { member: ['app_backend'], notMember: ['app_worker', 'citation_verifier'] }, 'api');
  if (verifierPool) await assertLoginRoles(verifierPool, { member: ['citation_verifier'], notMember: ['app_backend', 'app_worker'] }, 'verifier');
  @Module({
    imports: [
      DatabaseModule.forPool(pool, verifierPool),
      TokenVerifierModule.forVerifier(new JoseTokenVerifier(JSON.parse(jwks) as JSONWebKeySet, issuer, audience)),
      DocumentVaultModule.forVault(new AesDocumentVault(encKey, pepper)),
      AppModule,
    ],
  })
  class Root {}
  const app = await NestFactory.create(Root, { logger: ['error', 'warn'] });
  // S6: em produção qualquer double derruba o boot (storage/canal/política/LLM/OCR/consentimento/fonte jurídica são doubles hoje: PEND-V-53, P-IA-1)
  assertNoDoubles(process.env['NODE_ENV'], doublePorts(app));
  configureApp(app); // S9: exige TRUST_PROXY_HOPS em produção
  await app.listen(Number(process.env['PORT'] ?? 3000));
}
void main();
