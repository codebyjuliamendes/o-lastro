import { Module } from '@nestjs/common';
import { LLM_GATEWAY } from '../ai-gateway/llm-gateway.port';
import { AiGatewayModule } from '../ai-gateway/ai-gateway.module';
import { DocumentsModule } from '../documents/documents.module';
import { MeteringModule } from '../metering/metering.module';
import { OperationsModule } from '../operations/operations.module';
import { AiUsageExportController } from './ai-usage-export.controller';
import { AiUsageExportService } from './ai-usage-export.service';
import { AiLedgerController } from './ai-ledger.controller';
import { AiLedgerService } from './ai-ledger.service';
import { ExtractionOpsController } from './extraction-ops.controller';
import { ExtractionOpsService } from './extraction-ops.service';
import { FactExtractionLlmDouble } from './fact-extraction.double';
import { ExtractionHandler } from './extraction.handler';
import { FactsController } from './facts.controller';
import { FactsService } from './facts.service';
import { TextOcrDouble } from './ocr.double';
import { OCR_ENGINE } from './ocr.port';
import { NativePdfTextDouble } from './native-text.double';
import { NATIVE_TEXT_READER } from './native-text.port';

// OCR e LLM: DOUBLES (provedores indefinidos: PEND-V-53/PEND-F-*). Troca por overrideProvider ou adaptador novo, sem tocar o domínio.
@Module({
  imports: [DocumentsModule, OperationsModule, MeteringModule, AiGatewayModule],
  controllers: [FactsController, ExtractionOpsController, AiLedgerController, AiUsageExportController],
  providers: [
    FactsService,
    AiLedgerService,
    AiUsageExportService,
    ExtractionOpsService,
    ExtractionHandler,
    { provide: OCR_ENGINE, useClass: TextOcrDouble },
    { provide: NATIVE_TEXT_READER, useClass: NativePdfTextDouble }, // T3-008: adaptador real pendente (PEND-V-101)
    { provide: LLM_GATEWAY, useFactory: () => new FactExtractionLlmDouble() },
  ],
  exports: [ExtractionHandler],
})
export class ExtractionModule {}
