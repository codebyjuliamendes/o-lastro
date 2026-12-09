// Porta de pesquisa jurídica (legislação/jurisprudência; EP-25, MOD-24 reservado). Provedor/fonte oficial real é pendência (VER-IA-016): hoje só double SINTÉTICO.
// A porta devolve candidatos; NADA dela vale como citação até o VERIFICADOR resolver a referência na fonte (US-25-01/02: nunca jurisprudência fictícia).
export type LegalKind = 'statute' | 'precedent';
export interface LegalSourceRecord {
  /** identificador estável do registro NA FONTE */
  sourceRef: string;
  kind: LegalKind;
  /** forma canônica da citação, como a fonte a escreve */
  canonicalCitation: string;
  title: string;
  /** ementa/trecho oficial (conteúdo público; não é dado de cliente) */
  excerpt: string;
  /** endereço oficial verificável do registro */
  officialUrl: string;
}
export interface LegalResearchPort {
  search(query: string): Promise<LegalSourceRecord[]>;
  /** Resolve uma referência escrita pela pessoa/IA contra a fonte. null = NÃO resolve (nunca inventar nem aproximar). */
  /** `signal` é abortado quando o verificador desiste (timeout): o adaptador DEVE repassá-lo ao cliente HTTP para cancelar a chamada pendurada. */
  resolve(kind: LegalKind, reference: string, opts?: { signal?: AbortSignal }): Promise<LegalSourceRecord | null>;
}
export const LEGAL_RESEARCH = Symbol('LEGAL_RESEARCH');
