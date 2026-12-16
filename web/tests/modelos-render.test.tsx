import './modelos-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DiffPanel } from '../src/app/screens/modelos/DiffView';
import { Comparador } from '../src/app/screens/modelos/Comparador';
import { ModeloEditor } from '../src/app/screens/modelos/ModeloEditor';
import { ModelosList } from '../src/app/screens/modelos/ModelosList';
import { diffBlocks } from '../src/app/screens/modelos/logic';
import { modelosStore } from '../src/app/screens/modelos/model';
import { routes } from '../src/app/screens/modelos.routes';

const WARNING = /Este dossiê pode omitir informação relevante; confira os documentos de origem\./;

test('rotas: /modelos, /modelos/:id e /comparador; operação sem acesso', () => {
  assert.deepEqual(routes.map((r) => r.path), ['/modelos', '/modelos/:id', '/comparador']);
  assert.ok(routes.every((r) => !r.roles.includes('ops')));
  assert.ok(!routes[1]!.nav);
});

test('lista mostra o aviso fixo e os modelos da seed', () => {
  const h = renderToStaticMarkup(<ModelosList />);
  assert.match(h, WARNING);
  for (const m of modelosStore.getState().models) assert.ok(h.includes(m.name.replace(/&/g, '&amp;')) || h.includes(m.name), m.name);
});

test('editor mostra aviso, abas e campos; id inexistente mostra estado vazio', () => {
  const m = modelosStore.getState().models[0]!;
  const h = renderToStaticMarkup(<ModeloEditor id={m.id} />);
  assert.match(h, WARNING);
  assert.match(h, /Pré-visualizar/);
  assert.match(h, /Salvar como nova versão/);
  assert.match(renderToStaticMarkup(<ModeloEditor id="nao-existe" />), /Modelo não encontrado/);
});

test('diff: sinais + e − e rótulos por escrito (sem depender de cor)', () => {
  const h = renderToStaticMarkup(
    <DiffPanel diffs={diffBlocks([{ id: '1', heading: 'Partes', text: 'a b c' }], [{ id: '1', heading: 'Partes', text: 'a x c' }])} beforeLabel="v1 (antes)" afterLabel="v2 (depois)" />,
  );
  assert.match(h, /removido: /);
  assert.match(h, /incluído: /);
  assert.match(h, /<del class="mod-del">/);
  assert.match(h, /<ins class="mod-ins">/);
  assert.match(h, /Alterado/);
});

test('comparador é somente leitura e mostra o aviso fixo', () => {
  const h = renderToStaticMarkup(<Comparador />);
  assert.match(h, WARNING);
  assert.match(h, /Somente leitura/);
  assert.ok(!/Aprovar minuta|Exportar PDF/.test(h));
});
