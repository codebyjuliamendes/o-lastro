import { Module } from '@nestjs/common';
import { SyntheticCourtLookup } from './court-lookup.double';
import { COURT_LOOKUP } from './court-lookup.port';
import { CourtLookupController } from './court-lookup.controller';
import { CourtLookupService } from './court-lookup.service';

// Consulta a tribunal: DOUBLE sintético (fonte/adaptador real = T6-001, decisão da fundadora). Nenhum adaptador real existe neste repositório.
@Module({
  controllers: [CourtLookupController],
  providers: [CourtLookupService, { provide: COURT_LOOKUP, useFactory: () => new SyntheticCourtLookup() }],
  exports: [COURT_LOOKUP],
})
export class CourtLookupModule {}
