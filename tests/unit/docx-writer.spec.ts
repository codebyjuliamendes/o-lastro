// T4-011 (RI-3, ADR-012): renderização .docx da versão APROVADA a partir do modelo canônico em blocos; determinística (mesma versão = mesmos bytes = mesmo hash).
// Dados sintéticos. Refs: US-15-04, REQ-GOV-003, PEND-B01 (definição proposta de "idêntico").
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { renderDocx } from '../../src/modules/drafts/docx-writer';
import { readDocx } from '../../src/modules/templates/docx-reader';
import { readZip } from '../../src/modules/templates/zip';
import { makeDocx } from '../support/docx';

const content = {
  blocks: [
    { type: 'text' as const, id: 'b1', text: 'Excelentíssimo Juízo <sintético> & "teste"' },
    { type: 'assertion' as const, id: 'b2', text: 'Valor do contrato: R$ 1.000,00', factIds: ['00000000-0000-4000-8000-000000000001'] },
    {
      type: 'legal_citation' as const,
      id: 'b3',
      text: 'Conforme Lei Sintética 1/2000.',
      citation: { kind: 'statute' as const, reference: 'Lei Sintética 1/2000' },
    },
  ],
};
const ref = { versionNo: 3, contentSha256: 'a'.repeat(64), approvalId: '11111111-1111-4111-8111-111111111111' };
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('docx-writer (T4-011)', () => {
  test('determinístico: mesma versão aprovada gera os MESMOS bytes (hash estável)', () => {
    assert.equal(sha(renderDocx(content, ref)), sha(renderDocx(content, ref)));
    assert.notEqual(sha(renderDocx(content, ref)), sha(renderDocx(content, { ...ref, versionNo: 4 })));
  });
  test('é .docx válido, com o texto dos blocos escapado e a referência verificável à versão aprovada', () => {
    const out = renderDocx(content, ref);
    const r = readDocx(out);
    const doc = readZip(out).get('word/document.xml')!.toString('utf8');
    assert.ok(doc.includes('Excelentíssimo Juízo &lt;sintético&gt; &amp; &quot;teste&quot;'));
    assert.ok(doc.includes('Valor do contrato: R$ 1.000,00'));
    assert.ok(doc.includes('a'.repeat(64)), 'carrega o hash da versão aprovada (REQ-GOV-003)');
    assert.ok(doc.includes(ref.approvalId));
    assert.equal(r.fidelity.ok, true, r.fidelity.issues.join(','));
  });
  test('com modelo do escritório: preserva estilos, cabeçalho/rodapé e seção do modelo; corpo vem só dos blocos', () => {
    const base = readZip(makeDocx({ paragraphs: ['TEXTO DO MODELO {{valor:money}}'], header: true, footer: true, numbering: true }));
    const out = renderDocx(content, ref, base);
    const files = readZip(out);
    for (const k of base.keys()) if (k !== 'word/document.xml') assert.ok(files.get(k)!.equals(base.get(k)!), `parte do modelo preservada: ${k}`);
    const doc = files.get('word/document.xml')!.toString('utf8');
    assert.ok(!doc.includes('TEXTO DO MODELO'), 'corpo do modelo não vaza para a peça');
    assert.ok(doc.includes('<w:sectPr'), 'seção (margens, cabeçalho, rodapé) do modelo');
    const r = readDocx(out);
    assert.equal(r.fidelity.headers, 1);
    assert.equal(r.fidelity.footers, 1);
    assert.equal(sha(out), sha(renderDocx(content, ref, base)));
  });
});
