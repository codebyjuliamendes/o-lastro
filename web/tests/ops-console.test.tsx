import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSeed } from '../src/app/domain/seed';
import { setEnabledTemplates } from '../src/app/domain/rules';
import { EmergencyView, QueuesView, RolloutView, TemplatesView, TenantConsoleView } from '../src/app/screens/ops/screens';
import { EMERGENCY_MIN_JUSTIFICATION, ROLLOUT, effectOfSelection, queueHealth, queueRows, rolloutProgress, sameSelection, templateRows, tenantOverview, validateEmergency } from '../src/app/screens/ops/logic';

const AT = '2026-12-14T12:00:00.000Z';
const noop = () => undefined;

/** Tudo que é conteúdo de cliente na seed: título de caso, nome de cliente, documento, fato, minuta. */
function clientContent(): string[] {
  const s = buildSeed();
  return [
    ...s.cases.map((c) => c.title),
    ...s.clients.flatMap((c) => [c.name, c.email, c.phone, c.cpfMasked]),
    ...s.documents.map((d) => d.name),
    ...s.facts.map((f) => f.value).filter((v) => v.length > 5),
    ...s.drafts.flatMap((d) => d.blocks.map((b) => b.text)),
    ...s.deadlines.map((d) => d.title),
  ];
}

describe('PAP-OPS não vê conteúdo de clientes (doc 09 §11.2)', () => {
  const s = buildSeed();
  const screens: [string, string][] = [
    ['console', renderToStaticMarkup(<TenantConsoleView state={s} />)],
    ['tipos', renderToStaticMarkup(<TemplatesView state={s} selected={s.tenant.enabledTemplateIds} onToggle={noop} onSave={noop} />)],
    ['emergencial', renderToStaticMarkup(<EmergencyView tenantName={s.tenant.name} requests={[]} onSubmit={() => null} />)],
    ['implantação', renderToStaticMarkup(<RolloutView done={new Set()} onToggle={noop} />)],
    ['filas', renderToStaticMarkup(<QueuesView tenantName={s.tenant.name} />)],
  ];
  const secrets = clientContent();
  it('a seed tem conteúdo de cliente para o teste ser significativo', () => {
    assert.ok(secrets.length > 20);
    assert.ok(secrets.some((t) => t.includes('Maria das Dores')));
  });
  for (const [name, html] of screens) {
    it(`tela "${name}" não renderiza título de caso, nome de cliente nem documento`, () => {
      for (const t of secrets) assert.ok(!html.includes(t), `vazou: ${t}`);
      assert.doesNotMatch(html, /Maria|João Pedro|Carlos Eduardo|Ana Beatriz/);
    });
  }
  it('o console não lista nomes da equipe, só contagens por papel', () => {
    const html = screens[0]![1];
    for (const m of s.members) assert.ok(!html.includes(m.name), `vazou: ${m.name}`);
  });
  it('sem promessas proibidas', () => {
    for (const [, html] of screens) assert.doesNotMatch(html, /zero retenção|aprovado pela OAB/i);
  });
});

describe('TLA-OPS-001 console do escritório', () => {
  it('conta pessoas ativas por papel e casos por estágio', () => {
    const s = buildSeed();
    const o = tenantOverview(s);
    assert.equal(o.membersByRole.find((r) => r.role === 'adv')!.count, 2);
    assert.equal(o.membersByRole.find((r) => r.role === 'ops')!.count, 1);
    assert.equal(o.casesByStage.reduce((n, r) => n + r.count, 0), s.cases.length);
    assert.equal(o.totalCases, 4);
  });
  it('trilha íntegra aparece como íntegra; adulterada, como quebrada', () => {
    const s = buildSeed();
    assert.equal(tenantOverview(s).auditBrokenSeq, null);
    assert.match(renderToStaticMarkup(<TenantConsoleView state={s} />), /Cadeia íntegra/);
    const bad = { ...s, audit: s.audit.map((e, i) => (i === 2 ? { ...e, summary: 'alterado' } : e)) };
    assert.equal(tenantOverview(bad).auditBrokenSeq, s.audit[2]!.seq);
    assert.match(renderToStaticMarkup(<TenantConsoleView state={bad} />), /Cadeia quebrada no evento 3/);
  });
});

describe('Tipos de caso do escritório', () => {
  it('lista todos os modelos com especialidade, itens do checklist e campos esperados', () => {
    const rows = templateRows(buildSeed());
    assert.equal(rows.length, 3);
    const prev = rows.find((r) => r.id === 'tpl_prev_idade')!;
    assert.equal(prev.specialty, 'Previdenciário');
    assert.equal(prev.checklistCount, 4);
    assert.equal(prev.requiredCount, 3);
    assert.ok(prev.expectedFields.includes('CPF'));
  });
  it('mostra o efeito por quantidade e que não há classificação por IA', () => {
    assert.match(effectOfSelection(1), /tipo vem fixo/);
    assert.match(effectOfSelection(2), /advogado escolhe/);
    assert.match(effectOfSelection(0), /não conseguirá criar casos/);
    const s = buildSeed();
    const html = renderToStaticMarkup(<TemplatesView state={s} selected={['tpl_prev_idade']} onToggle={noop} onSave={noop} />);
    assert.match(html, /Salvar tipos habilitados/);
    assert.match(html, /não há classificação do tipo de caso por IA/);
    assert.match(html, /Com um único tipo habilitado, o tipo vem fixo/);
  });
  it('sem alteração ou sem nenhum tipo, o botão fica desabilitado com motivo em texto', () => {
    const s = buildSeed();
    const same = renderToStaticMarkup(<TemplatesView state={s} selected={s.tenant.enabledTemplateIds} onToggle={noop} onSave={noop} />);
    assert.match(same, /disabled=""[^>]*aria-describedby|aria-describedby[^>]*disabled=""/);
    assert.match(same, /Nenhuma alteração para salvar/);
    const none = renderToStaticMarkup(<TemplatesView state={s} selected={[]} onToggle={noop} onSave={noop} />);
    assert.match(none, /Habilite ao menos um tipo para salvar/);
  });
  it('erro da regra aparece como alerta; só a plataforma salva (setEnabledTemplates)', () => {
    const s = buildSeed();
    const html = renderToStaticMarkup(<TemplatesView state={s} selected={['tpl_trab_rec']} onToggle={noop} onSave={noop} error="Só a plataforma define os tipos de caso do escritório." />);
    assert.match(html, /role="alert"/);
    const r = setEnabledTemplates(s, { templateIds: ['tpl_trab_rec'], byId: 'm_adv1', at: AT }).result;
    assert.equal(r.ok, false);
    const ok = setEnabledTemplates(s, { templateIds: ['tpl_trab_rec'], byId: 'm_ops', at: AT });
    assert.deepEqual(ok.state.tenant.enabledTemplateIds, ['tpl_trab_rec']);
    assert.ok(sameSelection(['a', 'b'], ['b', 'a']));
  });
});

describe('TLA-OPS-002 acesso emergencial', () => {
  it('exige justificativa longa e prazo válido', () => {
    assert.match(validateEmergency('curto', 1) ?? '', /justificativa/);
    assert.equal(validateEmergency('x'.repeat(EMERGENCY_MIN_JUSTIFICATION), 4), null);
    assert.match(validateEmergency('x'.repeat(EMERGENCY_MIN_JUSTIFICATION), 99) ?? '', /prazo/);
  });
  it('mostra aviso de notificação ao escritório e lista local', () => {
    const html = renderToStaticMarkup(<EmergencyView tenantName="Escritório" requests={[{ id: 'e1', at: AT, justification: 'Incidente de disponibilidade em produção.', hours: 4 }]} onSubmit={() => null} />);
    assert.match(html, /O escritório será notificado/);
    assert.match(html, /Incidente de disponibilidade/);
    assert.match(html, /4 horas/);
  });
});

describe('TLA-OPS-006 implantação e TLA-OPS-003 filas', () => {
  it('roteiro tem itens com responsável e progresso calculado', () => {
    assert.ok(ROLLOUT.length >= 10);
    assert.ok(ROLLOUT.every((i) => i.owner && i.days && i.step));
    assert.deepEqual(rolloutProgress(new Set()), { done: 0, total: ROLLOUT.length, percent: 0 });
    assert.equal(rolloutProgress(new Set(ROLLOUT.map((i) => i.id))).percent, 100);
  });
  it('estado da fila combina texto e ícone, nunca só cor', () => {
    const rows = queueRows('Escritório');
    assert.deepEqual(rows.map(queueHealth), ['ok', 'ok', 'slow', 'ok', 'failing']);
    const html = renderToStaticMarkup(<QueuesView tenantName="Escritório" />);
    assert.match(html, /Com atraso/);
    assert.match(html, /Com falhas/);
    assert.match(html, /scope="col"/);
  });
});
