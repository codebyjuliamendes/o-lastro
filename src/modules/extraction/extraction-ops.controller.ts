import { Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { ExtractionOpsService } from './extraction-ops.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const U = () => new ParseUUIDPipe();

@Controller('v1')
export class ExtractionOpsController {
  constructor(private readonly svc: ExtractionOpsService) {}

  @Costly()
  @Post('cases/:caseId/extractions') // EP-AIX-001
  @RequirePermission('ai.run')
  @HttpCode(202)
  async extract(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.extractCase(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return this.svc.operation(req.ctx, o.id);
  }

  @Costly()
  @Post('document-versions/:versionId/reprocess') // EP-DOC-011
  @RequirePermission('ai.run')
  @HttpCode(202)
  async reprocess(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.reprocess(req.ctx, id, key);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return this.svc.operation(req.ctx, o.id);
  }

  @Get('document-versions/:versionId/pages') // EP-DOC-009
  @RequirePermission('document.read')
  pages(@Req() req: R, @Param('versionId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.pages(req.ctx, id, { limit, cursor });
  }

  @Get('document-versions/:versionId/pages/:pageNo') // EP-DOC-010
  @RequirePermission('document.read')
  pageText(@Req() req: R, @Param('versionId', U()) id: string, @Param('pageNo', ParseIntPipe) pageNo: number) {
    return this.svc.pageText(req.ctx, id, pageNo);
  }
}
