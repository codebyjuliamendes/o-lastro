import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { METERING, Metering } from '../metering/metering.port';
import { AiTask, AiTaskResult, AiTaskRunner } from './ai-task-runner.port';
import { LlmGateway } from './llm-gateway.port';
import { PROVIDER_POLICY, ProviderPolicy } from './provider-policy.port';

@Injectable()
export class AiTaskRunnerService implements AiTaskRunner {
  constructor(
    @Inject(PROVIDER_POLICY) private readonly policy: ProviderPolicy,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(METERING) private readonly metering: Metering,
  ) {}

  async run(tx: Tx, llm: LlmGateway, t: AiTask): Promise<AiTaskResult> {
    const [template, version = 'v0'] = t.promptRef.split('@');
    const raw = await this.policy.check(t.tenantId, t.purpose);
    // S5: aprovação sem evidência de ZDR vigente equivale a negada (nunca presumir zdr_attested)
    const decision = raw.approved && !raw.evidence?.attested ? { approved: false, reason: 'zdr_evidence_missing' } : raw;
    if (!decision.approved) {
      const failedId = randomUUID();
      await tx.query(
        `insert into app.ai_runs (id, tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, input_manifest, retention_policy, zdr_attested,
                                  status, error_code, tokens_in, tokens_out, finished_at, requested_by)
         values ($1,$2,$3,$4::app.ai_purpose,'none','none',$5,$6,$7::jsonb,'none',false,'failed',$8,0,0, now(), $9)`,
        [
          failedId,
          t.tenantId,
          t.caseId,
          t.purpose,
          template,
          version,
          JSON.stringify(t.manifest),
          `needs_human_${decision.reason ?? 'zdr_not_approved'}`,
          t.requestedBy ?? null,
        ],
      );
      await this.jobs.publish(tx, 'ai_run', failedId, 'ai_run.failed', { runId: failedId, caseId: t.caseId, kind: 'needs_human', retryable: false });
      return { ok: false, runId: failedId, reason: decision.reason ?? 'zdr_not_approved' };
    }
    const runId = randomUUID();
    const t0 = Date.now();
    const out = await llm.complete({ tenantId: t.tenantId, purpose: t.purpose, promptRef: t.promptRef, input: t.input, aiRunId: runId });
    await tx.query(
      `insert into app.ai_runs (id, tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, input_manifest, input_sha256, tokens_in, tokens_out,
                                retention_policy, zdr_attested, finished_at, latency_ms, requested_by)
       values ($1,$2,$3,$4::app.ai_purpose,'llm-gateway',$5,$6,$7,$8::jsonb,$9,$10,$11,$14,true, now(), $12, $13)`,
      [
        runId,
        t.tenantId,
        t.caseId,
        t.purpose,
        out.model,
        template,
        version,
        JSON.stringify(t.manifest),
        createHash('sha256').update(JSON.stringify(t.input)).digest(),
        out.usage.inputTokens,
        out.usage.outputTokens,
        Date.now() - t0,
        t.requestedBy ?? null,
        raw.evidence!.retentionPolicy,
      ],
    );
    await this.metering.record(tx, t.tenantId, {
      metric: 'ai_runs',
      quantity: 1,
      idempotencyKey: `ai:${runId}`,
      sourceType: 'ai_run',
      sourceId: runId,
      caseId: t.caseId,
    });
    return { ok: true, runId, output: out.output, model: out.model };
  }
}
