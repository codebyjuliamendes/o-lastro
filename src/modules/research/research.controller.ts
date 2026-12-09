import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { ResearchService } from './research.service';

type R = { ctx: RequestContext };

@Controller('v1')
export class ResearchController {
  constructor(private readonly svc: ResearchService) {}

  /** Extensão FORA do contrato (PEND-V-84): pesquisa com verificação de citação; só devolve resultado verificado na fonte. */
  @Costly()
  @Post('cases/:caseId/legal-research')
  @RequirePermission('case.read')
  @HttpCode(200)
  search(@Req() req: R, @Param('caseId', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.svc.search(req.ctx, id, body);
  }
}
