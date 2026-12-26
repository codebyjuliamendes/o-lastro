// T3-008 (ADR-013): leitura da camada de texto NATIVA do PDF, por página, antes do OCR. Adaptador real (biblioteca de PDF) NÃO escolhido:
// depende do SPK-02 e de revisão boring-tech-advisor (PEND-V-101). `text = null` = página sem camada de texto confiável (vai ao OCR).
export interface NativePage {
  pageNo: number;
  text: string | null;
}
export interface NativeTextResult {
  engine: string;
  pages: NativePage[];
}
export interface NativeTextReader {
  /** Devolve null quando o arquivo não tem camada de texto (ex.: imagem) ou o tipo não é suportado. */
  read(bytes: Buffer, mimeType: string): Promise<NativeTextResult | null>;
}
export const NATIVE_TEXT_READER = Symbol('NATIVE_TEXT_READER');
