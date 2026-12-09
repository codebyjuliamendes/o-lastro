// T4-001/T4-002: leitor de .docx por código (sem macro, sem vínculo externo, limites de zip). Dados sintéticos.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { DocxError, readDocx } from '../../src/modules/templates/docx-reader';
import { readZip, ZipError } from '../../src/modules/templates/zip';
import { makeDocx, zip } from '../support/docx';

describe('docx-reader', () => {
  test('extrai variáveis, tipos e fidelidade', () => {
    const r = readDocx(
      makeDocx({ paragraphs: ['Autor: {{autor.nome:party}}', 'Valor {{valor:money}} e {{valor:money}}', 'Fim'], header: true, footer: true, numbering: true }),
    );
    assert.deepEqual(
      r.variables.map((v) => [v.key, v.type, v.occurrences]),
      [
        ['autor.nome', 'party', 1],
        ['valor', 'money', 2],
      ],
    );
    assert.equal(r.fidelity.ok, true);
    assert.equal(r.fidelity.headers, 1);
    assert.equal(r.fidelity.footers, 1);
    assert.equal(r.fidelity.numbering, true);
  });
  test('fidelidade falha: sem margens, sem estilos, variável inválida/tipo conflitante', () => {
    const r = readDocx(makeDocx({ paragraphs: ['{{A B}} {{x:text}} {{x:date}}'], margins: false, styles: false }));
    assert.equal(r.fidelity.ok, false);
    for (const i of ['margens_ausentes', 'estilos_ausentes', 'variavel_tipo_conflitante:x']) assert.ok(r.fidelity.issues.includes(i), i);
    assert.ok(r.fidelity.issues.some((i) => i.startsWith('variavel_invalida')));
  });
  test('macro e vínculo externo', () => {
    assert.throws(
      () => readDocx(makeDocx({ paragraphs: ['a'], macro: true })),
      (e: DocxError) => e.code === 'macro_not_allowed',
    );
    assert.ok(readDocx(makeDocx({ paragraphs: ['a'], externalLink: true })).fidelity.issues.includes('vinculo_externo'));
  });
  test('não-docx e zip bomb', () => {
    assert.throws(() => readDocx(Buffer.from('nao e zip')), DocxError);
    const bomb = zip({ '[Content_Types].xml': 'x', 'word/document.xml': Buffer.alloc(6_000_000, 65) });
    assert.ok(deflateRawSync(Buffer.alloc(6_000_000, 65)).length < 100_000);
    assert.throws(() => readDocx(bomb), DocxError);
  });

  const REL = (attrs: string) =>
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship ${attrs}/></Relationships>`;
  test('B1 (security-reviewer): XML patológico é rejeitado/lido em tempo linear (sem O(n²))', () => {
    const t0 = Date.now();
    // 300 mil `<w:p>` sem fechamento e 300 mil `<w:t ` sem `>`: regex ingênua explode; scanner linear + teto responde rápido
    for (const rawBody of ['<w:p>'.repeat(300_000), '<w:p><w:r>' + '<w:t '.repeat(300_000), '<w:p>' + '<w:t>x'.repeat(200_000)]) {
      try {
        readDocx(makeDocx({ paragraphs: ['a'], rawBody }));
      } catch (e) {
        assert.ok(e instanceof DocxError, 'só DocxError (nunca exceção crua)');
      }
    }
    assert.ok(Date.now() - t0 < 3000, `levou ${Date.now() - t0} ms`);
  });
  test('S9 (security-reviewer): parágrafo `{{{{{...}}` não é quadrático e as issues de fidelidade têm teto', () => {
    const t0 = Date.now();
    const r = readDocx(makeDocx({ paragraphs: ['{'.repeat(4_900) + '}}', '{{x}}'] }));
    assert.deepEqual(
      r.variables.map((v) => v.key),
      ['x'],
      'variável legítima continua lida',
    );
    assert.ok(Date.now() - t0 < 1500, `levou ${Date.now() - t0} ms`);
    const many = readDocx(makeDocx({ paragraphs: [Array.from({ length: 400 }, (_, i) => `{{A B${i}}}`).join(' ')] }));
    assert.ok(many.fidelity.issues.length <= 51, `issues ${many.fidelity.issues.length}`);
    assert.ok(many.fidelity.issues.includes('issues_truncadas'));
  });
  test('S5: vínculo externo com aspas simples/ordem diferente, objetos embutidos, campos externos e hiperlink externo são sinalizados', () => {
    const base = { paragraphs: ['a'] };
    const has = (o: object, issue: string) => assert.ok(readDocx(makeDocx({ ...base, ...o })).fidelity.issues.includes(issue), issue);
    has(
      {
        extraFiles: {
          'word/_rels/document.xml.rels': REL(
            `TargetMode='External' Target='http://x.invalid/a' Type='http://schemas.microsoft.com/office/2006/relationships/oleObject'`,
          ),
        },
      },
      'vinculo_externo',
    );
    has(
      { extraFiles: { 'word/_rels/document.xml.rels': REL(`Type="http://x/relationships/image" Target="http://x.invalid/i.png" TargetMode="External"`) } },
      'vinculo_externo',
    );
    const hl = readDocx(
      makeDocx({
        ...base,
        extraFiles: { 'word/_rels/document.xml.rels': REL(`Type="http://x/relationships/hyperlink" Target="http://x.invalid" TargetMode="External"`) },
      }),
    );
    assert.deepEqual(hl.fidelity.warnings, ['hiperlink_externo']);
    assert.equal(hl.fidelity.ok, true, 'hiperlink só avisa');
    has({ extraFiles: { 'word/embeddings/oleObject1.bin': 'x' } }, 'objeto_embutido');
    has({ extraFiles: { 'word/activeX/activeX1.xml': 'x' } }, 'objeto_embutido');
    has(
      {
        rawBody:
          '<w:p><w:r><w:instrText> INCLUDETEXT "c:\\x.docx" </w:instrText></w:r></w:p><w:sectPr><w:pgMar w:top="1" w:right="1" w:bottom="1" w:left="1"/></w:sectPr>',
      },
      'campo_externo',
    );
    has(
      { rawBody: '<w:altChunk r:id="rId5"/><w:p><w:r><w:t>a</w:t></w:r></w:p><w:sectPr><w:pgMar w:top="1" w:right="1" w:bottom="1" w:left="1"/></w:sectPr>' },
      'conteudo_externo',
    );
  });
  const SECT = '<w:sectPr><w:pgMar w:top="1" w:right="1" w:bottom="1" w:left="1"/></w:sectPr>';
  test('S6: entidade numérica fora do intervalo Unicode vira DocxError, nunca RangeError', () => {
    for (const ent of ['&#99999999;', '&#55357;', '&#xD800;'])
      assert.throws(
        () => readDocx(makeDocx({ paragraphs: ['a'], rawBody: `<w:p><w:r><w:t>x ${ent} y</w:t></w:r></w:p>${SECT}` })),
        (e: unknown) => e instanceof DocxError && e.code === 'invalid_entity',
        ent,
      );
    assert.equal(readDocx(makeDocx({ paragraphs: ['a'], rawBody: `<w:p><w:r><w:t>x &#233; &#xE9; y</w:t></w:r></w:p>${SECT}` })).paragraphs[0], 'x é é y');
  });
  test('zip.ts: nome de entrada duplicado é corrupt_zip', () => {
    const z = zip({ 'a.txt': 'x', 'b.txt': 'y' });
    const dup = Buffer.from(z.toString('latin1').replaceAll('b.txt', 'a.txt'), 'latin1');
    assert.throws(
      () => readZip(dup),
      (e: unknown) => e instanceof ZipError && e.code === 'corrupt_zip',
    );
  });
});
