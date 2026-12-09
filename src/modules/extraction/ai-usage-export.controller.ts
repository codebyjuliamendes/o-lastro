import { Body, Controller, Headers, HttpCode, Post, Req, Res } from '@nestjs/common';
import { RequestContext } from '../../shared/request-context';
import { RequirePermission } from '../authz/require-permission.decorator';
import { Costly } from '../authz/costly-route.guard';
import { AiUsageExportService } from './ai-usage-export.service';

type R = { ctx: RequestContext };
type Res = { setHeader(k: string, v: string): void };

@Controller('v1/audit')
export class AiUsageExportController {
  constructor(private readonly svc: AiUsageExportService) {}

  @Costly()
  @Post('exports') // EP-AUD-005 (T3-025): registro de uso de IA por caso
  @RequirePermission('audit.read')
  @HttpCode(202)
  async create(@Req() req: R, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown, @Res({ passthrough: true }) res: Res) {
    const o = await this.svc.export(req.ctx, key, body);
    res.setHeader('Location', `/v1/operations/${o.id}`);
    if (o.replayed) res.setHeader('Idempotency-Replayed', 'true');
    return this.svc.operation(req.ctx, o.id);
  }
}
