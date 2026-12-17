import './dom-env';
import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appStore } from '../src/app/domain/store';
import { AppShell } from '../src/app/shell/AppShell';

const setHash = async (h: string) => {
  window.location.hash = h;
  await waitFor(() => assert.equal(window.location.hash, h));
};

beforeEach(() => {
  appStore.reset();
  appStore.switchUser('m_adv1');
  window.location.hash = '#/inicio';
});
afterEach(() => cleanup());

describe('roteador por hash: interação', () => {
  it('clicar num item da navegação troca a tela, o título do documento e marca aria-current', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('link', { name: 'Agenda' }));
    await waitFor(() => assert.equal(window.location.hash, '#/agenda'));
    await waitFor(() => assert.match(document.title, /^Agenda · /));
    assert.equal(screen.getByRole('link', { name: 'Agenda' }).getAttribute('aria-current'), 'page');
    assert.equal(screen.getByRole('link', { name: 'Prazos' }).getAttribute('aria-current'), null);
  });

  it('voltar e avançar do histórico refazem a tela anterior e a seguinte', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('link', { name: 'Agenda' }));
    await waitFor(() => assert.equal(window.location.hash, '#/agenda'));
    await user.click(screen.getByRole('link', { name: 'Prazos' }));
    await waitFor(() => assert.equal(window.location.hash, '#/prazos'));
    window.history.back();
    await waitFor(() => assert.equal(window.location.hash, '#/agenda'));
    await waitFor(() => assert.equal(screen.getByRole('link', { name: 'Agenda' }).getAttribute('aria-current'), 'page'));
    window.history.forward();
    await waitFor(() => assert.equal(window.location.hash, '#/prazos'));
    await waitFor(() => assert.equal(screen.getByRole('link', { name: 'Prazos' }).getAttribute('aria-current'), 'page'));
  });

  it('hash malformado (% solto) mostra "Página não encontrada" sem derrubar o app, com saída para o início', async () => {
    const user = userEvent.setup();
    await setHash('#/casos/%E0%A4%A');
    render(<AppShell />);
    assert.ok(await screen.findByText('Página não encontrada'));
    await user.click(screen.getByRole('link', { name: 'Voltar ao início' }));
    await waitFor(() => assert.equal(window.location.hash, '#/inicio'));
    assert.ok(screen.queryByText('Página não encontrada') === null);
  });

  it('rota inexistente e raiz vazia: inexistente mostra aviso; raiz cai no início do perfil', async () => {
    await setHash('#/nada-aqui');
    const { unmount } = render(<AppShell />);
    assert.ok(await screen.findByText('Página não encontrada'));
    unmount();
    await setHash('#/');
    render(<AppShell />);
    await waitFor(() => assert.equal(window.location.hash, '#/inicio'));
  });

  it('perfil sem acesso à rota é levado ao início do próprio perfil', async () => {
    appStore.switchUser('m_apo'); // apoio não acessa /admin/usuarios
    await setHash('#/admin/usuarios');
    render(<AppShell />);
    await waitFor(() => assert.equal(window.location.hash, '#/inicio'));
  });
});
