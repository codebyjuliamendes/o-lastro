import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { PartiesService } from './parties.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1/cases/:caseId/parties')
export class PartiesController {
  constructor(private readonly svc: PartiesService) {}

  @Get() // EP-PAR-001
  @RequirePermission('case.read')
  list(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) caseId: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, caseId, { limit, cursor });
  }

  @Post() // EP-PAR-002
  @RequirePermission('party.write')
  @HttpCode(201)
  async create(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) caseId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.create(req.ctx, caseId, key, body);
    res.setHeader('Location', `/v1/cases/${caseId}/parties/${o.body.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Patch(':partyId') // EP-PAR-003
  @RequirePermission('party.write')
  update(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) caseId: string,
    @Param('partyId', new ParseUUIDPipe()) partyId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    return this.svc.update(req.ctx, caseId, partyId, parseIfMatch(ifMatch), body);
  }

  @Delete(':partyId') // EP-PAR-004
  @RequirePermission('party.write')
  @HttpCode(204)
  async remove(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) caseId: string,
    @Param('partyId', new ParseUUIDPipe()) partyId: string,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    await this.svc.remove(req.ctx, caseId, partyId, parseIfMatch(ifMatch));
  }
}
