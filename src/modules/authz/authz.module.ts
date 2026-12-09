import { Global, Module } from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';
import { POLICY } from './policy.port';
import { DbPolicyService } from './policy.service';

@Global()
@Module({ providers: [{ provide: POLICY, useClass: DbPolicyService }, PermissionsGuard], exports: [POLICY, PermissionsGuard] })
export class AuthzModule {}
