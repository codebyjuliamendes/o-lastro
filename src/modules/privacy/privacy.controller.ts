import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { PrivacyService } from './privacy.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const U = () => new ParseUUIDPipe();
const H = 'idempotency-key';

/** T5-025 (US-22-04; SCR-118): solicitações de titulares (LGPD art. 18). Operações DSR-001..007 (divergência de contrato aditiva: PEND-V-93). Tudo exige `privacy.manage` (owner/admin). */
@Controller('v1/data-subject-requests')
export class PrivacyController {
  constructor(private readonly svc: PrivacyService) {}

  private replay(res: Res, o: { replayed: boolean }): void {
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
  }

  @Get() // DSR-001: fila
  @RequirePermission('privacy.manage')
  list(
    @Req() req: R,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[status]') status?: string,
    @Query('filter[kind]') kind?: string,
    @Query('filter[overdue]') overdue?: string,
  ) {
    return this.svc.list(req.ctx, { limit, cursor, status, kind, overdue });
  }

  @Post() // DSR-002
  @RequirePermission('privacy.manage')
  @HttpCode(201)
  async create(@Req() req: R, @Headers(H) key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.create(req.ctx, key, body);
    res.setHeader('Location', `/v1/data-subject-requests/${o.body.id}`);
    this.replay(res, o);
    return o.body;
  }

  @Get(':requestId') // DSR-003
  @RequirePermission('privacy.manage')
  detail(@Req() req: R, @Param('requestId', U()) id: string) {
    return this.svc.detail(req.ctx, id);
  }

  @Costly()
  @Post(':requestId/locate') // DSR-004
  @RequirePermission('privacy.manage')
  @HttpCode(200)
  async locate(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers(H) key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.locate(req.ctx, id, parseIfMatch(ifMatch), key);
    this.replay(res, o);
    return o.body;
  }

  @Post(':requestId/verify-identity') // DSR-005
  @RequirePermission('privacy.manage')
  @HttpCode(200)
  async verify(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.verifyIdentity(req.ctx, id, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Post(':requestId/items/:itemId/decision') // DSR-006
  @RequirePermission('privacy.manage')
  @HttpCode(200)
  async decide(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Param('itemId', U()) itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.decide(req.ctx, id, itemId, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Post(':requestId/answer') // DSR-007
  @RequirePermission('privacy.manage')
  @HttpCode(200)
  async answer(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.answer(req.ctx, id, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }
}
