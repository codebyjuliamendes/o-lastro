import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { CaseLifecycleService } from './case-lifecycle.service';
import { CasesService } from './cases.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1/cases')
export class CasesController {
  constructor(
    private readonly svc: CasesService,
    private readonly life: CaseLifecycleService,
  ) {}

  private replay(res: Res, o: { replayed: boolean }): void {
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
  }

  @Get() // EP-CAS-001
  @RequirePermission('case.read')
  list(
    @Req() req: R,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[stage]') stage?: string,
    @Query('filter[status]') status?: string,
    @Query('filter[responsibleId]') responsibleId?: string,
  ) {
    return this.svc.list(req.ctx, { limit, cursor, stage, status, responsibleId });
  }

  @Post() // EP-CAS-002
  @RequirePermission('case.create')
  @HttpCode(201)
  async create(@Req() req: R, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.create(req.ctx, key, body);
    res.setHeader('Location', `/v1/cases/${o.body.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Get(':caseId') // EP-CAS-003
  @RequirePermission('case.read')
  get(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }

  @Patch(':caseId') // EP-CAS-004
  @RequirePermission('case.update')
  update(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post(':caseId/stage-transitions') // EP-CAS-005
  @RequirePermission('case.update')
  @HttpCode(200)
  async transition(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.life.transition(req.ctx, id, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Put(':caseId/classification') // EP-CAS-006
  @RequirePermission('case.update')
  classify(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.life.classify(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post(':caseId/classification/confirm') // EP-CAS-007 (ato humano; RI-1)
  @RequirePermission('case.classification.confirm')
  @HttpCode(200)
  async confirm(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.life.confirmClassification(req.ctx, id, parseIfMatch(ifMatch), key); // If-Match obrigatório: confirma o que viu (428 sem ele)
    this.replay(res, o);
    return o.body;
  }

  @Post(':caseId/mark-filed') // EP-CAS-008 (ato manual; a plataforma nunca protocola)
  @RequirePermission('case.mark_filed')
  @HttpCode(200)
  async markFiled(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.life.markFiled(req.ctx, id, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Get(':caseId/members') // EP-CAS-009
  @RequirePermission('case.read')
  members(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.life.members(req.ctx, id, { limit, cursor });
  }

  @Put(':caseId/members/:memberId') // EP-CAS-010
  @RequirePermission('case.assign')
  putMember(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Param('memberId', new ParseUUIDPipe()) memberId: string, @Body() body: unknown) {
    return this.life.putMember(req.ctx, id, memberId, body);
  }

  @Delete(':caseId/members/:memberId') // EP-CAS-011
  @RequirePermission('case.assign')
  @HttpCode(204)
  async removeMember(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Param('memberId', new ParseUUIDPipe()) memberId: string) {
    await this.life.removeMember(req.ctx, id, memberId);
  }

  @Patch(':caseId/visibility') // EP-CAS-012
  @RequirePermission('case.assign')
  visibility(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.life.setVisibility(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Get(':caseId/summary') // EP-CAS-015
  @RequirePermission('case.read')
  summary(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string) {
    return this.life.summary(req.ctx, id);
  }
}
