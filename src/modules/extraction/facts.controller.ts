import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { FactsService } from './facts.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1')
export class FactsController {
  constructor(private readonly svc: FactsService) {}

  @Get('cases/:caseId/facts') // EP-AIX-002
  @RequirePermission('case.read')
  list(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[status]') status?: string,
  ) {
    return this.svc.list(req.ctx, id, { limit, cursor, status });
  }

  @Get('facts/:factId') // EP-AIX-003
  @RequirePermission('case.read')
  get(@Req() req: R, @Param('factId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }

  @Patch('facts/:factId') // EP-AIX-004
  @RequirePermission('fact.review')
  correct(@Req() req: R, @Param('factId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.correct(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post('facts/:factId/review') // EP-AIX-005
  @RequirePermission('fact.review')
  @HttpCode(200)
  async review(
    @Req() req: R,
    @Param('factId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.review(req.ctx, id, parseIfMatch(ifMatch), key, body);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }
}
