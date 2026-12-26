import type { CaseDocument, Evidence } from '../types';

// ---------- evidência (RI-2) ----------

/** Verificação em código: o trecho citado existe literalmente na linha da página citada. Nunca confiar no modelo. */
export function verifyEvidence(doc: CaseDocument | undefined, ev: Evidence | undefined): boolean {
  if (!doc || !ev || doc.id !== ev.documentId) return false;
  const page = doc.pages.find((p) => p.number === ev.page);
  const line = page?.lines[ev.lineIndex];
  return !!line && ev.quote.length > 0 && line.includes(ev.quote);
}
