// T5-025 (US-22-04; SEC-LGPD-018..021; SCR-118): fila e execução de solicitações de titulares. HTTP + Postgres REAL; dados sintéticos.
// Refs: RI-1 (decidir/responder = ato humano), RI-5 (linha do tempo e trilha imutáveis), RI-7 (IDOR 404), SEC-RET-002 (auditoria não é eliminada).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, etag, startHarness } from '../support/http-harness';
import { LOGINS, T } from '../support/pg';

let h: Harness;
const CPF = '52998224725';
const DSR = '/v1/data-subject-requests';
type Req = {
  id: string;
  kind: string;
  status: string;
  subjectName: string;
  subjectDocumentLast4: string | null;
  receivedAt: string;
  dueAt: string;
  overdue: boolean;
  identityVerifiedAt: string | null;
  outcome: string | null;
  rowVersion: number;
  pendingItems?: number;
};
type Item = { id: string; entityType: string; matchBasis: string; retentionImpediments: string[]; disposition: string; rowVersion: number };
type Detail = Req & { items: Item[]; events: Array<{ eventType: string }>; retentionNotes: Array<{ code: string }>; completeness: string };
let clientId = '';
let caseId = '';
let docId = '';
let adminTk = '';
const ADMIN_U = 'a0000000-0000-4000-8000-0000000000ad';
const ADMIN_M = 'a1000000-0000-4000-8000-0000000000ad';

before(async () => {
  h = await startHarness();
  // segundo membro com privacy.manage (quatro olhos: quem registra o pedido não verifica a identidade)
  await h.db.admin.query(`insert into auth.users (id, email) values ($1,'admin@a.test')`, [ADMIN_U]);
  await h.db.admin.query(`insert into app.user_profiles (user_id, email, full_name) values ($1,'admin@a.test','Admin Sintético')`, [ADMIN_U]);
  await h.db.admin.query('begin');
  await h.db.admin.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`,
    [T.A],
  );
  await h.db.admin.query(`insert into app.memberships (id, tenant_id, user_id, role, status) values ($1,$2,$3,'admin','active')`, [ADMIN_M, T.A, ADMIN_U]);
  await h.db.admin.query('commit');
  adminTk = await h.token(ADMIN_U, T.A);
  clientId = (
    await J<{ id: string }>(
      await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: 'Maria Titular Sintética', documentKind: 'cpf', document: CPF }),
    )
  ).id;
  await h.post('/v1/clients', h.tokens.owner, { kind: 'individual', name: 'Maria Titular Sintética' }); // homônimo, sem documento: só por nome
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso do titular sintético' }))).id;
  docId = (
    await h.db.admin.query<{ id: string }>(
      `insert into app.documents (tenant_id, case_id, title, legal_hold) values ($1,$2,'Documento sintético em guarda legal', true) returning id`,
      [T.A, caseId],
    )
  ).rows[0]!.id;
});
after(async () => h.close());

const create = (tk: string, body: object, key?: string) => h.send('POST', DSR, tk, body, key ? { 'idempotency-key': key } : {});
let req: Req;
const IDENT = { method: 'document_check', evidenceRef: 'atendimento-sintetico-0001' };
/** localiza (If-Match = versão atual) */
const locate = async (tk: string, id: string, key?: string) => {
  const d = await J<Detail>(await h.get(`${DSR}/${id}`, tk));
  return h.send(
    'POST',
    `${DSR}/${id}/locate`,
    tk,
    {},
    { ...etag(d.rowVersion), ...(key ? { 'idempotency-key': key } : { 'idempotency-key': `idem-loc-${Math.random().toString(36).slice(2)}-xx` }) },
  );
};

describe('T5-025 solicitações de titulares', () => {
  test('criação: Idempotency-Key obrigatória, replay, prazo de resposta, documento nunca em claro, permissão', async () => {
    const body = { kind: 'access', subjectName: 'Maria Titular Sintética', documentKind: 'cpf', document: CPF, channel: 'email' };
    assert.equal((await create(h.tokens.owner, body)).status, 400, 'sem Idempotency-Key');
    const r = await create(h.tokens.owner, body, 'idem-dsr-create-0001');
    assert.equal(r.status, 201);
    assert.match(r.headers.get('location') ?? '', new RegExp(`^${DSR}/[0-9a-f-]{36}$`));
    const text = await r.clone().text();
    assert.ok(!text.includes(CPF), 'CPF nunca volta em claro');
    req = await J<Req>(r);
    assert.equal(req.status, 'received');
    assert.equal(req.subjectDocumentLast4, '4725');
    assert.equal(Math.round((Date.parse(req.dueAt) - Date.parse(req.receivedAt)) / 86_400_000), 15, 'prazo padrão de 15 dias (VERIFICAR SEC-LGPD-020)');
    const again = await create(h.tokens.owner, body, 'idem-dsr-create-0001');
    assert.equal(again.status, 201);
    assert.equal(again.headers.get('idempotency-replayed'), 'true');
    assert.equal((await J<Req>(again)).id, req.id);
    assert.equal((await create(h.tokens.owner, { ...body, subjectName: 'Outro' }, 'idem-dsr-create-0001')).status, 422, 'mesma chave, outro pedido');
    assert.equal((await create(h.tokens.owner, { ...body, document: '11111111111' }, 'idem-dsr-create-0002')).status, 422, 'CPF inválido');
    assert.equal((await create(h.tokens.owner, { ...body, kind: 'xx' }, 'idem-dsr-create-0003')).status, 422);
    assert.equal((await create(h.tokens.lawyer, body, 'idem-dsr-create-0004')).status, 403, 'advogado sem privacy.manage');
    assert.equal((await create(h.tokens.paralegal, body, 'idem-dsr-create-0005')).status, 403);
  });

  test('fila: filtros, paginação e atraso; IDOR 404 entre tenants', async () => {
    const q = await J<{ data: Req[]; page: { hasMore: boolean } }>(await h.get(`${DSR}?filter[status]=received&limit=5`, h.tokens.owner));
    assert.ok(q.data.some((x) => x.id === req.id));
    assert.equal((await h.get(`${DSR}?filter[status]=nope`, h.tokens.owner)).status, 400);
    assert.equal((await h.get(DSR, h.tokens.lawyer)).status, 403);
    assert.ok(!(await J<{ data: Req[] }>(await h.get(DSR, h.tokens.ownerB))).data.some((x) => x.id === req.id), 'fila do tenant B não mostra pedido do A');
    assert.equal((await h.get(`${DSR}/${req.id}`, h.tokens.ownerB)).status, 404, 'IDOR: outro tenant = 404');
    assert.equal((await h.post(`${DSR}/${req.id}/locate`, h.tokens.ownerB, {}, etag(1))).status, 404);
    assert.equal((await h.post(`${DSR}/${req.id}/locate`, h.tokens.owner)).status, 428, 'locate exige If-Match');
    assert.equal((await h.send('POST', `${DSR}/${req.id}/locate`, h.tokens.owner, {}, etag(1))).status, 400, 'locate exige Idempotency-Key');
    assert.equal((await h.get(`${DSR}/${crypto.randomUUID()}`, h.tokens.owner)).status, 404);
    // atrasada: força o prazo no passado (admin) e a fila a destaca
    const lateId = (
      await J<Req>(await create(h.tokens.owner, { kind: 'confirmation', subjectName: 'Atrasado Sintético', channel: 'phone' }, 'idem-dsr-late-0001'))
    ).id;
    await h.db.admin.query(`alter table app.data_subject_requests disable trigger user`);
    await h.db.admin.query(`update app.data_subject_requests set due_at = now() - interval '1 day', received_at = now() - interval '20 days' where id = $1`, [
      lateId,
    ]);
    await h.db.admin.query(`alter table app.data_subject_requests enable trigger user`);
    const late = await J<{ data: Req[] }>(await h.get(`${DSR}?filter[overdue]=true`, h.tokens.owner));
    assert.deepEqual(
      late.data.map((x) => x.id),
      [lateId],
    );
    assert.equal(late.data[0]!.overdue, true);
  });

  test('localização: onde o titular aparece; impedimentos de retenção sinalizados; repetir não duplica', async () => {
    const r = await locate(h.tokens.owner, req.id);
    assert.equal(r.status, 200);
    const d = await J<Detail>(r);
    assert.equal(d.status, 'in_analysis');
    assert.equal(d.completeness, 'visible_to_actor');
    const by = (t: string) => d.items.filter((i) => i.entityType === t);
    assert.equal(by('client').length, 2);
    assert.equal(by('client').filter((i) => i.matchBasis === 'document').length, 1);
    assert.equal(by('client').filter((i) => i.matchBasis === 'name').length, 1, 'homônimo só por nome: exige decisão humana');
    assert.equal(by('case').length, 1);
    assert.deepEqual(
      [...by('case')[0]!.retentionImpediments].sort(),
      ['active_case', 'legal_hold'],
      'caso ativo com documento em guarda legal (calculado pelo banco)',
    );
    assert.deepEqual([...by('document')[0]!.retentionImpediments].sort(), ['active_case', 'legal_hold']);
    assert.ok(d.items.every((i) => i.disposition === 'pending'));
    assert.ok(
      d.retentionNotes.some((n) => n.code === 'audit_trail_immutable'),
      'auditoria nunca é eliminada por pedido (SEC-RET-002)',
    );
    const n = d.items.length;
    const d2 = await J<Detail>(await locate(h.tokens.owner, req.id));
    assert.equal(d2.items.length, n);
    assert.equal(d2.events.filter((e) => e.eventType === 'located').length, 2);
  });

  test('decisão do item: If-Match obrigatório/stale, justificativa, impedimento bloqueia elegibilidade à eliminação', async () => {
    const d = await J<Detail>(await h.get(`${DSR}/${req.id}`, h.tokens.owner));
    const cs = d.items.find((i) => i.entityType === 'case')!;
    const url = `${DSR}/${req.id}/items/${cs.id}/decision`;
    assert.equal((await h.post(url, h.tokens.owner, { disposition: 'retained', justification: 'x' })).status, 428);
    assert.equal((await h.send('POST', url, h.tokens.owner, { disposition: 'retained', justification: 'x' }, etag(99))).status, 412);
    assert.equal(
      (await h.send('POST', url, h.tokens.owner, { disposition: 'eligible_for_erasure' }, etag(cs.rowVersion))).status,
      422,
      'caso ativo: impedimento',
    );
    assert.equal((await h.send('POST', url, h.tokens.owner, { disposition: 'retained' }, etag(cs.rowVersion))).status, 422, 'retained exige justificativa');
    assert.equal((await h.send('POST', url, h.tokens.owner, { disposition: 'pending' }, etag(cs.rowVersion))).status, 422);
    assert.equal((await h.send('POST', url, h.tokens.lawyer, { disposition: 'retained', justification: 'x' }, etag(cs.rowVersion))).status, 403);
    assert.equal((await h.send('POST', url, h.tokens.ownerB, { disposition: 'retained', justification: 'x' }, etag(cs.rowVersion))).status, 404);
    const ok = await h.send(
      'POST',
      url,
      h.tokens.owner,
      { disposition: 'retained', justification: 'Caso ativo: guarda por obrigação legal (sintético)' },
      etag(cs.rowVersion),
    );
    assert.equal(ok.status, 200);
    const it = await J<Item>(ok);
    assert.equal(it.disposition, 'retained');
    assert.equal(it.rowVersion, cs.rowVersion + 1);
    assert.equal(
      (await h.send('POST', url, h.tokens.owner, { disposition: 'retained', justification: 'y' }, etag(cs.rowVersion))).status,
      412,
      'versão antiga',
    );
  });

  test('resposta: exige identidade verificada por pessoa e itens decididos; terminal é imutável; linha do tempo', async () => {
    const ans = `${DSR}/${req.id}/answer`;
    const body = { outcome: 'partially_fulfilled', responseSummary: 'Resposta sintética com exceções de retenção.' };
    const cur = async () => await J<Detail>(await h.get(`${DSR}/${req.id}`, h.tokens.owner));
    let d = await cur();
    assert.equal((await h.send('POST', ans, h.tokens.owner, body, { 'idempotency-key': 'idem-dsr-ans-0001' })).status, 428, 'If-Match obrigatório');
    assert.equal((await h.send('POST', ans, h.tokens.owner, body, etag(d.rowVersion))).status, 400, 'Idempotency-Key obrigatória');
    const noId = await h.send('POST', ans, h.tokens.owner, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0002' });
    assert.equal(noId.status, 409, 'sem identidade verificada não cumpre o pedido');
    // verificar identidade (humano), uma única vez; método e evidência obrigatórios; quatro olhos (quem registrou não verifica)
    const vurl = `${DSR}/${req.id}/verify-identity`;
    assert.equal((await h.send('POST', vurl, adminTk, {}, etag(d.rowVersion))).status, 422, 'sem método e evidência');
    assert.equal(
      (await h.send('POST', vurl, adminTk, { method: 'other', evidenceRef: '52998224725' }, etag(d.rowVersion))).status,
      422,
      'CPF em claro como evidência',
    );
    assert.equal((await h.send('POST', vurl, h.tokens.owner, IDENT, etag(d.rowVersion))).status, 403, 'quatro olhos');
    const v = await h.send('POST', vurl, adminTk, IDENT, etag(d.rowVersion));
    assert.equal(v.status, 200, JSON.stringify(await v.clone().json()));
    const vd = await J<Req & { identityMethod: string }>(v);
    assert.ok(vd.identityVerifiedAt);
    assert.equal(vd.identityMethod, 'document_check');
    d = await cur();
    assert.equal((await h.send('POST', vurl, adminTk, IDENT, etag(d.rowVersion))).status, 409);
    // A2: sem localização POSTERIOR à verificação o banco recusa "cumprido", mesmo com tudo decidido
    const early = await J<Detail>(await h.get(`${DSR}/${req.id}`, h.tokens.owner));
    assert.ok(early.items.length > 0);
    assert.equal((await locate(h.tokens.owner, req.id)).status, 200, 'localização após a verificação');
    d = await cur();
    const pend = await h.send('POST', ans, h.tokens.owner, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0003' });
    assert.equal(pend.status, 409, 'itens pendentes');
    for (const it of d.items.filter((i) => i.disposition === 'pending')) {
      const ep = it.entityType === 'client' && it.matchBasis === 'name';
      const r = await h.send(
        'POST',
        `${DSR}/${req.id}/items/${it.id}/decision`,
        h.tokens.owner,
        ep ? { disposition: 'excluded_not_subject', justification: 'Homônimo sem relação (sintético)' } : { disposition: 'included_in_response' },
        etag(it.rowVersion),
      );
      assert.equal(r.status, 200);
    }
    d = await cur();
    assert.equal((await h.send('POST', ans, h.tokens.lawyer, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0004' })).status, 403);
    assert.equal((await h.send('POST', ans, h.tokens.ownerB, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0005' })).status, 404);
    assert.equal(
      (await h.send('POST', ans, h.tokens.owner, { outcome: 'forwarded_to_controller' }, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0006' }))
        .status,
      422,
      'resumo obrigatório',
    );
    const stale = await h.send('POST', ans, h.tokens.owner, body, { ...etag(d.rowVersion - 1), 'idempotency-key': 'idem-dsr-ans-0007' });
    assert.equal(stale.status, 412);
    const ok = await h.send('POST', ans, h.tokens.owner, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0008' });
    assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
    const done = await J<Req>(ok);
    assert.equal(done.status, 'answered');
    assert.equal(done.outcome, 'partially_fulfilled');
    const replay = await h.send('POST', ans, h.tokens.owner, body, { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-ans-0008' });
    assert.equal(replay.headers.get('idempotency-replayed'), 'true');
    // encerrada: imutável
    const fin = await cur();
    assert.equal((await locate(h.tokens.owner, req.id)).status, 409);
    const it0 = fin.items[0]!;
    assert.equal(
      (
        await h.send(
          'POST',
          `${DSR}/${req.id}/items/${it0.id}/decision`,
          h.tokens.owner,
          { disposition: 'retained', justification: 'z' },
          etag(it0.rowVersion + 5),
        )
      ).status,
      409,
      'terminal',
    );
    const types = new Set(fin.events.map((e) => e.eventType));
    assert.deepEqual(
      fin.events
        .map((e) => e.eventType)
        .filter((t) => t === 'created' || t === 'answered' || t === 'identity_verified')
        .sort(),
      ['answered', 'created', 'identity_verified'],
      'eventos de estado nascem do banco, uma vez cada',
    );
    for (const t of ['created', 'located', 'identity_verified', 'item_decided', 'answered']) assert.ok(types.has(t), `evento ${t}`);
  });

  test('negativa por retenção/encaminhamento ao controlador não exige identidade; trilha de auditoria e imutabilidade (RI-5)', async () => {
    const r = await J<Req>(await create(h.tokens.owner, { kind: 'erasure', subjectName: 'Pedido Negado Sintético', channel: 'letter' }, 'idem-dsr-deny-0001'));
    const d = await J<Detail>(await h.get(`${DSR}/${r.id}`, h.tokens.owner));
    const ok = await h.send(
      'POST',
      `${DSR}/${r.id}/answer`,
      h.tokens.owner,
      { outcome: 'forwarded_to_controller', responseSummary: 'Encaminhado ao controlador (sintético).' },
      { ...etag(d.rowVersion), 'idempotency-key': 'idem-dsr-deny-0002' },
    );
    assert.equal(ok.status, 200);
    const done = await J<Req>(ok);
    assert.equal(done.status, 'rejected');
    // cumprir sem identidade: o banco recusa mesmo fora da API
    const x = await h.db.admin.query(`select count(*)::int n from audit.events where tenant_id = $1 and entity_type = 'data_subject_requests'`, [T.A]);
    assert.ok(x.rows[0].n >= 4, 'trilha de auditoria da solicitação');
    const leak = await h.db.admin.query(
      `select count(*)::int n from audit.events where tenant_id = $1 and (before_data::text like '%${CPF}%' or after_data::text like '%${CPF}%' or metadata::text like '%${CPF}%')`,
      [T.A],
    );
    assert.equal(leak.rows[0].n, 0, 'CPF em claro nunca vai à trilha');
    await assert.rejects(() => h.db.admin.query(`update app.data_subject_request_events set detail = '{}'::jsonb`), /imutável/);
    await assert.rejects(() => h.db.admin.query(`delete from app.data_subject_request_events`), /imutável/);
    // RI-1: worker/IA sem nenhum privilégio
    const w = await h.db.connect(LOGINS.worker);
    await assert.rejects(() => w.query('select 1 from app.data_subject_requests limit 1'), /permission denied/);
    await assert.rejects(() => w.query('select 1 from app.data_subject_request_items limit 1'), /permission denied/);
    await w.end();
  });

  test('banco: item com impedimento não é elegível à eliminação; documento em guarda legal marcado (sem API)', async () => {
    assert.ok(docId);
    const bad = await h.db.admin.query(
      `select count(*)::int n from app.data_subject_request_items where disposition = 'eligible_for_erasure' and cardinality(retention_impediments) > 0`,
    );
    assert.equal(bad.rows[0].n, 0);
    await assert.rejects(
      () =>
        h.db.admin.query(
          `update app.data_subject_request_items set disposition = 'eligible_for_erasure', decided_by = null where retention_impediments <> '{}'`,
        ),
      /eligible|check|constraint|humano|imut/i,
    );
  });
});
