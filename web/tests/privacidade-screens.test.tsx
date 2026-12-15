import './casos-register-css';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { IncidentesScreen } from '../src/app/screens/privacidade/IncidentesScreen';
import { PrivacidadeScreen } from '../src/app/screens/privacidade/PrivacidadeScreen';
import { RetencaoScreen } from '../src/app/screens/privacidade/RetencaoScreen';
import { TitularesScreen } from '../src/app/screens/privacidade/TitularesScreen';
import { routes } from '../src/app/screens/privacidade.routes';
import { ROUTES } from '../src/app/screens/routes';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);
const PROIBIDAS = [/conforme a LGPD/i, /em conformidade com a LGPD/i, /zero reten/i, /aprovad[oa] pela OAB/i, /chancelad[oa] pela OAB/i, /100% (seguro|conforme)/i];

describe('Privacidade: montagem das rotas', () => {
  it('quatro rotas, sem duplicata, registradas no manifesto geral', () => {
    assert.deepEqual(routes.map((r) => r.path).sort(), ['/privacidade', '/privacidade/incidentes', '/privacidade/retencao', '/privacidade/titulares']);
    const all = ROUTES.map((r) => r.path);
    assert.equal(new Set(all).size, all.length);
    for (const r of routes) assert.ok(all.includes(r.path));
  });
  it('papéis: visão geral, retenção e incidentes só adm; pedidos adm e adv; apoio e operador nunca', () => {
    const roles = Object.fromEntries(routes.map((r) => [r.path, r.roles]));
    assert.deepEqual(roles['/privacidade'], ['adm']);
    assert.deepEqual(roles['/privacidade/retencao'], ['adm']);
    assert.deepEqual(roles['/privacidade/incidentes'], ['adm']);
    assert.deepEqual(roles['/privacidade/titulares'], ['adm', 'adv']);
  });
  it('cada rota renderiza', () => {
    for (const r of routes) assert.ok(html(<>{r.render({})}</>).length > 200, r.path);
  });
});

describe('Privacidade: telas (renderização estática, seed sintética)', () => {
  it('Visão geral: minuta, RoPA como rascunho, consentimentos, CPF mascarado', () => {
    const h = html(<PrivacidadeScreen />);
    assert.match(h, /Minuta sujeita a parecer jurídico \(P-LGPD\)/);
    assert.match(h, /Registro de tratamentos/);
    assert.match(h, /não é parecer jurídico e não atesta conformidade/);
    assert.match(h, /Registrar revogação/);
    assert.match(h, /\*\*\*\.111\.222-\*\*/);
    assert.doesNotMatch(h, /\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });
  it('Pedidos: prazo contado em texto, estado, responsável, trilha e aviso de RI-1/RI-5', () => {
    const h = html(<TitularesScreen />);
    assert.match(h, /Minuta sujeita a parecer jurídico \(P-LGPD\)/);
    assert.match(h, /prazo sugerido de 15 dias/i);
    assert.match(h, /Vencido há \d+ dia\(s\)/);
    assert.match(h, /Vence em /);
    assert.match(h, /Sem responsável/);
    assert.match(h, /A IA não atende, decide nem responde pedidos de titulares \(RI-1\)/);
    assert.match(h, /a trilha de auditoria é preservada \(RI-5\)/);
    assert.match(h, /Trilha \(1\)/);
    assert.ok((h.match(/<th scope="col"/g) ?? []).length >= 7);
    assert.doesNotMatch(h, /\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });
  it('Retenção: sintética, sugestão não validada, trilha fixa e legal hold', () => {
    const h = html(<RetencaoScreen />);
    assert.match(h, /sugestões do produto, sintéticas/);
    assert.match(h, /Sugestão, não validada/);
    assert.match(h, /Trilha de auditoria/);
    assert.match(h, /Fixa/);
    assert.match(h, /Bloqueio legal de eliminação/);
    assert.match(h, /Ativar bloqueio/);
  });
  it('Incidentes: rascunho, sem envio automático, prazo marcado como referência a verificar', () => {
    const h = html(<IncidentesScreen />);
    assert.match(h, /não envia nada à ANPD nem aos titulares/);
    assert.match(h, /VERIFICAR a regulamentação vigente da ANPD/);
    assert.match(h, /Criar rascunho/);
    assert.match(h, /Nenhum incidente registrado/);
  });
  it('nenhuma promessa jurídica proibida em nenhuma tela', () => {
    const all = [PrivacidadeScreen, TitularesScreen, RetencaoScreen, IncidentesScreen].map((C) => html(<C />)).join('\n');
    for (const re of PROIBIDAS) assert.doesNotMatch(all, re);
  });
  it('a11y: campos com rótulo, tabelas com legenda, sem hex nos estilos inline', () => {
    const all = [PrivacidadeScreen, TitularesScreen, RetencaoScreen, IncidentesScreen].map((C) => html(<C />)).join('\n');
    assert.ok((all.match(/<caption/g) ?? []).length >= 4);
    assert.ok(!/style="[^"]*#[0-9a-fA-F]{3,6}/.test(all));
    assert.ok((all.match(/<input(?![^>]*type="checkbox")[^>]*id="/g) ?? []).length > 5);
    assert.ok((all.match(/<label for=/g) ?? []).length > 10);
  });
});
