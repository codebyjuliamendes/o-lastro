import { LegalKind, LegalResearchPort, LegalSourceRecord } from './legal-research.port';

// DOUBLE com corpus SINTÉTICO (nenhuma lei/acórdão real; identificadores SINT-*). Não tem rede nem segredo.
export const SYNTHETIC_CORPUS: LegalSourceRecord[] = [
  {
    sourceRef: 'SINT-LEI-0001',
    kind: 'statute',
    canonicalCitation: 'Lei Sintética nº 1/2000, art. 5º',
    title: 'Lei Sintética sobre prazos de teste',
    excerpt: 'Texto sintético de teste sobre contagem de prazos.',
    officialUrl: 'https://fonte.invalid/lei-sintetica/1-2000#art5',
  },
  {
    sourceRef: 'SINT-AC-0001',
    kind: 'precedent',
    canonicalCitation: 'Acórdão Sintético SINT-AC-0001/2024',
    title: 'Acórdão sintético sobre ônus da prova',
    excerpt: 'Ementa sintética de teste sobre ônus da prova.',
    officialUrl: 'https://fonte.invalid/acordao-sintetico/SINT-AC-0001-2024',
  },
];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export class SyntheticLegalResearch implements LegalResearchPort {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  /** injeção de teste: registros "fantasma" que a busca devolve mas a fonte NÃO resolve (o verificador deve descartá-los) */
  constructor(private readonly phantoms: LegalSourceRecord[] = []) {}
  search(query: string): Promise<LegalSourceRecord[]> {
    const q = norm(query);
    const hits = [...SYNTHETIC_CORPUS, ...this.phantoms].filter(
      (r) => norm(`${r.title} ${r.excerpt} ${r.canonicalCitation}`).includes(q) || q.split(' ').some((w) => w.length > 4 && norm(r.title).includes(w)),
    );
    return Promise.resolve(hits);
  }
  resolve(kind: LegalKind, reference: string): Promise<LegalSourceRecord | null> {
    const ref = norm(reference);
    return Promise.resolve(SYNTHETIC_CORPUS.find((r) => r.kind === kind && norm(r.canonicalCitation) === ref) ?? null);
  }
}
