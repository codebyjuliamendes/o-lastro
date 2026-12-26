import { Module } from '@nestjs/common';
import { AiGatewayModule } from '../ai-gateway/ai-gateway.module';
import { DocumentsModule } from '../documents/documents.module';
import { OperationsModule } from '../operations/operations.module';
import { TemplatesModule } from '../templates/templates.module';
import { ResearchModule } from '../research/research.module';
import { ApprovalsService } from './approvals.service';
import { DraftGenerationHandler } from './draft-generation.handler';
import { DraftsController } from './drafts.controller';
import { DraftsService } from './drafts.service';
import { DRAFTING_LLM, DraftingLlmDouble } from './drafting-llm.double';
import { ExportsService } from './exports.service';
import { FindingsService } from './findings.service';
import { ReviewHandler } from './review.handler';

// LLM de minuta/revisão: DOUBLE (provedor indefinido: P-IA-1). Fonte jurídica e verificador vêm de ResearchModule.
@Module({
  imports: [OperationsModule, AiGatewayModule, ResearchModule, TemplatesModule, DocumentsModule],
  controllers: [DraftsController],
  providers: [
    DraftsService,
    ApprovalsService,
    ExportsService,
    FindingsService,
    DraftGenerationHandler,
    ReviewHandler,
    { provide: DRAFTING_LLM, useFactory: () => new DraftingLlmDouble() },
  ],
  exports: [DraftGenerationHandler, ReviewHandler],
})
export class DraftsModule {}
