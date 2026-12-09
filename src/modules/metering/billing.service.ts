import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { KeysetCursor, readPage, toPage } from '../../shared/api';
import { Page } from '../../shared/http';
import { DB, RequestContext } from '../../shared/request-context';

/** EP-BIL-002: consumo do mês corrente por métrica (fuso do tenant) + limite do plano (null = ilimitado). Somente leitura. */
@Injectable()
export class BillingService {
  constructor(@Inject(DB) private readonly db: Database) {}

  usage(ctx: RequestContext, q: { limit?: string; cursor?: string }): Promise<Page<Record<string, unknown>>> {
    const { limit, after } = readPage(q); // cursor = nome da métrica (ordem estável); id fixo exigido pelo formato do cursor
    return this.db.inContext(ctx, async (tx) => {
      const r = await tx.query<{ metric: string; used: number; periodStart: string; limit: number | null }>(
        `with t as (select (clock_timestamp() at time zone coalesce(timezone, 'UTC'))::date as today from app.tenants where id = $1),
              p as (select date_trunc('month', today)::date as ps, today from t)
         select m::text as metric, coalesce(r.used, 0)::float8 as used, to_char(p.ps, 'YYYY-MM-DD') as "periodStart", e.period_limit::float8 as "limit"
           from unnest(enum_range(null::app.usage_metric)) m cross join p
           left join app.usage_rollups r on r.tenant_id = $1 and r.metric = m and r.period_start = p.ps
           left join app.plan_entitlements e on e.tenant_id = $1 and e.metric = m and e.valid_from <= p.today and (e.valid_to is null or e.valid_to > p.today)
          where ($2::text is null or m::text > $2) order by m::text limit $3`,
        [ctx.tenantId, after?.k ?? null, limit + 1],
      );
      const p = toPage(r.rows, limit, (x) => ({ k: x.metric, id: '00000000-0000-4000-8000-000000000000' }) as KeysetCursor);
      return p;
    });
  }
}
