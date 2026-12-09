import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { decodeCursor, parseLimit } from '../../shared/http';
import { ProblemError } from '../../shared/problem';
import { AuthenticatedOnly, RequirePermission } from '../authz/require-permission.decorator';
import { IdentityService } from './identity.service';

const badLimit = (m: string): never => {
  throw new ProblemError(400, 'invalid_request', m);
};

@Controller('v1')
export class IdentityController {
  constructor(private readonly svc: IdentityService) {}

  @Get('session') // EP-AUTH-001
  @AuthenticatedOnly()
  session(@Req() req: { ctx: RequestContext }) {
    return this.svc.session(req.ctx);
  }

  @Get('tenant') // EP-TEN-001 (tenant implícito: o do token)
  @AuthenticatedOnly()
  tenant(@Req() req: { ctx: RequestContext }) {
    return this.svc.currentTenant(req.ctx);
  }

  @Get('members') // EP-MEM-001
  @RequirePermission('member.read')
  members(@Req() req: { ctx: RequestContext }, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    const after = cursor === undefined ? null : decodeCursor<{ id?: string }>(cursor, () => badCursor()).id;
    if (cursor !== undefined && !(typeof after === 'string' && /^[0-9a-f-]{36}$/.test(after))) badCursor();
    return this.svc.listMembers(req.ctx, parseLimit(limit, badLimit), after ?? null);
  }

  @Get('members/:id') // EP-MEM-003 (detalhe; o contrato numera EP-MEM-003)
  @RequirePermission('member.read')
  member(@Req() req: { ctx: RequestContext }, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.getMember(req.ctx, id);
  }
}

function badCursor(): never {
  throw new ProblemError(400, 'invalid_cursor', 'Cursor inválido');
}
