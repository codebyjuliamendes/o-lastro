import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { CourtLookupService } from './court-lookup.service';

type R = { ctx: RequestContext };

@Controller('v1')
export class CourtLookupController {
  constructor(private readonly svc: CourtLookupService) {}

  /** Extensão FORA do contrato (PEND-F-06): consulta ao tribunal por porta; flag desligada por padrão; devolve só CANDIDATOS com fonte. */
  @Costly()
  @Post('cases/:caseId/court-lookup')
  @RequirePermission('case.read')
  @HttpCode(200)
  lookup(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.svc.lookup(req.ctx, id, body);
  }
}
