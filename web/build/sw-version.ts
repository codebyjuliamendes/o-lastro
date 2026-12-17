/*
 * Carimbo de versão do sw (usado pelo plugin em vite.config.ts; sem dependência): após o build, troca o marcador __BUILD_HASH__ de dist/sw.js
 * pelo hash do conteúdo de TODO o dist (exceto o próprio sw.js). Shell mudou => VERSION muda => cache antigo cai.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const SW_MARKER = '__BUILD_HASH__';

function listFiles(dir: string, root = dir): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, root));
    else out.push(relative(root, p).split(sep).join('/'));
  }
  return out.sort();
}

/** Hash estável (nome + bytes, em ordem) de todos os arquivos do dist exceto sw.js. */
export function hashDist(dist: string): string {
  const h = createHash('sha256');
  for (const f of listFiles(dist)) {
    if (f === 'sw.js') continue;
    h.update(f).update('\0').update(readFileSync(join(dist, f))).update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

/** Carimba dist/sw.js; falha o build se o marcador sumiu (versão ficaria manual de novo). */
export function stampServiceWorker(dist: string): string {
  const swPath = join(dist, 'sw.js');
  const src = readFileSync(swPath, 'utf8');
  if (!src.includes(SW_MARKER)) throw new Error(`sw.js sem o marcador ${SW_MARKER}: a VERSION do cache não seria atualizada.`);
  const hash = hashDist(dist);
  writeFileSync(swPath, src.split(SW_MARKER).join(hash));
  return hash;
}
