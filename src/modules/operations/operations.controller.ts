import { Controller, Get, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { AuthenticatedOnly } from '../authz/require-permission.decorator';
import { OperationsService } from './operations.service';

@Controller('v1/operations')
export class OperationsController {
  constructor(private readonly svc: OperationsService) {}
  @Get(':operationId') // EP-OPS-001: autorização por linha (RLS): criador ou quem tem ai.run
  @AuthenticatedOnly()
  get(@Req() req: { ctx: RequestContext }, @Param('operationId', new ParseUUIDPipe()) id: string) {
    return this.svc.get(req.ctx, id);
  }
}
