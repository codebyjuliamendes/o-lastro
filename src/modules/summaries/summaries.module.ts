import { Module } from '@nestjs/common';
import { AiGatewayModule } from '../ai-gateway/ai-gateway.module';
import { OperationsModule } from '../operations/operations.module';
import { SummariesController } from './summaries.controller';
import { SummariesService } from './summaries.service';
import { SummaryHandler } from './summary.handler';
import { SUMMARY_LLM, SummaryLlmDouble } from './summary-llm.double';

// LLM do resumo: DOUBLE (provedor indefinido: P-IA-1).
@Module({
  imports: [OperationsModule, AiGatewayModule],
  controllers: [SummariesController],
  providers: [SummariesService, SummaryHandler, { provide: SUMMARY_LLM, useFactory: () => new SummaryLlmDouble() }],
  exports: [SummaryHandler],
})
export class SummariesModule {}
