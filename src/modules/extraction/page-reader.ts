import { NativeTextReader } from './native-text.port';
import { OcrEngine } from './ocr.port';

/**
 * Limiar de legibilidade por página (REQ-IA-ING-023). VALOR PROVISÓRIO: TODO(PEND-V-101) definir no SPK-02 contra o golden set.
 * Página abaixo dele é gravada com a qualidade medida (aviso na EP-DOC-009/010) e NÃO vai ao LLM: não gera dado "confiável".
 */
export const LEGIBILITY_MIN = 0.6;

export interface PageRead {
  pageNo: number;
  text: string;
  source: 'native_pdf' | 'ocr';
  engine: string;
  confidence: number;
  legible: boolean;
}

/**
 * T3-008 (ADR-013): texto nativo primeiro; OCR (porta) só se alguma página não tem camada de texto, e só essas páginas usam o OCR.
 * Função pura sobre as portas: sem banco, sem efeito; quem grava é o ExtractionHandler.
 */
export async function readPagesNativeFirst(native: NativeTextReader | null, ocr: OcrEngine, bytes: Buffer, mime: string): Promise<PageRead[]> {
  const nat = native ? await native.read(bytes, mime) : null;
  const out = new Map<number, PageRead>();
  for (const p of nat?.pages ?? [])
    if (p.text !== null) out.set(p.pageNo, { pageNo: p.pageNo, text: p.text, source: 'native_pdf', engine: nat!.engine, confidence: 1, legible: true });
  const needsOcr = !nat || nat.pages.length === 0 || nat.pages.some((p) => p.text === null);
  if (needsOcr) {
    const o = await ocr.read(bytes, mime);
    for (const p of o.pages)
      if (!out.has(p.pageNo))
        out.set(p.pageNo, {
          pageNo: p.pageNo,
          text: p.text,
          source: 'ocr',
          engine: o.engine,
          confidence: p.confidence,
          legible: p.confidence >= LEGIBILITY_MIN,
        });
  }
  return [...out.values()].filter((p) => p.text.trim().length > 0).sort((a, b) => a.pageNo - b.pageNo);
}
