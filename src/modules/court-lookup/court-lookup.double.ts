import { CourtLookupPort, CourtLookupResult } from './court-lookup.port';

// DOUBLE determinístico com fixtures FICTÍCIAS (SINT-*; nenhum processo, tribunal ou prazo real). Sem rede, sem segredo.
const FIXTURE_CNJ = '0000001-00.2026.8.10.0001'; // mesmo número sintético do seed de testes
const FIXTURES: Record<string, CourtLookupResult> = {
  [FIXTURE_CNJ]: {
    cnjNumber: FIXTURE_CNJ,
    movements: [
      {
        occurredOn: '2026-01-10',
        description: 'Movimento sintético: petição inicial recebida (fictício).',
        source: { sourceRef: 'SINT-PROC-0001', locator: 'evento 1' },
      },
      {
        occurredOn: '2026-01-20',
        description: 'Movimento sintético: intimação expedida (fictício).',
        source: { sourceRef: 'SINT-PROC-0001', locator: 'evento 2' },
      },
    ],
    deadlineCandidates: [
      {
        hintText: 'Candidato sintético: manifestação em 15 dias (fictício).',
        dueOn: '2026-02-10',
        source: { sourceRef: 'SINT-PROC-0001', locator: 'evento 2' },
      },
    ],
  },
};
export class SyntheticCourtLookup implements CourtLookupPort {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  /** injeção de teste: acrescenta um candidato SEM fonte/localizador, que o serviço deve descartar */
  injectUnsourced = false;
  lookup(cnjNumber: string): Promise<CourtLookupResult | null> {
    const f = FIXTURES[cnjNumber];
    if (!f) return Promise.resolve(null);
    const out: CourtLookupResult = structuredClone(f);
    if (this.injectUnsourced) out.deadlineCandidates.push({ hintText: 'SEM FONTE (sintético)', source: { sourceRef: '', locator: '' } });
    return Promise.resolve(out);
  }
}
