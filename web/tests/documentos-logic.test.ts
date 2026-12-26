import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import type { CaseDocument, Fact } from '../src/app/domain/types';
import {
  commandForKey,
  nextPending,
  stepFact,
  buildQueue,
  buildSyntheticPages,
  countAwaitingReview,
  findInconsistencies,
  hasVerifiedSource,
  locateCitedLine,
  parseViewerQuery,
  sourceLabel,
  syntheticFileName,
  uploadTargets,
  viewerPath,
} from '../src/app/screens/documentos/logic';

const doc = (id: string, name: string): CaseDocument => ({
  id,
  caseId: 'c1',
  name,
  docType: 'x',
  receivedAt: '2026-12-01T10:00:00.000Z',
  validation: 'pending',
  flaggedHiddenText: false,
  pages: [
    { number: 1, lines: ['a', 'CPF: 111'] },
    { number: 2, lines: ['b'] },
  ],
});
const fact = (id: string, documentId: string, field: string, value: string, extra: Partial<Fact> = {}): Fact => ({
  id,
  caseId: 'c1',
  documentId,
  field,
  value,
  confidence: 'high',
  status: 'suggested',
  origin: 'ai',
  history: [],
  ...extra,
});

test('rótulo de fonte: "Documento · p. N" só com evidência verificada', () => {
  const d = doc('d1', 'RG.pdf');
  const ok = fact('f1', 'd1', 'CPF', '111', { evidence: { documentId: 'd1', page: 1, quote: 'CPF: 111', lineIndex: 1 } });
  assert.equal(sourceLabel(d, ok), 'RG.pdf · p. 1');
  assert.equal(hasVerifiedSource(d, ok), true);
  const fake = fact('f2', 'd1', 'CPF', '111', { evidence: { documentId: 'd1', page: 1, quote: 'inventado', lineIndex: 1 } });
  assert.equal(sourceLabel(d, fake), undefined);
  assert.equal(sourceLabel(d, fact('f3', 'd1', 'CPF', '111')), undefined);
  assert.equal(sourceLabel(undefined, ok), undefined);
});

test('inconsistências: mesmo campo, documentos e valores distintos', () => {
  const docs = [doc('d1', 'RG.pdf'), doc('d2', 'CNH.pdf'), doc('d3', 'Conta.pdf')];
  const facts = [
    fact('a', 'd1', 'CPF', '000.000.001-00'),
    fact('b', 'd2', 'cpf', '000.000.002-00'),
    fact('c', 'd1', 'Nome', 'Maria Exemplo'),
    fact('d', 'd2', 'Nome', 'MARIA  exemplo'),
    fact('e', 'd3', 'Endereço', 'Rua A'),
    fact('f', 'd1', 'Endereço', 'Rua B', { status: 'rejected' }),
  ];
  const r = findInconsistencies(facts, docs);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.field, 'CPF');
  assert.deepEqual(r[0]!.entries.map((e) => e.docName), ['RG.pdf', 'CNH.pdf']);
  // mesmo documento com dois valores não é inconsistência entre documentos
  assert.equal(findInconsistencies([fact('x', 'd1', 'CPF', '1'), fact('y', 'd1', 'CPF', '2')], docs).length, 0);
});

test('contagem de campos que faltam conferir', () => {
  const fs = [fact('a', 'd', 'A', '1'), fact('b', 'd', 'B', '2', { status: 'confirmed' }), fact('c', 'd', 'C', '3', { status: 'rejected' }), fact('d', 'd', 'D', '4')];
  assert.equal(countAwaitingReview(fs), 2);
});

test('localizar linha citada e ler a posição da URL sem inventar trecho', () => {
  const d = doc('d1', 'RG.pdf');
  assert.equal(locateCitedLine(d, 1, 1)?.text, 'CPF: 111');
  assert.equal(locateCitedLine(d, 1, 9), undefined);
  assert.equal(locateCitedLine(d, 7, 0), undefined);
  assert.deepEqual(parseViewerQuery(new URLSearchParams('pagina=1&linha=1'), d), { page: 1, line: 1 });
  assert.deepEqual(parseViewerQuery(new URLSearchParams('pagina=2'), d), { page: 2, line: null });
  assert.deepEqual(parseViewerQuery(new URLSearchParams('pagina=9&linha=1'), d), { page: 1, line: 1 });
  assert.deepEqual(parseViewerQuery(new URLSearchParams('pagina=2&linha=5'), d), { page: 2, line: null });
  assert.deepEqual(parseViewerQuery(new URLSearchParams('pagina=x&linha=-1'), d), { page: 1, line: null });
  assert.equal(viewerPath('c1', 'd1'), '/casos/c1/documentos/d1');
  assert.equal(viewerPath('c1', 'd1', 2, 0), '/casos/c1/documentos/d1?pagina=2&linha=0');
});

test('fila: só pendentes, do mais antigo ao mais novo, com dias de espera', () => {
  const s = buildSeed();
  const base = s.documents.find((d) => d.validation === 'approved')!;
  const mk = (id: string, receivedAt: string, validation: CaseDocument['validation']): CaseDocument => ({ ...base, id, receivedAt, validation });
  const state = { ...s, documents: [mk('n', '2026-12-10T10:00:00.000Z', 'pending'), mk('o', '2026-12-02T10:00:00.000Z', 'under_review'), mk('ok', '2026-12-01T10:00:00.000Z', 'approved'), mk('rj', '2026-12-01T10:00:00.000Z', 'resubmission_requested')] };
  const q = buildQueue(state, '2026-12-12T10:00:00.000Z');
  assert.deepEqual(q.map((i) => i.doc.id), ['o', 'n']);
  assert.deepEqual(q.map((i) => i.daysWaiting), [10, 2]);
});

test('fila da seed: documentos pendentes aparecem em ordem crescente de data', () => {
  const s = buildSeed();
  const q = buildQueue(s, '2026-12-14T12:00:00.000Z');
  assert.ok(q.length > 0);
  for (let i = 1; i < q.length; i++) assert.ok(Date.parse(q[i - 1]!.doc.receivedAt) <= Date.parse(q[i]!.doc.receivedAt));
  assert.ok(q.every((i) => i.doc.validation === 'pending' || i.doc.validation === 'under_review'));
});

test('envio simulado: alvos do checklist e documento sintético legível pela extração', () => {
  const s = buildSeed();
  const joao = s.cases.find((c) => c.title.includes('João'))!;
  const t = uploadTargets(s, joao.id);
  assert.ok(t.length >= 1);
  assert.ok(t.every((x) => x.item.status === 'pending' || x.item.status === 'rejected'));
  const pages = buildSyntheticPages('Extrato CNIS', ['NIT', 'Tempo de contribuição']);
  assert.match(pages[0]!.lines[0]!, /SINTÉTICO/);
  assert.ok(pages[0]!.lines.some((l) => l.startsWith('NIT: ')));
  assert.equal(syntheticFileName('Extrato CNIS (opcional)'), 'extrato-cnis-opcional-simulado.pdf');
});

test('atalhos: tecla -> comando; ignora modificadores, digitação e Enter sobre botão', () => {
  assert.equal(commandForKey({ key: 'c' }), 'confirmar');
  assert.equal(commandForKey({ key: 'J' }), 'proximo');
  assert.equal(commandForKey({ key: '?' }), 'ajuda');
  assert.equal(commandForKey({ key: 'Enter', target: { tagName: 'H2' } as unknown as EventTarget }), 'confirmar');
  assert.equal(commandForKey({ key: 'Enter', target: { tagName: 'BUTTON' } as unknown as EventTarget }), undefined);
  assert.equal(commandForKey({ key: 'c', ctrlKey: true }), undefined);
  assert.equal(commandForKey({ key: 'c', target: { tagName: 'INPUT' } as unknown as EventTarget }), undefined);
  assert.equal(commandForKey({ key: 'x' }), undefined);
});

test('filtros e navegação da fila de campos', () => {
  const mk = (id: string, status: string) => ({ id, status }) as unknown as Fact;
  const fs = [mk('a', 'confirmed'), mk('b', 'suggested'), mk('c', 'suggested')];
  assert.equal(stepFact(fs, null, 1)?.id, 'a');
  assert.equal(stepFact(fs, 'c', 1)?.id, 'a');
  assert.equal(stepFact(fs, 'a', -1)?.id, 'c');
  assert.equal(nextPending(fs, 'b')?.id, 'c');
  assert.equal(nextPending(fs, 'c')?.id, 'b');
  assert.equal(nextPending([mk('a', 'confirmed')], null), undefined);
  assert.equal(stepFact([], null, 1), undefined);
});
