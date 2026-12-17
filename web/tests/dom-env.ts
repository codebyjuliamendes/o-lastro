// Ambiente DOM (jsdom) para testes de interação. Precisa ser importado ANTES de react-dom/@testing-library/qualquer tela:
// cada arquivo de teste roda em processo próprio (node --test), então o DOM global não vaza entre arquivos.
import './casos-register-css';
import { after } from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const win = dom.window as unknown as Record<string, unknown> & Window;
const g = globalThis as Record<string, unknown>;

for (const key of Object.getOwnPropertyNames(win)) {
  if (key in g && !['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history'].includes(key)) continue;
  try {
    Object.defineProperty(g, key, { configurable: true, writable: true, value: win[key] });
  } catch {
    /* propriedade não redefinível: ignora */
  }
}
for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history'] as const) {
  Object.defineProperty(g, key, { configurable: true, writable: true, value: win[key] });
}
g['IS_REACT_ACT_ENVIRONMENT'] = true;
g['requestAnimationFrame'] = win.requestAnimationFrame.bind(win);
g['cancelAnimationFrame'] = win.cancelAnimationFrame.bind(win);

// jsdom não faz layout: offsetParent é sempre null, o que esconderia todo elemento do focus trap do Dialog.
Object.defineProperty((win as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement.prototype, 'offsetParent', { configurable: true, get(this: HTMLElement) { return this.parentElement; } });

// Sem fechar a janela, os timers do jsdom seguram o processo aberto.
after(() => win.close());

export const jsdomWindow = win;
// Atenção: nunca use assert.equal com nós do DOM (o diff de um nó jsdom em falha trava o processo); compare com === dentro de assert.ok.
