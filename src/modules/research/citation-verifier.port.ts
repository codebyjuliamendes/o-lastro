import { LegalKind } from './legal-research.port';

export type CitationVerdict =
  | { status: 'verified'; sourceRef: string; sourceSha256: Buffer; officialUrl: string; canonicalCitation: string; verifier: string }
  | { status: 'unverified'; verifier: string };
/** Verificador de citação jurídica (RI-2/US-25-02): a citação só é "verificada" se RESOLVE na fonte e bate com a forma canônica; senão fica marcada sem fonte. */
export interface CitationVerifier {
  verify(kind: LegalKind, reference: string): Promise<CitationVerdict>;
}
export const CITATION_VERIFIER = Symbol('CITATION_VERIFIER');
