import './revisor-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { ReviewerPanel } from '../src/app/screens/revisor/ReviewerPanel';
import { ReviewerQueue, ReviewerReport } from '../src/app/screens/revisor/screens';
import { requestReview, revisorStore } from '../src/app/screens/revisor/store';
import { routes } from '../src/app/screens/revisor.routes';

test('rotas /revisor e /revisor/:draftId declaradas, só na fila no menu', () => {
  assert.deepEqual(routes.map((r) => r.path), ['/revisor', '/revisor/:draftId']);
  assert.ok(routes[0]!.nav && !routes[1]!.nav);
});

test('fila lista minutas abertas e o relatório mostra aviso, rótulo do semântico e executar', () => {
  const d = appStore.getState().drafts.find((x) => x.status === 'in_review')!;
  assert.match(renderToStaticMarkup(<ReviewerQueue />), /Abrir relatório/);
  const h = renderToStaticMarkup(<ReviewerReport draftId={d.id} />);
  assert.match(h, /não habilitado nesta demonstração/);
  assert.match(h, /só sugere\. Não aprova, não edita/);
  assert.match(h, /Executar revisor assistivo/);
  assert.doesNotMatch(h, /Aprovar minuta/);
});

test('após executar, achados trazem ícone+texto de severidade e link à fonte', () => {
  const d = appStore.getState().drafts.find((x) => x.status === 'in_review')!;
  const blocks = [{ id: 'z', heading: 'Seção z', text: 'Afirmação solta', factIds: [], origin: 'ai' as const }];
  appStore.replace({ ...appStore.getState(), drafts: appStore.getState().drafts.map((x) => (x.id === d.id ? { ...x, blocks } : x)) });
  assert.equal(requestReview(d.id, revisorStore).ok, true);
  const h = renderToStaticMarkup(<ReviewerPanel draftId={d.id} />);
  assert.match(h, /Severidade alta/);
  assert.match(h, /<svg/);
  assert.match(h, /Inferência sem fato/);
  assert.match(h, /Dar destino ao achado/);
});

test('minuta inexistente mostra estado vazio', () => {
  assert.match(renderToStaticMarkup(<ReviewerPanel draftId="nada" />), /Minuta não encontrada/);
});
