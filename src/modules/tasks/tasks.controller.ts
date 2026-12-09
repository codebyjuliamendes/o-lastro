import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { AuthenticatedOnly, RequirePermission } from '../authz/require-permission.decorator';
import { TasksService } from './tasks.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const mark = (res: Res, o: { replayed: boolean }) => {
  if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
};

@Controller('v1')
export class TasksController {
  constructor(private readonly svc: TasksService) {}

  @Get('tasks') // EP-TSK-001 (minhas tarefas; qualquer membro ativo)
  @AuthenticatedOnly()
  mine(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.mine(req.ctx, { limit, cursor });
  }

  @Get('cases/:caseId/tasks') // EP-TSK-002
  @RequirePermission('case.read')
  ofCase(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.ofCase(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/tasks') // EP-TSK-003
  @RequirePermission('task.write')
  @HttpCode(201)
  async create(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.create(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/tasks/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Get('tasks/:taskId') // EP-TSK-004
  @RequirePermission('case.read')
  get(@Req() req: R, @Param('taskId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }

  @Patch('tasks/:taskId') // EP-TSK-005
  @RequirePermission('task.write')
  update(@Req() req: R, @Param('taskId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Delete('tasks/:taskId') // EP-TSK-008
  @RequirePermission('task.write')
  @HttpCode(204)
  async cancel(@Req() req: R, @Param('taskId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined) {
    await this.svc.cancel(req.ctx, id, parseIfMatch(ifMatch));
  }

  @Post('tasks/:taskId/complete') // EP-TSK-006
  @RequirePermission('task.write')
  @HttpCode(200)
  async complete(
    @Req() req: R,
    @Param('taskId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.complete(req.ctx, id, parseIfMatch(ifMatch), key);
    mark(res, o);
    return o.body;
  }

  @Post('tasks/:taskId/reopen') // EP-TSK-007
  @RequirePermission('task.write')
  @HttpCode(200)
  async reopen(
    @Req() req: R,
    @Param('taskId', new ParseUUIDPipe()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.reopen(req.ctx, id, parseIfMatch(ifMatch), key);
    mark(res, o);
    return o.body;
  }
}
