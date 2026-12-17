import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { notFound, parseBody, requireCase } from '../../shared/api';
import { ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { COURT_LOOKUP, CourtDeadlineCandidate, CourtLookupPort, CourtMovement, CourtSourceRef } from './court-lookup.port';

/** Feature flag: DESLIGADA por padrão; só o valor exato "true" liga. Lida a cada chamada (sem cache) para o desligamento valer na hora. */
export const courtLookupEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env['COURT_LOOKUP_ENABLED'] === 'true';

const Body = z.object({}).strict(); // o número do processo vem do processo DO CASO, nunca do corpo
const hasSource = (s: CourtSourceRef | undefined): s is CourtSourceRef => !!s && s.sourceRef.trim() !== '' && s.locator.trim() !== '';

export interface CourtLookupResponse {
  data: {
    cnjNumber: string;
    movements: CourtMovement[];
    deadlineCandidates: Array<CourtDeadlineCandidate & { status: 'candidate'; requiresHumanConfirmation: true }>;
  };
  discarded: number;
}
/**
 * Consulta por PORTA (double). Não persiste NADA e não loga conteúdo: o prazo processual vindo daqui é apenas CANDIDATO (RI-4); a confirmação humana é
 * outro fluxo (procedural_deadline.confirm). Item sem fonte+localizador é descartado e contado (RI-2). Caso de outro tenant = 404 (RI-7).
 */
@Injectable()
export class CourtLookupService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(COURT_LOOKUP) private readonly port: CourtLookupPort,
  ) {}

  async lookup(ctx: RequestContext, caseId: string, raw: unknown): Promise<CourtLookupResponse> {
    if (!courtLookupEnabled()) throw new ProblemError(403, 'permission_denied', 'Consulta a tribunal desabilitada');
    parseBody(Body, raw);
    const cnj = await this.db.inContext(ctx, async (tx) => {
      await requireCase(tx, ctx, caseId); // IDOR: 404 se o caso não é visível
      const r = await tx.query<{ cnj_number: string | null }>(
        `select cnj_number from app.proceedings where tenant_id = $1 and case_id = $2 and cnj_number is not null order by is_primary desc, created_at, id limit 1`,
        [ctx.tenantId, caseId],
      );
      return r.rows[0]?.cnj_number ?? null;
    });
    if (!cnj) throw new ProblemError(422, 'validation_failed', 'O caso não tem processo com número CNJ');
    const found = await this.port.lookup(cnj);
    if (!found) return notFound();
    let discarded = 0;
    const movements = found.movements.filter((m) => (hasSource(m.source) ? true : (discarded++, false)));
    const deadlineCandidates = found.deadlineCandidates
      .filter((c) => (hasSource(c.source) ? true : (discarded++, false)))
      .map((c) => ({ ...c, status: 'candidate' as const, requiresHumanConfirmation: true as const }));
    return { data: { cnjNumber: cnj, movements, deadlineCandidates }, discarded };
  }
}
