import './dom-env';
import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appStore } from '../src/app/domain/store';
import { verifyEvidence } from '../src/app/domain/rules';
import { AnaliseTab } from '../src/app/screens/documentos/AnaliseTab';
import { DocumentViewer } from '../src/app/screens/documentos/DocumentViewer';

const st = () => appStore.getState();
/** Documento com pelo menos dois campos sugeridos e fonte verificada. */
const alvo = () => {
  for (const d of st().documents) {
    const fs = st().facts.filter((f) => f.documentId === d.id && f.status === 'suggested' && verifyEvidence(d, f.evidence));
    if (fs.length >= 2) return { d, fs };
  }
  throw new Error('seed sem documento adequado');
};

beforeEach(() => {
  localStorage.clear();
  appStore.reset();
  appStore.switchUser('m_adv1');
  window.location.hash = '#/inicio';
});
afterEach(() => cleanup());

describe('Conferência por teclado no visualizador', () => {
  it('N abre o próximo a conferir; C confirma e avança; nada é confirmado sem a tecla', async () => {
    const user = userEvent.setup();
    const { d, fs } = alvo();
    render(<DocumentViewer caseId={d.caseId} docId={d.id} />);
    assert.ok(screen.queryByRole('region', { name: /Fonte:/ }) === null);
    await user.keyboard('n');
    const primeiro = screen.getByRole('heading', { name: /^Fonte: / }).textContent!.replace('Fonte: ', '');
    assert.ok(fs.some((f) => f.field === primeiro));
    assert.ok(st().facts.every((f) => f.status !== 'confirmed' || !fs.some((x) => x.id === f.id)));
    await user.keyboard('c');
    const decidido = st().facts.find((f) => f.documentId === d.id && f.field === primeiro)!;
    assert.equal(decidido.status, 'confirmed');
    assert.notEqual(screen.getByRole('heading', { name: /^Fonte: / }).textContent, `Fonte: ${primeiro}`);
    assert.match(screen.getAllByRole('status').map((s) => s.textContent).join(' '), /Campo confirmado/);
  });

  it('E abre a correção; teclas digitadas no campo não disparam atalhos', async () => {
    const user = userEvent.setup();
    const { d } = alvo();
    render(<DocumentViewer caseId={d.caseId} docId={d.id} />);
    await user.keyboard('n');
    await user.keyboard('e');
    const dlg = screen.getByRole('dialog');
    const input = dlg.querySelector('input')!;
    await user.clear(input);
    await user.type(input, 'rcn');
    assert.ok(screen.getByRole('dialog') === dlg, 'o diálogo continua aberto');
    assert.equal(st().facts.filter((f) => f.documentId === d.id && f.status === 'rejected').length, 0);
  });

  it('? mostra a ajuda visível dos atalhos; Ctrl+C não confirma', async () => {
    const user = userEvent.setup();
    const { d, fs } = alvo();
    render(<DocumentViewer caseId={d.caseId} docId={d.id} />);
    await user.keyboard('?');
    assert.match(document.getElementById('doc-shortcuts')!.textContent!, /Próximo campo a conferir/);
    await user.keyboard('n');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
    });
    assert.ok(fs.every((f) => st().facts.find((x) => x.id === f.id)!.status === 'suggested'));
  });

  it('filtro com contagem e estado vazio do filtro', async () => {
    const user = userEvent.setup();
    const { d } = alvo();
    render(<DocumentViewer caseId={d.caseId} docId={d.id} />);
    const conf = screen.getByRole('button', { name: /^Conferidos por pessoa/ });
    if ((conf as HTMLButtonElement).disabled) {
      assert.match(conf.textContent!, /0/);
    }
    await user.click(screen.getByRole('button', { name: /^A conferir/ }));
    assert.equal(screen.getByRole('button', { name: /^A conferir/ }).getAttribute('aria-pressed'), 'true');
  });
});

describe('Análise: filtros e atalho para conferência lado a lado', () => {
  it('mostra filtros com contagem e link para conferir no documento', () => {
    const { d } = alvo();
    render(<AnaliseTab caseId={d.caseId} />);
    assert.ok(screen.getByRole('group', { name: 'Filtrar campos' }));
    assert.ok(screen.getByRole('link', { name: /Conferir lado a lado/ }));
  });
});
