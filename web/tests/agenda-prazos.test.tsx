import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSeed } from '../src/app/domain/seed';
import { decideDeadline, addInternalDeadline } from '../src/app/domain/rules';
import { agendaItems, badgeKind, candidateItems, groupByDate, internalList, proceduralList, urgencyOf } from '../src/app/screens/portal/agenda-logic';
import { AgendaView, CandidatesView, PrazosView } from '../src/app/screens/portal/AgendaScreens';
import { PortalDemoView } from '../src/app/screens/portal/PortalDemo';
import { PortalEntry } from '../src/app/screens/portal/PortalEntry';
import { firstPendingUpload, simulateClientUpload } from '../src/app/screens/portal/logic';

const NOW = '2026-12-14T12:00:00.000Z';
const noop = () => undefined;

describe('agenda: só confirmados, em ordem de data', () => {
  it('candidato não entra na agenda; ordena por data', () => {
    const s = buildSeed();
    const items = agendaItems(s);
    assert.ok(items.length >= 2);
    assert.ok(items.every((d) => d.status === 'confirmed'));
    assert.deepEqual(items.map((d) => d.dueDate), [...items.map((d) => d.dueDate)].sort());
    assert.ok(!items.some((d) => d.title.includes('candidato')));
  });
  it('agrupa por data e filtra por responsável', () => {
    const s = buildSeed();
    const extra = addInternalDeadline(s, { caseId: s.cases[0]!.id, title: 'Outro prazo no mesmo dia', dueDate: '2026-12-20', byId: 'm_adv1', at: NOW }).state;
    const groups = groupByDate(agendaItems(extra));
    assert.equal(groups.find((g) => g.date === '2026-12-20')!.items.length, 2);
    const mine = agendaItems(s, { onlyResponsibleId: 'm_adv2' });
    assert.ok(mine.every((d) => s.cases.find((c) => c.id === d.caseId)!.responsibleId === 'm_adv2'));
  });
  it('urgência pela data (vencido, hoje, em breve, normal)', () => {
    assert.equal(urgencyOf('2026-12-13', NOW), 'overdue');
    assert.equal(urgencyOf('2026-12-14', NOW), 'today');
    assert.equal(urgencyOf('2026-12-17', NOW), 'soon');
    assert.equal(urgencyOf('2026-12-18', NOW), 'normal');
  });
  it('tela da agenda avisa que candidato não aparece até ser confirmado', () => {
    const html = renderToStaticMarkup(<AgendaView state={buildSeed()} now={NOW} scope={{}} />);
    assert.match(html, /não aparece na agenda até ser confirmado/);
    assert.match(html, /INTERNO/);
    assert.match(html, /PROCESSUAL · confirmado/);
    assert.doesNotMatch(html, /Manifestação sobre defesa/);
  });
});

describe('prazos: interno x processual segregados (RI-4)', () => {
  it('listas não se misturam e descartados saem', () => {
    const s = buildSeed();
    assert.ok(internalList(s).every((d) => d.kind === 'internal'));
    assert.ok(proceduralList(s).every((d) => d.kind === 'procedural' && (d.status === 'confirmed' || d.status === 'candidate')));
    const cand = candidateItems(s)[0]!;
    const discarded = decideDeadline(s, { deadlineId: cand.id, decision: 'discard', byId: 'm_adv1', at: NOW }).state;
    assert.ok(!proceduralList(discarded).some((d) => d.id === cand.id));
  });
  it('rótulo e ícone diferentes por tipo', () => {
    assert.equal(badgeKind({ kind: 'internal', status: 'confirmed' }), 'internal');
    assert.equal(badgeKind({ kind: 'procedural', status: 'candidate' }), 'procedural-candidate');
    assert.equal(badgeKind({ kind: 'procedural', status: 'confirmed' }), 'procedural-confirmed');
    const html = renderToStaticMarkup(<PrazosView state={buildSeed()} now={NOW} scope={{}} canAct onlyMine={false} onToggleMine={noop} onAdd={() => null} />);
    assert.match(html, /Prazos internos/);
    assert.match(html, /Prazos processuais/);
    assert.match(html, /INTERNO/);
    assert.match(html, /candidato a confirmar/);
    assert.match(html, /scope="col"/);
    assert.match(html, /Adicionar prazo interno/);
  });
  it('sem permissão não mostra o formulário de criação', () => {
    const html = renderToStaticMarkup(<PrazosView state={buildSeed()} now={NOW} scope={{}} canAct={false} onlyMine={false} onToggleMine={noop} onAdd={() => null} />);
    assert.doesNotMatch(html, /Adicionar prazo interno/);
    assert.match(html, /não cria prazos/);
  });
});

describe('caixa de candidatos (RI-4)', () => {
  it('diz que candidato nunca vira prazo sozinho e só habilita Confirmar a quem pode', () => {
    const s = buildSeed();
    const on = renderToStaticMarkup(<CandidatesView state={s} now={NOW} scope={{}} canAct onDecide={noop} />);
    assert.match(on, /nunca vira prazo sozinho/);
    assert.match(on, /Confirmar como prazo processual/);
    assert.match(on, /Manifestação sobre defesa/);
    assert.doesNotMatch(on, /disabled=""/);
    const off = renderToStaticMarkup(<CandidatesView state={s} now={NOW} scope={{}} canAct={false} onDecide={noop} />);
    assert.match(off, /disabled=""/);
    assert.match(off, /não confirma nem descarta/);
  });
  it('vazio explica e erro vira alerta', () => {
    const s = { ...buildSeed(), deadlines: [] };
    assert.match(renderToStaticMarkup(<CandidatesView state={s} now={NOW} scope={{}} canAct onDecide={noop} />), /Nenhum candidato a prazo/);
    assert.match(renderToStaticMarkup(<CandidatesView state={buildSeed()} now={NOW} scope={{}} canAct onDecide={noop} error="Prazo processual é confirmado por uma pessoa." />), /role="alert"/);
  });
  it('IA e sistema não confirmam; pessoa confirma (decideDeadline)', () => {
    const s = buildSeed();
    const cand = candidateItems(s)[0]!;
    for (const actor of ['ai', 'system']) assert.equal(decideDeadline(s, { deadlineId: cand.id, decision: 'confirm', byId: actor, at: NOW }).result.ok, false);
    const o = decideDeadline(s, { deadlineId: cand.id, decision: 'confirm', byId: 'm_adv1', at: NOW });
    assert.equal(o.result.ok, true);
    assert.equal(o.state.deadlines.find((d) => d.id === cand.id)!.status, 'confirmed');
  });
});

describe('portal do cliente integrado', () => {
  it('PortalEntry monta o portal existente na tela de entrada por link', () => {
    const html = renderToStaticMarkup(<PortalEntry />);
    assert.match(html, /Continuar/);
    assert.doesNotMatch(html, /lnk_SINTETICO/);
  });
  it('simula o cliente enviando o primeiro item pendente: documento + campos sugeridos, nada aprovado', () => {
    const s = buildSeed();
    const p = firstPendingUpload(s)!;
    assert.ok(p);
    const o = simulateClientUpload(s, NOW);
    assert.equal(o.result.ok, true);
    assert.equal(o.state.documents.length, s.documents.length + 1);
    const doc = o.state.documents[o.state.documents.length - 1]!;
    assert.equal(doc.caseId, p.caseId);
    const newFacts = o.state.facts.filter((f) => f.documentId === doc.id);
    assert.ok(newFacts.length > 0);
    assert.ok(newFacts.every((f) => f.status === 'suggested' && f.origin === 'ai' && f.evidence));
    assert.notEqual(firstPendingUpload(o.state)?.requestItemId, p.requestItemId);
  });
  it('sem item pendente devolve erro explicado', () => {
    let s = buildSeed();
    for (let i = 0; i < 20 && firstPendingUpload(s); i++) {
      const o = simulateClientUpload(s, NOW);
      if (!o.result.ok) break;
      s = o.state;
    }
    const r = simulateClientUpload(s, NOW).result;
    assert.equal(r.ok, false);
  });
  it('tela: operador não vê o botão nem título de caso; equipe vê', () => {
    const s = buildSeed();
    const ops = s.members.find((m) => m.role === 'ops')!;
    const adv = s.members.find((m) => m.role === 'adv')!;
    const htmlOps = renderToStaticMarkup(<PortalDemoView state={s} me={ops} onClientSent={noop} portalKey={0} onRestart={noop} />);
    assert.doesNotMatch(htmlOps, /Cliente enviou um documento/);
    for (const c of s.cases) assert.ok(!htmlOps.includes(c.title));
    const htmlAdv = renderToStaticMarkup(<PortalDemoView state={s} me={adv} onClientSent={noop} portalKey={0} onRestart={noop} />);
    assert.match(htmlAdv, /Cliente enviou um documento/);
    assert.match(htmlAdv, /360 px/);
  });
});
