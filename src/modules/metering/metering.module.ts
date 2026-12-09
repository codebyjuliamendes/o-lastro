import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { METERING } from './metering.port';
import { MeteringService } from './metering.service';

@Module({
  controllers: [BillingController],
  providers: [BillingService, MeteringService, { provide: METERING, useExisting: MeteringService }],
  exports: [METERING],
})
export class MeteringModule {}
