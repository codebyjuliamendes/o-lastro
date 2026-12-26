import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createMemorySource, type StateSource } from '../src/app/domain/fonte';
import { Store } from '../src/app/domain/store-base';
import { rootStore, selectSlice } from '../src/app/domain/raiz';
import { SliceStore, resetAllSlices } from '../src/app/domain/slice';
import { AppStore } from '../src/app/domain/store';
import { buildSeed } from '../src/app/domain/seed';
import { selectCase, selectCasesOf, selectCurrentMember, selectOpenCases } from '../src/app/domain/seletores';

test('fonte em memória devolve o que foi gravado e undefined para chave nova', () => {
  const src = createMemorySource();
  assert.equal(src.read('x'), undefined);
  src.write('x', { a: 1 });
  assert.deepEqual(src.read('x'), { a: 1 });
});

test('Store lê da fonte, cai na seed quando vazia e grava a cada set', () => {
  const src = createMemorySource();
  const s = new Store<number>('k', () => 7, src);
  assert.equal(s.getState(), 7);
  s.set(9);
  assert.equal(src.read('k'), 9);
  assert.equal(new Store<number>('k', () => 7, src).getState(), 9);
});

test('Store avisa assinantes e para de avisar depois de cancelar', () => {
  const s = new Store<number>('k', () => 0, createMemorySource());
  let calls = 0;
  const off = s.subscribe(() => calls++);
  s.set(1);
  off();
  s.set(2);
  assert.equal(calls, 1);
});

test('Store com persist=false não grava na fonte', () => {
  const writes: string[] = [];
  const spy: StateSource = { read: () => undefined, write: (k) => void writes.push(k) };
  const s = new Store<number>('k', () => 0, spy, false);
  s.set(5);
  assert.deepEqual(writes, []);
  assert.equal(s.getState(), 5);
});

test('fatias se registram no store raiz pela chave e entram no reset geral', () => {
  const slice = new SliceStore<{ n: number }>('teste.raiz.v1', () => ({ n: 0 }), false);
  assert.equal(rootStore.slice<{ n: number }>('teste.raiz.v1'), slice);
  slice.set({ n: 3 });
  assert.deepEqual(selectSlice<{ n: number }>('teste.raiz.v1')(rootStore.getSnapshot()), { n: 3 });
  resetAllSlices();
  assert.deepEqual(slice.getState(), { n: 0 });
});

test('snapshot do raiz muda de identidade só quando alguma fatia muda', () => {
  const slice = new SliceStore<number>('teste.snap.v1', () => 0, false);
  const a = rootStore.getSnapshot();
  assert.equal(rootStore.getSnapshot(), a);
  slice.set(1);
  assert.notEqual(rootStore.getSnapshot(), a);
});

test('AppStore continua aceitando (estado, persist) e o act só grava quando a regra deu certo', () => {
  const st = new AppStore(buildSeed(), false);
  const before = st.getState();
  const r = st.act((s) => ({ state: { ...s, seq: s.seq + 1 }, result: { ok: false, code: 'invalid', message: 'não' } }));
  assert.equal(r.ok, false);
  assert.equal(st.getState(), before);
});

test('seletores do domínio leem o AppState sem efeito', () => {
  const s = buildSeed();
  assert.equal(selectCurrentMember(s)?.id, s.currentUserId);
  const c = s.cases[0]!;
  assert.equal(selectCase(c.id)(s), c);
  assert.ok(selectCasesOf(c.responsibleId)(s).every((x) => x.responsibleId === c.responsibleId));
  assert.ok(selectOpenCases(s).every((x) => x.stage !== 'closed'));
});
