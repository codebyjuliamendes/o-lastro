import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { ApprovalsService } from './approvals.service';
import { DraftsService } from './drafts.service';
import { ExportsService } from './exports.service';
import { FindingsService } from './findings.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void; status(code: number): unknown };
const U = () => new ParseUUIDPipe();
const H = 'idempotency-key';

/** DRF-001..007,009,011,012 / APR-001..004 / AIX-006..008 (RI-1/2/3). Aprovação: só draft.approve (owner/lawyer), nunca ator ai/system. */
@Controller('v1')
export class DraftsController {
  constructor(
    private readonly drafts: DraftsService,
    private readonly approvals: ApprovalsService,
    private readonly findings: FindingsService,
    private readonly exportsSvc: ExportsService,
  ) {}

  private replay(res: Res, o: { replayed: boolean }): void {
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
  }

  @Get('cases/:caseId/drafts') // DRF-001
  @RequirePermission('case.read')
  list(@Req() req: R, @Param('caseId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.drafts.list(req.ctx, id, { limit, cursor });
  }

  @Post('cases/:caseId/drafts') // DRF-002
  @RequirePermission('draft.create')
  @HttpCode(201)
  async create(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.create(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/drafts/${(o.body as { id: string }).id}`);
    this.replay(res, o);
    return o.body;
  }

  @Get('drafts/:draftId') // DRF-003
  @RequirePermission('case.read')
  detail(@Req() req: R, @Param('draftId', U()) id: string) {
    return this.drafts.detail(req.ctx, id);
  }

  @Costly()
  @Post('drafts/:draftId/generate') // DRF-004
  @RequirePermission('ai.run')
  @HttpCode(202)
  async generate(
    @Req() req: R,
    @Param('draftId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.generate(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    this.replay(res, o);
    return this.drafts.operation(req.ctx, o.id);
  }

  @Get('drafts/:draftId/versions') // DRF-005
  @RequirePermission('case.read')
  versions(@Req() req: R, @Param('draftId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.drafts.versions(req.ctx, id, { limit, cursor });
  }

  @Costly() // consulta fonte externa (até 50 citações) antes da gravação
  @Post('drafts/:draftId/versions') // DRF-006: edição humana = NOVA versão
  @RequirePermission('draft.edit')
  @HttpCode(201)
  async createVersion(
    @Req() req: R,
    @Param('draftId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.createVersion(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/draft-versions/${(o.body as { id: string }).id}`);
    this.replay(res, o);
    return o.body;
  }

  @Get('draft-versions/:versionId') // DRF-007
  @RequirePermission('case.read')
  version(@Req() req: R, @Param('versionId', U()) id: string) {
    return this.drafts.getVersion(req.ctx, id);
  }

  @Costly()
  @Patch('draft-versions/:versionId') // DRF-008 (merge-patch): gera NOVA versão
  @RequirePermission('draft.edit')
  @HttpCode(200)
  async patchVersion(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.patchVersion(req.ctx, id, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Get('draft-versions/:versionId/variables') // DRF-013
  @RequirePermission('case.read')
  variables(@Req() req: R, @Param('versionId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.drafts.variables(req.ctx, id, { limit, cursor });
  }

  @Costly()
  @Put('draft-versions/:versionId/variables/:name') // DRF-014: valor humano = NOVA versão
  @RequirePermission('draft.edit')
  @HttpCode(200)
  async putVariable(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Param('name') name: string,
    @Headers(H) key: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.putVariable(req.ctx, id, name, parseIfMatch(ifMatch), key, body);
    this.replay(res, o);
    return o.body;
  }

  @Get('draft-versions/:versionId/diff/:otherVersionId') // DRF-009
  @RequirePermission('case.read')
  diff(@Req() req: R, @Param('versionId', U()) id: string, @Param('otherVersionId', U()) other: string) {
    return this.drafts.diff(req.ctx, id, other);
  }

  @Post('draft-versions/:versionId/submit-review') // DRF-011
  @RequirePermission('draft.edit')
  @HttpCode(200)
  async submit(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.drafts.submitReview(req.ctx, id, parseIfMatch(ifMatch), key);
    this.replay(res, o);
    return o.body;
  }

  @Get('draft-versions/:versionId/citations') // DRF-012
  @RequirePermission('case.read')
  citations(@Req() req: R, @Param('versionId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.drafts.citations(req.ctx, id, { limit, cursor });
  }

  @Post('draft-versions/:versionId/approve') // APR-001
  @RequirePermission('draft.approve')
  @HttpCode(201)
  async approve(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.decide(req, id, 'approved', key, body, res);
  }

  @Post('draft-versions/:versionId/reject') // APR-002
  @RequirePermission('draft.approve')
  @HttpCode(201)
  async reject(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.decide(req, id, 'rejected', key, body, res);
  }

  @Post('draft-versions/:versionId/request-changes') // APR-003
  @RequirePermission('draft.approve')
  @HttpCode(201)
  async requestChanges(
    @Req() req: R,
    @Param('versionId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.decide(req, id, 'changes_requested', key, body, res);
  }

  private async decide(req: R, id: string, d: 'approved' | 'rejected' | 'changes_requested', key: string | undefined, body: unknown, res: Res) {
    const o = await this.approvals.decide(req.ctx, id, d, '', key, body);
    this.replay(res, o);
    return o.body;
  }

  @Get('draft-versions/:versionId/approvals') // APR-004
  @RequirePermission('case.read')
  approvalList(@Req() req: R, @Param('versionId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.approvals.list(req.ctx, id, { limit, cursor });
  }

  @Post('drafts/:draftId/exports') // APR-005 (RI-1/RI-3): só a ÚLTIMA versão aprovada; humano com export.create
  @RequirePermission('export.create')
  @HttpCode(201)
  async exportDraft(
    @Req() req: R,
    @Param('draftId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.exportsSvc.create(req.ctx, id, key, body);
    res.status(o.status);
    if (o.status === 201) res.setHeader('Location', `/v1/exports/${o.body.id}`);
    this.replay(res, o);
    return o.body;
  }

  @Get('drafts/:draftId/exports') // APR-006
  @RequirePermission('case.read')
  exportList(@Req() req: R, @Param('draftId', U()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.exportsSvc.list(req.ctx, id, { limit, cursor });
  }

  @Post('exports/:exportId/download-url') // APR-007: URL assinada curta, hash conferido, auditada
  @RequirePermission('export.create')
  @HttpCode(200)
  exportDownload(@Req() req: R, @Param('exportId', U()) id: string, @Headers(H) key: string | undefined) {
    return this.exportsSvc.downloadUrl(req.ctx, id, key);
  }

  @Get('cases/:caseId/findings') // AIX-006
  @RequirePermission('case.read')
  findingList(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('filter[draftVersionId]') draftVersionId?: string,
    @Query('filter[status]') status?: string,
    @Query('filter[severity]') severity?: string,
  ) {
    return this.findings.list(req.ctx, id, { limit, cursor, draftVersionId, status, severity });
  }

  @Costly()
  @Post('cases/:caseId/reviews') // AIX-007
  @RequirePermission('ai.run')
  @HttpCode(202)
  async review(
    @Req() req: R,
    @Param('caseId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.findings.review(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    this.replay(res, o);
    return this.findings.operation(req.ctx, o.id);
  }

  @Post('findings/:findingId/resolve') // AIX-008
  @RequirePermission('finding.resolve')
  @HttpCode(200)
  async resolve(
    @Req() req: R,
    @Param('findingId', U()) id: string,
    @Headers(H) key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.findings.resolve(req.ctx, id, key, body);
    this.replay(res, o);
    return o.body;
  }
}
