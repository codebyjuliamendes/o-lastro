import { Controller, Get, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { ReadinessService } from './readiness.service';

type R = { ctx: RequestContext };

@Controller('v1/cases/:caseId')
export class ReadinessController {
  constructor(private readonly svc: ReadinessService) {}

  @Get('readiness') // EP-CAS-013 (RI-6)
  @RequirePermission('case.read')
  get(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string) {
    return this.svc.forCase(req.ctx, id);
  }
}
