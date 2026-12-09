import { Body, Controller, Get, Headers, Patch, Req } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { TenantAdminService } from './tenant-admin.service';

type R = { ctx: RequestContext };

@Controller('v1/tenant')
export class TenantAdminController {
  constructor(private readonly svc: TenantAdminService) {}

  @Patch() // EP-TEN-002 (merge-patch + If-Match)
  @RequirePermission('tenant.manage')
  update(@Req() req: R, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, parseIfMatch(ifMatch), body);
  }

  @Get('settings') // EP-TEN-003
  @RequirePermission('tenant.manage')
  settings(@Req() req: R) {
    return this.svc.settings(req.ctx);
  }

  @Patch('settings') // EP-TEN-004
  @RequirePermission('tenant.manage')
  updateSettings(@Req() req: R, @Body() body: unknown) {
    return this.svc.updateSettings(req.ctx, body);
  }
}
