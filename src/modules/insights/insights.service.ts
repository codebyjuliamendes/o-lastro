import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { KeysetCursor, fieldError, notFound, readPage, toPage } from '../../shared/api';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { CATALOG_VERSION, INDICATORS, IndicatorDef, NOTICE, WINDOW_DAYS } from './indicator-catalog';

const NIL = '00000000-0000-4000-8000-000000000000';
const GRAN = ['day', 'week', 'month'] as const;
type Gran = (typeof GRAN)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_WINDOW_MS = 400 * 86400_000;
const item = (d: IndicatorDef) => ({
  code: d.code,
  name: d.name,
  description: d.description,
  measures: d.measures,
  unit: d.unit,
  supportsSeries: d.series !== undefined,
  individualAssessment: false as const,
  catalogVersion: CATALOG_VERSION,
});

/** EP-IND-001..004 (RI-6): contagens determinísticas sob a RLS do chamador; sem IA, sem pontuação e sem ranking individual (DEC-DS-007 pendente). */
@Injectable()
export class InsightsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  catalog(q: { limit?: string; cursor?: string }) {
    const { limit, after } = readPage(q);
    const start = after ? Number(after.k) + 1 : 0;
    if (!Number.isInteger(start) || start < 0) throw new ProblemError(400, 'invalid_cursor', 'Cursor inválido');
    const rows = INDICATORS.map((d, i) => ({ ...item(d), i })).slice(start, start + limit + 1);
    const p = toPage(rows, limit, (r) => ({ k: String(r.i), id: NIL }) as KeysetCursor);
    return { ...p, data: p.data.map(({ i: _i, ...r }) => (void _i, r)) };
  }

  private responsible(raw: unknown): string | null {
    if (raw === undefined) return null;
    if (typeof raw !== 'string' || !UUID.test(raw)) throw new ProblemError(400, 'invalid_filter', 'filter[responsibleId] inválido');
    return raw;
  }

  overview(ctx: RequestContext, q: { responsibleId?: unknown }) {
    const resp = this.responsible(q.responsibleId);
    // RI-6/DEC-DS-007: contagem por colega é ranking individual. Só owner/admin filtram por qualquer membro; os demais só pelo PRÓPRIO id.
    if (resp !== null && ctx.role !== 'owner' && ctx.role !== 'admin' && resp !== ctx.membershipId)
      throw new ProblemError(403, 'forbidden', 'Sem permissão para filtrar indicadores por outro membro');
    return this.db.inContext(ctx, async (tx) => {
      await tx.query("set local statement_timeout = '10s'"); // contagem ao vivo: nunca segura o pool além disso
      const indicators: Array<{ code: string; value: number; unit: string }> = [];
      for (const d of INDICATORS) {
        const n = (await tx.query<{ n: number }>(d.sql, [ctx.tenantId, resp])).rows[0]!.n;
        indicators.push({ code: d.code, value: n, unit: d.unit });
      }
      return {
        catalogVersion: CATALOG_VERSION,
        windowDays: WINDOW_DAYS,
        asOf: new Date().toISOString(),
        filters: { responsibleId: resp },
        indicators,
        notice: NOTICE,
      };
    });
  }

  series(ctx: RequestContext, code: string, q: { from?: unknown; to?: unknown; granularity?: unknown }) {
    const d = INDICATORS.find((x) => x.code === code) ?? notFound();
    if (!d.series) throw fieldError('/code', 'series_not_supported', 'Este indicador é uma contagem do momento, sem série temporal');
    const inst = (v: unknown, n: string): string => {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v) || Number.isNaN(Date.parse(v)))
        throw new ProblemError(400, 'invalid_filter', `filter[${n}] obrigatório (ISO 8601 com fuso)`);
      return new Date(v).toISOString();
    };
    const from = inst(q.from, 'from');
    const to = inst(q.to, 'to');
    if (Date.parse(from) >= Date.parse(to) || Date.parse(to) - Date.parse(from) > MAX_WINDOW_MS)
      throw new ProblemError(400, 'invalid_filter', 'Janela inválida (from < to; máximo 400 dias)');
    const g = q.granularity === undefined ? 'day' : q.granularity;
    if (!GRAN.includes(g as Gran)) throw new ProblemError(400, 'invalid_filter', 'granularity deve ser day, week ou month');
    const s = d.series;
    return this.db.inContext(ctx, async (tx) => {
      await tx.query("set local statement_timeout = '10s'");
      const r = await tx.query<{ start: string; value: number }>(s.sql, [ctx.tenantId, from, to, g]);
      return { code, catalogVersion: CATALOG_VERSION, granularity: g, from, to, points: r.rows, notice: NOTICE };
    });
  }

  /**
   * EP-IND-004: o acesso é a permissão `indicator.productivity` (controller; owner/admin/lawyer). O escopo "todos os membros" é a permissão dedicada
   * `indicator.productivity_all` (owner/admin por padrão; ajustável por escritório); sem ela, só a PRÓPRIA linha (sem comparação com colegas).
   * Sem escopo "todos" e sem membro identificado no contexto: 403 (nunca "todos" por membership nulo). Timeout próprio de 10 s (rota @Costly).
   */
  productivity(ctx: RequestContext) {
    return this.db.inContext(ctx, async (tx) => {
      await tx.query("set local statement_timeout = '10s'");
      const all = (await tx.query<{ ok: boolean }>('select app.has_permission($1) as ok', ['indicator.productivity_all'])).rows[0]?.ok === true;
      if (!all && !ctx.membershipId) throw new ProblemError(403, 'permission_denied', 'Acesso negado');
      const r = await tx.query<{ membershipId: string; role: string; activeCases: number; overdueTasks: number; completedTasks: number }>(
        `select m.id as "membershipId", m.role::text as role,
                (select count(*)::int from app.cases c where c.tenant_id = m.tenant_id and c.status = 'active' and c.responsible_membership_id = m.id) as "activeCases",
                (select count(*)::int from app.tasks t where t.tenant_id = m.tenant_id and t.assignee_membership_id = m.id and t.status not in ('done','canceled') and t.due_at < now()) as "overdueTasks",
                (select count(*)::int from app.tasks t where t.tenant_id = m.tenant_id and t.assignee_membership_id = m.id and t.status = 'done'
                    and t.completed_at >= now() - make_interval(days => $3)) as "completedTasks"
           from app.memberships m where m.tenant_id = $1 and m.status = 'active' and ($2::uuid is null or m.id = $2) order by m.id`,
        [ctx.tenantId, all ? null : ctx.membershipId, WINDOW_DAYS],
      );
      return { catalogVersion: CATALOG_VERSION, windowDays: WINDOW_DAYS, individualAssessment: false, notice: NOTICE, members: r.rows };
    });
  }
}
