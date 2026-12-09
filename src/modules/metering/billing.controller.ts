import { Controller, Get, Query, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { BillingService } from './billing.service';

type R = { ctx: RequestContext };

@Controller('v1/billing')
export class BillingController {
  constructor(private readonly svc: BillingService) {}

  @Get('usage') // EP-BIL-002
  @RequirePermission('billing.read')
  usage(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.usage(req.ctx, { limit, cursor });
  }
}
