import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHttpPortalApi } from '../src/portal/api/client';
import { ApiError } from '../src/portal/api/errors';
import { FIXTURE, MockPortalApi, MockSignedUploader } from '../src/portal/api/mock';
import { PortalApp } from '../src/portal/PortalApp';
import { RedeemGateView, redeem } from '../src/portal/screens/RedeemGate';
import { createSessionStore, extractLinkToken, scrubLinkToken } from '../src/portal/session';

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('Resgate do link (EP-AUTH-004) e token não persistido', () => {
  it('extrai o token do fragmento ou da query e remove da URL', () => {
    const u = new URL('https://portal.exemplo.invalid/p?x=1#t=abc123');
    assert.equal(extractLinkToken(u), 'abc123');
    assert.equal(scrubLinkToken(u), '/p?x=1');
    const q = new URL('https://portal.exemplo.invalid/p?t=zzz&x=1');
    assert.equal(extractLinkToken(q), 'zzz');
    assert.equal(scrubLinkToken(q), '/p?x=1');
    assert.equal(extractLinkToken(new URL('https://portal.exemplo.invalid/p')), undefined);
  });
  it('redeem guarda a sessão só em memória e NÃO toca localStorage/sessionStorage/cookie', async () => {
    const writes: string[] = [];
    const g = globalThis as Record<string, unknown>;
    const trap = { setItem: (k: string) => writes.push(`set:${k}`), getItem: () => null, removeItem: () => undefined, clear: () => undefined };
    g['localStorage'] = trap;
    g['sessionStorage'] = trap;
    try {
      const store = createSessionStore();
      const r = await redeem(new MockPortalApi(), store, FIXTURE.token, () => 'idem-12345678');
      assert.equal(r.ok, true);
      assert.equal(store.get(), FIXTURE.sessionToken);
      assert.deepEqual(writes, []);
      store.clear();
      assert.equal(store.get(), undefined);
    } finally {
      delete g['localStorage'];
      delete g['sessionStorage'];
    }
  });
  it('código-fonte do portal não usa APIs de persistência nem console', () => {
    const files = walk(join(process.cwd(), 'src', 'portal')).filter((f) => /\.tsx?$/.test(f));
    assert.ok(files.length > 10);
    for (const f of files) {
      const s = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(s, /localStorage|sessionStorage|indexedDB|document\.cookie|console\./, f);
    }
  });
  it('link inválido (404) -> MSG-002 sem distinguir motivo; 429 e 5xx classificados', async () => {
    const api = new MockPortalApi();
    const store = createSessionStore();
    const r = await redeem(api, store, 'lnk_errado', () => 'idem-12345678');
    assert.equal(r.ok === false && r.error.kind, 'not_found');
    assert.equal(store.get(), undefined);
    const h = renderToStaticMarkup(<RedeemGateView state={{ status: 'error', error: { kind: 'not_found' } }} />);
    assert.match(h, /Este link não vale mais/);
    for (const [s, k] of [[429, 'rate_limited'], [503, 'server']] as const) {
      api.failNext('redeemLink', new ApiError(s));
      const x = await redeem(api, store, FIXTURE.token, () => 'idem-12345678');
      assert.equal(x.ok === false && x.error.kind, k);
    }
  });
  it('abrir a URL NÃO resgata o link (REQ-ACS-003): só renderiza o gate com Continuar', () => {
    const api = new MockPortalApi();
    const h = renderToStaticMarkup(<PortalApp api={api} uploader={new MockSignedUploader()} session={createSessionStore()} location={new URL(`https://portal.exemplo.invalid/#t=${FIXTURE.token}`)} />);
    assert.match(h, /Continuar/);
    assert.equal(api.calls.length, 0);
    assert.doesNotMatch(h, new RegExp(FIXTURE.token));
  });
  it('sem token na URL: mensagem orientando reabrir o link', () => {
    const h = renderToStaticMarkup(<PortalApp api={new MockPortalApi()} uploader={new MockSignedUploader()} session={createSessionStore()} location={new URL('https://portal.exemplo.invalid/')} />);
    assert.match(h, /Não encontramos o link de acesso/);
  });
});

describe('Cliente HTTP (contra o contrato, fetch falso)', () => {
  function mk(handler: (url: string, init: RequestInit) => Response) {
    const reqs: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (u: string, init: RequestInit) => {
      reqs.push({ url: u, init });
      return handler(u, init);
    }) as unknown as typeof fetch;
    let t: string | undefined = 'pst_SINTETICO';
    let n = 0;
    return { reqs, api: createHttpPortalApi({ baseUrl: 'https://api.exemplo.invalid', fetchImpl, getSessionToken: () => t, newId: () => `id-${++n}-00000000` }), clearToken: () => (t = undefined) };
  }
  const json = (b: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', ...h } });

  it('redeem: token só no corpo, sem Authorization, Idempotency-Key, credentials omit, sem tenant', async () => {
    const { api, reqs } = mk(() => json({ sessionToken: 'pst_x', tokenType: 'opaque', expiresAt: '2030-01-01T00:00:00Z' }));
    await api.redeemLink('lnk_SINTETICO', 'idem-12345678');
    const r = reqs[0]!;
    assert.equal(r.url, 'https://api.exemplo.invalid/v1/portal/links/redeem');
    assert.doesNotMatch(r.url, /lnk_SINTETICO/);
    const h = r.init.headers as Record<string, string>;
    assert.equal(h['Authorization'], undefined);
    assert.equal(h['Idempotency-Key'], 'idem-12345678');
    assert.equal(r.init.credentials, 'omit');
    assert.deepEqual(JSON.parse(String(r.init.body)), { token: 'lnk_SINTETICO' });
    assert.ok(!Object.keys(h).some((k) => /tenant/i.test(k)));
  });
  it('chamadas autenticadas: Bearer da sessão; caminhos do contrato; mutações com Idempotency-Key', async () => {
    const { api, reqs } = mk((u) => (u.endsWith('/complete') ? json({}, 201) : json({}, u.includes('/uploads') ? 201 : 200)));
    await api.getCase('c1');
    await api.listRequests();
    await api.getRequest('r1');
    await api.initUpload('r1', 'i1', { fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, sha256: '0'.repeat(64) }, 'idem-aaaaaaaa');
    await api.completeUpload('u1', 'idem-bbbbbbbb');
    assert.deepEqual(reqs.map((r) => `${r.init.method} ${r.url.replace('https://api.exemplo.invalid', '')}`), [
      'GET /v1/portal/cases/c1',
      'GET /v1/portal/requests',
      'GET /v1/portal/requests/r1',
      'POST /v1/portal/requests/r1/items/i1/uploads',
      'POST /v1/portal/uploads/u1/complete',
    ]);
    assert.ok(reqs.every((r) => (r.init.headers as Record<string, string>)['Authorization'] === 'Bearer pst_SINTETICO'));
    assert.equal((reqs[3]!.init.headers as Record<string, string>)['Idempotency-Key'], 'idem-aaaaaaaa');
    assert.equal((reqs[4]!.init.headers as Record<string, string>)['Idempotency-Key'], 'idem-bbbbbbbb');
  });
  for (const [status, retry] of [[401, undefined], [404, undefined], [429, '30'], [500, undefined], [503, undefined]] as const) {
    it(`Problem ${status} vira ApiError com requestId${retry ? ' e Retry-After' : ''}`, async () => {
      const { api } = mk(() => json({ status, code: 'x', requestId: 'req-77', detail: 'NAO-VAZAR' }, status, retry ? { 'Retry-After': retry } : {}));
      await assert.rejects(api.getCase('c1'), (e: unknown) => {
        assert.ok(e instanceof ApiError);
        assert.equal(e.status, status);
        assert.equal(e.requestId, 'req-77');
        assert.equal(e.retryAfterSeconds, retry ? 30 : undefined);
        assert.doesNotMatch(e.message, /NAO-VAZAR|pst_/);
        return true;
      });
    });
  }
  it('falha de rede vira NetworkError', async () => {
    const api = createHttpPortalApi({ baseUrl: 'https://x.invalid', fetchImpl: (async () => { throw new TypeError('boom pst_SINTETICO'); }) as never, getSessionToken: () => 'pst_SINTETICO', newId: () => 'i' });
    await assert.rejects(api.listCases(), (e: Error) => e.name === 'NetworkError' && !/pst_/.test(e.message));
  });
});
