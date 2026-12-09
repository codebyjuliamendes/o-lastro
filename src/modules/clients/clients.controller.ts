import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { parseIfMatch } from '../../shared/api';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { ContactsService } from './contacts.service';
import { ClientsService } from './clients.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1/clients')
export class ClientsController {
  constructor(
    private readonly svc: ClientsService,
    private readonly contacts: ContactsService,
  ) {}

  @Get() // EP-CLI-001
  @RequirePermission('client.read')
  list(
    @Req() req: R,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('q') q?: string,
    @Query('filter[status]') status?: string,
    @Query('filter[kind]') kind?: string,
    @Query('filter[responsibleId]') responsibleId?: string,
  ) {
    return this.svc.list(req.ctx, { limit, cursor, q, status, kind, responsibleId });
  }

  @Post() // EP-CLI-002
  @RequirePermission('client.write')
  @HttpCode(201)
  async create(@Req() req: R, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.create(req.ctx, key, body);
    res.setHeader('Location', `/v1/clients/${o.body.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Get(':clientId') // EP-CLI-004
  @RequirePermission('client.read')
  get(@Req() req: R, @Param('clientId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }

  @Patch(':clientId') // EP-CLI-005 (merge-patch + If-Match)
  @RequirePermission('client.write')
  update(@Req() req: R, @Param('clientId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined, @Body() body: unknown) {
    return this.svc.update(req.ctx, id, parseIfMatch(ifMatch), body);
  }

  @Delete(':clientId') // EP-CLI-006 (arquivamento lógico)
  @RequirePermission('client.write')
  @HttpCode(204)
  async archive(@Req() req: R, @Param('clientId', new ParseUUIDPipe()) id: string, @Headers('if-match') ifMatch: string | undefined) {
    await this.svc.archive(req.ctx, id, parseIfMatch(ifMatch));
  }

  @Get(':clientId/cases') // EP-CLI-012
  @RequirePermission('case.read')
  cases(@Req() req: R, @Param('clientId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.casesOf(req.ctx, id, { limit, cursor });
  }

  @Get(':clientId/contacts') // EP-CLI-007
  @RequirePermission('client.read')
  listContacts(@Req() req: R, @Param('clientId', new ParseUUIDPipe()) id: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.contacts.list(req.ctx, id, { limit, cursor });
  }

  @Post(':clientId/contacts') // EP-CLI-008
  @RequirePermission('client.write')
  @HttpCode(201)
  async createContact(
    @Req() req: R,
    @Param('clientId', new ParseUUIDPipe()) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    const o = await this.contacts.create(req.ctx, id, key, body);
    res.setHeader('Location', `/v1/clients/${id}/contacts/${(o.body as { id: string }).id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return o.body;
  }

  @Patch(':clientId/contacts/:contactId') // EP-CLI-009 (merge-patch + If-Match)
  @RequirePermission('client.write')
  updateContact(
    @Req() req: R,
    @Param('clientId', new ParseUUIDPipe()) id: string,
    @Param('contactId', new ParseUUIDPipe()) contactId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    return this.contacts.update(req.ctx, id, contactId, parseIfMatch(ifMatch), body);
  }
}
