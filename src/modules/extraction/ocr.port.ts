// Porta de OCR/extração de texto (provedor real indefinido: PEND-V-53/V-68). Página, texto e confiança vêm DO OCR, nunca do LLM (doc 06).
export interface OcrPage {
  pageNo: number;
  text: string;
  confidence: number; // 0..1
}
export interface OcrResult {
  engine: string;
  pages: OcrPage[];
}
export interface OcrEngine {
  read(bytes: Buffer, mimeType: string): Promise<OcrResult>;
}
export const OCR_ENGINE = Symbol('OCR_ENGINE');
