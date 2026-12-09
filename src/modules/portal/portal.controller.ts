import { Inject } from '@nestjs/common';
import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../shared/api';
import { ProblemError } from '../../shared/problem';
import { RequestContext } from '../../shared/request-context';
import { PortalOnly, Public } from '../authz/require-permission.decorator';
import { CLIENT_UPLOADS, ClientUploadPort } from '../documents/documents.port';
import { PORTAL_SESSIONS, PortalSessionPort } from './portal-session.port';
import { PortalService } from './portal.service';

type R = { ctx: RequestContext; ip?: string; requestId: string; headers: Record<string, string | string[] | undefined> };
type Res = { setHeader(k: string, v: string): void };
const U = () => new ParseUUIDPipe();
const Redeem = z.object({ token: z.string().min(16).max(256) });
const bearer = (req: R): string => String(req.headers['authorization'] ?? '').replace(/^Bearer /, '');

@Controller('v1/portal')
export class PortalController {
  constructor(
    @Inject(PORTAL_SESSIONS) private readonly sessions: PortalSessionPort,
    private readonly svc: PortalService,
    @Inject(CLIENT_UPLOADS) private readonly docs: ClientUploadPort,
  ) {}

  // EP-AUTH-004: sem sessão (o token do link é a credencial). Falha SEMPRE 404 link_invalid. Resposta tem sessão (segredo): nunca em cache.
  @Post('links/redeem')
  @Public()
  @HttpCode(200)
  async redeem(@Req() req: R, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const b = parseBody(Redeem, body);
    res.setHeader('Cache-Control', 'no-store');
    return (await this.sessions.redeem(b.token, req.ip ?? null, req.requestId)).dto;
  }

  // EP-AUTH-005
  @Post('session/logout')
  @PortalOnly()
  @HttpCode(204)
  async logout(@Req() req: R): Promise<void> {
    await this.sessions.logout(bearer(req));
  }

  @Get('cases') // EP-POR-001
  @PortalOnly()
  cases(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.cases(req.ctx, { limit, cursor });
  }
  @Get('cases/:caseId') // EP-POR-002
  @PortalOnly()
  caseOne(@Req() req: R, @Param('caseId', U()) id: string) {
    return this.svc.caseOne(req.ctx, id);
  }
  @Get('requests') // EP-POR-003
  @PortalOnly()
  requests(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.requests(req.ctx, { limit, cursor });
  }
  @Get('requests/:requestId') // EP-POR-004
  @PortalOnly()
  request(@Req() req: R, @Param('requestId', U()) id: string) {
    return this.svc.request(req.ctx, id);
  }

  @Post('requests/:requestId/items/:itemId/uploads') // EP-POR-005
  @PortalOnly()
  @HttpCode(201)
  async upload(
    @Req() req: R,
    @Param('requestId', U()) requestId: string,
    @Param('itemId', U()) itemId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Res,
  ) {
    const o = await this.docs.initPortal(req.ctx, requestId, itemId, key, body);
    res.setHeader('Cache-Control', 'no-store'); // URL assinada é capacidade de acesso
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Post('uploads/:uploadId/complete') // EP-POR-006
  @PortalOnly()
  @HttpCode(201)
  async complete(@Req() req: R, @Param('uploadId', U()) id: string, @Headers('idempotency-key') key: string | undefined, @Res({ passthrough: true }) res: Res) {
    const o = await this.docs.complete(req.ctx, id, key);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Get('messages') // EP-POR-007
  @PortalOnly()
  messages(@Req() req: R, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.messages(req.ctx, { limit, cursor });
  }

  // EP-POR-008: base legal/consentimento NÃO decididos (PEND-V-68). Nada é gravado; a porta ConsentPort existe e o double nega por padrão.
  @Post('consents')
  @PortalOnly()
  consents(): never {
    throw new ProblemError(501, 'not_implemented', 'Registro de consentimento indisponível: base legal pendente de decisão (PEND-V-68)');
  }
}
