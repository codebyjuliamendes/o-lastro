import './casos-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSeed } from '../src/app/domain/seed';
import { appStore } from '../src/app/domain/store';
import { routes as casosRoutes } from '../src/app/screens/casos.routes';
import { routes as dashRoutes } from '../src/app/screens/dashboard.routes';


const find = (path: string) => [...casosRoutes, ...dashRoutes].find((r) => r.path === path)!;

test('rotas registradas: novo antes de :id, :id fora do menu, Processos só para administração', () => {
  const paths = casosRoutes.map((r) => r.path);
  assert.ok(paths.indexOf('/casos/novo') < paths.indexOf('/casos/:id'));
  assert.equal(find('/casos/:id').nav, undefined);
  assert.deepEqual(find('/processos').roles, ['adm']);
});

test('carteira, processos e dashboard renderizam com a seed', () => {
  const cart = renderToStaticMarkup(find('/carteira').render({}));
  assert.match(cart, /Minha carteira/);
  assert.match(cart, /scope="col"/);
  const proc = renderToStaticMarkup(find('/processos').render({}));
  assert.match(proc, /Advogado responsável/);
  const dash = renderToStaticMarkup(find('/inicio').render({}));
  assert.match(dash, /Alertas prioritários/);
  assert.match(dash, /Minutas aguardando aprovação/);
});

test('novo caso: com vários tipos pede a escolha; com um só mostra o tipo fixo', () => {
  const many = renderToStaticMarkup(find('/casos/novo').render({}));
  assert.match(many, /Escolha o tipo de caso/);
  assert.doesNotMatch(many, /Tipo de caso: /);
  const st = appStore.getState();
  appStore.replace({ ...st, tenant: { ...st.tenant, enabledTemplateIds: ['tpl_trab_rec'] } });
  const one = renderToStaticMarkup(find('/casos/novo').render({}));
  assert.match(one, /Tipo de caso: Reclamação trabalhista/);
  assert.doesNotMatch(one, /Escolha o tipo de caso/);
  appStore.replace(buildSeed());
});

test('workspace: cabeçalho com a nota do índice, abas e caso inexistente', () => {
  const caseId = appStore.getState().cases[0]!.id;
  const h = renderToStaticMarkup(find('/casos/:id').render({ id: caseId }));
  assert.match(h, /mede etapas operacionais concluídas, não mérito nem chance de êxito/i);
  for (const t of ['Visão geral', 'Solicitações', 'Documentos', 'Análise', 'Dossiê', 'Prazos', 'Histórico']) assert.ok(h.includes(t), t);
  assert.match(renderToStaticMarkup(find('/casos/:id').render({ id: 'nao_existe' })), /Caso não encontrado/);
});
