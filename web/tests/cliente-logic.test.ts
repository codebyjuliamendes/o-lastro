import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSeed } from '../src/app/domain/seed';
import {
  buildClientView,
  cancelPackage,
  createPackage,
  derivePackageState,
  emptySlice,
  expirePackages,
  markViewed,
  refuseAs,
  remind,
  sendPackage,
  signAs,
  validateCreate,
  verifyEvidence,
  type ClienteSlice,
  type SigPackage,
} from '../src/app/screens/cliente/logic';

const T = (d: number, h = 9) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;
const HUMAN = 'm_adv1';
const lawyer = { id: 'm_adv1', name: 'Dr. Rafael Exemplo', email: 'rafael@exemplo.test' };

function mk(withLawyer = true, days = 30): { s: ClienteSlice; p: SigPackage } {
  const o = createPackage(emptySlice(), { caseId: 'case_1', title: 'Abertura', kinds: ['contrato_honorarios', 'procuracao'], clientName: 'Maria Exemplo', clientEmail: 'maria@cliente.test', lawyer: withLawyer ? lawyer : undefined, expiresInDays: days, byId: HUMAN, at: T(1) });
  assert.ok(o.result.ok);
  return { s: o.slice, p: o.result.value };
}
const must = <V>(o: { slice: ClienteSlice; result: { ok: boolean } & V }) => {
  assert.ok(o.result.ok, JSON.stringify(o.result));
  return o.slice;
};

test('RI-1: IA e sistema não criam, enviam, assinam, lembram nem cancelam', () => {
  const { s, p } = mk();
  for (const by of ['ai', 'system', '']) {
    const c = createPackage(emptySlice(), { caseId: 'c', title: 'Abertura', kinds: ['procuracao'], clientName: 'x', clientEmail: 'a@b.c', expiresInDays: 7, byId: by, at: T(1) });
    assert.ok(!c.result.ok && c.result.code === 'ai_actor');
    const sent = sendPackage(s, { packageId: p.id, byId: by, at: T(2) });
    assert.ok(!sent.result.ok && sent.result.code === 'ai_actor');
  }
  const s1 = must(sendPackage(s, { packageId: p.id, byId: HUMAN, at: T(2) }));
  const sg = p.signers[0]!.id;
  const v = must(markViewed(s1, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(2, 10) }));
  const sign = signAs(v, { packageId: p.id, signerId: sg, byId: 'ai', at: T(2, 11) });
  assert.ok(!sign.result.ok && sign.result.code === 'ai_actor');
  assert.equal(sign.slice, v, 'estado intacto');
  for (const r of [remind(v, { packageId: p.id, signerId: sg, byId: 'ai', at: T(3) }), cancelPackage(v, { packageId: p.id, byId: 'ai', at: T(3), reason: 'teste' })]) assert.ok(!r.result.ok && r.result.code === 'ai_actor');
});

test('fluxo completo: rascunho, enviado, visualizado, assinado em ordem, evidência confere', () => {
  const { s, p } = mk();
  assert.equal(derivePackageState(s.packages[0]!, T(1)), 'draft');
  const [c, l] = p.signers;
  let cur = must(sendPackage(s, { packageId: p.id, byId: HUMAN, at: T(2) }));
  let pk = cur.packages[0]!;
  assert.equal(pk.signers[0]!.state, 'sent');
  assert.equal(pk.signers[1]!.state, 'waiting', 'advogado espera a vez');
  assert.equal(derivePackageState(pk, T(2)), 'sent');
  // fora de ordem
  const early = markViewed(cur, { packageId: p.id, signerId: l!.id, byId: HUMAN, at: T(2, 10) });
  assert.ok(!early.result.ok && early.result.code === 'order');
  // assinar sem ler
  const blind = signAs(cur, { packageId: p.id, signerId: c!.id, byId: HUMAN, at: T(2, 10) });
  assert.ok(!blind.result.ok && blind.result.code === 'conflict');
  cur = must(markViewed(cur, { packageId: p.id, signerId: c!.id, byId: HUMAN, at: T(2, 10) }));
  assert.equal(derivePackageState(cur.packages[0]!, T(2, 10)), 'viewed');
  cur = must(signAs(cur, { packageId: p.id, signerId: c!.id, byId: HUMAN, at: T(2, 11) }));
  pk = cur.packages[0]!;
  assert.equal(derivePackageState(pk, T(2, 11)), 'partial');
  assert.equal(pk.signers[1]!.state, 'sent', 'a vez do advogado abriu');
  assert.equal(pk.evidenceHash, undefined);
  cur = must(markViewed(cur, { packageId: p.id, signerId: l!.id, byId: HUMAN, at: T(3) }));
  cur = must(signAs(cur, { packageId: p.id, signerId: l!.id, byId: HUMAN, at: T(3, 1) }));
  pk = cur.packages[0]!;
  assert.equal(derivePackageState(pk, T(3, 1)), 'signed');
  assert.match(pk.evidenceHash ?? '', /^[0-9a-f]{14}$/);
  assert.equal(pk.signers[0]!.evidence?.textVersion, 'v1-demo');
  assert.deepEqual(verifyEvidence(pk), { ok: true, problems: [] });
  // adulterar um documento depois de assinado quebra a conferência
  const tampered: SigPackage = { ...pk, docs: pk.docs.map((d, i) => (i === 0 ? { ...d, hash: 'ffffffffffffff' } : d)) };
  assert.equal(verifyEvidence(tampered).ok, false);
  // concluído não cancela
  const cc = cancelPackage(cur, { packageId: p.id, byId: HUMAN, at: T(4), reason: 'engano' });
  assert.ok(!cc.result.ok);
});

test('recusa exige motivo e fecha o pedido; não dá para assinar depois', () => {
  const { s, p } = mk(false);
  const sg = p.signers[0]!.id;
  let cur = must(sendPackage(s, { packageId: p.id, byId: HUMAN, at: T(2) }));
  const noReason = refuseAs(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(3), reason: '  ' });
  assert.ok(!noReason.result.ok && noReason.result.code === 'invalid');
  cur = must(refuseAs(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(3), reason: 'Quero ler com calma' }));
  assert.equal(derivePackageState(cur.packages[0]!, T(3)), 'refused');
  const after = signAs(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(4) });
  assert.ok(!after.result.ok);
});

test('expiração: depois do prazo ninguém assina; expirePackages é idempotente', () => {
  const { s, p } = mk(true, 7);
  const sg = p.signers[0]!.id;
  const cur = must(sendPackage(s, { packageId: p.id, byId: HUMAN, at: T(2) }));
  const late = '2026-12-20T00:00:00.000Z'; // 1 dez + 7 = 8 dez
  assert.equal(derivePackageState(cur.packages[0]!, late), 'expired');
  const tooLate = markViewed(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: late });
  assert.ok(!tooLate.result.ok && tooLate.result.code === 'expired');
  const ex = expirePackages(cur, late);
  assert.equal(ex.packages[0]!.state, 'expired');
  assert.equal(expirePackages(ex, late), ex, 'segunda passada não muda nada');
  const sameBefore = expirePackages(cur, T(3));
  assert.equal(sameBefore, cur);
});

test('lembretes: só a quem recebeu, 24 h de intervalo, no máximo 3', () => {
  const { s, p } = mk(false);
  const sg = p.signers[0]!.id;
  const draftRemind = remind(s, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(2) });
  assert.ok(!draftRemind.result.ok, 'rascunho não lembra');
  let cur = must(sendPackage(s, { packageId: p.id, byId: HUMAN, at: T(2) }));
  cur = must(remind(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(3, 9) }));
  const tooSoon = remind(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(3, 20) });
  assert.ok(!tooSoon.result.ok && /24 horas/.test(tooSoon.result.message));
  cur = must(remind(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(4, 10) }));
  cur = must(remind(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(5, 11) }));
  const fourth = remind(cur, { packageId: p.id, signerId: sg, byId: HUMAN, at: T(6, 12) });
  assert.ok(!fourth.result.ok && /limite de 3/.test(fourth.result.message));
});

test('validação do formulário: mensagens dizem o que fazer, por campo', () => {
  const e = validateCreate({ caseId: '', title: 'a', kinds: [], expiresInDays: 9 });
  assert.deepEqual(Object.keys(e).sort(), ['caseId', 'expiresInDays', 'kinds', 'title']);
  assert.deepEqual(validateCreate({ caseId: 'c', title: 'Abertura', kinds: ['procuracao'], expiresInDays: 15 }), {});
});

test('visão do cliente: linguagem simples, sem termos internos, CPF mascarado', () => {
  const app = buildSeed();
  const kase = app.cases.find((c) => /João/.test(c.title))!; // falta reenviar documento
  const o = createPackage(emptySlice(), { caseId: kase.id, title: 'Abertura', kinds: ['procuracao'], clientName: 'João Pedro Exemplo', clientEmail: 'joao@cliente.test', expiresInDays: 30, byId: HUMAN, at: T(6) });
  assert.ok(o.result.ok);
  const draftView = buildClientView(app, o.slice, kase.id, T(7))!;
  assert.equal(draftView.signatures.length, 0, 'rascunho não aparece para o cliente');
  const sent = must(sendPackage(o.slice, { packageId: 'sig_1', byId: HUMAN, at: T(7) }));
  const v = buildClientView(app, sent, kase.id, T(8))!;
  assert.match(v.cpfMasked, /^\*\*\*\./);
  assert.ok(v.missing.some((m) => /^Enviar de novo: /.test(m)), 'documento recusado vira pedido claro');
  assert.ok(v.missing.some((m) => m === 'Assinar: Abertura'));
  assert.ok(v.steps.some((s) => s.status === 'current'));
  const text = JSON.stringify(v);
  for (const banned of [/\bIA\b/, /OCR/, /confian/i, /candidato/i, /hash/i, /sealed/i]) assert.doesNotMatch(text, banned);
  assert.equal(buildClientView(app, sent, 'nao_existe', T(8)), undefined);
});
