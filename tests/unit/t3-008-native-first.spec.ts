// T3-008 (US-10-01, ADR-013, RI-2): leitura nativa-primeiro por página; OCR (porta) só para página sem camada de texto; método e qualidade por página.
// Dados sintéticos. Falha esperada se: o OCR for chamado com todas as páginas nativas; página sem texto nativo não cair no OCR; página ilegível ir ao LLM.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NativePdfTextDouble } from '../../src/modules/extraction/native-text.double';
import { TextOcrDouble } from '../../src/modules/extraction/ocr.double';
import { OcrEngine, OcrResult } from '../../src/modules/extraction/ocr.port';
import { LEGIBILITY_MIN, readPagesNativeFirst } from '../../src/modules/extraction/page-reader';

class CountingOcr implements OcrEngine {
  calls = 0;
  constructor(private readonly inner: OcrEngine) {}
  async read(b: Buffer, m: string): Promise<OcrResult> {
    this.calls++;
    return this.inner.read(b, m);
  }
}
const pdf = (header: string, pages: string[]) => Buffer.from(`${header}\n${pages.join('\f')}`, 'utf8');

describe('T3-008 leitura nativa-primeiro', () => {
  test('PDF nativo: todas as páginas com camada de texto, OCR NÃO é chamado', async () => {
    const ocr = new CountingOcr(new TextOcrDouble());
    const r = await readPagesNativeFirst(new NativePdfTextDouble(), ocr, pdf('%PDF-1.7 %native-text', ['Pág um', 'Pág dois']), 'application/pdf');
    assert.equal(ocr.calls, 0);
    assert.deepEqual(
      r.map((p) => [p.pageNo, p.source, p.text]),
      [
        [1, 'native_pdf', 'Pág um'],
        [2, 'native_pdf', 'Pág dois'],
      ],
    );
    assert.ok(r.every((p) => p.legible));
  });
  test('PDF misto: página sem camada de texto cai no OCR; as nativas ficam nativas', async () => {
    const ocr = new CountingOcr(new TextOcrDouble());
    const r = await readPagesNativeFirst(new NativePdfTextDouble(), ocr, pdf('%PDF-1.7 %native-text', ['Nativa', '%no-text-layer']), 'application/pdf');
    assert.equal(ocr.calls, 1);
    assert.deepEqual(
      r.map((p) => [p.pageNo, p.source]),
      [
        [1, 'native_pdf'],
        [2, 'ocr'],
      ],
    );
  });
  test('foto de celular (sem camada nativa): tudo por OCR, com método e confiança', async () => {
    const ocr = new CountingOcr(new TextOcrDouble());
    const r = await readPagesNativeFirst(new NativePdfTextDouble(), ocr, Buffer.from('Foto texto', 'utf8'), 'image/jpeg');
    assert.equal(ocr.calls, 1);
    assert.deepEqual(
      r.map((p) => [p.source, p.engine, p.confidence]),
      [['ocr', 'text-ocr-double', 0.99]],
    );
  });
  test('baixa qualidade gera aviso (legible=false), não dado confiável', async () => {
    const low: OcrEngine = { read: async () => ({ engine: 'low', pages: [{ pageNo: 1, text: 'borrado', confidence: LEGIBILITY_MIN - 0.01 }] }) };
    const r = await readPagesNativeFirst(null, low, Buffer.from('x'), 'image/jpeg');
    assert.equal(r[0]!.legible, false);
  });
  test('sem leitor nativo configurado: comportamento anterior (só OCR)', async () => {
    const ocr = new CountingOcr(new TextOcrDouble());
    const r = await readPagesNativeFirst(null, ocr, pdf('%PDF-1.7 %native-text', ['A']), 'application/pdf');
    assert.equal(ocr.calls, 1);
    assert.equal(r[0]!.source, 'ocr');
  });
});
