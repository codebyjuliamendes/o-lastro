import './mobile-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSeed } from '../src/app/domain/seed';
import type { Deadline } from '../src/app/domain/types';
import { routes } from '../src/app/screens/mobile.routes';
import { ROUTES } from '../src/app/screens/routes';
import { AvisosView, ConnectionBadge, HojeView, MobileToday } from '../src/app/screens/mobile/MobileScreens';
import { answerPermission, seedMobile, todayBrief } from '../src/app/screens/mobile/logic';

const NOW = '2026-12-14T12:00:00.000Z';
const noop = () => undefined;

function seedWith(extra: Partial<Deadline>[]) {
  const s = buildSeed();
  const caseId = s.cases[0]!.id;
  return { ...s, deadlines: [...s.deadlines, ...extra.map((e, i): Deadline => ({ id: `r${i}`, caseId, kind: 'internal', status: 'confirmed', title: `Prazo ${i}`, dueDate: '2026-12-14', source: 't', ...e }))] };
}

test('rota /mobile registrada, sem ops, e montada em ROUTES', () => {
  assert.deepEqual(routes.map((r) => r.path), ['/mobile']);
  assert.ok(!routes[0]!.roles.includes('ops'));
  assert.ok(ROUTES.some((r) => r.path === '/mobile'));
});

test('Hoje: vencidos e hoje com selo de tipo; candidato rotulado como a confirmar', () => {
  const s = seedWith([{ title: 'Vencido X', dueDate: '2026-12-10' }, { title: 'Hoje Y', dueDate: '2026-12-14' }]);
  const html = renderToStaticMarkup(<HojeView state={s} brief={todayBrief(s, NOW)} now={NOW} />);
  assert.match(html, /Vencidos \(1\)/);
  assert.match(html, /Vencem hoje \(1\)/);
  assert.match(html, /vencido/);
  assert.match(html, /INTERNO/);
  assert.match(html, /Candidato não é prazo/);
  assert.match(html, /candidato a confirmar/);
});

test('Hoje vazio mostra estado vazio', () => {
  const s = { ...buildSeed(), deadlines: [], documents: [] };
  const html = renderToStaticMarkup(<HojeView state={s} brief={todayBrief(s, NOW)} now={NOW} />);
  assert.match(html, /Nada pendente para hoje/);
});

test('Avisos: explicação honesta e rótulo de simulação; nunca promete aviso real', () => {
  const s = buildSeed();
  const html = renderToStaticMarkup(<AvisosView m={seedMobile()} brief={todayBrief(s, NOW)} onChange={noop} onTest={noop} />);
  assert.match(html, /Simulação\./);
  assert.match(html, /nenhum aviso real é enviado/);
  assert.match(html, /Aceitar avisos \(simulação\)/);
  assert.match(html, /Agora não/);
  assert.match(html, /sem nome de cliente/);
  assert.doesNotMatch(html, /zero retenção|aprovado pela OAB/);
});

test('Avisos aceitos mostram "Desligar" e a lista de simulados rotulada', () => {
  const s = buildSeed();
  const m = { ...answerPermission(seedMobile(), 'accepted', NOW), sent: [{ id: '1', at: NOW, text: '1 prazo vencido.' }] };
  const html = renderToStaticMarkup(<AvisosView m={m} brief={todayBrief(s, NOW)} onChange={noop} onTest={noop} />);
  assert.match(html, /Desligar avisos/);
  assert.match(html, /SIMULADO/);
});

test('indicador de conexão tem região de status e texto nos dois estados', () => {
  assert.match(renderToStaticMarkup(<ConnectionBadge online />), /role="status"[^>]*>.*Conectado/s);
  assert.match(renderToStaticMarkup(<ConnectionBadge online={false} />), /Sem conexão/);
});

test('tela completa renderiza no servidor', () => {
  assert.match(renderToStaticMarkup(<MobileToday />), /Hoje/);
});
