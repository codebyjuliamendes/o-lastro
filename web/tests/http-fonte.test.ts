import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createApiClient, HttpApiError } from '../src/app/domain/http/api';
import { bandOf, mapCase, mapDraftVersion, mapFact, mapProceduralDeadline, mapRole, mapSnapshot, maskLast4, type ApiSnapshot } from '../src/app/domain/http/mapeadores';
import { diffToOps } from '../src/app/domain/http/sincronia';
import { createHttpSource } from '../src/app/domain/http/fonte-http';
import { wantsApi } from '../src/app/domain/http/iniciar';
import { APP_STATE_KEY, createMemorySource } from '../src/app/domain/fonte';
import { APP_KEY } from '../src/app/domain/store';
import { buildSeed } from '../src/app/domain/seed';
import { approveDraft, confirmFact, correctFact, decideDeadline, addInternalDeadline, validateDocument } from '../src/app/domain/rules';
import type { AppState } from '../src/app/domain/types';

// Fixtures 100% sintéticas (CLAUDE.md §9.2).
const ME = '00000000-0000-4000-8000-000000000001';
const CASE = '00000000-0000-4000-8000-0000000000c1';
const DOC = '00000000-0000-4000-8000-0000000000d1';
const DV = '00000000-0000-4000-8000-0000000000e1';
const FACT = '00000000-0000-4000-8000-0000000000f1';
const DRV = '00000000-0000-4000-8000-0000000000a1';
const PROC = '00000000-0000-4000-8000-0000000000b1';
const HASH = 'a'.repeat(64);

function snapshot(): ApiSnapshot {
  return {
    session: { user: { id: 'u1', fullName: 'Advogada Sintética' }, tenant: { id: 't1', displayName: 'Escritório Sintético' }, membership: { id: ME, role: 'lawyer' }, role: 'lawyer', permissions: ['draft.approve', 'document.validate', 'fact.review'] },
    members: [{ id: ME, userId: 'u1', role: 'lawyer', status: 'active', fullName: 'Advogada Sintética', email: 'adv@exemplo.invalid' }],
    clients: [{ id: 'cl1', name: 'Cliente Sintético', documentLast4: '1234' }],
    cases: [{ id: CASE, clientId: 'cl1', code: 'C-1', title: 'Caso sintético', specialtyId: 'sp_prev', status: 'active', stage: 'drafting', responsibleId: ME, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z', rowVersion: 1, readiness: { pct: '60.00', formulaVersion: 1 } }],
    documents: [{ id: DOC, caseId: CASE, title: 'RG sintético', docType: 'id_document', currentVersionId: DV, createdAt: '2026-12-02T00:00:00Z', rowVersion: 1, versions: [{ id: DV, documentId: DOC, versionNo: 1, pageCount: 1, validationStatus: 'under_review', createdAt: '2026-12-02T00:00:00Z' }] }],
    pages: { [DV]: [{ pageNo: 1, text: 'SINTÉTICO\nNome: Fulana de Tal\nCPF: ***' }] },
    facts: [{ id: FACT, caseId: CASE, label: 'Nome', valueText: 'Fulana de Tal', confidence: '0.92', status: 'proposed', rowVersion: 3, citations: [{ documentVersionId: DV, pageNo: 1, quote: 'Fulana de Tal' }] }],
    drafts: [{ id: 'dr1', caseId: CASE, title: 'Minuta', versions: [{ id: DRV, draftId: 'dr1', caseId: CASE, versionNo: 2, content: { blocks: [{ id: 'b1', heading: 'Fatos', text: 'Texto', factIds: [FACT] }] }, contentHash: HASH, createdByActor: 'ai', reviewState: 'in_review', createdAt: '2026-12-21T00:00:00Z' }] }],
    internalDeadlines: [{ id: 'in1', caseId: CASE, title: 'Ligar ao cliente', dueAt: '2026-12-30T12:00:00Z', status: 'open', source: 'equipe', rowVersion: 1 }],
    proceduralDeadlines: [{ id: PROC, caseId: CASE, title: 'Contestação', dueDate: '2027-01-10', status: 'pending_confirmation', rowVersion: 5 }],
  };
}

test('APP_STATE_KEY é a mesma chave do store principal', () => {
  assert.equal(APP_STATE_KEY, APP_KEY);
});

test('seleção da fonte: só VITE_DATA_SOURCE=api liga o backend', () => {
  assert.equal(wantsApi({ VITE_DATA_SOURCE: 'api' }), true);
  assert.equal(wantsApi({}), false);
  assert.equal(wantsApi({ VITE_DATA_SOURCE: 'local' }), false);
  assert.equal(wantsApi(undefined), false);
});

test('mapeadores simples: papel, CPF mascarado, faixa de confiança, prazo processual', () => {
  assert.equal(mapRole('owner'), 'adm');
  assert.equal(mapRole('lawyer'), 'adv');
  assert.equal(mapRole('paralegal'), 'apo');
  assert.equal(maskLast4('1234'), '***.***.*12-34');
  assert.equal(maskLast4(null), '***.***.***-**');
  assert.equal(bandOf('0.9'), 'high');
  assert.equal(bandOf('0.7'), 'mid');
  assert.equal(bandOf(null), 'low');
  assert.equal(mapProceduralDeadline(snapshot().proceduralDeadlines[0]!).status, 'candidate');
});

test('mapCase: estágio da API vira estágio do front e casa o modelo pela especialidade', () => {
  const c = mapCase({ ...snapshot().cases[0]!, stage: 'filed' }, buildSeed(), new Date('2026-12-28T00:00:00Z'));
  assert.equal(c.stage, 'ready_to_file');
  assert.equal(c.templateId, 'tpl_prev_idade');
  assert.equal(c.idleDays, 8);
});

test('mapFact (RI-2): com citação tem evidência documento+página; sem citação fica sem evidência', () => {
  const s = mapSnapshot(snapshot(), buildSeed()).state;
  const f = s.facts[0]!;
  assert.equal(f.status, 'suggested');
  assert.deepEqual(f.evidence, { documentId: DOC, page: 1, quote: 'Fulana de Tal', lineIndex: 1 });
  const semCitacao = mapFact({ ...snapshot().facts[0]!, citations: [] }, {}, []);
  assert.equal(semCitacao.evidence, undefined);
});

test('mapDraftVersion: cada versão vira uma minuta; aprovada leva o hash selado do servidor', () => {
  const v = snapshot().drafts[0]!.versions![0]!;
  assert.equal(mapDraftVersion(v).status, 'in_review');
  const ap = mapDraftVersion({ ...v, reviewState: 'approved' });
  assert.equal(ap.status, 'approved');
  assert.equal(ap.sealedHash, HASH);
});

test('mapSnapshot: troca as entidades pelo servidor, preserva o que é só local e guarda o meta', () => {
  const base = buildSeed();
  const { state, meta } = mapSnapshot(snapshot(), base);
  assert.equal(state.currentUserId, ME);
  assert.equal(state.cases.length, 1);
  assert.equal(state.documents[0]!.validation, 'under_review');
  assert.deepEqual(state.documents[0]!.pages[0]!.lines, ['SINTÉTICO', 'Nome: Fulana de Tal', 'CPF: ***']);
  assert.equal(state.deadlines.length, 2);
  assert.equal(state.templates, base.templates);
  assert.equal(state.requests.length, 0, 'pedidos da seed apontam casos que não existem no servidor');
  assert.equal(meta.factRow[FACT], 3);
  assert.equal(meta.docVersion[DOC], DV);
  assert.equal(meta.draftHash[DRV], HASH);
  assert.equal(meta.readiness[CASE]!.pct, '60.00');
});

function hydrated(): { state: AppState; meta: ReturnType<typeof mapSnapshot>['meta'] } {
  return mapSnapshot(snapshot(), buildSeed(), new Date('2026-12-28T00:00:00Z'));
}
const ctx = { byId: ME, at: '2026-12-28T10:00:00.000Z' };

test('diffToOps: conferir fato -> POST review com If-Match', () => {
  const { state, meta } = hydrated();
  const next = confirmFact(state, { factId: FACT, ...ctx }).state;
  assert.deepEqual(diffToOps(state, next, meta), [
    { label: 'Conferir "Nome"', method: 'POST', path: `/v1/facts/${FACT}/review`, body: { decision: 'confirmed' }, ifMatch: 3 },
  ]);
});

test('diffToOps: corrigir fato -> PATCH merge-patch', () => {
  const { state, meta } = hydrated();
  const next = correctFact(state, { factId: FACT, value: 'Fulana Tal', ...ctx }).state;
  const ops = diffToOps(state, next, meta);
  assert.equal(ops.length, 1);
  assert.equal(ops[0]!.method, 'PATCH');
  assert.deepEqual(ops[0]!.body, { valueText: 'Fulana Tal' });
  assert.equal(ops[0]!.mergePatch, true);
});

test('diffToOps: validar documento age na versão corrente', () => {
  const { state, meta } = hydrated();
  const next = validateDocument(state, { documentId: DOC, decision: 'approved', ...ctx }).state;
  assert.equal(diffToOps(state, next, meta)[0]!.path, `/v1/document-versions/${DV}/validate`);
});

test('diffToOps: aprovar minuta manda o hash do SERVIDOR (RI-3), não o do mock', () => {
  const { state, meta } = hydrated();
  const conferido = confirmFact(state, { factId: FACT, ...ctx }).state;
  const next = approveDraft(conferido, { draftId: DRV, ...ctx }).state;
  const op = diffToOps(conferido, next, meta).find((o) => o.path.endsWith('/approve'));
  assert.deepEqual(op?.body, { contentHash: HASH });
});

test('diffToOps: prazo interno novo vira POST; candidato processual confirmado vira /confirm', () => {
  const { state, meta } = hydrated();
  const a = addInternalDeadline(state, { caseId: CASE, title: 'Revisar', dueDate: '2027-01-05', ...ctx }).state;
  const opsA = diffToOps(state, a, meta);
  assert.equal(opsA.length, 1);
  assert.equal(opsA[0]!.path, `/v1/cases/${CASE}/internal-deadlines`);
  assert.deepEqual(opsA[0]!.body, { kind: 'internal', title: 'Revisar', dueAt: '2027-01-05T12:00:00.000Z' });
  const b = decideDeadline(state, { deadlineId: PROC, decision: 'confirm', ...ctx }).state;
  assert.deepEqual(diffToOps(state, b, meta), [{ label: 'Confirmar prazo "Contestação"', method: 'POST', path: `/v1/procedural-deadlines/${PROC}/confirm`, ifMatch: 5 }]);
});

test('diffToOps: mudança só local (aviso, troca de usuário) não chama a API', () => {
  const { state, meta } = hydrated();
  assert.deepEqual(diffToOps(state, { ...state, notices: [] }, meta), []);
});

// ---------- adaptador com fetch falso ----------

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}
function fakeFetch(snap: ApiSnapshot, opts: { fail?: (c: Call) => number | undefined; down?: boolean } = {}) {
  const calls: Call[] = [];
  const page = <T,>(data: T[]) => ({ data, page: { nextCursor: null, hasMore: false } });
  const routes: Record<string, unknown> = {
    'GET /api/v1/session': snap.session,
    'GET /api/v1/clients': page(snap.clients),
    'GET /api/v1/cases': page(snap.cases),
    'GET /api/v1/members': page(snap.members),
    [`GET /api/v1/cases/${CASE}/documents`]: page(snap.documents.map(({ versions: _v, ...d }) => d)),
    [`GET /api/v1/cases/${CASE}/facts`]: page(snap.facts),
    [`GET /api/v1/cases/${CASE}/drafts`]: page(snap.drafts.map(({ versions: _v, ...d }) => d)),
    [`GET /api/v1/cases/${CASE}/internal-deadlines`]: page(snap.internalDeadlines),
    [`GET /api/v1/cases/${CASE}/procedural-deadlines`]: page(snap.proceduralDeadlines),
    [`GET /api/v1/documents/${DOC}`]: snap.documents[0],
    [`GET /api/v1/drafts/dr1`]: snap.drafts[0],
    [`GET /api/v1/document-versions/${DV}/pages`]: page(snap.pages[DV]!),
    [`GET /api/v1/document-versions/${DV}/pages/1`]: snap.pages[DV]![0],
  };
  const impl = (async (input: string, init: RequestInit = {}) => {
    if (opts.down) throw new TypeError('fetch failed');
    const method = init.method ?? 'GET';
    const path = String(input).split('?')[0]!;
    const c: Call = { method, path, headers: init.headers as Record<string, string>, ...(init.body && { body: JSON.parse(String(init.body)) }) };
    calls.push(c);
    const status = opts.fail?.(c);
    if (status) return new Response(JSON.stringify({ code: 'permission_denied' }), { status, headers: { 'Content-Type': 'application/problem+json' } });
    const key = `${method} ${path}`;
    if (method === 'GET') {
      if (!(key in routes)) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(routes[key]), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function source(f: ReturnType<typeof fakeFetch>) {
  return createHttpSource({ api: createApiClient({ fetchImpl: f.impl, newId: () => 'id-fixo' }), appKey: APP_KEY, base: buildSeed, fallback: createMemorySource(), now: () => new Date('2026-12-28T00:00:00Z') });
}

test('cliente: lista segue o cursor e erro vira HttpApiError com código; rede fora = status 0', async () => {
  let n = 0;
  const impl = (async () => {
    n++;
    return new Response(JSON.stringify(n === 1 ? { data: [1], page: { nextCursor: 'c2', hasMore: true } } : { data: [2], page: { nextCursor: null, hasMore: false } }));
  }) as unknown as typeof fetch;
  assert.deepEqual(await createApiClient({ fetchImpl: impl }).list('/v1/x'), [1, 2]);
  const fake = fakeFetch(snapshot(), { fail: () => 403 });
  await assert.rejects(createApiClient({ fetchImpl: fake.impl }).call('GET', '/v1/session'), (e: unknown) => e instanceof HttpApiError && e.status === 403 && e.code === 'permission_denied');
  const down = fakeFetch(snapshot(), { down: true });
  await assert.rejects(createApiClient({ fetchImpl: down.impl }).call('GET', '/v1/session'), (e: unknown) => e instanceof HttpApiError && e.status === 0);
});

test('adaptador: antes de hidratar não tem estado; depois devolve o estado do servidor; outras chaves vão ao fallback', async () => {
  const f = fakeFetch(snapshot());
  const src = source(f);
  assert.equal(src.read(APP_KEY), undefined);
  await src.hydrate();
  assert.equal(src.read<AppState>(APP_KEY)!.cases[0]!.id, CASE);
  src.write('lastro.area.x', { a: 1 });
  assert.deepEqual(src.read('lastro.area.x'), { a: 1 });
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});

test('adaptador: backend fora -> hydrate rejeita (a tela mostra o erro)', async () => {
  await assert.rejects(source(fakeFetch(snapshot(), { down: true })).hydrate());
});

test('adaptador: gravação vira chamada com If-Match + Idempotency-Key, depois refetch e aviso ao store', async () => {
  const f = fakeFetch(snapshot());
  const src = source(f);
  await src.hydrate();
  const remote: AppState[] = [];
  src.onRemoteChange((s) => remote.push(s));
  const s0 = src.read<AppState>(APP_KEY)!;
  const before = f.calls.length;
  src.write(APP_KEY, confirmFact(s0, { factId: FACT, ...ctx }).state);
  await src.idle();
  const post = f.calls.slice(before).find((c) => c.method === 'POST')!;
  assert.equal(post.path, `/api/v1/facts/${FACT}/review`);
  assert.equal(post.headers['If-Match'], 'W/"3"');
  assert.equal(post.headers['Idempotency-Key'], 'id-fixo');
  assert.ok(f.calls.slice(before).some((c) => c.path === '/api/v1/cases'), 'refetch depois da gravação');
  assert.equal(remote.length, 1);
  // o servidor (fake) não mudou: o fato volta a "sugerido" — quem manda é o servidor
  assert.equal(remote[0]!.facts[0]!.status, 'suggested');
});

test('adaptador: servidor recusa (403) -> nada é inventado, estado relido e aviso claro', async () => {
  const f = fakeFetch(snapshot(), { fail: (c) => (c.method === 'POST' ? 403 : undefined) });
  const src = source(f);
  await src.hydrate();
  let last: AppState | undefined;
  src.onRemoteChange((s) => (last = s));
  const s0 = src.read<AppState>(APP_KEY)!;
  src.write(APP_KEY, decideDeadline(s0, { deadlineId: PROC, decision: 'confirm', ...ctx }).state);
  await src.idle();
  assert.equal(last!.deadlines.find((d) => d.id === PROC)!.status, 'candidate');
  assert.match(last!.notices[0]!.text, /Não gravou no servidor - Confirmar prazo "Contestação": sem permissão/);
});
