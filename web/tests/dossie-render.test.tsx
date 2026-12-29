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

test('trilha mostra as 7 etapas do ciclo em ordem, com uma só etapa atual', () => {
  const s = appStore.getState();
  const h = renderToStaticMarkup(<MinutasTab caseId={s.cases[0]!.id} />);
  assert.match(h, /aria-label="Ciclo do caso"/);
  const labels = ['Solicitação', 'Upload', 'Extração', 'Validação', 'Minuta', 'Aprovação', 'Exportação'];
  let last = -1;
  for (const l of labels) {
    const i = h.indexOf(`dos-step__l">${l}<`);
    assert.ok(i > last, `etapa ${l} fora de ordem`);
    last = i;
  }
  assert.ok((h.match(/aria-current="step"/g) ?? []).length <= 1);
});

test('Índice de Preparação aparece com as barras e diz que não usa IA', () => {
  const s = appStore.getState();
  const h = renderToStaticMarkup(<MinutasTab caseId={s.cases[0]!.id} />);
  assert.match(h, /Índice de Preparação/);
  assert.match(h, /Não usa IA e não avalia o mérito/);
  assert.match(h, /Documentos obrigatórios conferidos/);
  assert.doesNotMatch(h, /zero retenção|aprovado pela OAB/i);
});

test('estado vazio: caso sem dossiê explica o próximo passo', () => {
  const s = appStore.getState();
  const semDossie = s.cases.find((c) => !s.drafts.some((d) => d.caseId === c.id));
  if (!semDossie) return;
  const h = renderToStaticMarkup(<MinutasTab caseId={semDossie.id} />);
  assert.match(h, /Nenhum dossiê gerado ainda/);
});
