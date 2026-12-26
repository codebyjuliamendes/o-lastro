import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { isoCol, requireCase } from '../../shared/api';
import { DB, RequestContext } from '../../shared/request-context';
import { ReadinessMissing, ReadinessPort, ReadinessReport } from './readiness.port';

// Valor persistido pelo banco (gatilhos, papel readiness_writer); partes calculadas pela MESMA função SQL da fórmula (sem duplicar regra em TS).
const SQL_ROW = `select pct::text as pct, formula_version as "formulaVersion", steps_counted as "stepsCounted", steps_completed as "stepsCompleted",
    ${isoCol('computed_at', '"computedAt"')} from app.case_readiness where tenant_id = $1 and case_id = $2`;
const SQL_LIVE = `select pct::text as pct, formula_version as "formulaVersion", steps_counted as "stepsCounted", steps_completed as "stepsCompleted",
    docs_completed, docs_counted, facts_completed, facts_counted, dossier_completed, dossier_counted
  from app.compute_case_readiness($1, $2)`;

type Row = { pct: string; formulaVersion: number; stepsCounted: number; stepsCompleted: number };
type Live = Row & Record<'docs_completed' | 'docs_counted' | 'facts_completed' | 'facts_counted' | 'dossier_completed' | 'dossier_counted', number>;

@Injectable()
export class ReadinessService implements ReadinessPort {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** EP-CAS-013 (RI-6): índice com fórmula versionada, "n de m" e partes que faltam. Não mede mérito (MSG-060 na UI). */
  forCase(ctx: RequestContext, caseId: string): Promise<ReadinessReport> {
    return this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId);
      const live = (await tx.query<Live>(SQL_LIVE, [ctx.tenantId, caseId])).rows[0]!;
      const row = (await tx.query<Row & { computedAt: string }>(SQL_ROW, [ctx.tenantId, caseId])).rows[0];
      const parts: ReadinessMissing[] = [
        { part: 'documents', completed: live.docs_completed, counted: live.docs_counted },
        { part: 'facts', completed: live.facts_completed, counted: live.facts_counted },
        { part: 'dossier', completed: live.dossier_completed, counted: live.dossier_counted },
      ];
      const base = row ?? live;
      return {
        caseId,
        pct: base.pct,
        formulaVersion: base.formulaVersion,
        stepsCounted: base.stepsCounted,
        stepsCompleted: base.stepsCompleted,
        computedAt: row?.computedAt ?? null,
        missingItems: parts.filter((p) => p.completed < p.counted),
      };
    });
  }
}
