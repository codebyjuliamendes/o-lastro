import './mobile-register-css';
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import type { AppState, CaseDocument, Deadline } from '../src/app/domain/types';
import { answerPermission, connectionLabel, isQuiet, notificationTexts, seedMobile, sendSimulated, setPref, setQuiet, todayBrief } from '../src/app/screens/mobile/logic';

const NOW = '2026-12-14T12:00:00.000Z';

function withDeadlines(s: AppState, extra: Partial<Deadline>[]): AppState {
  const caseId = s.cases[0]!.id;
  const made = extra.map((e, i): Deadline => ({ id: `t${i}`, caseId, kind: 'internal', status: 'confirmed', title: `T${i}`, dueDate: '2026-12-14', source: 'teste', ...e }));
  return { ...s, deadlines: [...s.deadlines, ...made] };
}

describe('Hoje: o que aparece', () => {
  it('separa vencidos, hoje e em breve; só confirmados contam como prazo', () => {
    const s = withDeadlines(buildSeed(), [
      { id: 'a', dueDate: '2026-12-10' },
      { id: 'b', dueDate: '2026-12-14' },
      { id: 'c', dueDate: '2026-12-16' },
      { id: 'd', dueDate: '2026-12-14', kind: 'procedural', status: 'candidate' },
      { id: 'e', dueDate: '2026-12-14', status: 'discarded' },
    ]);
    const b = todayBrief(s, NOW);
    assert.deepEqual(b.overdue.map((d) => d.id), ['a']);
    assert.deepEqual(b.today.map((d) => d.id), ['b']);
    assert.deepEqual(b.soon.map((d) => d.id), ['c']);
    assert.ok(b.candidates.some((d) => d.id === 'd'));
    assert.ok(![...b.overdue, ...b.today, ...b.soon].some((d) => d.status !== 'confirmed'));
  });
  it('documentos a conferir: só pendentes e em revisão', () => {
    const s = buildSeed();
    const base = s.documents[0] ?? ({ id: 'x', caseId: s.cases[0]!.id, name: 'n', docType: 't', receivedAt: NOW, validation: 'pending', flaggedHiddenText: false, pages: [] } as CaseDocument);
    const docs: CaseDocument[] = (['pending', 'under_review', 'approved', 'rejected', 'resubmission_requested'] as const).map((v) => ({ ...base, id: `d_${v}`, validation: v }));
    const b = todayBrief({ ...s, documents: docs }, NOW);
    assert.deepEqual(b.docs.map((d) => d.id).sort(), ['d_pending', 'd_under_review']);
  });
  it('escopo por responsável', () => {
    const s = buildSeed();
    const c = s.cases[0]!;
    const other = s.members.find((m) => m.id !== c.responsibleId)!.id;
    const st = withDeadlines(s, [{ id: 'z', dueDate: '2026-12-14' }]);
    assert.ok(todayBrief(st, NOW, { onlyResponsibleId: c.responsibleId }).today.some((d) => d.id === 'z'));
    assert.ok(!todayBrief(st, NOW, { onlyResponsibleId: other }).today.some((d) => d.id === 'z'));
  });
});

describe('preferências e permissão (simuladas)', () => {
  it('começa sem ter perguntado e com avisos de prazo ligados', () => {
    const m = seedMobile();
    assert.equal(m.permission, 'not_asked');
    assert.equal(m.prefs.today, true);
    assert.equal(m.prefs.overdue, true);
  });
  it('setPref e setQuiet são puros', () => {
    const m = seedMobile();
    const n = setPref(m, 'today', false);
    assert.equal(n.prefs.today, false);
    assert.equal(m.prefs.today, true);
    assert.equal(setQuiet(m, { enabled: false }).prefs.quiet.enabled, false);
  });
  it('janela de silêncio atravessa a meia-noite', () => {
    const m = setQuiet(seedMobile(), { enabled: true, start: '22:00', end: '07:00' });
    assert.equal(isQuiet(m.prefs.quiet, '23:30'), true);
    assert.equal(isQuiet(m.prefs.quiet, '06:59'), true);
    assert.equal(isQuiet(m.prefs.quiet, '07:00'), false);
    assert.equal(isQuiet(m.prefs.quiet, '12:00'), false);
    assert.equal(isQuiet({ ...m.prefs.quiet, enabled: false }, '23:30'), false);
  });
  it('texto da notificação só tem contagem, nunca nome de cliente ou título de prazo', () => {
    const s = withDeadlines(buildSeed(), [{ id: 'a', dueDate: '2026-12-10', title: 'Contestação do cliente Fulano' }, { id: 'b', dueDate: '2026-12-14' }]);
    const texts = notificationTexts(todayBrief(s, NOW), seedMobile());
    assert.ok(texts.length >= 2);
    const all = texts.join(' | ');
    assert.match(all, /1 prazo vencido/);
    assert.match(all, /1 prazo vence hoje/);
    assert.doesNotMatch(all, /Fulano|Contestação/);
  });
  it('categoria desligada não gera texto', () => {
    const s = withDeadlines(buildSeed(), [{ id: 'a', dueDate: '2026-12-10' }]);
    const m = setPref(seedMobile(), 'overdue', false);
    assert.ok(!notificationTexts(todayBrief(s, NOW), m).some((t) => /vencido/.test(t)));
  });
  it('envio de teste exige permissão aceita e respeita o silêncio', () => {
    const s = withDeadlines(buildSeed(), [{ id: 'a', dueDate: '2026-12-10' }]);
    const brief = todayBrief(s, NOW);
    const r0 = sendSimulated(seedMobile(), brief, NOW, '12:00');
    assert.equal(r0.ok, false);
    const m = answerPermission(seedMobile(), 'accepted', NOW);
    assert.equal(m.permission, 'accepted');
    const r1 = sendSimulated(setQuiet(m, { enabled: true, start: '22:00', end: '07:00' }), brief, NOW, '23:00');
    assert.equal(r1.ok, false);
    const r2 = sendSimulated(m, brief, NOW, '12:00');
    assert.equal(r2.ok, true);
    if (r2.ok) assert.ok(r2.state.sent.length >= 1 && r2.state.sent.every((n) => n.text.length > 0));
  });
  it('recusar registra e não envia', () => {
    const m = answerPermission(seedMobile(), 'declined', NOW);
    assert.equal(m.permission, 'declined');
    assert.equal(sendSimulated(m, todayBrief(buildSeed(), NOW), NOW, '12:00').ok, false);
  });
});

describe('conexão', () => {
  it('rótulos', () => {
    assert.match(connectionLabel(true), /Conectado/);
    assert.match(connectionLabel(false), /Sem conexão/);
  });
});
