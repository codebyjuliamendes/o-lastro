import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { AuthenticatedOnly, RequirePermission } from '../authz/require-permission.decorator';
import { DeadlinesService } from './deadlines.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const mark = (res: Res, o: { replayed: boolean }) => {
  if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
};

@Controller('v1')
export class DeadlinesController {
  constructor(private readonly svc: DeadlinesService) {}

  @Get('cases/:caseId/internal-deadlines') // EP-DLN-001
  @RequirePermission('case.read')
  listInternal(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.listInternal(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/internal-deadlines') // EP-DLN-002
  @RequirePermission('deadline.internal.write')
  @HttpCode(201)
  async createInternal(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.createInternal(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/internal-deadlines/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Patch('internal-deadlines/:id') // EP-DLN-003
  @RequirePermission('deadline.internal.write')
  updateInternal(@Req() req: R, @Param('id', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.updateInternal(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Get('cases/:caseId/procedural-deadlines') // EP-DLN-004
  @RequirePermission('case.read')
  listProcedural(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.listProcedural(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/procedural-deadlines') // EP-DLN-005 (humano; RI-4)
  @RequirePermission('procedural_deadline.write')
  @HttpCode(201)
  async createProcedural(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.createProcedural(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/procedural-deadlines/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Patch('procedural-deadlines/:id') // EP-DLN-006
  @RequirePermission('procedural_deadline.write')
  updateProcedural(@Req() req: R, @Param('id', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.updateProcedural(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post('procedural-deadlines/:id/confirm') // EP-DLN-007 (advogado; RI-4)
  @RequirePermission('procedural_deadline.confirm')
  @HttpCode(200)
  async confirm(
    @Req() req: R,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.confirmProcedural(req.ctx, id, parseIfMatch(ifMatch), key);
    mark(res, o);
    return o.body;
  }

  @Get('cases/:caseId/procedural-deadline-suggestions') // EP-DLN-008 (sugestões da IA com citação; não são prazo)
  @RequirePermission('case.read')
  listSuggestions(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.listSuggestions(req.ctx, id, { limit, cursor });
  }

  @Post('procedural-deadline-suggestions/:id/accept') // EP-DLN-009 (humano; RI-4)
  @RequirePermission('procedural_deadline.write')
  @HttpCode(201)
  async acceptSuggestion(
    @Req() req: R,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.acceptSuggestion(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/procedural-deadlines/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Post('procedural-deadline-suggestions/:id/dismiss') // EP-DLN-010 (humano)
  @RequirePermission('procedural_deadline.write')
  @HttpCode(200)
  dismissSuggestion(@Req() req: R, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.svc.dismissSuggestion(req.ctx, id, body);
  }

  @Get('deadlines/upcoming') // EP-DLN-011 (qualquer membro ativo; o escopo é o da RLS)
  @AuthenticatedOnly()
  upcoming(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.upcoming(req.ctx, { limit, cursor });
  }
}
