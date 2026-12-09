import { Body, Controller, Get, Headers, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { decodeCursor, parseLimit } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { AuditService } from './audit.service';
import { AuditVerifyService } from './audit-verify.service';

const bad = (m: string): never => {
  throw new ProblemError(400, 'invalid_request', m);
};
const badFilter = (m: string): never => {
  throw new ProblemError(400, 'invalid_filter', m);
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const list = (v: unknown, name: string, uuid: boolean): string[] | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') return badFilter(`filter[${name}] inválido`);
  const items = v.split(',');
  if (items.length > 20 || items.some((x) => (uuid ? !UUID.test(x) : !/^[A-Za-z0-9_.-]{1,80}$/.test(x)))) return badFilter(`filter[${name}] inválido`);
  return items;
};
const instant = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v) || Number.isNaN(Date.parse(v)))
    return badFilter(`filter[${name}] obrigatório (ISO 8601 com fuso; REQ-API-056)`);
  return v;
};

@Controller('v1/audit')
export class AuditController {
  constructor(
    private readonly svc: AuditService,
    private readonly verifySvc: AuditVerifyService,
  ) {}
  @Get('events') // EP-AUD-001: janela de tempo obrigatória (REQ-API-056)
  @RequirePermission('audit.read')
  events(@Req() req: { ctx: RequestContext }, @Query() query: Record<string, unknown>) {
    const from = instant(query['filter[from]'], 'from');
    const to = instant(query['filter[to]'], 'to');
    if (Date.parse(from) >= Date.parse(to)) badFilter('filter[from] deve ser anterior a filter[to]');
    const cur = query['cursor'];
    let after: { t: string; id: string } | null = null;
    if (cur !== undefined) {
      const c = typeof cur === 'string' ? decodeCursor<{ t?: unknown; id?: unknown }>(cur, () => badCursor()) : badCursor();
      if (typeof c.t !== 'string' || typeof c.id !== 'string' || !/^\d{1,19}$/.test(c.id) || Number.isNaN(Date.parse(c.t))) badCursor();
      after = { t: c.t as string, id: c.id as string };
    }
    return this.svc.events(req.ctx, {
      from,
      to,
      actorId: list(query['filter[actorId]'], 'actorId', true),
      entityType: list(query['filter[entityType]'], 'entityType', false),
      entityId: list(query['filter[entityId]'], 'entityId', true),
      action: list(query['filter[action]'], 'action', false),
      limit: parseLimit(query['limit'] as string | undefined, bad),
      after,
    });
  }

  @Post('verify') // EP-AUD-004 (T5-026): verificação interna da cadeia; âncora externa NÃO incluída (PEND-B03)
  @RequirePermission('audit.read')
  @Costly()
  @HttpCode(202)
  async verify(
    @Req() req: { ctx: RequestContext },
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: { setHeader(k: string, v: string): void },
  ) {
    const mode = (body as { mode?: unknown } | undefined)?.mode;
    if (mode !== undefined && mode !== 'incremental' && mode !== 'full') throw new ProblemError(400, 'invalid_request', 'mode deve ser incremental ou full');
    const o = await this.verifySvc.verify(req.ctx, key, mode === 'full' ? 'full' : 'incremental');
    res.setHeader('Location', `/v1/operations/${o.body.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return this.verifySvc.operation(req.ctx, o.body.id);
  }

  @Get('seals') // EP-AUD-003 (T0-018)
  @RequirePermission('audit.read')
  seals(@Req() req: { ctx: RequestContext }, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    const n = parseLimit(limit, bad);
    let after = 0;
    if (cursor !== undefined) {
      const raw = /^[A-Za-z0-9_-]{1,32}$/.test(cursor) ? Buffer.from(cursor, 'base64url').toString() : '';
      if (!/^\d{1,15}$/.test(raw)) badCursor();
      after = Number(raw);
    }
    return this.svc.seals(req.ctx, n, after);
  }
}

function badCursor(): never {
  throw new ProblemError(400, 'invalid_cursor', 'Cursor inválido');
}
