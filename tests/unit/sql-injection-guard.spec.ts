// Achado 12 / SEC-CI-009: GUCs app.* são forjáveis por set_config na sessão do backend; a defesa é nunca montar SQL por concatenação.
// Lint estático sobre src/: (a) tx.query/c.query com template literal contendo ${...} ou concatenação '+' é proibido;
// (b) set_config/SET de app.*/request.jwt.* só em src/shared/database.ts (begin_request). Controle negativo: o detector reprova amostras ruins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', '..', '..', 'src');
function files(d: string): string[] {
  return readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith('.ts') ? [join(d, f)] : []));
}
export function violations(file: string, src: string): string[] {
  const out: string[] = [];
  // query( `...${` ... ou query( '...' + x
  for (const m of src.matchAll(/\.query(?:<[^>]*>)?\(\s*(`[^`]*`|'[^']*'\s*\+|"[^"]*"\s*\+)/g)) {
    if (m[1]!.startsWith('`') && m[1]!.includes('${')) out.push(`${file}: template literal com interpolação em query`);
    if (/\+$/.test(m[1]!)) out.push(`${file}: concatenação em query`);
  }
  if (!/shared\/database\.ts$/.test(file) && /set_config\s*\(|\bset\s+(local\s+)?(app|request)\./i.test(src))
    out.push(`${file}: set_config/SET de contexto fora de database.ts`);
  return out;
}
test('src/ não monta SQL por concatenação nem define GUC de contexto fora de begin_request', () => {
  const all = files(SRC).flatMap((f) => violations(f, readFileSync(f, 'utf8')));
  assert.deepEqual(all, []);
});
test('controle negativo: o detector reprova amostras ruins', () => {
  assert.equal(violations('a.ts', 'tx.query(`select ${x}`)').length, 1);
  assert.equal(violations('a.ts', "tx.query('select ' + x)").length, 1);
  assert.equal(violations('a.ts', "tx.query(`select set_config('app.tenant_id','x',true)`)").length, 1);
  assert.equal(violations('src/shared/database.ts', "c.query('select set_config($1,$2,true)')").length, 0);
  assert.equal(violations('a.ts', 'tx.query(`select 1 from app.t where id = $1`, [id])').length, 0);
});
