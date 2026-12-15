import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import { inviteMember, updateMember, updateTemplateChecklist, verifyAuditChain } from '../src/app/domain/rules';
import {
  EMPTY_AUDIT_FILTERS,
  auditToCsv,
  csvEscape,
  dateKey,
  filterAudit,
  indicatorsByLawyer,
  moveItem,
  newChecklistItem,
  onboardingSteps,
  parseFields,
  teamIndicator,
} from '../src/app/screens/admin/logic';

const AT = '2026-12-14T12:00:00.000Z';

describe('Auditoria: filtros (TLA-ADM-009)', () => {
  const s = buildSeed();
  it('sem filtro devolve tudo; ator IA e sistema existem na seed', () => {
    assert.equal(filterAudit(s.audit, EMPTY_AUDIT_FILTERS).length, s.audit.length);
    assert.ok(s.audit.some((e) => e.actorType === 'ai'));
  });
  it('filtra por tipo de ator, ator, objeto e ação', () => {
    const ai = filterAudit(s.audit, { ...EMPTY_AUDIT_FILTERS, actorType: 'ai' });
    assert.ok(ai.length > 0 && ai.every((e) => e.actorType === 'ai'));
    const one = filterAudit(s.audit, { ...EMPTY_AUDIT_FILTERS, actorId: 'm_adv1' });
    assert.ok(one.length > 0 && one.every((e) => e.actorId === 'm_adv1'));
    const target = s.audit[0]!;
    const byObj = filterAudit(s.audit, { ...EMPTY_AUDIT_FILTERS, objectType: target.objectType, action: target.action });
    assert.ok(byObj.every((e) => e.objectType === target.objectType && e.action === target.action));
  });
  it('período é inclusivo e no fuso de São Luís', () => {
    const e = { ...s.audit[0]!, at: '2026-12-10T02:30:00.000Z' }; // 09/12 23:30 em São Luís
    assert.equal(dateKey(e.at), '2026-12-09');
    assert.equal(filterAudit([e], { ...EMPTY_AUDIT_FILTERS, from: '2026-12-09', to: '2026-12-09' }).length, 1);
    assert.equal(filterAudit([e], { ...EMPTY_AUDIT_FILTERS, from: '2026-12-10' }).length, 0);
    assert.equal(filterAudit([e], { ...EMPTY_AUDIT_FILTERS, to: '2026-12-08' }).length, 0);
  });
  it('filtrar não altera a trilha original (somente leitura)', () => {
    const before = JSON.stringify(s.audit);
    filterAudit(s.audit, { ...EMPTY_AUDIT_FILTERS, actorType: 'ai' });
    assert.equal(JSON.stringify(s.audit), before);
    assert.equal(verifyAuditChain(s.audit), null);
  });
});

describe('Auditoria: CSV', () => {
  it('escapa vírgula, aspas, quebra de linha e ponto e vírgula', () => {
    assert.equal(csvEscape('simples'), 'simples');
    assert.equal(csvEscape('a,b'), '"a,b"');
    assert.equal(csvEscape('diz "oi"'), '"diz ""oi"""');
    assert.equal(csvEscape('l1\nl2'), '"l1\nl2"');
    assert.equal(csvEscape('a;b'), '"a;b"');
    assert.equal(csvEscape(7), '7');
  });
  it('neutraliza fórmula de planilha', () => {
    assert.equal(csvEscape('=SOMA(A1)'), "'=SOMA(A1)");
    assert.equal(csvEscape('@cmd'), "'@cmd");
    assert.equal(csvEscape('-1+1'), "'-1+1");
  });
  it('exporta cabeçalho, uma linha por evento da vista e inclui hash e hash anterior', () => {
    const s = buildSeed();
    const view = filterAudit(s.audit, { ...EMPTY_AUDIT_FILTERS, actorType: 'ai' });
    const csv = auditToCsv(view, s.members);
    const lines = csv.trim().split('\r\n');
    assert.match(lines[0]!, /^seq,data_hora_utc,ator,tipo_ator,acao,tipo_objeto,id_objeto,resumo,hash_anterior,hash$/);
    assert.equal(lines.length, 1 + view.length);
    assert.ok(csv.includes(view[0]!.hash) && csv.includes(view[0]!.prevHash));
    assert.ok(csv.includes('IA'));
  });
});

describe('Indicadores (TLA-ADM-008)', () => {
  const s = buildSeed();
  it('volume por advogado soma os casos e sai em ordem alfabética (sem ranking)', () => {
    const rows = indicatorsByLawyer(s);
    assert.equal(rows.reduce((a, r) => a + r.totalCases, 0), s.cases.length);
    const names = rows.map((r) => r.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  });
  it('média de dias parado considera só casos abertos', () => {
    const t = teamIndicator(s);
    const open = s.cases.filter((c) => c.stage !== 'closed');
    assert.equal(t.openCases, open.length);
    const expected = Math.round((open.reduce((a, c) => a + c.idleDays, 0) / open.length) * 10) / 10;
    assert.equal(t.avgIdleDays, expected);
  });
  it('sem casos devolve null, não zero', () => {
    const empty = { ...s, cases: [] };
    assert.equal(teamIndicator(empty).avgIdleDays, null);
    assert.deepEqual(indicatorsByLawyer(empty), []);
  });
});

describe('Onboarding (TLA-ADM-016)', () => {
  it('seed: todos os passos derivados dos dados estão concluídos', () => {
    const steps = onboardingSteps(buildSeed());
    assert.equal(steps.length, 7);
    assert.ok(steps.every((x) => x.done), JSON.stringify(steps.filter((x) => !x.done)));
  });
  it('estado vazio marca pendências e aponta para a tela certa', () => {
    const s = buildSeed();
    const bare = { ...s, tenant: { ...s.tenant, name: ' ', enabledTemplateIds: [] }, members: s.members.filter((m) => m.role === 'adm'), clients: [], cases: [] };
    const steps = onboardingSteps(bare);
    const by = (id: string) => steps.find((x) => x.id === id)!;
    for (const id of ['identidade', 'tipos', 'usuarios', 'permissoes', 'modelos', 'cliente', 'piloto']) assert.equal(by(id).done, false, id);
    assert.equal(by('usuarios').to, '/admin/usuarios');
  });
  it('permissão de aprovar só conta para quem não é apoio e está ativo', () => {
    const s = buildSeed();
    const none = { ...s, members: s.members.map((m) => ({ ...m, active: m.role === 'adm' || m.role === 'apo' })) };
    assert.equal(onboardingSteps(none).find((x) => x.id === 'permissoes')!.done, false);
  });
});

describe('Checklist: utilidades e regras de domínio usadas pela tela', () => {
  it('parseFields separa por vírgula/linha e tira repetidos', () => {
    assert.deepEqual(parseFields(' Nome, CPF\nNome ,, Data '), ['Nome', 'CPF', 'Data']);
    assert.deepEqual(parseFields(''), []);
  });
  it('moveItem reordena e respeita os limites', () => {
    assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 3, 2]);
    assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 2, 3), [1, 2, 3]);
  });
  it('newChecklistItem gera id único', () => {
    const s = buildSeed();
    const list = s.templates[0]!.checklist;
    const n = newChecklistItem(list);
    assert.ok(!list.some((i) => i.id === n.id));
  });
  it('salvar checklist: só administrador, só modelo habilitado, nome obrigatório', () => {
    const s = buildSeed();
    const tpl = s.templates[0]!;
    const base = { templateId: tpl.id, checklist: tpl.checklist, at: AT };
    assert.equal(updateTemplateChecklist(s, { ...base, byId: 'm_adv1' }).result.ok, false);
    assert.equal(updateTemplateChecklist(s, { ...base, byId: 'm_adm' }).result.ok, true);
    assert.equal(updateTemplateChecklist(s, { ...base, templateId: 'tpl_fam_div', byId: 'm_adm' }).result.ok, false);
    assert.equal(updateTemplateChecklist(s, { ...base, checklist: [{ ...tpl.checklist[0]!, name: ' ' }], byId: 'm_adm' }).result.ok, false);
  });
});

describe('Usuários: regras que a tela exibe (TLA-ADM-002)', () => {
  const s = buildSeed();
  it('apoio nunca aprova e a mensagem da regra existe', () => {
    const r = updateMember(s, { memberId: 'm_apo', patch: { canApprove: true }, byId: 'm_adm', at: AT }).result;
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, /Apoio não aprova/);
  });
  it('ninguém desativa o próprio acesso', () => {
    const r = updateMember(s, { memberId: 'm_adm', patch: { active: false }, byId: 'm_adm', at: AT }).result;
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, /próprio acesso/);
  });
  it('convite entra sem permissão de aprovar', () => {
    const o = inviteMember(s, { name: 'Pessoa Nova', email: 'nova@exemplo.test', role: 'adv', byId: 'm_adm', at: AT });
    assert.equal(o.result.ok, true);
    if (o.result.ok) assert.equal(o.result.value.canApprove, false);
  });
});
