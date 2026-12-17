// Porta de consulta a tribunal por número CNJ (PEND-F-06; T6-001 = decisão da fundadora, ABERTA). Hoje só double SINTÉTICO: nenhum adaptador real, nenhuma URL, nenhuma credencial.
// O que a porta devolve é CANDIDATO: movimento/prazo só têm valor com fonte + localizador (RI-2) e prazo processual nunca vira prazo sem confirmação humana (RI-4).
/** Origem verificável do dado: identificador do registro na fonte + página/identificador do ato dentro dela. */
export interface CourtSourceRef {
  sourceRef: string;
  /** página ou identificador do ato na fonte (ex.: "p. 3", "evento 12") */
  locator: string;
}
export interface CourtMovement {
  /** data civil do movimento (YYYY-MM-DD) */
  occurredOn: string;
  description: string;
  source: CourtSourceRef;
}
export interface CourtDeadlineCandidate {
  hintText: string;
  /** data sugerida pela fonte (YYYY-MM-DD), se houver; NUNCA vale como prazo confirmado */
  dueOn?: string;
  source: CourtSourceRef;
}
export interface CourtLookupResult {
  cnjNumber: string;
  movements: CourtMovement[];
  deadlineCandidates: CourtDeadlineCandidate[];
}
export interface CourtLookupPort {
  /** null = processo não encontrado na fonte. `signal` é abortado em timeout: o adaptador DEVE repassá-lo ao cliente HTTP. */
  lookup(cnjNumber: string, opts?: { signal?: AbortSignal }): Promise<CourtLookupResult | null>;
}
export const COURT_LOOKUP = Symbol('COURT_LOOKUP');
