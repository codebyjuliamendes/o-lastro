import { OcrEngine, OcrResult } from './ocr.port';

// DOUBLE determinístico: trata os bytes como texto UTF-8 sintético; form feed (\f) separa páginas. Não é OCR; só permite testar o pipeline sem provedor.
export class TextOcrDouble implements OcrEngine {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  async read(bytes: Buffer): Promise<OcrResult> {
    // fixtures sintéticas começam com a linha de assinatura "%PDF-x.y" (magic bytes exigidos no upload); não faz parte do texto
    const raw = bytes.toString('utf8');
    const pages = (raw.startsWith('%PDF-') ? raw.slice(raw.indexOf('\n') + 1) : raw)
      .split('\f')
      .map((text, i) => ({ pageNo: i + 1, text, confidence: 0.99 }))
      .filter((p) => p.text.trim().length > 0);
    return { engine: 'text-ocr-double', pages };
  }
}
