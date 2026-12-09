import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { InsightsService } from './insights.service';

type R = { ctx: RequestContext };

/** EP-IND-001..004 (T5-009/010/011). Somente leitura; permissão indicator.read; escopo vem da RLS. */
@Controller('v1')
export class InsightsController {
  constructor(private readonly svc: InsightsService) {}

  @Get('indicators') // EP-IND-001
  @RequirePermission('indicator.read')
  catalog(@Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.catalog({ limit, cursor });
  }

  @Get('indicators/:code') // EP-IND-002
  @RequirePermission('indicator.read')
  @Costly()
  series(@Req() req: R, @Param('code') code: string, @Query() q: Record<string, unknown>) {
    return this.svc.series(req.ctx, code, { from: q['filter[from]'], to: q['filter[to]'], granularity: q['granularity'] });
  }

  @Get('dashboards/overview') // EP-IND-003
  @RequirePermission('indicator.read')
  @Costly()
  overview(@Req() req: R, @Query() q: Record<string, unknown>) {
    return this.svc.overview(req.ctx, { responsibleId: q['filter[responsibleId]'] });
  }

  @Get('dashboards/productivity') // EP-IND-004
  @RequirePermission('indicator.productivity')
  @Costly()
  productivity(@Req() req: R) {
    return this.svc.productivity(req.ctx);
  }
}
