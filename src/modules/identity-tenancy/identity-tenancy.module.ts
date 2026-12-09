import { Module } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import { IdentityController } from './identity.controller';
import { IdentityRepository } from './identity.repository';
import { IdentityService } from './identity.service';
import { TenantAdminController } from './tenant-admin.controller';
import { TenantAdminService } from './tenant-admin.service';

@Module({
  controllers: [IdentityController, TenantAdminController],
  providers: [IdentityService, IdentityRepository, AuthGuard, TenantAdminService],
  exports: [IdentityService, AuthGuard],
})
export class IdentityTenancyModule {}
