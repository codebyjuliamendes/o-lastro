import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { SummariesService } from './summaries.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const U = () => new ParseUUIDPipe();

@Controller('v1/cases/:caseId')
export class SummariesController {
  constructor(private readonly svc: SummariesService) {}

  /** Extensão FORA do contrato (PEND-V-84): pedido de resumo (202 + operação). */
  @Costly()
  @Post('summaries')
  @RequirePermission('ai.run')
  @HttpCode(202)
  async request(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.request(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return this.svc.operation(req.ctx, o.id);
  }

  @Get('summaries/latest')
  @RequirePermission('case.read')
  latest(@Req() req: R, @Param('caseId', U()) id: string) {
    return this.svc.latest(req.ctx, id);
  }

  @Get('timeline') // EP-CAS-014
  @RequirePermission('case.read')
  timeline(@Req() req: R, @Param('caseId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.timeline(req.ctx, id, { limit, cursor });
  }
}
