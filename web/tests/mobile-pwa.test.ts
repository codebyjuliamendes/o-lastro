import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { registerServiceWorker } from '../src/app/pwa';

const root = process.cwd();
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
const SCOPE = 'https://app.exemplo.test/';

function loadSw(): { decide: (m: string, u: string, mode: string, scope: string) => string; listeners: Record<string, unknown> } {
  const listeners: Record<string, unknown> = {};
  const ctx = { self: { addEventListener: (k: string, fn: unknown) => (listeners[k] = fn), registration: { scope: SCOPE } }, URL, caches: {} };
  vm.createContext(ctx);
  vm.runInContext(read('public/sw.js'), ctx);
  return { decide: (ctx as unknown as { decide: (m: string, u: string, mode: string, scope: string) => string }).decide, listeners };
}

describe('manifest', () => {
  const m = JSON.parse(read('public/manifest.webmanifest')) as Record<string, unknown> & { icons: { src: string }[] };
  it('instalável: standalone, nome, escopo, início na tela Hoje, ícone existente', () => {
    assert.equal(m.display, 'standalone');
    assert.equal(m.lang, 'pt-BR');
    assert.equal(m.name, 'Lastro');
    assert.match(String(m.start_url), /#\/mobile$/);
    assert.ok(m.icons.length >= 1);
    for (const i of m.icons) assert.ok(read(`public/${i.src}`).includes('<svg'));
  });
  it('index.html liga o manifest', () => assert.match(read('index.html'), /<link rel="manifest" href="\/manifest\.webmanifest"/));
});

describe('service worker: só shell e assets, nunca dado', () => {
  const { decide, listeners } = loadSw();
  it('registra install, activate, fetch e message', () => {
    for (const k of ['install', 'activate', 'fetch', 'message']) assert.equal(typeof listeners[k], 'function', k);
  });
  it('assets hasheados e arquivos do shell entram', () => {
    assert.equal(decide('GET', `${SCOPE}assets/index-abc123.js`, 'no-cors', SCOPE), 'asset');
    assert.equal(decide('GET', `${SCOPE}manifest.webmanifest`, 'cors', SCOPE), 'shell');
    assert.equal(decide('GET', `${SCOPE}offline.html`, 'navigate', SCOPE), 'navigate');
    assert.equal(decide('GET', SCOPE, 'navigate', SCOPE), 'navigate');
  });
  it('não-GET, outra origem, API e arquivos fora da lista passam direto pela rede', () => {
    assert.equal(decide('POST', `${SCOPE}assets/x.js`, 'cors', SCOPE), 'bypass');
    assert.equal(decide('PUT', `${SCOPE}v1/cases/1`, 'cors', SCOPE), 'bypass');
    assert.equal(decide('GET', 'https://outra.test/assets/x.js', 'cors', SCOPE), 'bypass');
    assert.equal(decide('GET', `${SCOPE}v1/cases/123/documents`, 'cors', SCOPE), 'bypass');
    assert.equal(decide('GET', `${SCOPE}api/members`, 'cors', SCOPE), 'bypass');
    assert.equal(decide('GET', `${SCOPE}v1/documents/9/download?token=abc`, 'cors', SCOPE), 'bypass');
    assert.equal(decide('GET', `${SCOPE}qualquer.json`, 'cors', SCOPE), 'bypass');
  });
  it('consulta com parâmetro fora de /assets não é guardada', () => {
    assert.equal(decide('GET', `${SCOPE}manifest.webmanifest?x=1`, 'cors', SCOPE), 'bypass');
  });
  it('o código só grava no cache o que passou por decide (sem cache.put solto em outro caminho)', () => {
    const src = read('public/sw.js');
    assert.equal((src.match(/\.put\(/g) ?? []).length, 2);
    assert.doesNotMatch(src, /localStorage|indexedDB|cookie/i);
  });
  it('offline.html existe, em PT-BR, sem script externo e sem dado', () => {
    const h = read('public/offline.html');
    assert.match(h, /lang="pt-BR"/);
    assert.match(h, /Sem conexão/);
    assert.doesNotMatch(h, /src="http|href="http/);
  });
});

describe('registro', () => {
  it('não registra fora de produção', () => {
    let called = 0;
    const nav = { serviceWorker: { register: () => (called++, Promise.resolve()) } } as unknown as Navigator;
    assert.equal(registerServiceWorker(false, nav), false);
    assert.equal(called, 0);
  });
  it('sem suporte a service worker não quebra', () => {
    assert.equal(registerServiceWorker(true, {} as Navigator), false);
  });
  it('em produção registra sw.js', async () => {
    const urls: string[] = [];
    const nav = { serviceWorker: { register: (u: string) => (urls.push(u), Promise.resolve()) } } as unknown as Navigator;
    assert.equal(registerServiceWorker(true, nav), true);
    assert.deepEqual(urls, ['sw.js']);
  });
});
