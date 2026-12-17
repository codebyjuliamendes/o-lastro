import './dom-env';
import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { useState } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appStore } from '../src/app/domain/store';
import { AppShell } from '../src/app/shell/AppShell';
import { ConfirmFooter, Dialog } from '../src/app/ui/kit';

const PERFIL = /Perfil e configurações: Dr\. Rafael Exemplo/;

beforeEach(() => {
  localStorage.clear();
  appStore.reset();
  appStore.switchUser('m_adv1');
  document.documentElement.removeAttribute('data-theme');
  window.location.hash = '#/inicio';
});
afterEach(() => cleanup());

describe('barra superior e menu de perfil', () => {
  it('o botão de perfil abre o painel e anuncia aria-expanded', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    const btn = await screen.findByRole('button', { name: PERFIL });
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    await user.click(btn);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.ok(screen.getByRole('group', { name: 'Perfil e preferências' }));
  });

  it('Esc fecha o painel do perfil e devolve o foco ao botão que o abriu', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    const btn = await screen.findByRole('button', { name: PERFIL });
    await user.click(btn);
    await user.click(screen.getByLabelText('Tema')); // foco vai para dentro do painel
    await user.keyboard('{Escape}');
    assert.ok(screen.queryByRole('group', { name: 'Perfil e preferências' }) === null);
    assert.ok(document.activeElement === btn, 'o foco precisa voltar ao botão do perfil');
  });

  it('Esc fecha o grupo "Mais" da navegação e devolve o foco ao botão do grupo', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    const mais = await screen.findByRole('button', { name: /Mais/ });
    await user.click(mais);
    assert.equal(mais.getAttribute('aria-expanded'), 'true');
    await user.keyboard('{Escape}');
    assert.equal(mais.getAttribute('aria-expanded'), 'false');
    assert.ok(document.activeElement === mais, 'foco no elemento errado');
  });

  it('clique fora fecha o painel do perfil', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('button', { name: PERFIL }));
    await user.click(document.body);
    assert.ok(screen.queryByRole('group', { name: 'Perfil e preferências' }) === null);
  });

  it('"Sair" leva à escolha de perfil e entrar como outra pessoa muda a visão (sem senha, demonstração)', async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('button', { name: PERFIL }));
    await user.click(screen.getByRole('button', { name: 'Sair' }));
    assert.ok(screen.getByRole('heading', { name: 'Você saiu do Lastro' }));
    await user.click(screen.getByRole('button', { name: /Marina Exemplo/ }));
    assert.ok(await screen.findByRole('button', { name: /Perfil e configurações: Marina Exemplo, Administração/ }));
  });
});

describe('Dialog modal: foco preso, Esc e retorno de foco', () => {
  function Harness({ onConfirm }: { onConfirm: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Abrir
        </button>
        <button type="button">Fora do modal</button>
        <Dialog open={open} title="Confirmar ato" onClose={() => setOpen(false)} footer={<ConfirmFooter onCancel={() => setOpen(false)} onConfirm={onConfirm} confirmLabel="Confirmar" />}>
          <input aria-label="Motivo" />
        </Dialog>
      </>
    );
  }

  it('foco entra no diálogo; Tab e Shift+Tab ciclam sem escapar; Esc fecha e devolve o foco ao gatilho', async () => {
    const user = userEvent.setup();
    render(<Harness onConfirm={() => undefined} />);
    const gatilho = screen.getByRole('button', { name: 'Abrir' });
    await user.click(gatilho);
    const dlg = screen.getByRole('dialog', { name: 'Confirmar ato' });
    assert.equal(dlg.getAttribute('aria-modal'), 'true');
    assert.ok(document.activeElement === dlg, 'foco no elemento errado');
    const dentro = () => assert.ok(dlg.contains(document.activeElement), 'o foco escapou do modal');
    for (let i = 0; i < 8; i++) {
      await user.tab();
      dentro();
    }
    for (let i = 0; i < 8; i++) {
      await user.tab({ shift: true });
      dentro();
    }
    // do último foco volta ao primeiro
    within(dlg).getByRole('button', { name: 'Confirmar' }).focus();
    await user.tab();
    assert.ok(document.activeElement === within(dlg).getByLabelText('Motivo'), 'foco no elemento errado');
    await user.keyboard('{Escape}');
    assert.ok(screen.queryByRole('dialog') === null);
    assert.ok(document.activeElement === gatilho, 'foco no elemento errado');
  });

  it('Cancelar fecha sem confirmar; Confirmar chama o ato uma única vez', async () => {
    const user = userEvent.setup();
    let n = 0;
    render(<Harness onConfirm={() => n++} />);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    assert.equal(n, 0);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    assert.equal(n, 1);
  });
});

describe('Configurações como modo próprio', () => {
  it('pelo menu do perfil o administrador entra em Configurações: some a navegação de trabalho e aparece a lateral', async () => {
    appStore.switchUser('m_adm');
    const user = userEvent.setup();
    render(<AppShell />);
    assert.ok(await screen.findByRole('navigation', { name: 'Navegação principal' }));
    await user.click(screen.getByRole('button', { name: /Perfil e configurações: Marina/ }));
    await user.click(screen.getByRole('link', { name: 'Configurações' }));
    await waitFor(() => assert.match(window.location.hash, /^#\/admin\//));
    assert.ok(screen.queryByRole('navigation', { name: 'Navegação principal' }) === null);
    assert.ok(screen.queryByRole('link', { name: 'Novo caso' }) === null);
    const side = screen.getByRole('complementary', { name: 'Configurações' });
    assert.ok(within(side).getByRole('link', { name: 'Voltar ao trabalho' }));
    assert.ok(within(side).getByRole('link', { name: 'Usuários e permissões' }));
    assert.ok(within(side).getByRole('link', { name: 'Visão geral' }), 'Privacidade também mora aqui');
  });

  it('a lateral se percorre só com o teclado: Tab chega ao link, Enter navega e marca a página atual', async () => {
    appStore.switchUser('m_adm');
    window.location.hash = '#/admin/onboarding';
    const user = userEvent.setup();
    render(<AppShell />);
    const side = await screen.findByRole('complementary', { name: 'Configurações' });
    const alvo = within(side).getByRole('link', { name: 'Auditoria' });
    for (let i = 0; i < 40 && document.activeElement !== alvo; i++) await user.tab();
    assert.ok(document.activeElement === alvo, 'link da lateral não é alcançável por Tab');
    await user.keyboard('{Enter}');
    await waitFor(() => assert.equal(window.location.hash, '#/admin/auditoria'));
    assert.equal(within(screen.getByRole('complementary', { name: 'Configurações' })).getByRole('link', { name: 'Auditoria' }).getAttribute('aria-current'), 'page');
  });

  it('"Voltar ao trabalho" sai do modo Configurações e restaura a navegação principal', async () => {
    appStore.switchUser('m_adm');
    window.location.hash = '#/admin/usuarios';
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('link', { name: 'Voltar ao trabalho' }));
    await waitFor(() => assert.ok(screen.getByRole('navigation', { name: 'Navegação principal' })));
    assert.ok(screen.queryByRole('complementary', { name: 'Configurações' }) === null);
  });

  it('advogado entra em Configurações só com Privacidade: sem os itens de administração do escritório', async () => {
    const user = userEvent.setup();
    render(<AppShell />); // advogado
    await user.click(await screen.findByRole('button', { name: PERFIL }));
    await user.click(screen.getByRole('link', { name: 'Configurações' }));
    const side = await screen.findByRole('complementary', { name: 'Configurações' });
    assert.ok(within(side).getByRole('link', { name: 'Pedidos de titulares' }));
    assert.ok(within(side).queryByRole('link', { name: 'Usuários e permissões' }) === null);
  });
});

describe('tema', () => {
  const abrirTema = async () => {
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(await screen.findByRole('button', { name: PERFIL }));
    return { user, select: screen.getByLabelText('Tema') as HTMLSelectElement };
  };

  it('começa em claro e aplica data-theme no documento', async () => {
    const { select } = await abrirTema();
    assert.equal(select.value, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
  });

  it('trocar o tema aplica no documento e persiste; ao remontar, o tema escolhido volta', async () => {
    const { user, select } = await abrirTema();
    await user.selectOptions(select, 'dark');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    assert.equal(localStorage.getItem('lastro.tema'), 'dark');
    cleanup();
    document.documentElement.removeAttribute('data-theme');
    const again = await abrirTema();
    assert.equal(again.select.value, 'dark');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    await again.user.selectOptions(again.select, 'hc');
    assert.equal(localStorage.getItem('lastro.tema'), 'hc');
  });

  it('valor salvo inválido cai em claro e é regravado como claro', async () => {
    localStorage.setItem('lastro.tema', 'neon; <script>');
    const { select } = await abrirTema();
    assert.equal(select.value, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
    assert.equal(localStorage.getItem('lastro.tema'), 'light');
  });

  it('armazenamento bloqueado não derruba o app: o tema vale na sessão', async () => {
    const proto = Object.getPrototypeOf(localStorage) as Storage;
    const { getItem, setItem } = proto;
    proto.getItem = () => {
      throw new Error('bloqueado');
    };
    proto.setItem = () => {
      throw new Error('bloqueado');
    };
    try {
      const { user, select } = await abrirTema();
      assert.equal(select.value, 'light');
      await user.selectOptions(select, 'dark');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    } finally {
      proto.getItem = getItem;
      proto.setItem = setItem;
    }
  });
});
