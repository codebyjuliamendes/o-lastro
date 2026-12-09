import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { TemplatesService } from './templates.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };
const U = () => new ParseUUIDPipe();
const H = 'idempotency-key';

/** EP-TPL-001..006 (T4-001/T4-003). Escrita: template.manage; homologar: template.homologate (ato humano, gatilho no banco). Leitura: qualquer membro ativo. */
@Controller('v1')
export class TemplatesController {
  constructor(private readonly svc: TemplatesService) {}

  private replay(res: Res, o: { replayed: boolean }): void {
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
  }

  @Get('templates') // EP-TPL-001
  @RequirePermission('case.read')
  list(
    @Req() req: R,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[type]') type?: string,
    @Query('filter[status]') status?: string,
  ) {
    return this.svc.list(req.ctx, { limit, cursor, type, status });
  }

  @Post('templates') // EP-TPL-002
  @RequirePermission('template.manage')
  @HttpCode(201)
  async create(@Req() req: R, @Headers(H) key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.create(req.ctx, key, body);
    res.setHeader('Location', `/v1/templates/${o.body.id}`);
    this.replay(res, o);
    return o.body;
  }

  @Get('templates/:templateId') // EP-TPL-003
  @RequirePermission('case.read')
  detail(@Req() req: R, @Param('templateId', U()) id: string) {
    return this.svc.detail(req.ctx, id);
  }

  @Costly()
  @Post('templates/:templateId/versions') // EP-TPL-004
  @RequirePermission('template.manage')
  @HttpCode(201)
  async version(
    @Req() req: R,
    @Param('templateId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.svc.createVersion(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/templates/${id}`);
    this.replay(res, o);
    return o.body;
  }

  @Post('template-versions/:versionId/homologate') // EP-TPL-005
  @RequirePermission('template.homologate')
  @HttpCode(200)
  async homologate(@Req() req: R, @Param('versionId', U()) id: string, @Headers(H) key: string | undefined, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.homologate(req.ctx, id, key);
    this.replay(res, o);
    return o.body;
  }

  @Post('template-versions/:versionId/retire') // EP-TPL-006
  @RequirePermission('template.manage')
  @HttpCode(200)
  async retire(@Req() req: R, @Param('versionId', U()) id: string, @Headers(H) key: string | undefined, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.retire(req.ctx, id, key);
    this.replay(res, o);
    return o.body;
  }
}
