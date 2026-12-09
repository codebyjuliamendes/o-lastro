import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { FeesService } from './fees.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const mark = (res: Res, o: { replayed: boolean }) => {
  if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
};

@Controller('v1')
export class FeesController {
  constructor(private readonly svc: FeesService) {}

  @Get('cases/:caseId/fee-agreements') // EP-FIN-001
  @RequirePermission('finance.read')
  list(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.listAgreements(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/fee-agreements') // EP-FIN-002
  @RequirePermission('finance.write')
  @HttpCode(201)
  async create(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.createAgreement(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/fee-agreements/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Patch('fee-agreements/:id') // EP-FIN-003
  @RequirePermission('finance.write')
  update(@Req() req: R, @Param('id', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.updateAgreement(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Get('cases/:caseId/installments') // EP-FIN-004
  @RequirePermission('finance.read')
  installments(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.listInstallments(req.ctx, id, { limit, cursor });
  }

  @Post('installments/:id/payments') // EP-FIN-006
  @RequirePermission('finance.write')
  @HttpCode(201)
  async pay(
    @Req() req: R,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.pay(req.ctx, id, key, body);
    mark(res, o);
    return o.body;
  }

  @Get('finance/receivables') // EP-FIN-007
  @RequirePermission('finance.read')
  receivables(
    @Req() req: R,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[dueFrom]') dueFrom?: string,
    @Query('filter[dueTo]') dueTo?: string,
    @Query('filter[clientId]') clientId?: string,
    @Query('filter[status]') status?: string,
  ) {
    return this.svc.receivables(req.ctx, { limit, cursor, dueFrom, dueTo, clientId, status });
  }
}
