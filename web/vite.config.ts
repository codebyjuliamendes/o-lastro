import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { stampServiceWorker } from './build/sw-version';

/** Após o build, troca o marcador de dist/sw.js pelo hash do dist (ver build/sw-version.ts). */
function swVersionPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'lastro-sw-version',
    apply: 'build',
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
    },
    writeBundle() {
      stampServiceWorker(outDir);
    },
  };
}

// base './': caminhos relativos; o roteador é por hash, então o app roda na raiz e em subcaminho.
export default defineConfig({ base: './', plugins: [react(), swVersionPlugin()], server: { port: 5173 } });
