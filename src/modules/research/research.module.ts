import { Module } from '@nestjs/common';
import { CITATION_VERIFIER } from './citation-verifier.port';
import { CitationVerifierService } from './citation-verifier.service';
import { SyntheticLegalResearch } from './legal-research.double';
import { LEGAL_RESEARCH } from './legal-research.port';
import { ResearchController } from './research.controller';
import { ResearchService } from './research.service';

// Fonte jurídica: DOUBLE sintético (fonte oficial real = VER-IA-016, decisão futura). O verificador é código próprio e vale para qualquer adaptador.
@Module({
  controllers: [ResearchController],
  providers: [
    ResearchService,
    CitationVerifierService,
    { provide: CITATION_VERIFIER, useExisting: CitationVerifierService },
    { provide: LEGAL_RESEARCH, useFactory: () => new SyntheticLegalResearch() },
  ],
  exports: [CITATION_VERIFIER, LEGAL_RESEARCH],
})
export class ResearchModule {}
