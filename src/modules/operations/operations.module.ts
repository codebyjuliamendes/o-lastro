import { Module } from '@nestjs/common';
import { OperationsController } from './operations.controller';
import { OPERATIONS } from './operations.port';
import { OperationReaperJob } from './operation-reaper.job';
import { OperationsService } from './operations.service';

@Module({
  controllers: [OperationsController],
  providers: [OperationsService, OperationReaperJob, { provide: OPERATIONS, useExisting: OperationsService }],
  exports: [OPERATIONS, OperationReaperJob],
})
export class OperationsModule {}
