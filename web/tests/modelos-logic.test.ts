import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import type { AppState, Fact } from '../src/app/domain/types';
import { BLOCK_LABEL, blockSummary, diffBlocks, diffStats, diffWords, extractVars, knownFields, mergeModel, mergeText, resolveField, segmentsToText, sideOps, validateBlocks } from '../src/app/screens/modelos/logic';
import { createModel, currentVersion, restoreVersion, saveVersion, seedModelos } from '../src/app/screens/modelos/model';

const AT = '2026-12-10T10:00:00.000Z';
const state = buildSeed();
const known = knownFields(state.templates);

function factWith(s: AppState, patch: Partial<Fact>): { s: AppState; f: Fact } {
  const base = s.facts.find((x) => x.status === 'confirmed' && x.evidence)!;
  const f: Fact = { ...base, id: 'f_test', ...patch };
  return { s: { ...s, facts: [...s.facts.filter((x) => x.id !== base.id), f] }, f };
}

test('extractVars: sem repetição, aparado, vazio é devolvido', () => {
  assert.deepEqual(extractVars('{{Nome}} e {{ CPF }} e {{Nome}} e {{}}'), ['Nome', 'CPF', '']);
  assert.deepEqual(extractVars('sem variável'), []);
});

test('validateBlocks: variável desconhecida, vazia e título vazio são erros', () => {
  const issues = validateBlocks(
    [
      { id: 'a', heading: 'Ok', body: '{{Nome}}' },
      { id: 'b', heading: '', body: '{{Inventado}} {{}}' },
    ],
    known,
  );
  assert.equal(issues.length, 3);
  assert.ok(issues.some((i) => i.variable === 'Inventado' && /desconhecida/.test(i.message)));
  assert.deepEqual(validateBlocks([{ id: 'a', heading: 'Ok', body: '{{Nome}}' }], known), []);
});

test('mesclagem: só fato conferido com evidência verificada preenche; o resto é FALTA CONFERIR', () => {
  const confirmed = state.facts.find((f) => (f.status === 'confirmed' || f.status === 'corrected') && f.evidence)!;
  const r = (field: string) => resolveField(state, confirmed.caseId, field);
  const segs = mergeText(`X {{${confirmed.field}}} Y`, known, r);
  assert.equal(segmentsToText(segs), `X ${confirmed.value} Y`);

  // fato apenas sugerido pela IA não entra
  const sug = factWith(state, { status: 'suggested' });
  assert.equal(resolveField(sug.s, sug.f.caseId, sug.f.field), undefined);
  // rejeitado não entra
  const rej = factWith(state, { status: 'rejected' });
  assert.equal(resolveField(rej.s, rej.f.caseId, rej.f.field), undefined);
  // sem evidência não entra (RI-2)
  const noEv = factWith(state, { evidence: undefined });
  assert.equal(resolveField(noEv.s, noEv.f.caseId, noEv.f.field), undefined);
  // evidência cujo trecho não existe na página não entra
  const bad = factWith(state, { evidence: { ...confirmed.evidence!, quote: 'trecho que não existe' } });
  assert.equal(resolveField(bad.s, bad.f.caseId, bad.f.field), undefined);
  const miss = mergeText(`{{${sug.f.field}}}`, known, (f) => resolveField(sug.s, sug.f.caseId, f));
  assert.equal(miss[0]!.kind, 'missing');
  assert.equal(segmentsToText(miss), `[FALTA CONFERIR: ${sug.f.field}]`);
});

test('mesclagem: variável desconhecida é erro visível, não texto vazio', () => {
  const segs = mergeText('a {{Inventado}} b {{}}', known, () => undefined);
  assert.equal(segs.filter((s) => s.kind === 'unknown').length, 2);
  assert.match(segmentsToText(segs), /ERRO: variável desconhecida \{\{Inventado\}\}/);
});

test('modelos da seed só usam variáveis conhecidas e todo valor mesclado vem de fato conferido', () => {
  const slice = seedModelos();
  for (const m of slice.models) {
    assert.deepEqual(validateBlocks(currentVersion(m).blocks, known), [], m.id);
    for (const c of state.cases.filter((x) => x.templateId === m.templateId)) {
      const sum = mergeModel(state, currentVersion(m).blocks, c.id, known);
      assert.deepEqual(sum.unknown, []);
      for (const seg of sum.blocks.flatMap((b) => b.segments)) {
        if (seg.kind !== 'value') continue;
        const f = state.facts.find((x) => x.id === seg.factId)!;
        assert.ok(f.status === 'confirmed' || f.status === 'corrected');
        assert.ok(f.evidence);
      }
    }
  }
});

test('diffWords: casos com resultado escrito à mão', () => {
  assert.deepEqual(diffWords('a b c', 'a x c'), [
    { kind: 'equal', text: 'a ' },
    { kind: 'del', text: 'b ' },
    { kind: 'add', text: 'x ' },
    { kind: 'equal', text: 'c' },
  ]);
  assert.deepEqual(diffWords('', 'novo texto'), [{ kind: 'add', text: 'novo texto' }]);
  assert.deepEqual(diffWords('velho texto', ''), [{ kind: 'del', text: 'velho texto' }]);
  assert.deepEqual(diffWords('', ''), []);
  assert.deepEqual(diffWords('igual', 'igual'), [{ kind: 'equal', text: 'igual' }]);
  // espaço/quebra de linha não é mudança
  assert.ok(diffWords('a  b\nc', 'a b c').every((o) => o.kind === 'equal'));
  // inserção no meio e no fim
  const ops = diffWords('um dois quatro', 'um dois três quatro cinco');
  assert.deepEqual(diffStats(ops), { added: 2, removed: 0 });
});

test('diffWords: reconstrói os dois lados exatamente (propriedade)', () => {
  const pairs: [string, string][] = [
    ['o contrato foi rescindido sem justa causa', 'o contrato foi encerrado por justa causa em 2026'],
    ['a b a b a', 'b a b a b'],
    ['x', 'y'],
    ['Nome: João\nCPF: 1', 'Nome: João Pedro\nCPF: 1\nEndereço: Rua'],
  ];
  for (const [a, b] of pairs) {
    const ops = diffWords(a, b);
    const norm = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');
    assert.equal(norm(sideOps(ops, 'before').map((o) => o.text).join('')), norm(a));
    assert.equal(norm(sideOps(ops, 'after').map((o) => o.text).join('')), norm(b));
  }
});

test('diffWords: entrada enorme cai no diff grosso sem travar', () => {
  const a = Array.from({ length: 2500 }, (_, i) => `a${i}`).join(' ');
  const b = Array.from({ length: 2500 }, (_, i) => `b${i}`).join(' ');
  const ops = diffWords(a, b);
  assert.deepEqual(ops.map((o) => o.kind), ['del', 'add']);
});

test('diffBlocks: pareia por id, depois por título; marca incluído e removido', () => {
  const d = diffBlocks(
    [
      { id: '1', heading: 'Partes', text: 'Maria' },
      { id: '2', heading: 'Antigo', text: 'sai' },
      { id: '3', heading: 'Igual', text: 'mesmo' },
    ],
    [
      { id: '9', heading: 'Partes', text: 'Maria das Dores' },
      { id: '3', heading: 'Igual', text: 'mesmo' },
      { id: '4', heading: 'Novo', text: 'entra' },
    ],
  );
  assert.deepEqual(d.map((x) => x.kind), ['changed', 'equal', 'added', 'removed']);
  assert.deepEqual(blockSummary(d), { changed: 1, added: 1, removed: 1, equal: 1 });
  assert.equal(BLOCK_LABEL[d[2]!.kind], 'Incluído');
});

test('ações: IA, apoio e operação não editam; adv edita; variável desconhecida bloqueia', () => {
  const s0 = seedModelos();
  const m = s0.models[0]!;
  const blocks = currentVersion(m).blocks.map((b) => ({ ...b, body: b.body + ' Acréscimo.' }));
  const base = { modelId: m.id, blocks, note: 'n', known, at: AT };
  const ai = saveVersion(s0, { ...base, byId: 'ai', role: 'adv' });
  assert.ok(!ai.result.ok && ai.result.code === 'ai_actor');
  for (const role of ['apo', 'ops'] as const) {
    const r = saveVersion(s0, { ...base, byId: 'm_apo', role });
    assert.ok(!r.result.ok && r.result.code === 'forbidden');
  }
  const bad = saveVersion(s0, { ...base, blocks: [{ id: 'x', heading: 'T', body: '{{Inventado}}' }], byId: 'm_adv1', role: 'adv' });
  assert.ok(!bad.result.ok && bad.result.code === 'invalid' && /Inventado/.test(bad.result.message));
  assert.equal(bad.slice, s0);
  const good = saveVersion(s0, { ...base, byId: 'm_adv1', role: 'adv' });
  assert.ok(good.result.ok && good.result.value.no === 2);
  assert.equal(currentVersion(good.slice.models[0]!).no, 2);
});

test('versões são imutáveis; salvar igual conflita; restaurar cria versão nova', () => {
  const s0 = seedModelos();
  const m = s0.models[0]!;
  const v1 = currentVersion(m);
  const same = saveVersion(s0, { modelId: m.id, blocks: v1.blocks, note: '', known, at: AT, byId: 'm_adv1', role: 'adv' });
  assert.ok(!same.result.ok && same.result.code === 'conflict');
  const s1 = saveVersion(s0, { modelId: m.id, blocks: [{ id: 'z', heading: 'Único', body: '{{Nome}}' }], note: 'enxuto', known, at: AT, byId: 'm_adv1', role: 'adm' }).slice;
  const m1 = s1.models[0]!;
  assert.equal(m1.versions.length, 2);
  assert.deepEqual(m1.versions[0], v1);
  const noop = restoreVersion(s1, { modelId: m.id, versionNo: 2, byId: 'm_adv1', role: 'adv', at: AT });
  assert.ok(!noop.result.ok && noop.result.code === 'conflict');
  const rest = restoreVersion(s1, { modelId: m.id, versionNo: 1, byId: 'm_adv1', role: 'adv', at: AT });
  assert.ok(rest.result.ok && rest.result.value.no === 3 && rest.result.value.note === 'Restaurada da v1');
  assert.equal(rest.slice.models[0]!.versions.length, 3);
  const miss = restoreVersion(s1, { modelId: m.id, versionNo: 99, byId: 'm_adv1', role: 'adv', at: AT });
  assert.ok(!miss.result.ok && miss.result.code === 'not_found');
});

test('createModel exige nome e tipo conhecido', () => {
  const s0 = seedModelos();
  const ids = state.templates.map((t) => t.id);
  const input = { byId: 'm_adv1', role: 'adv' as const, at: AT, knownTemplateIds: ids };
  assert.ok(!createModel(s0, { ...input, name: ' ', templateId: ids[0]! }).result.ok);
  assert.ok(!createModel(s0, { ...input, name: 'X', templateId: 'nada' }).result.ok);
  const r = createModel(s0, { ...input, name: 'Novo', templateId: ids[0]! });
  assert.ok(r.result.ok && r.slice.models.length === s0.models.length + 1);
  assert.ok(!createModel(s0, { ...input, role: 'apo', name: 'X', templateId: ids[0]! }).result.ok);
});
