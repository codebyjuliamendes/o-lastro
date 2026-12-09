import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { AiLedgerService } from './ai-ledger.service';

type R = { ctx: RequestContext };

@Controller('v1')
export class AiLedgerController {
  constructor(private readonly svc: AiLedgerService) {}

  @Get('ai-runs/:runId') // EP-AIX-009
  @RequirePermission('case.read')
  get(@Req() req: R, @Param('runId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }

  @Get('cases/:caseId/ai-runs') // EP-AIX-010
  @RequirePermission('case.read')
  list(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, id, { limit, cursor });
  }
}
