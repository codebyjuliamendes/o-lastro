import './dossie-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { MinutasTab } from '../src/app/screens/dossie/MinutasTab';
import { ApprovalsQueue, ExportsLog } from '../src/app/screens/dossie/screens';
import { routes } from '../src/app/screens/dossie.routes';

test('aba Dossiê mostra o aviso fixo e o botão de gerar', () => {
  const s = appStore.getState();
  const caseId = s.cases[0]!.id;
  const h = renderToStaticMarkup(<MinutasTab caseId={caseId} />);
  assert.match(h, /Este dossiê pode omitir informação relevante; confira os documentos de origem\./);
  assert.match(h, /Gerar dossiê a partir dos campos conferidos/);
});

test('aba com minuta aprovada rotula a versão a exportar', () => {
  const s = appStore.getState();
  const approved = s.drafts.find((d) => d.status === 'approved')!;
  const h = renderToStaticMarkup(<MinutasTab caseId={approved.caseId} />);
  assert.match(h, new RegExp(`Versão aprovada v${approved.versionNo}`));
  assert.match(h, /Exportar PDF/);
});

test('telas de fila e exportações renderizam', () => {
  assert.match(renderToStaticMarkup(<ApprovalsQueue />), /Aprovações/);
  assert.match(renderToStaticMarkup(<ExportsLog />), /Exportações/);
});

test('rotas registradas com papéis e menu no grupo Trabalho', () => {
  assert.deepEqual(routes.map((r) => r.path), ['/aprovacoes', '/exportacoes']);
  assert.ok(routes.every((r) => r.nav?.group === 'Trabalho' && !r.roles.includes('ops')));
});
