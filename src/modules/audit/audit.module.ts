import { Module } from '@nestjs/common';
import { IdentityTenancyModule } from '../identity-tenancy/identity-tenancy.module';
import { AUDIT } from './audit.port';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { AuditVerifyService } from './audit-verify.service';
import { AuditVerifyHandler } from './audit-verify.handler';
import { OperationsModule } from '../operations/operations.module';

@Module({
  imports: [IdentityTenancyModule, OperationsModule],
  controllers: [AuditController],
  providers: [AuditService, AuditVerifyService, AuditVerifyHandler, { provide: AUDIT, useExisting: AuditService }],
  exports: [AUDIT, AuditVerifyHandler],
})
export class AuditModule {}
