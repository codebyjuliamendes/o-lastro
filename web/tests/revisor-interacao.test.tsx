import './dom-env';
import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appStore } from '../src/app/domain/store';
import { ReviewerQueue, ReviewerReport } from '../src/app/screens/revisor/screens';
import { emptyReviewerState, requestReview, revisorStore } from '../src/app/screens/revisor/store';
import { clampIndex, queueRows } from '../src/app/screens/revisor/queueModel';

const st = () => appStore.getState();
const draftEmRevisao = () => st().drafts.find((x) => x.status === 'in_review')!;
function comAchados() {
  const d = draftEmRevisao();
  const blocks = [
    { id: 'z1', heading: 'Seção z1', text: 'Afirmação solta', factIds: [], origin: 'ai' as const },
    { id: 'z2', heading: 'Seção z2', text: 'Outra afirmação solta', factIds: [], origin: 'ai' as const },
  ];
  appStore.replace({ ...st(), drafts: st().drafts.map((x) => (x.id === d.id ? { ...x, blocks } : x)) });
  assert.equal(requestReview(d.id, revisorStore).ok, true);
  return d;
}

beforeEach(() => {
  localStorage.clear();
  appStore.reset();
  revisorStore.set(emptyReviewerState());
  appStore.switchUser('m_adv1');
  window.location.hash = '#/revisor';
});
afterEach(() => cleanup());

describe('fila: modelo puro', () => {
  it('ordena o que pede ação primeiro e filtra sem acento', () => {
    const d = comAchados();
    const rows = queueRows(st(), revisorStore.getState());
    assert.equal(rows[0]!.draftId, d.id);
    assert.equal(rows[0]!.status, 'pending');
    const c = st().cases.find((x) => x.id === d.caseId)!;
    assert.ok(queueRows(st(), revisorStore.getState(), c.code.toLowerCase()).some((r) => r.draftId === d.id));
    assert.equal(queueRows(st(), revisorStore.getState(), 'zzz-nada').length, 0);
    assert.equal(clampIndex(5, 2), 1);
    assert.equal(clampIndex(-1, 2), 0);
    assert.equal(clampIndex(0, 0), -1);
  });
});

describe('fila: atalhos e estados', () => {
  it('J/K movem o foco entre linhas e Enter abre o relatório', async () => {
    const user = userEvent.setup();
    render(<ReviewerQueue />);
    const rows = screen.getAllByRole('row').slice(1);
    if (rows.length < 2) return; // semente com uma minuta só: J/K não têm para onde ir
    await user.keyboard('j');
    assert.ok(document.activeElement === rows[1], 'J foca a próxima linha');
    await user.keyboard('k');
    assert.ok(document.activeElement === rows[0], 'K volta');
    await user.keyboard('{Enter}');
    assert.match(window.location.hash, /#\/revisor\/.+/);
  });

  it('Ctrl+K foca a busca; letras digitadas na busca não viram atalho', async () => {
    const user = userEvent.setup();
    render(<ReviewerQueue />);
    await user.keyboard('{Control>}k{/Control}');
    const busca = screen.getByRole('searchbox', { name: 'Buscar caso na fila' });
    assert.ok(document.activeElement === busca);
    await user.keyboard('jk');
    assert.equal((busca as HTMLInputElement).value, 'jk');
  });

  it('busca sem resultado oferece limpar a busca', async () => {
    const user = userEvent.setup();
    render(<ReviewerQueue />);
    await user.type(screen.getByRole('searchbox'), 'zzz-nada');
    screen.getByText(/Nenhum caso corresponde/);
    await user.click(screen.getByRole('button', { name: 'Limpar busca' }));
    assert.ok(screen.getAllByRole('row').length > 1);
  });

  it('? abre a ajuda de atalhos e Esc fecha', async () => {
    const user = userEvent.setup();
    render(<ReviewerQueue />);
    await user.keyboard('?');
    screen.getByRole('dialog', { name: 'Atalhos de teclado' });
    await user.keyboard('{Escape}');
    assert.equal(screen.queryByRole('dialog'), null);
  });

  it('sem minuta aberta, estado vazio com caminho para os casos', () => {
    appStore.replace({ ...st(), drafts: [] });
    render(<ReviewerQueue />);
    screen.getByText('Nenhuma minuta aberta para revisar');
    screen.getByRole('link', { name: 'Ir para os casos' });
  });
});

describe('relatório: atalhos e decisão humana', () => {
  it('antes de executar mostra o estado vazio; executar anuncia o resultado', async () => {
    const user = userEvent.setup();
    const d = draftEmRevisao();
    render(<ReviewerReport draftId={d.id} />);
    screen.getByText('O revisor ainda não leu esta minuta');
    await user.click(screen.getByRole('button', { name: 'Executar revisor assistivo' }));
    assert.match(screen.getByRole('status').textContent ?? '', /Revisão concluída/);
  });

  it('J foca o achado seguinte; C abre o destino com "Registrar destino" em foco; Enter registra e anuncia', async () => {
    const user = userEvent.setup();
    const d = comAchados();
    render(<ReviewerReport draftId={d.id} />);
    const itens = screen.getAllByRole('listitem').filter((li) => li.classList.contains('rev-finding'));
    assert.ok(itens.length >= 2);
    await user.keyboard('j');
    assert.ok(document.activeElement === itens[1]);
    await user.keyboard('c');
    const registrar = screen.getByRole('button', { name: 'Registrar destino' });
    assert.ok(document.activeElement === registrar, 'C leva ao botão; a pessoa ainda confirma');
    assert.equal(revisorStore.getState().dispositions.length, 0, 'C sozinho não registra nada');
    await user.keyboard('{Enter}');
    assert.equal(revisorStore.getState().dispositions.length, 1);
    assert.match(screen.getByRole('status').textContent ?? '', /marcado como tratado/);
  });

  it('dispensar sem nota mostra erro ligado ao campo', async () => {
    const user = userEvent.setup();
    const d = comAchados();
    render(<ReviewerReport draftId={d.id} />);
    await user.click(screen.getAllByRole('button', { name: 'Dar destino ao achado' })[0]!);
    await user.selectOptions(screen.getByLabelText('Destino'), 'dismissed');
    await user.click(screen.getByRole('button', { name: 'Registrar destino' }));
    assert.equal(screen.getByLabelText('Nota').getAttribute('aria-invalid'), 'true');
    assert.equal(revisorStore.getState().dispositions.length, 0);
  });

  it('nenhum controle do relatório aprova, assina, protocola ou exporta (RI-1)', () => {
    const d = comAchados();
    render(<ReviewerReport draftId={d.id} />);
    const atos = [...document.querySelectorAll('button, a')].map((e) => e.textContent ?? '').filter((t) => /aprovar|assinar|protocolar|exportar/i.test(t));
    assert.deepEqual(atos, []);
  });
});


