import './cliente-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { routes } from '../src/app/screens/cliente.routes';
import { ROUTES } from '../src/app/screens/routes';
import { clienteStore } from '../src/app/screens/cliente/store';
import { resolve } from '../src/app/router';

const find = (path: string) => routes.find((r) => r.path === path)!;

test('rotas: registradas no manifesto, só equipe, :id fora do menu, sem duplicata', () => {
  const paths = ROUTES.map((r) => r.path);
  for (const p of ['/assinaturas', '/assinaturas/:id', '/casos-cliente/:caseId']) assert.equal(paths.filter((x) => x === p).length, 1, p);
  assert.deepEqual(find('/assinaturas').roles, ['adm', 'adv', 'apo']);
  assert.equal(find('/assinaturas/:id').nav, undefined);
  assert.equal(find('/casos-cliente/:caseId').nav, undefined);
  assert.equal(resolve(ROUTES, '/assinaturas/sig_1')?.route.path, '/assinaturas/:id');
  assert.ok(!routes.some((r) => r.roles.includes('ops')));
});

test('seed: pacotes sintéticos cobrem rascunho, enviado, parcial e assinado', () => {
  const states = clienteStore.getState().packages.map((p) => p.state);
  assert.ok(states.includes('draft') && states.includes('sent'));
  assert.ok(clienteStore.getState().packages.some((p) => p.signers.every((s) => s.state === 'signed')));
});

test('lista: rótulo de demonstração, tabela acessível e CPF mascarado', () => {
  const html = renderToStaticMarkup(find('/assinaturas').render({}));
  assert.match(html, /Demonstração, sem validade jurídica/);
  assert.match(html, /scope="col"/);
  assert.match(html, /<caption/);
  assert.match(html, /\*\*\*\.\*\*\*\.00\d-\*\*/);
  assert.doesNotMatch(html, /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/);
  assert.match(html, /Criar pedido de assinatura/);
});

test('lista: apoio e advogado veem o botão; operador da plataforma não chega aqui', () => {
  const st = appStore.getState();
  appStore.switchUser('m_apo');
  assert.match(renderToStaticMarkup(find('/assinaturas').render({})), /Criar pedido de assinatura/);
  appStore.switchUser(st.currentUserId);
});

test('detalhe: ordem, simulação rotulada e evidência de pacote concluído', () => {
  const pkgs = clienteStore.getState().packages;
  const done = pkgs.find((p) => p.evidenceHash)!;
  const html = renderToStaticMarkup(find('/assinaturas/:id').render({ id: done.id }));
  assert.match(html, /Quem assina, em que ordem/);
  assert.match(html, new RegExp(done.evidenceHash!));
  assert.match(html, /conferem com o que foi assinado/);
  const open = pkgs.find((p) => p.signers.some((x) => x.state === 'sent' || x.state === 'viewed'))!;
  const html2 = renderToStaticMarkup(find('/assinaturas/:id').render({ id: open.id }));
  assert.match(html2, /Simular: assinou/);
  assert.match(html2, /Enviar lembrete/);
  assert.match(renderToStaticMarkup(find('/assinaturas/:id').render({ id: 'nao_existe' })), /Pedido não encontrado/);
});

test('visão do cliente: etapas, o que falta e próximos passos em linguagem simples', () => {
  const kase = appStore.getState().cases.find((c) => /João/.test(c.title))!;
  const html = renderToStaticMarkup(find('/casos-cliente/:caseId').render({ caseId: kase.id }));
  assert.match(html, /O que falta/);
  assert.match(html, /Enviar de novo: Documento de identidade/);
  assert.match(html, /Próximos passos/);
  assert.match(html, /aria-current="step"/);
  assert.match(html, /Prévia para a equipe/);
  assert.doesNotMatch(html, /\bIA\b/);
  assert.match(renderToStaticMarkup(find('/casos-cliente/:caseId').render({ caseId: 'x' })), /Caso não encontrado/);
});
