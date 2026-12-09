import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { DocumentsService } from './documents.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const mark = (res: Res, o: { replayed: boolean }) => {
  if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
};

@Controller('v1')
export class DocumentsController {
  constructor(private readonly svc: DocumentsService) {}

  @Get('cases/:caseId/documents') // EP-DOC-001
  @RequirePermission('document.read')
  list(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/documents/uploads') // EP-DOC-002
  @RequirePermission('document.upload')
  @HttpCode(201)
  async initNew(
    @Req() req: R,
    @Param('caseId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.initNew(req.ctx, id, key, body);
    mark(res, o);
    return o.body;
  }

  @Post('documents/uploads/:uploadId/complete') // EP-DOC-003
  @RequirePermission('document.upload')
  @HttpCode(201)
  async complete(
    @Req() req: R,
    @Param('uploadId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.complete(req.ctx, id, key);
    res.setHeader('Location', `/v1/document-versions/${o.body.id}`);
    mark(res, o);
    return o.body;
  }

  @Get('documents/:documentId') // EP-DOC-004
  @RequirePermission('document.read')
  detail(@Req() req: R, @Param('documentId', new ParseUUIDPipe()) id: string) {
    return this.svc.detail(req.ctx, id);
  }

  @Patch('documents/:documentId') // EP-DOC-005
  @RequirePermission('document.upload')
  update(@Req() req: R, @Param('documentId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Post('documents/:documentId/versions/uploads') // EP-DOC-006
  @RequirePermission('document.upload')
  @HttpCode(201)
  async initVersion(
    @Req() req: R,
    @Param('documentId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.initVersion(req.ctx, id, key, body);
    mark(res, o);
    return o.body;
  }

  @Get('document-versions/:versionId') // EP-DOC-007
  @RequirePermission('document.read')
  version(@Req() req: R, @Param('versionId', new ParseUUIDPipe()) id: string) {
    return this.svc.version(req.ctx, id);
  }

  @Post('document-versions/:versionId/download-url') // EP-DOC-008
  @RequirePermission('document.download')
  @HttpCode(200)
  download(@Req() req: R, @Param('versionId', new ParseUUIDPipe()) id: string, @Headers('idempotency-key') key: string | undefined) {
    return this.svc.download(req.ctx, id, key);
  }

  @Post('document-versions/:versionId/validate') // EP-DOC-012 (humano; RI-1)
  @RequirePermission('document.validate')
  @HttpCode(200)
  async validate(
    @Req() req: R,
    @Param('versionId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.validate(req.ctx, id, key);
    mark(res, o);
    return o.body;
  }

  @Post('document-versions/:versionId/reject') // EP-DOC-013
  @RequirePermission('document.validate')
  @HttpCode(200)
  async reject(
    @Req() req: R,
    @Param('versionId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.reject(req.ctx, id, key, body);
    mark(res, o);
    return o.body;
  }
}
