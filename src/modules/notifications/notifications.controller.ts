import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { AuthenticatedOnly } from '../authz/require-permission.decorator';
import { NotificationsService } from './notifications.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1')
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get('notifications') // EP-NOT-001
  @AuthenticatedOnly()
  list(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, { limit, cursor });
  }

  @Post('notifications/read-all') // EP-NOT-003 (declarada antes de :id/read)
  @AuthenticatedOnly()
  @HttpCode(204)
  async readAll(@Req() req: R, @Headers('idempotency-key') key: string | undefined) {
    await this.svc.readAll(req.ctx, key);
  }

  @Post('notifications/:id/read') // EP-NOT-002
  @AuthenticatedOnly()
  @HttpCode(200)
  async read(
    @Req() req: R,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.read(req.ctx, id, key);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Get('notification-preferences') // EP-NOT-004
  @AuthenticatedOnly()
  prefs(@Req() req: R) {
    return this.svc.prefs(req.ctx);
  }

  @Put('notification-preferences') // EP-NOT-005
  @AuthenticatedOnly()
  putPrefs(@Req() req: R, @Body() body: unknown) {
    return this.svc.putPrefs(req.ctx, body);
  }
}
