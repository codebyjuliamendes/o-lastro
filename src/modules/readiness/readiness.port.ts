import { RequestContext } from '../../shared/request-context';

// Porta do MOD-21 readiness (RI-6, ADR-019): leitura do Índice de Preparação por caso para outros módulos (ex.: painel do caso, indicadores).
export type ReadinessPart = 'documents' | 'facts' | 'dossier';
export interface ReadinessMissing {
  part: ReadinessPart;
  completed: number;
  counted: number;
}
export interface ReadinessReport {
  caseId: string;
  /** decimal como string (doc 05: sem float na borda) */
  pct: string;
  formulaVersion: number;
  stepsCounted: number;
  stepsCompleted: number;
  /** null: caso sem nenhum recálculo persistido ainda (valor calculado na leitura, sem persistir) */
  computedAt: string | null;
  missingItems: ReadinessMissing[];
}
export interface ReadinessPort {
  forCase(ctx: RequestContext, caseId: string): Promise<ReadinessReport>;
}
export const READINESS_PORT = Symbol('READINESS_PORT');
