import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { SupportGrantsService } from './support-grants.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1/support/grants')
export class SupportGrantsController {
  constructor(private readonly svc: SupportGrantsService) {}

  @Get() // EP-SUP-001
  @RequirePermission('support.grant')
  list(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, { limit, cursor });
  }

  @Post() // EP-SUP-002
  @RequirePermission('support.grant')
  @HttpCode(201)
  async create(@Req() req: R, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.create(req.ctx, key, body);
    res.setHeader('Location', `/v1/support/grants/${(o.body as { id: string }).id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Delete(':grantId') // EP-SUP-003
  @RequirePermission('support.grant')
  @HttpCode(204)
  async revoke(@Req() req: R, @Param('grantId', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.svc.revoke(req.ctx, id);
  }
}
