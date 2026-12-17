import './dom-env';
import { strict as assert } from 'node:assert';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { useState, type FormEvent } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { appStore } from '../src/app/domain/store';
import { decideDeadline, editDraftBlock } from '../src/app/domain/rules';
import { AppShell } from '../src/app/shell/AppShell';
import { Field } from '../src/app/ui/kit';

/** Nome acessível de botões/links que praticam atos reservados a pessoas. */
const ATO = /aprovar|assinar|protocolar|exportar/i;
const atos = (root: HTMLElement = document.body) => [...root.querySelectorAll<HTMLElement>('button, a, [role="button"]')].map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()).filter((t) => ATO.test(t));

const state = () => appStore.getState();
const casoComFatos = () => state().cases.find((c) => state().facts.some((f) => f.caseId === c.id && (f.status === 'confirmed' || f.status === 'corrected')))!;
const rotulos = (): string => JSON.stringify({ d: state().drafts.map((d) => [d.id, d.status, d.sealedHash]), e: state().exports.length });

beforeEach(() => {
  localStorage.clear();
  appStore.reset();
  appStore.switchUser('m_adv1');
  window.location.hash = '#/inicio';
});
afterEach(() => cleanup());

describe('Field: erro de formulário ligado ao controle', () => {
  function Form() {
    const [nome, setNome] = useState('');
    const [erro, setErro] = useState<string>();
    const enviar = (e: FormEvent) => {
      e.preventDefault();
      setErro(nome.trim() ? undefined : 'Informe o nome');
    };
    return (
      <form onSubmit={enviar} noValidate>
        <Field label="Nome" hint="Como no documento" error={erro}>
          {(id) => <input id={id} value={nome} onChange={(e) => setNome(e.target.value)} />}
        </Field>
        <button type="submit">Salvar</button>
      </form>
    );
  }

  it('enviar vazio marca aria-invalid e descreve o controle pelo alerta; corrigir limpa tudo', async () => {
    const user = userEvent.setup();
    render(<Form />);
    const campo = screen.getByLabelText('Nome');
    assert.equal(campo.getAttribute('aria-invalid'), null);
    assert.ok(campo.getAttribute('aria-describedby'), 'a dica já descreve o campo');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    assert.equal(campo.getAttribute('aria-invalid'), 'true');
    const alerta = screen.getByRole('alert');
    assert.equal(alerta.textContent, 'Informe o nome');
    assert.ok((campo.getAttribute('aria-describedby') ?? '').split(' ').includes(alerta.id), 'o alerta precisa estar em aria-describedby');
    assert.ok(screen.queryByText('Como no documento') === null, 'com erro a dica some');
    await user.type(campo, 'Maria Exemplo');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    assert.equal(campo.getAttribute('aria-invalid'), null);
    assert.ok(screen.queryByRole('alert') === null);
    assert.ok(screen.getByText('Como no documento'));
  });

  it('o rótulo leva o foco ao controle (clique no label)', async () => {
    const user = userEvent.setup();
    render(<Form />);
    await user.click(screen.getByText('Nome'));
    assert.ok(document.activeElement === screen.getByLabelText('Nome'));
  });
});

describe('RI-1: a IA propõe, pessoas decidem (na interface)', () => {
  it('o revisor assistivo não oferece nenhum ato de aprovar/assinar/protocolar/exportar e executar não muda minuta nem exportação', async () => {
    const aberta = state().drafts.find((d) => d.status === 'draft' || d.status === 'in_review')!;
    assert.ok(aberta, 'a seed precisa ter minuta aberta');
    const antes = rotulos();
    const user = userEvent.setup();
    window.location.hash = `#/revisor/${aberta.id}`;
    render(<AppShell />);
    await screen.findByRole('heading', { name: 'Revisor assistivo', level: 2 }).catch(() => screen.findByText(/Revisor assistivo/));
    await user.click(await screen.findByRole('button', { name: /Executar revisor assistivo|Executar de novo/ }));
    assert.deepEqual(atos(screen.getByRole('main')), [], 'o revisor não pode oferecer ato de pessoa');
    assert.equal(rotulos(), antes);
  });

  it('fila do revisor também não oferece esses atos', async () => {
    window.location.hash = '#/revisor';
    render(<AppShell />);
    await screen.findByRole('heading', { name: 'Revisor assistivo', level: 1 });
    assert.deepEqual(atos(screen.getByRole('main')), []);
  });

  it('"Gerar dossiê" cria só rascunho com autor IA; aprovar exige envio, pessoa com permissão e confirmação marcada', async () => {
    const caso = casoComFatos();
    const antes = state().drafts.length;
    const user = userEvent.setup();
    window.location.hash = `#/casos/${caso.id}?aba=dossie`;
    render(<AppShell />);
    await user.click(await screen.findByRole('button', { name: /Gerar dossiê/ }));
    assert.equal(state().drafts.length, antes + 1);
    const novo = [...state().drafts].sort((a, b) => b.versionNo - a.versionNo).find((d) => d.caseId === caso.id)!;
    assert.equal(novo.createdById, 'ai');
    assert.equal(novo.status, 'draft');
    assert.equal(novo.approvedById, undefined);
    assert.ok(screen.queryByRole('button', { name: 'Aprovar minuta' }) === null, 'rascunho de IA não é aprovável direto');
    assert.ok(!state().audit.some((a) => a.actorType === 'ai' && /approv|export|sign|protocol/i.test(a.action)), 'a IA não pode registrar ato de pessoa');

    await user.click(await screen.findByRole('button', { name: 'Enviar para aprovação' }));
    await user.click(await screen.findByRole('button', { name: 'Aprovar minuta' }));
    const dlg = await screen.findByRole('dialog');
    const confirmar = within(dlg).getByRole('button', { name: 'Aprovar minuta' }) as HTMLButtonElement;
    assert.equal(confirmar.disabled, true, 'sem marcar a conferência o botão fica travado');
    await user.click(within(dlg).getByRole('checkbox'));
    assert.equal(confirmar.disabled, false);
    await user.click(confirmar);
    const aprovada = state().drafts.find((d) => d.id === novo.id)!;
    assert.equal(aprovada.status, 'approved');
    assert.equal(aprovada.approvedById, 'm_adv1');
    const evento = state().audit.find((a) => a.action.includes('approv') && a.objectId === novo.id)!;
    assert.equal(evento.actorType, 'human');
  });

  it('perfil sem permissão de aprovar vê a explicação e nenhum botão de aprovar', async () => {
    const emRevisao = state().drafts.find((d) => d.status === 'in_review');
    appStore.switchUser('m_apo');
    const caso = emRevisao ? state().cases.find((c) => c.id === emRevisao.caseId)! : casoComFatos();
    window.location.hash = `#/casos/${caso.id}?aba=dossie`;
    render(<AppShell />);
    await screen.findByRole('heading', { name: 'Dossiê do caso' });
    assert.ok(screen.queryByRole('button', { name: 'Aprovar minuta' }) === null);
  });
});

describe('RI-4: prazo processual confirmado por pessoa', () => {
  const candidato = () => state().deadlines.find((d) => d.status === 'candidate')!;

  it('abrir a caixa não confirma nada; só o clique de uma pessoa vira prazo processual, com trilha humana', async () => {
    const c = candidato();
    assert.ok(c);
    const antes = state().deadlines.filter((d) => d.kind === 'procedural' && d.status === 'confirmed').length;
    const user = userEvent.setup();
    window.location.hash = '#/candidatos';
    render(<AppShell />);
    const item = (await screen.findByText(c.title)).closest('li')!;
    assert.equal(state().deadlines.find((d) => d.id === c.id)!.status, 'candidate', 'abrir a tela não confirma nada');
    assert.equal(state().deadlines.filter((d) => d.kind === 'procedural' && d.status === 'confirmed').length, antes);
    await user.click(within(item).getByRole('button', { name: 'Confirmar como prazo processual' }));
    assert.equal(state().deadlines.find((d) => d.id === c.id)!.status, 'confirmed');
    const ev = state().audit.filter((a) => a.action === 'deadline.confirmed' && a.objectId === c.id);
    assert.equal(ev.length, 1);
    assert.equal(ev[0]!.actorType, 'human');
    assert.equal(ev[0]!.actorId, 'm_adv1');
    await screen.findByText(/Prazo processual confirmado por você/);
  });

  it('a regra recusa ator de IA ou de sistema confirmando prazo', () => {
    const c = candidato();
    for (const byId of ['ai', 'system']) {
      const antes = JSON.stringify(state().deadlines);
      const r = appStore.act((s, ctx) => decideDeadline(s, { deadlineId: c.id, decision: 'confirm', byId, at: ctx.at }));
      assert.equal(r.ok, false, `${byId} não pode confirmar prazo`);
      assert.equal(JSON.stringify(state().deadlines), antes);
    }
  });

  it('sem candidatos sem decisão, a tela diz o motivo (estado vazio) e não inventa prazo', async () => {
    appStore.replace({ ...state(), deadlines: state().deadlines.filter((d) => d.status !== 'candidate') });
    window.location.hash = '#/candidatos';
    render(<AppShell />);
    assert.ok(await screen.findByText('Nenhum candidato a prazo'));
    assert.ok(screen.queryByRole('button', { name: 'Confirmar como prazo processual' }) === null);
  });
});

describe('RI-3: exportar só a última versão aprovada, idêntica à aprovada', () => {
  const comAprovada = () => state().drafts.find((d) => d.status === 'approved')!;

  it('exportar registra a versão aprovada com o hash selado e mostra o recibo', async () => {
    const ap = comAprovada();
    assert.ok(ap?.sealedHash);
    const user = userEvent.setup();
    window.location.hash = `#/casos/${ap.caseId}?aba=dossie`;
    render(<AppShell />);
    await user.click(await screen.findByRole('button', { name: 'Exportar PDF' }));
    const rec = state().exports.at(-1)!;
    assert.equal(rec.draftId, ap.id);
    assert.equal(rec.hash, ap.sealedHash);
    const recibo = await screen.findByRole('group', { name: 'Recibo da exportação' }).catch(() => screen.getByLabelText('Recibo da exportação'));
    assert.match(recibo.textContent ?? '', new RegExp(`Versão aprovada v${ap.versionNo}`));
  });

  it('com versão mais nova ainda não aprovada, o aviso aparece e a exportação continua sendo a aprovada', async () => {
    const ap = comAprovada();
    const bloco = ap.blocks[0]!;
    const r = appStore.act((s, ctx) => editDraftBlock(s, { draftId: ap.id, blockId: bloco.id, text: `${bloco.text} (editado)`, byId: ctx.byId, at: ctx.at }));
    assert.ok(r.ok, 'editar a aprovada cria nova versão rascunho');
    const user = userEvent.setup();
    window.location.hash = `#/casos/${ap.caseId}?aba=dossie`;
    render(<AppShell />);
    await screen.findByText(/mais recente e ainda não aprovada/);
    await user.click(screen.getByRole('button', { name: 'Exportar PDF' }));
    const rec = state().exports.at(-1)!;
    assert.equal(rec.draftId, ap.id, 'exportou a versão aprovada, não a rascunho');
    assert.equal(rec.versionNo, ap.versionNo);
    assert.equal(state().drafts.find((d) => d.id === ap.id)!.sealedHash, ap.sealedHash, 'a aprovada segue selada e idêntica');
  });

  it('caso sem versão aprovada não oferece botão de exportar', async () => {
    const semAprovada = state().cases.find((c) => !state().drafts.some((d) => d.caseId === c.id && d.status === 'approved'))!;
    assert.ok(semAprovada);
    window.location.hash = `#/casos/${semAprovada.id}?aba=dossie`;
    render(<AppShell />);
    await screen.findByRole('heading', { name: 'Dossiê do caso' });
    assert.deepEqual(atos(screen.getByRole('main')).filter((t) => /exportar/i.test(t)), []);
  });

  it('conteúdo alterado depois do selo bloqueia a exportação (hash diferente)', async () => {
    const ap = comAprovada();
    const adulterada = { ...state(), drafts: state().drafts.map((d) => (d.id === ap.id ? { ...d, blocks: d.blocks.map((b, i) => (i === 0 ? { ...b, text: `${b.text} adulterado` } : b)) } : d)) };
    appStore.replace(adulterada);
    const user = userEvent.setup();
    window.location.hash = `#/casos/${ap.caseId}?aba=dossie`;
    render(<AppShell />);
    const n = state().exports.length;
    await user.click(await screen.findByRole('button', { name: 'Exportar PDF' }));
    assert.equal(state().exports.length, n, 'nada é exportado');
    await waitFor(() => assert.ok(screen.getByText(/Exportação bloqueada/)));
  });
});
