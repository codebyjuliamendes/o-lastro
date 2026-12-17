import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { registerServiceWorker } from '../src/app/pwa';
import { hashDist, stampServiceWorker, SW_MARKER } from '../build/sw-version';

const root = process.cwd();
const read = (p: string): string => readFileSync(join(root, p), 'utf8');

describe('base do deploy: nada absoluto (app na raiz e em subcaminho)', () => {
  it('index.html: nenhum href/src começando com "/"', () => {
    const abs = [...read('index.html').matchAll(/\b(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(abs, []);
  });
  it('vite.config: base "./"', () => assert.match(read('vite.config.ts'), /base:\s*'\.\/'/));
  it('manifest: start_url, scope, id e ícones relativos', () => {
    const m = JSON.parse(read('public/manifest.webmanifest')) as { start_url: string; scope: string; id: string; icons: { src: string }[] };
    for (const v of [m.start_url, m.scope, m.id, ...m.icons.map((i) => i.src)]) assert.doesNotMatch(v, /^(\/|[a-z]+:)/i, v);
    assert.match(m.start_url, /^\.\//);
    assert.equal(m.scope, './');
  });
  it('registro do sw é relativo ao documento', () => {
    const calls: string[] = [];
    const nav = { serviceWorker: { register: (u: string) => (calls.push(u), Promise.resolve({})) } } as unknown as Navigator;
    assert.equal(registerServiceWorker(true, nav), true);
    assert.deepEqual(calls, ['sw.js']);
    assert.doesNotMatch(read('src/app/pwa.ts'), /register\(\s*['"`]\//);
  });
  it('sw.js: SHELL e caminhos relativos ao escopo, sem "/sw.js" ou "/icon" fixos', () => {
    const sw = read('public/sw.js');
    // `endsWith('/index.html')` é comparação de sufixo, não caminho de busca.
    assert.doesNotMatch(sw.replace("endsWith('/index.html')", ''), /['"`]\/(?!\/)[\w.-]+/);
    assert.match(sw, /self\.registration\.scope/);
  });
});

describe('versão do cache do sw vem do build', () => {
  it('sw.js fonte traz o marcador (sem versão manual)', () => {
    assert.match(read('public/sw.js'), new RegExp(`const VERSION = 'lastro-shell-${SW_MARKER}'`));
  });
  it('carimbo troca o marcador e o hash muda quando o shell muda', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lastro-dist-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<html>a</html>');
    writeFileSync(join(dir, 'assets', 'app-1.js'), 'x');
    writeFileSync(join(dir, 'sw.js'), read('public/sw.js'));
    const h1 = hashDist(dir);
    assert.equal(stampServiceWorker(dir), h1);
    const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
    assert.ok(sw.includes(`lastro-shell-${h1}`));
    assert.ok(!sw.includes(SW_MARKER));
    writeFileSync(join(dir, 'index.html'), '<html>b</html>');
    assert.notEqual(hashDist(dir), h1);
  });
  it('falha o build se o marcador sumir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lastro-dist-'));
    writeFileSync(join(dir, 'sw.js'), "const VERSION = 'lastro-shell-v2';");
    assert.throws(() => stampServiceWorker(dir), /marcador/);
  });
  it('sw nunca guarda API: só 2 cache.put e ambos atrás de decide()', () => {
    const sw = read('public/sw.js');
    assert.equal((sw.match(/\.put\(/g) ?? []).length, 2);
    assert.match(sw, /if \(kind === 'bypass'\) return;/);
  });
});

describe('fonte Plus Jakarta Sans local (LGPD, OFL)', () => {
  const css = read('src/app/app.css');
  it('@font-face com swap, woff2 local, sem CDN', () => {
    assert.match(css, /font-family: "Plus Jakarta Sans"/);
    assert.match(css, /font-display: swap/);
    assert.doesNotMatch(css, /https?:\/\/|fonts\.googleapis|fonts\.gstatic/);
    assert.doesNotMatch(read('index.html'), /googleapis|gstatic|https?:\/\//);
  });
  it('variável de família com fallback do sistema; tokens.css intocado quanto à fonte', () => {
    assert.match(css, /--font-sans: "Plus Jakarta Sans", system-ui/);
    assert.match(read('src/styles/tokens.css'), /--font-sans: "Inter", system-ui, sans-serif;/);
  });
  it('arquivos woff2 e licença OFL presentes', () => {
    for (const f of ['plus-jakarta-sans-latin-wght-normal.woff2', 'plus-jakarta-sans-latin-ext-wght-normal.woff2']) {
      assert.ok(existsSync(join(root, 'src/assets/fonts', f)), f);
      assert.equal(readFileSync(join(root, 'src/assets/fonts', f)).subarray(0, 4).toString(), 'wOF2');
    }
    assert.match(read('src/assets/fonts/OFL-PlusJakartaSans.txt'), /SIL Open Font License/);
  });
});

describe('npm sem scripts de instalação', () => {
  it('web/.npmrc com ignore-scripts=true', () => assert.match(read('.npmrc'), /^ignore-scripts=true$/m));
});
