/*
 * Service worker do Lastro: guarda SÓ o shell estático (index.html, manifest, ícone, offline.html) e os
 * arquivos hasheados em /assets/. Nunca guarda resposta de API, dado de caso/documento/cliente nem PII.
 * Regra: só GET, só mesma origem, só os caminhos abaixo. Todo o resto passa direto pela rede (bypass).
 */
const VERSION = 'lastro-shell-__BUILD_HASH__'; // o build (build/sw-version.ts) troca o marcador pelo hash do dist
const ICONS = ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const SHELL = ['./', './offline.html', './manifest.webmanifest', ...ICONS.map((i) => './' + i)];

/** Decisão pura (testada em tests/mobile-pwa.test.ts): 'navigate' | 'shell' | 'asset' | 'bypass'. */
function decide(method, url, mode, scopeUrl) {
  if (method !== 'GET') return 'bypass';
  const u = new URL(url);
  const s = new URL(scopeUrl);
  if (u.origin !== s.origin || !u.pathname.startsWith(s.pathname)) return 'bypass';
  if (mode === 'navigate') return 'navigate';
  if (u.search && !u.pathname.startsWith(s.pathname + 'assets/')) return 'bypass';
  const rel = u.pathname.slice(s.pathname.length);
  if (rel.startsWith('assets/') && !rel.includes('..')) return 'asset';
  if (rel === 'offline.html' || rel === 'manifest.webmanifest' || ICONS.includes(rel)) return 'shell';
  return 'bypass';
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((p) => new URL(p, self.registration.scope).href))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Troca de sessão/usuário: a página pode pedir a limpeza total. */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'lastro:limpar-cache') event.waitUntil(caches.delete(VERSION));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const kind = decide(req.method, req.url, req.mode, self.registration.scope);
  if (kind === 'bypass') return;
  if (kind === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const root = new URL('./', self.registration.scope).href;
          if (res.ok && res.type === 'basic' && (req.url.split('#')[0] === root || req.url.endsWith('/index.html'))) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(root, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(new URL('./', self.registration.scope).href).then((hit) => hit || caches.match(new URL('./offline.html', self.registration.scope).href)),
        ),
    );
    return;
  }
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
