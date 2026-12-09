import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { RequestsService } from './requests.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const mark = (res: Res, o: { replayed: boolean }) => {
  if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
};
const U = () => new ParseUUIDPipe();

@Controller('v1')
export class RequestsController {
  constructor(private readonly svc: RequestsService) {}

  @Get('cases/:caseId/document-requests') // EP-REQ-001
  @RequirePermission('case.read')
  list(@Req() req: R, @Param('caseId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/document-requests') // EP-REQ-002
  @RequirePermission('request.write')
  @HttpCode(201)
  async create(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.create(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/document-requests/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Patch('document-requests/:requestId') // EP-REQ-003
  @RequirePermission('request.write')
  update(@Req() req: R, @Param('requestId', U()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post('document-requests/:requestId/items') // EP-REQ-004
  @RequirePermission('request.write')
  @HttpCode(201)
  async addItem(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.addItem(req.ctx, id, key, body);
    mark(res, o);
    return o.body;
  }

  @Patch('document-requests/:requestId/items/:itemId') // EP-REQ-005
  @RequirePermission('request.write')
  updateItem(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Param('itemId', U()) itemId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    return this.svc.updateItem(req.ctx, id, itemId, parseIfMatch(ifMatch), body);
  }

  @Post('document-requests/:requestId/send') // EP-REQ-006
  @RequirePermission('message.send')
  @HttpCode(200)
  async send(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.send(req.ctx, id, parseIfMatch(ifMatch), key);
    mark(res, o);
    return o.body;
  }

  @Get('request-templates') // EP-REQ-009: catálogo estático (sem tabela no modelo); filtro por demandType
  @RequirePermission('request.write')
  templates(@Query('demandType') demandType?: string) {
    return this.svc.templates(demandType);
  }

  @Post('document-requests/:requestId/items/:itemId/link-document') // EP-REQ-007
  @RequirePermission('request.write')
  @HttpCode(200)
  async link(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Param('itemId', U()) itemId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.linkDocument(req.ctx, id, itemId, key, body);
    mark(res, o);
    return o.body;
  }

  @Post('document-requests/:requestId/cancel') // EP-REQ-008
  @RequirePermission('request.write')
  @HttpCode(200)
  async cancel(
    @Req() req: R,
    @Param('requestId', U()) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.cancel(req.ctx, id, parseIfMatch(ifMatch), key);
    mark(res, o);
    return o.body;
  }
}
