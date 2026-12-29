import { NativeTextReader, NativeTextResult } from './native-text.port';

// DOUBLE determinístico (não lê PDF de verdade). Convenção das fixtures sintéticas: 1ª linha "%PDF-x.y %native-text" marca PDF com camada de texto;
// páginas separadas por \f; página com o marcador "%no-text-layer" não tem camada (vai ao OCR). Sem o marcador no cabeçalho: sem camada nativa.
export class NativePdfTextDouble implements NativeTextReader {
  static readonly isDouble = true;
  readonly isDouble = true;
  async read(bytes: Buffer, mimeType: string): Promise<NativeTextResult | null> {
    if (mimeType !== 'application/pdf') return null;
    const raw = bytes.toString('utf8');
    const nl = raw.indexOf('\n');
    if (!raw.startsWith('%PDF-') || nl < 0 || !raw.slice(0, nl).includes('%native-text')) return null;
    const pages = raw
      .slice(nl + 1)
      .split('\f')
      .map((t, i) => ({ pageNo: i + 1, text: t.includes('%no-text-layer') || t.trim().length === 0 ? null : t }));
    return { engine: 'native-text-double', pages };
  }
}
