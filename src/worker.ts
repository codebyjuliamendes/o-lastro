import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AesDocumentVault } from './modules/clients/aes-document-vault';
import { DocumentVaultModule } from './modules/clients/document-vault.module';
import { DB } from './shared/request-context';
import { Database } from './shared/database';
import { DatabaseModule } from './shared/database.module';
import { assertLoginRoles, createPool, createVerifierPool } from './shared/pool';
import { DraftGenerationHandler } from './modules/drafts/draft-generation.handler';
import { AuditVerifyHandler } from './modules/audit/audit-verify.handler';
import { SummaryHandler } from './modules/summaries/summary.handler';
import { ReviewHandler } from './modules/drafts/review.handler';
import { ExtractionHandler } from './modules/extraction/extraction.handler';
import { MessageDispatchHandler } from './modules/messaging/message-dispatch.handler';
import { OPERATIONS, OperationsPort } from './modules/operations/operations.port';
import { OperationReaperJob, parseReapLimits } from './modules/operations/operation-reaper.job';
import { buildConsumer, WorkerModule } from './worker.module';
import { assertNoDoubles, isProductionLike, requireNodeEnv } from './shared/production-guard';
import { doublePorts } from './runtime-ports';

// Bootstrap do worker (login de worker: PG* do ambiente; membro de app_worker). Falha fechada sem segredo do portal.
async function main(): Promise<void> {
  requireNodeEnv(process.env['NODE_ENV']);
  if (!process.env['PORTAL_LINK_SECRET']) throw new Error('PORTAL_LINK_SECRET é obrigatório');
  if (isProductionLike(process.env['NODE_ENV'])) throw new Error('NODE_ENV=production proíbe STORAGE_DRIVER=double: adaptador real pendente (PEND-V-53)');
  if (process.env['STORAGE_DRIVER'] !== 'double') throw new Error('STORAGE_DRIVER=double é obrigatório (adaptador real pendente: PEND-V-53)');
  const encKey = process.env['PII_ENCRYPTION_KEY'];
  const pepper = process.env['PII_HMAC_PEPPER'];
  if (!encKey || !pepper)
    throw new Error('PII_ENCRYPTION_KEY e PII_HMAC_PEPPER são obrigatórios (o worker abre o canal do contato e sela o corpo da mensagem)');
  const pool = createPool();
  // LIMITE CONHECIDO: o verificador roda no MESMO processo do worker; a separação de papéis é só no banco (logins distintos), não de processo (PEND-V-95)
  const verifierPool = createVerifierPool();
  await assertLoginRoles(pool, { member: ['app_worker'], notMember: ['app_backend', 'citation_verifier'] }, 'worker');
  if (verifierPool) await assertLoginRoles(verifierPool, { member: ['citation_verifier'], notMember: ['app_backend', 'app_worker'] }, 'verifier');
  @Module({ imports: [DatabaseModule.forPool(pool, verifierPool), DocumentVaultModule.forVault(new AesDocumentVault(encKey, pepper)), WorkerModule] })
  class Root {}
  const app = await NestFactory.createApplicationContext(Root, { logger: ['error', 'warn'] });
  assertNoDoubles(process.env['NODE_ENV'], doublePorts(app));
  const consumer = buildConsumer(
    app.get<Database>(DB),
    process.env['WORKER_NAME'] ?? 'worker-main',
    app.get(ExtractionHandler),
    app.get(MessageDispatchHandler),
    app.get<OperationsPort>(OPERATIONS),
    { generation: app.get(DraftGenerationHandler), review: app.get(ReviewHandler), summary: app.get(SummaryHandler), auditVerify: app.get(AuditVerifyHandler) },
  );
  // reaper de operação presa (A1/A3/A4): a cada minuto fecha operações SEM ATIVIDADE além do limite do tipo (piso 5 min; erro de boot se o env estiver abaixo do piso
  // ou do tempo máximo do handler + lease + folga). AUDIT_VERIFY_REAP_MINUTES (padrão 15) e OPERATION_REAP_MINUTES (demais tipos, padrão 60).
  const reaper = app.get(OperationReaperJob);
  const reapLimits = parseReapLimits(process.env, { audit_verify: app.get(AuditVerifyHandler).maxRuntimeMs });
  const maxReapTenants = /^\d{1,4}$/.test(process.env['OPERATION_REAP_MAX_TENANTS'] ?? '')
    ? Math.min(1000, Math.max(1, Number(process.env['OPERATION_REAP_MAX_TENANTS'])))
    : 100;
  let lastReap = 0;
  let stop = false;
  const halt = () => {
    stop = true;
  };
  process.on('SIGTERM', halt);
  process.on('SIGINT', halt);
  while (!stop) {
    if (Date.now() - lastReap >= 60_000) {
      lastReap = Date.now();
      await reaper.runOnce(reapLimits, { maxTenantsPerCycle: maxReapTenants }).catch((e: unknown) => {
        console.error(JSON.stringify({ level: 'error', msg: 'operation_reaper_error', err_class: (e as Error)?.constructor?.name }));
      });
    }
    const r = await consumer.runOnce().catch((e: unknown) => {
      console.error(JSON.stringify({ level: 'error', msg: 'worker_loop_error', err_class: (e as Error)?.constructor?.name }));
      return { done: 0, failed: 0, skipped: 0 };
    });
    if (r.done + r.failed + r.skipped === 0) await new Promise((res) => setTimeout(res, 1000));
  }
  await app.close();
  await pool.end();
}
void main();
