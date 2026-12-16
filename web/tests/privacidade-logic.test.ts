import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appStore } from '../src/app/domain/store';
import { verifyAuditChain } from '../src/app/domain/rules';
import { SliceStore } from '../src/app/domain/slice';
import { buildSeed } from '../src/app/domain/seed';
import { run } from '../src/app/screens/privacidade/actions';
import {
  addBusinessDays,
  advanceIncident,
  advanceRequest,
  assignResponsible,
  buildPrivSeed,
  draftIncident,
  hasCpf,
  incidentDeadline,
  maskCpf,
  openRequest,
  requestDeadline,
  requestHashes,
  revokeConsent,
  setLegalHold,
  updateIncident,
  updateRetention,
  verifyIdentity,
  type Actor,
  type PrivOutcome,
  type PrivState,
} from '../src/app/screens/privacidade/logic';

const ADM: Actor = { id: 'm_adm', role: 'adm' };
const ADV: Actor = { id: 'm_adv1', role: 'adv' };
const AT = '2026-12-14T12:00:00.000Z';
const members = buildSeed().members;
const day = (n: number) => new Date(new Date(AT).getTime() + n * 86_400_000).toISOString();

/** Aplica um resultado que DEVE ter dado certo e devolve o novo estado. */
function must(o: PrivOutcome<unknown>): PrivState {
  assert.equal(o.result.ok, true, o.result.ok ? '' : o.result.message);
  return o.state;
}
function open(s: PrivState, type: 'acesso' | 'eliminacao' | 'revogacao' = 'acesso', name = 'Titular Exemplo Z', cpf = '123.456.789-09'): { s: PrivState; id: string } {
  const o = openRequest(s, { type, titularName: name, cpf, channel: 'portal', actor: ADM, at: AT });
  assert.ok(o.result.ok);
  return { s: o.state, id: o.result.ok ? o.result.value.id : '' };
}
/** Pedido pronto para ser atendido: responsável + identidade + em análise. */
function ready(type: 'acesso' | 'eliminacao' | 'revogacao', name?: string, cpf?: string): { s: PrivState; id: string } {
  const first = open(buildPrivSeed(), type, name, cpf);
  let s = first.s;
  const id = first.id;
  s = must(assignResponsible(s, { id, responsibleId: 'm_adv1', members, actor: ADM, at: AT }));
  s = must(verifyIdentity(s, { id, actor: ADM, at: AT }));
  s = must(advanceRequest(s, { id, to: 'em_analise', actor: ADM, at: AT }));
  return { s, id };
}

describe('Pedidos de titulares: prazo de 15 dias contado e exibido', () => {
  it('vencimento = recebimento + 15 dias', () => {
    const { s, id } = open(buildPrivSeed());
    assert.equal(s.requests.find((r) => r.id === id)!.dueAt, '2026-12-29T12:00:00.000Z');
  });
  it('faltam 15 no dia do registro, atenção em 3 dias, vence hoje, vencido depois do prazo', () => {
    const r = { status: 'em_analise' as const, dueAt: day(15), closedAt: undefined };
    assert.deepEqual(requestDeadline(r, AT), { daysLeft: 15, state: 'ok', label: 'Faltam 15 dia(s)' });
    assert.equal(requestDeadline(r, day(12)).state, 'atencao');
    assert.equal(requestDeadline(r, day(12)).label, 'Faltam 3 dia(s)');
    assert.equal(requestDeadline(r, day(15)).state, 'atencao');
    const late = requestDeadline(r, day(17));
    assert.equal(late.state, 'vencido');
    assert.equal(late.label, 'Vencido há 2 dia(s)');
  });
  it('encerrado no prazo x fora do prazo', () => {
    assert.equal(requestDeadline({ status: 'atendido', dueAt: day(15), closedAt: day(14) }, day(30)).state, 'encerrado_no_prazo');
    assert.equal(requestDeadline({ status: 'recusado', dueAt: day(15), closedAt: day(16) }, day(30)).state, 'encerrado_fora_do_prazo');
  });
});

describe('RI-1: atendimento de titular só por pessoa', () => {
  it('IA e sistema são recusados em todas as ações, mesmo com papel de adm', () => {
    const s = buildPrivSeed();
    for (const id of ['ai', 'system']) {
      const a: Actor = { id, role: 'adm' };
      const o = openRequest(s, { type: 'acesso', titularName: 'Titular Exemplo Z', cpf: '12345678909', channel: 'portal', actor: a, at: AT });
      assert.ok(!o.result.ok && o.result.code === 'ai_actor');
      assert.equal(o.state, s);
      const adv = advanceRequest(s, { id: 'dsr_s1', to: 'atendido', actor: a, at: AT });
      assert.ok(!adv.result.ok && adv.result.code === 'ai_actor');
      assert.ok(!revokeConsent(s, { id: 'cs_1', actor: a, at: AT }).result.ok);
      assert.ok(!verifyIdentity(s, { id: 'dsr_s2', actor: a, at: AT }).result.ok);
    }
  });
  it('papéis apoio e operador não atendem', () => {
    const s = buildPrivSeed();
    for (const role of ['apo', 'ops'] as const) {
      const o = openRequest(s, { type: 'acesso', titularName: 'Titular Exemplo Z', cpf: '12345678909', channel: 'portal', actor: { id: 'x', role }, at: AT });
      assert.ok(!o.result.ok && o.result.code === 'forbidden');
    }
  });
  it('responsável precisa ser pessoa ativa adm/adv', () => {
    const { s, id } = open(buildPrivSeed());
    assert.ok(!assignResponsible(s, { id, responsibleId: 'm_apo', members, actor: ADM, at: AT }).result.ok);
    assert.ok(!assignResponsible(s, { id, responsibleId: 'ai', members, actor: ADM, at: AT }).result.ok);
    assert.ok(!assignResponsible(s, { id, responsibleId: 'm_adv1', members: members.map((m) => (m.id === 'm_adv1' ? { ...m, active: false } : m)), actor: ADM, at: AT }).result.ok);
    assert.ok(assignResponsible(s, { id, responsibleId: 'm_adv1', members, actor: ADM, at: AT }).result.ok);
  });
});

describe('CPF: só mascarado, nunca em texto livre', () => {
  it('mascara e nunca guarda o número completo', () => {
    assert.equal(maskCpf('123.456.789-09'), '***.456.789-**');
    assert.equal(maskCpf('12345'), null);
    const { s } = open(buildPrivSeed());
    const json = JSON.stringify(s);
    assert.ok(!json.includes('12345678909') && !json.includes('123.456.789-09'));
    assert.ok(json.includes('***.456.789-**'));
  });
  it('CPF inválido recusado; CPF em nome, nota e incidente recusado', () => {
    const s = buildPrivSeed();
    assert.ok(!openRequest(s, { type: 'acesso', titularName: 'Fulano', cpf: '123', channel: 'portal', actor: ADM, at: AT }).result.ok);
    assert.ok(!openRequest(s, { type: 'acesso', titularName: 'Fulano 123.456.789-09', cpf: '12345678909', channel: 'portal', actor: ADM, at: AT }).result.ok);
    assert.equal(hasCpf('cliente 12345678909 reclamou'), true);
    assert.equal(hasCpf('protocolo DSR-2026-0011'), false);
    const r = ready('acesso');
    assert.ok(!advanceRequest(r.s, { id: r.id, to: 'aguardando_titular', actor: ADM, at: AT, note: 'CPF 123.456.789-09' }).result.ok);
    assert.ok(!draftIncident(s, { title: 'Vazamento', description: 'afetou 123.456.789-09 e outros', severity: 'alto', detectedAt: AT, actor: ADM, at: AT }).result.ok);
  });
});

describe('Fluxo do pedido: estados, responsável, identidade, justificativa', () => {
  it('não avança sem responsável e não pula estados', () => {
    const { s, id } = open(buildPrivSeed());
    const sem = advanceRequest(s, { id, to: 'em_analise', actor: ADM, at: AT });
    assert.ok(!sem.result.ok && /responsável/.test(sem.result.message));
    const withResp = must(assignResponsible(s, { id, responsibleId: 'm_adv1', members, actor: ADM, at: AT }));
    const pulo = advanceRequest(withResp, { id, to: 'atendido', actor: ADM, at: AT });
    assert.ok(!pulo.result.ok && pulo.result.code === 'conflict');
  });
  it('atender exige identidade conferida; recusar exige justificativa', () => {
    const first = open(buildPrivSeed());
  let s = first.s;
  const id = first.id;
    s = must(assignResponsible(s, { id, responsibleId: 'm_adv1', members, actor: ADM, at: AT }));
    s = must(advanceRequest(s, { id, to: 'em_analise', actor: ADM, at: AT }));
    const semId = advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT });
    assert.ok(!semId.result.ok && /identidade/i.test(semId.result.message));
    assert.ok(!advanceRequest(s, { id, to: 'recusado', actor: ADM, at: AT, note: 'curto' }).result.ok);
    const rec = must(advanceRequest(s, { id, to: 'recusado', actor: ADM, at: AT, note: 'Obrigação de guarda do contrato' }));
    const r = rec.requests.find((x) => x.id === id)!;
    assert.equal(r.status, 'recusado');
    assert.equal(r.closedAt, AT);
    assert.equal(r.justification, 'Obrigação de guarda do contrato');
  });
  it('pedido encerrado não reabre nem troca de responsável', () => {
    const first = ready('acesso');
  let s = first.s;
  const id = first.id;
    s = must(advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT }));
    assert.ok(!advanceRequest(s, { id, to: 'em_analise', actor: ADM, at: AT }).result.ok);
    assert.ok(!assignResponsible(s, { id, responsibleId: 'm_adm', members, actor: ADM, at: AT }).result.ok);
  });
});

describe('Eliminação: anonimiza o titular e preserva a trilha (RI-5)', () => {
  it('exige confirmação de ausência de impedimento', () => {
    const { s, id } = ready('eliminacao', 'Titular Exemplo A', '000.111.222-33');
    const o = advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT });
    assert.ok(!o.result.ok && /impedimento/.test(o.result.message));
    assert.equal(o.state.requests.find((r) => r.id === id)!.anonymized, false);
  });
  it('legal hold bloqueia mesmo com confirmação', () => {
    const first = ready('eliminacao');
  let s = first.s;
  const id = first.id;
    s = must(setLegalHold(s, { active: true, reason: 'Litígio em curso sobre o contrato', actor: ADM, at: AT }));
    const o = advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT, confirmNoImpediment: true });
    assert.ok(!o.result.ok && o.result.code === 'conflict');
    s = must(setLegalHold(s, { active: false, reason: '', actor: ADM, at: AT }));
    assert.ok(advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT, confirmNoImpediment: true }).result.ok);
  });
  it('anonimiza pedidos e consentimentos do titular e só dele', () => {
    // mesmo nome e CPF mascarado dos consentimentos cs_1/cs_2 (t_a); t_b não pode ser tocado
    const first = ready('eliminacao', 'Titular Exemplo A', '999.111.222-77');
  let s = first.s;
  const id = first.id;
    s = must(advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT, confirmNoImpediment: true }));
    const mine = s.requests.filter((r) => r.titularId === 't_a');
    assert.ok(mine.length >= 2 && mine.every((r) => r.anonymized && r.titularName === 'anonimizado' && r.cpfMasked === '***.***.***-**'));
    assert.ok(s.consents.filter((c) => c.titularId === 't_a').every((c) => c.anonymized && c.titularName === 'anonimizado'));
    assert.ok(s.consents.filter((c) => c.titularId === 't_b').every((c) => !c.anonymized && c.titularName === 'Titular Exemplo B'));
    assert.ok(!JSON.stringify(s).includes('Titular Exemplo A'));
    // o registro do pedido permanece (protocolo, estado, prazo)
    const r = s.requests.find((x) => x.id === id)!;
    assert.equal(r.status, 'atendido');
    assert.ok(r.protocol.startsWith('DSR-'));
  });
  it('revogação atendida revoga os consentimentos do titular', () => {
    const first = ready('revogacao', 'Titular Exemplo B', '888.333.444-11');
  let s = first.s;
  const id = first.id;
    s = must(advanceRequest(s, { id, to: 'atendido', actor: ADM, at: AT }));
    assert.ok(s.consents.filter((c) => c.titularId === 't_b').every((c) => c.revokedAt === AT));
    assert.ok(s.consents.filter((c) => c.titularId === 't_a').every((c) => !c.revokedAt));
  });
});

describe('Integração com a trilha de auditoria encadeada (RI-5)', () => {
  it('eliminar grava evento sem dado pessoal, mantém a cadeia íntegra e o hash do pedido após anonimizar', () => {
    appStore.replace(buildSeed());
    appStore.switchUser('m_adm');
    const store = new SliceStore<PrivState>('t', buildPrivSeed, false);
    const before = appStore.getState().audit.slice();
    const opened = run((s, c) => openRequest(s, { type: 'eliminacao', titularName: 'Fulana de Tal Sintética', cpf: '321.654.987-00', channel: 'email', actor: c.actor, at: c.at }), store);
    assert.ok(opened.ok);
    const id = opened.ok ? opened.value.id : '';
    assert.ok(run((s, c) => assignResponsible(s, { id, responsibleId: 'm_adv1', members, actor: c.actor, at: c.at }), store).ok);
    assert.ok(run((s, c) => verifyIdentity(s, { id, actor: c.actor, at: c.at }), store).ok);
    assert.ok(run((s, c) => advanceRequest(s, { id, to: 'em_analise', actor: c.actor, at: c.at }), store).ok);
    const done = run((s, c) => advanceRequest(s, { id, to: 'atendido', actor: c.actor, at: c.at, confirmNoImpediment: true }), store);
    assert.ok(done.ok, done.ok ? '' : done.message);

    const audit = appStore.getState().audit;
    // trilha só cresceu, eventos antigos intactos, cadeia íntegra
    assert.ok(audit.length >= before.length + 5);
    assert.deepEqual(audit.slice(0, before.length), before);
    assert.equal(verifyAuditChain(audit), null);
    // nenhum evento novo carrega nome ou CPF
    const novos = audit.slice(before.length);
    assert.ok(novos.every((e) => e.action.startsWith('privacidade.') && e.actorType === 'human'));
    const text = JSON.stringify(novos);
    assert.ok(!/Fulana|321\.654|32165498700|654\.987/.test(text));
    // pedido anonimizado, mas com hashes ligados a eventos reais da cadeia
    const r = store.getState().requests.find((x) => x.id === id)!;
    assert.equal(r.titularName, 'anonimizado');
    const hashes = requestHashes(r);
    assert.ok(hashes.length >= 5);
    const chain = new Set(audit.map((e) => e.hash));
    assert.ok(hashes.every((h) => chain.has(h)));
  });
  it('regra recusada não grava estado nem auditoria', () => {
    appStore.replace(buildSeed());
    appStore.switchUser('m_apo');
    const store = new SliceStore<PrivState>('t2', buildPrivSeed, false);
    const n = appStore.getState().audit.length;
    const o = run((s, c) => openRequest(s, { type: 'acesso', titularName: 'Titular Exemplo Z', cpf: '12345678909', channel: 'portal', actor: c.actor, at: c.at }), store);
    assert.ok(!o.ok);
    assert.equal(appStore.getState().audit.length, n);
    assert.equal(store.getState().requests.length, buildPrivSeed().requests.length);
    appStore.replace(buildSeed());
  });
});

describe('Retenção: política configurável pelo administrador', () => {
  it('só administrador edita; sucesso marca como validada', () => {
    const s = buildPrivSeed();
    assert.ok(!updateRetention(s, { id: 'ret_ocr', months: 12, actor: ADV, at: AT }).result.ok);
    const n = must(updateRetention(s, { id: 'ret_ocr', months: 12, action: 'anonimizar', actor: ADM, at: AT }));
    const r = n.retention.find((x) => x.id === 'ret_ocr')!;
    assert.deepEqual([r.months, r.action, r.suggested, r.validatedById], [12, 'anonimizar', false, 'm_adm']);
    assert.equal(s.retention.find((x) => x.id === 'ret_ocr')!.suggested, true);
  });
  it('trilha de auditoria é fixa: não edita, não desativa, não elimina', () => {
    const s = buildPrivSeed();
    for (const patch of [{ months: 6 }, { action: 'eliminar' as const }, { enabled: false }]) {
      const o = updateRetention(s, { id: 'ret_auditoria', ...patch, actor: ADM, at: AT });
      assert.ok(!o.result.ok && o.result.code === 'forbidden');
    }
    assert.equal(s.retention.find((x) => x.id === 'ret_auditoria')!.action, 'preservar');
  });
  it('valida período (inteiro, 1..600, acima do mínimo) e rejeita "preservar"', () => {
    const s = buildPrivSeed();
    for (const months of [0, -1, 1.5, 601, Number.NaN, 11]) {
      assert.ok(!updateRetention(s, { id: 'ret_docs', months, actor: ADM, at: AT }).result.ok, String(months));
    }
    assert.ok(updateRetention(s, { id: 'ret_docs', months: 12, actor: ADM, at: AT }).result.ok);
    assert.ok(!updateRetention(s, { id: 'ret_docs', action: 'preservar', actor: ADM, at: AT }).result.ok);
  });
  it('legal hold exige motivo e adm', () => {
    const s = buildPrivSeed();
    assert.ok(!setLegalHold(s, { active: true, reason: 'curto', actor: ADM, at: AT }).result.ok);
    assert.ok(!setLegalHold(s, { active: true, reason: 'Litígio em andamento', actor: ADV, at: AT }).result.ok);
    assert.equal(must(setLegalHold(s, { active: true, reason: 'Litígio em andamento', actor: ADM, at: AT })).legalHold.active, true);
  });
});

describe('Incidentes: rascunho, prazo de referência e comunicação registrada por pessoa', () => {
  it('dias úteis pulam fim de semana: sexta + 3 = quarta', () => {
    assert.equal(addBusinessDays('2026-12-11T12:00:00.000Z', 3), '2026-12-16T12:00:00.000Z');
    assert.equal(addBusinessDays('2026-12-14T12:00:00.000Z', 3), '2026-12-17T12:00:00.000Z');
  });
  const draft = () => must(draftIncident(buildPrivSeed(), { title: 'Acesso indevido sintético', description: 'Conta de teste acessada fora do padrão.', severity: 'alto', detectedAt: '2026-12-11T12:00:00.000Z', actor: ADM, at: AT }));
  it('rascunho calcula prazos e não aceita data futura', () => {
    const s = draft();
    const i = s.incidents[0]!;
    assert.equal(i.status, 'rascunho');
    assert.equal(i.anpdDueAt, '2026-12-16T12:00:00.000Z');
    assert.equal(i.tenantNoticeDueAt, '2026-12-12T12:00:00.000Z');
    assert.ok(!draftIncident(buildPrivSeed(), { title: 'Acesso indevido', description: 'Descrição suficiente', severity: 'baixo', detectedAt: day(2), actor: ADM, at: AT }).result.ok);
    assert.equal(incidentDeadline(i, AT).late, false);
    assert.equal(incidentDeadline(i, day(3)).late, true);
    assert.equal(incidentDeadline({ ...i, status: 'comunicado' }, day(3)).late, false);
  });
  it('só adm; IA recusada', () => {
    const base = { title: 'Acesso indevido', description: 'Descrição suficiente', severity: 'baixo' as const, detectedAt: AT, at: AT };
    assert.ok(!draftIncident(buildPrivSeed(), { ...base, actor: ADV }).result.ok);
    assert.ok(!draftIncident(buildPrivSeed(), { ...base, actor: { id: 'ai', role: 'adm' } }).result.ok);
  });
  it('avaliar exige natureza e categorias; comunicar exige medidas e riscos; encerrar sem comunicar exige justificativa', () => {
    let s = draft();
    const id = s.incidents[0]!.id;
    assert.ok(!advanceIncident(s, { id, to: 'avaliado', actor: ADM, at: AT }).result.ok);
    assert.ok(!advanceIncident(s, { id, to: 'comunicado', actor: ADM, at: AT }).result.ok);
    s = must(updateIncident(s, { id, nature: 'Acesso não autorizado', dataCategories: 'Cadastrais', affectedEstimate: 3, actor: ADM, at: AT }));
    s = must(advanceIncident(s, { id, to: 'avaliado', actor: ADM, at: AT }));
    assert.ok(!advanceIncident(s, { id, to: 'comunicado', actor: ADM, at: AT }).result.ok);
    assert.ok(!advanceIncident(s, { id, to: 'encerrado', actor: ADM, at: AT, note: 'curto' }).result.ok);
    s = must(updateIncident(s, { id, measures: 'Senha trocada', risks: 'Baixo', actor: ADM, at: AT }));
    s = must(advanceIncident(s, { id, to: 'comunicado', actor: ADM, at: AT }));
    assert.equal(s.incidents[0]!.communicatedAt, AT);
    // comunicado não é editável (correção vira novo registro)
    assert.ok(!updateIncident(s, { id, nature: 'outra', actor: ADM, at: AT }).result.ok);
    s = must(advanceIncident(s, { id, to: 'encerrado', actor: ADM, at: AT }));
    assert.ok(!advanceIncident(s, { id, to: 'avaliado', actor: ADM, at: AT }).result.ok);
  });
  it('estimativa de titulares afetados inválida é recusada', () => {
    const s = draft();
    const id = s.incidents[0]!.id;
    for (const n of [-1, 1.5]) assert.ok(!updateIncident(s, { id, affectedEstimate: n, actor: ADM, at: AT }).result.ok);
  });
});
