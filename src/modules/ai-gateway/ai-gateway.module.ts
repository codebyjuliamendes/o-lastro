import { Module } from '@nestjs/common';
import { MeteringModule } from '../metering/metering.module';
import { AI_TASK_RUNNER } from './ai-task-runner.port';
import { AiTaskRunnerService } from './ai-task-runner.service';
import { ApprovedPolicyDouble, DeniedPolicyDouble } from './provider-policy.double';
import { PROVIDER_POLICY, ProviderPolicy } from './provider-policy.port';

/** S5: padrão NEGADO. Só NODE_ENV=test usa o double aprovado; o adaptador real (P-IA-1) implementa a porta com a evidência de ZDR vigente. */
export function providerPolicyFor(nodeEnv: string | undefined): ProviderPolicy {
  return nodeEnv === 'test' ? new ApprovedPolicyDouble() : new DeniedPolicyDouble('zdr_not_approved');
}

// Política de provedor (ZDR/modelo fixado). DOUBLE até a fundadora decidir o provedor (P-IA-1): o adaptador real implementa a mesma porta.
@Module({
  imports: [MeteringModule],
  providers: [
    { provide: PROVIDER_POLICY, useFactory: () => providerPolicyFor(process.env['NODE_ENV']) },
    AiTaskRunnerService,
    { provide: AI_TASK_RUNNER, useExisting: AiTaskRunnerService },
  ],
  exports: [PROVIDER_POLICY, AI_TASK_RUNNER],
})
export class AiGatewayModule {}
