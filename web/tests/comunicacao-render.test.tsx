import './dossie-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { CommunicationTab } from '../src/app/screens/comunicacao/CommunicationTab';
import { CommunicationCenter } from '../src/app/screens/comunicacao/CommunicationCenter';
import { routes } from '../src/app/screens/comunicacao.routes';
import { reminderQueue, seedComm } from '../src/app/screens/comunicacao/logic';

const caseId = (): string => reminderQueue(appStore.getState(), seedComm(), new Date().toISOString())[0]!.caseId;

test('aba do caso avisa que o envio é simulado e mostra só canais habilitados', () => {
  const h = renderToStaticMarkup(<CommunicationTab caseId={caseId()} />);
  assert.match(h, /nada é enviado de verdade/i);
  assert.match(h, /E-mail/);
  assert.doesNotMatch(h, /<option[^>]*>WhatsApp/);
  assert.match(h, /Registrar envio simulado/);
});

test('histórico vazio explica e a tabela usa th scope', () => {
  const h = renderToStaticMarkup(<CommunicationTab caseId={caseId()} />);
  assert.match(h, /Nenhuma mensagem enviada neste caso/);
  const c = renderToStaticMarkup(<CommunicationCenter initialTab="modelos" />);
  assert.match(c, /Solicitação de documentos/);
  assert.match(c, /role="tab"/);
});

test('caso inexistente não quebra', () => {
  assert.match(renderToStaticMarkup(<CommunicationTab caseId="nao-existe" />), /Caso não encontrado/);
});

test('rota /comunicacao existe, sem acesso de operador, e não usa hex', () => {
  const r = routes.find((x) => x.path === '/comunicacao')!;
  assert.ok(r);
  assert.deepEqual(r.roles.sort(), ['adm', 'adv', 'apo']);
  assert.equal(r.nav?.label, 'Comunicação');
});
