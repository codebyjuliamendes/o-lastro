import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { createCase, readiness } from '../src/app/domain/rules';
import { NO_FILTERS, buildRows, caseAuditEvents, deadlineKind, filterRows, resolveTemplateChoice, sortByPriority, urgencyOf, visibleDeadlines } from '../src/app/screens/casos/logic';
import { buildDashboard } from '../src/app/screens/dashboard/logic';

const NOW = new Date('2026-12-14T12:00:00.000Z');

test('carteira: ativos antes dos encerrados, depois mais itens faltantes e mais dias parado', () => {
  const s = buildSeed();
  const rows = buildRows(s);
  const closed = rows.map((r) => (r.kase.id === rows[0]!.kase.id ? { ...r, kase: { ...r.kase, stage: 'closed' as const } } : r));
  const sorted = sortByPriority(closed);
  assert.equal(sorted[sorted.length - 1]!.kase.id, rows[0]!.kase.id);
  const active = sortByPriority(rows);
  for (let i = 1; i < active.length; i++) {
    const a = active[i - 1]!;
    const b = active[i]!;
    assert.ok(a.missing > b.missing || (a.missing === b.missing && a.kase.idleDays >= b.kase.idleDays));
  }
  // O caso do João (2 obrigatórios pendentes + 1 reenvio) é o mais pendente da seed.
  assert.equal(active[0]!.client?.name, 'João Pedro Exemplo');
});

test('índice de preparação da linha vem de readiness() (RI-6)', () => {
  const s = buildSeed();
  for (const r of buildRows(s)) assert.equal(r.readiness, readiness(s, r.kase.id).score);
});

test('filtros: estado, advogado, especialidade e cliente', () => {
  const s = buildSeed();
  const rows = buildRows(s);
  assert.equal(filterRows(rows, NO_FILTERS).length, 4);
  assert.equal(filterRows(rows, { ...NO_FILTERS, responsibleId: 'm_adv1' }).length, 2);
  assert.equal(filterRows(rows, { ...NO_FILTERS, specialtyId: 'sp_prev' }).length, 2);
  assert.equal(filterRows(rows, { ...NO_FILTERS, clientId: 'cl4' }).length, 1);
  assert.equal(filterRows(rows, { ...NO_FILTERS, status: 'awaiting_documents' }).length, 1);
  assert.equal(filterRows(rows, { ...NO_FILTERS, status: 'closed' }).length, 0);
  assert.equal(filterRows(rows, { ...NO_FILTERS, responsibleId: 'm_adv1', specialtyId: 'sp_trab' }).length, 1);
});

test('encerrados só aparecem com estado "todos" ou "encerrado"', () => {
  const rows = buildRows(buildSeed()).map((r, i) => (i === 0 ? { ...r, kase: { ...r.kase, stage: 'closed' as const } } : r));
  assert.equal(filterRows(rows, NO_FILTERS).length, 3);
  assert.equal(filterRows(rows, { ...NO_FILTERS, status: 'all' }).length, 4);
  assert.equal(filterRows(rows, { ...NO_FILTERS, status: 'closed' }).length, 1);
});

test('tipo de caso: um habilitado vem fixo; vários exigem escolha; nenhum bloqueia', () => {
  const s = buildSeed();
  const many = resolveTemplateChoice(s);
  assert.equal(many.mode, 'choose');
  if (many.mode === 'choose') assert.deepEqual(many.options.map((t) => t.id), ['tpl_prev_idade', 'tpl_trab_rec']);

  const one = resolveTemplateChoice({ ...s, tenant: { ...s.tenant, enabledTemplateIds: ['tpl_trab_rec'] } });
  assert.equal(one.mode, 'fixed');
  if (one.mode === 'fixed') assert.equal(one.template.id, 'tpl_trab_rec');

  assert.equal(resolveTemplateChoice({ ...s, tenant: { ...s.tenant, enabledTemplateIds: [] } }).mode, 'none');
  // id habilitado sem modelo cadastrado não conta.
  assert.equal(resolveTemplateChoice({ ...s, tenant: { ...s.tenant, enabledTemplateIds: ['tpl_inexistente'] } }).mode, 'none');
});

test('tipo não habilitado é recusado pela regra de criação (a tela não é a trava)', () => {
  const s = buildSeed();
  const o = createCase(s, { title: 'X', clientId: 'cl1', templateId: 'tpl_fam_div', responsibleId: 'm_adv1', at: NOW.toISOString(), byId: 'm_adv1' });
  assert.equal(o.result.ok, false);
});

test('prazos: processual e interno ficam em listas separadas e descartado some', () => {
  const s = buildSeed();
  const c3 = s.cases.find((c) => c.clientId === 'cl3')!;
  const proc = visibleDeadlines(s, c3.id, 'procedural');
  assert.equal(proc.length, 1);
  assert.equal(deadlineKind(proc[0]!), 'procedural-candidate');
  assert.equal(visibleDeadlines(s, c3.id, 'internal').length, 0);
  const c1 = s.cases.find((c) => c.clientId === 'cl1')!;
  assert.equal(deadlineKind(visibleDeadlines(s, c1.id, 'internal')[0]!), 'internal');
  const discarded = { ...s, deadlines: s.deadlines.map((d) => (d.caseId === c3.id ? { ...d, status: 'discarded' as const } : d)) };
  assert.equal(visibleDeadlines(discarded, c3.id, 'procedural').length, 0);
});

test('urgência dos prazos', () => {
  assert.equal(urgencyOf('2026-12-13', NOW), 'overdue');
  assert.equal(urgencyOf('2026-12-14', NOW), 'today');
  assert.equal(urgencyOf('2026-12-21', NOW), 'soon');
  assert.equal(urgencyOf('2026-12-22', NOW), 'normal');
});

test('histórico do caso só traz eventos de objetos do caso, do mais novo ao mais antigo', () => {
  const s = buildSeed();
  const c = s.cases.find((x) => x.clientId === 'cl1')!;
  const ev = caseAuditEvents(s, c.id);
  assert.ok(ev.length > 5);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i - 1]!.seq > ev[i]!.seq);
  assert.ok(ev.some((e) => e.action === 'case.created'));
  const other = s.cases.find((x) => x.clientId === 'cl4')!;
  const otherIds = new Set(caseAuditEvents(s, other.id).map((e) => e.seq));
  assert.ok(ev.every((e) => !otherIds.has(e.seq)));
});

test('dashboard: advogado vê só os seus casos; administração vê o escritório', () => {
  const s = buildSeed();
  const adv = buildDashboard(s, { id: 'm_adv1', role: 'adv' }, NOW);
  assert.equal(adv.scope, 'mine');
  assert.equal(adv.rows.length, 2);
  assert.equal(adv.carteiras.length, 2);
  const adm = buildDashboard(s, { id: 'm_adm', role: 'adm' }, NOW);
  assert.equal(adm.scope, 'office');
  assert.equal(adm.rows.length, 4);
  assert.equal(adm.draftsInReview.length, 1);
  // O candidato a prazo processual (RI-4) vira alerta para confirmação humana.
  assert.ok(adm.alerts.some((a) => a.id.startsWith('cand_') && a.tab === 'prazos'));
  // Alertas urgentes antes dos de atenção.
  const tones = adm.alerts.map((a) => a.tone);
  assert.deepEqual(tones, [...tones].sort((a, b) => ['danger', 'warning', 'info'].indexOf(a) - ['danger', 'warning', 'info'].indexOf(b)));
});
