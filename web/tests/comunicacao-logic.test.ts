import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import type { AppState } from '../src/app/domain/types';
import {
  MODELS,
  caseHistory,
  enabledChannels,
  forbiddenPhrase,
  markRead,
  notificationsFor,
  reminderQueue,
  renderModel,
  seedComm,
  sendMessage,
  withinWindow,
} from '../src/app/screens/comunicacao/logic';

const IN = '2026-12-14T15:00:00.000Z'; // 12:00 em Fortaleza
const OUT = '2026-12-14T23:00:00.000Z'; // 20:00 em Fortaleza
const state = (patch?: Partial<AppState['tenant']['clientChannels']>): AppState => {
  const s = buildSeed();
  return { ...s, tenant: { ...s.tenant, clientChannels: { ...s.tenant.clientChannels, ...patch } } };
};
const caseWithOpenRequest = (s: AppState): string => reminderQueue(s, seedComm(), IN)[0]!.caseId;
const base = (s: AppState) => ({ caseId: caseWithOpenRequest(s), channel: 'email' as const, modelId: 'mod_solicitacao', kind: 'message' as const, byId: 'm_adv1', at: IN });

test('canais habilitados vêm do escritório', () => {
  assert.deepEqual(enabledChannels(state().tenant), ['email', 'phone']);
  assert.deepEqual(enabledChannels(state({ whatsapp: true }).tenant), ['email', 'phone', 'whatsapp']);
});

test('envio por pessoa grava no histórico como simulado', () => {
  const s = state();
  const r = sendMessage(seedComm(), s, base(s));
  assert.equal(r.result.ok, true);
  assert.equal(r.comm.messages.length, 1);
  assert.equal(r.comm.messages[0]!.status, 'simulated');
  assert.equal(caseHistory(r.comm, caseWithOpenRequest(s)).length, 1);
});

test('RI-1: ator de IA ou sistema nunca envia', () => {
  const s = state();
  for (const byId of ['ai', 'system']) {
    const r = sendMessage(seedComm(), s, { ...base(s), byId });
    assert.equal(r.result.ok, false);
    assert.equal(r.comm.messages.length, 0);
  }
  const ai = sendMessage(seedComm(), s, { ...base(s), byId: 'ai' });
  assert.equal(!ai.result.ok && ai.result.code, 'ai_actor');
});

test('operador da plataforma não envia ao cliente do escritório', () => {
  const s = state();
  const r = sendMessage(seedComm(), s, { ...base(s), byId: 'm_ops' });
  assert.equal(!r.result.ok && r.result.code, 'forbidden');
});

test('canal desabilitado é recusado', () => {
  const s = state();
  const r = sendMessage(seedComm(), s, { ...base(s), channel: 'whatsapp' });
  assert.equal(!r.result.ok && r.result.code, 'invalid');
  assert.equal(r.comm.messages.length, 0);
});

test('WhatsApp só sai por modelo, nunca texto livre (DEC-INT-007)', () => {
  const s = state({ whatsapp: true });
  const livre = sendMessage(seedComm(), s, { ...base(s), channel: 'whatsapp', modelId: undefined, text: 'Olá, tudo bem?' });
  assert.equal(livre.result.ok, false);
  const modelo = sendMessage(seedComm(), s, { ...base(s), channel: 'whatsapp' });
  assert.equal(modelo.result.ok, true);
});

test('texto livre por e-mail é aceito, vazio não', () => {
  const s = state();
  assert.equal(sendMessage(seedComm(), s, { ...base(s), modelId: undefined, text: 'Bom dia. Segue o andamento.' }).result.ok, true);
  assert.equal(sendMessage(seedComm(), s, { ...base(s), modelId: undefined, text: '   ' }).result.ok, false);
});

test('mensagem não promete zero retenção nem aprovação da OAB', () => {
  assert.notEqual(forbiddenPhrase('Seus dados têm ZERO retenção.'), null);
  assert.notEqual(forbiddenPhrase('Ferramenta aprovada pela OAB'), null);
  assert.notEqual(forbiddenPhrase('chancelado pela oab'), null);
  assert.equal(forbiddenPhrase('Precisamos de mais um documento.'), null);
  const s = state();
  const r = sendMessage(seedComm(), s, { ...base(s), modelId: undefined, text: 'Nosso sistema é aprovado pela OAB.' });
  assert.equal(!r.result.ok && r.result.code, 'invalid');
});

test('nenhum modelo do catálogo contém frase proibida', () => {
  for (const m of MODELS) assert.equal(forbiddenPhrase(m.body), null, m.id);
});

test('lembrete fora da janela do escritório é bloqueado', () => {
  assert.equal(withinWindow(state().tenant, IN), true);
  assert.equal(withinWindow(state().tenant, OUT), false);
  const s = state();
  const r = sendMessage(seedComm(), s, { ...base(s), modelId: 'mod_lembrete', kind: 'reminder', at: OUT });
  assert.equal(!r.result.ok && r.result.code, 'conflict');
});

test('no máximo um lembrete por dia, caso e canal', () => {
  const s = state();
  const input = { ...base(s), modelId: 'mod_lembrete', kind: 'reminder' as const };
  const a = sendMessage(seedComm(), s, input);
  assert.equal(a.result.ok, true);
  const b = sendMessage(a.comm, s, { ...input, at: '2026-12-14T16:00:00.000Z' });
  assert.equal(!b.result.ok && b.result.code, 'conflict');
  assert.equal(b.comm.messages.length, 1);
  const c = sendMessage(a.comm, s, { ...input, at: '2026-12-15T15:00:00.000Z' });
  assert.equal(c.result.ok, true);
});

test('modelo com variável sem valor não renderiza', () => {
  const r = renderModel(MODELS.find((m) => m.id === 'mod_lembrete')!, { cliente: 'Maria', escritorio: 'X' });
  assert.equal(r.ok, false);
});

test('fila de lembretes: só solicitações enviadas com item pendente, e some após o lembrete do dia', () => {
  const s = state();
  const q = reminderQueue(s, seedComm(), IN);
  assert.ok(q.length > 0);
  for (const it of q) {
    const req = s.requests.find((r) => r.id === it.requestId)!;
    assert.ok(['sent', 'partial', 'overdue'].includes(req.status));
    assert.ok(it.pendingNames.length > 0);
  }
  const first = q[0]!;
  const sent = sendMessage(seedComm(), s, { caseId: first.caseId, channel: 'email', modelId: 'mod_lembrete', kind: 'reminder', byId: 'm_adv1', at: IN });
  assert.equal(sent.result.ok, true);
  const after = reminderQueue(s, sent.comm, IN);
  assert.equal(after.find((x) => x.requestId === first.requestId)?.remindedToday, true);
});

test('notificações: advogado vê candidato a prazo; apoio não; leitura é por pessoa', () => {
  const s = state();
  const adv = notificationsFor(s, seedComm(), 'm_adv1');
  const cand = adv.find((n) => n.kind === 'candidate_deadline');
  assert.ok(cand);
  assert.equal(cand!.read, false);
  assert.equal(notificationsFor(s, seedComm(), 'm_apo').some((n) => n.kind === 'candidate_deadline'), false);
  const c2 = markRead(seedComm(), 'm_adv1', [cand!.id]);
  assert.equal(notificationsFor(s, c2, 'm_adv1').find((n) => n.id === cand!.id)!.read, true);
  assert.equal(notificationsFor(s, c2, 'm_adv2').find((n) => n.id === cand!.id)?.read, false);
});
