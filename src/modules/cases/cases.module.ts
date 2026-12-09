import { Module } from '@nestjs/common';
import { CaseLifecycleService } from './case-lifecycle.service';
import { CasesController } from './cases.controller';
import { CASES_PORT } from './cases.port';
import { CasesService } from './cases.service';

@Module({
  controllers: [CasesController],
  providers: [CasesService, CaseLifecycleService, { provide: CASES_PORT, useExisting: CasesService }],
  exports: [CASES_PORT],
})
export class CasesModule {}
