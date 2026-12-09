// Lint de fronteira (ARQ-MOD-001/005/006, ARQ-CI-010): cada regra precisa REPROVAR uma violação real (vermelho) e o código atual precisa passar.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '..', '..', '..');
const BIN = join(ROOT, 'node_modules', '.bin', 'depcruise');
let dir: string;

function put(rel: string, body: string): void {
  const p = join(dir, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, body);
}
function cruise(): { code: number | null; out: string } {
  const r = spawnSync(BIN, ['--config', join(ROOT, '.dependency-cruiser.cjs'), 'src'], { cwd: dir, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'pj-bound-'));
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { module: 'commonjs', moduleResolution: 'node', esModuleInterop: true, skipLibCheck: true } }),
  );
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe('lint de fronteira', () => {
  test('código real do repositório passa (0 erros)', () => {
    const r = spawnSync(BIN, ['--config', '.dependency-cruiser.cjs', 'src'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
  test('ARQ-MOD-001: importar interno de outro módulo reprova', () => {
    put('src/modules/a/a.service.ts', "import { x } from '../b/b.repository'; export const y = x;");
    put('src/modules/b/b.repository.ts', 'export const x = 1;');
    const r = cruise();
    assert.notEqual(r.code, 0);
    assert.match(r.out, /ARQ-MOD-001/);
  });
  test('ARQ-MOD-001: importar a porta de outro módulo é permitido', () => {
    put('src/modules/a/a.service.ts', "import { x } from '../b/b.port'; export const y = x;");
    put('src/modules/b/b.repository.ts', 'export const x = 1;');
    put('src/modules/b/b.port.ts', 'export const x = 1;');
    const r = cruise();
    assert.doesNotMatch(r.out, /ARQ-MOD-001/);
  });
  test('ARQ-MOD-005: shared importando módulo reprova', () => {
    put('src/shared/s.ts', "import { x } from '../modules/b/b.port'; export const y = x;");
    const r = cruise();
    assert.notEqual(r.code, 0);
    assert.match(r.out, /ARQ-MOD-005/);
  });
  test('ARQ-MOD-006: pg fora de shared/database reprova', () => {
    put('src/modules/a/repo.ts', "import { Pool } from 'pg'; export const p = Pool;");
    const r = cruise();
    assert.notEqual(r.code, 0);
    assert.match(r.out, /ARQ-MOD-006/);
  });
  test('ARQ-CI-010: SDK de provedor de LLM fora do gateway reprova (regra por nome de pacote)', () => {
    // Nenhum SDK está instalado (P-IA-1): valida o padrão da regra diretamente, sem instalar provedor.
    const cfg = createRequire(__filename)(join(ROOT, '.dependency-cruiser.cjs')) as { forbidden: Array<{ name: string; to: { path?: string } }> };
    const re = new RegExp(cfg.forbidden.find((f) => f.name.startsWith('ARQ-CI-010'))!.to.path!);
    for (const p of ['openai', '@anthropic-ai/sdk', '@google/generative-ai', 'cohere-ai', '@langchain/core', 'ollama'])
      assert.ok(re.test(`node_modules/${p}/index.js`), p);
    for (const p of ['pg', 'jose', '@nestjs/common']) assert.ok(!re.test(`node_modules/${p}/index.js`), p);
  });
  test('sem-ciclos: dependência circular reprova', () => {
    put('src/modules/c/c1.port.ts', "import { b } from './c2.port'; export const a = b;");
    put('src/modules/c/c2.port.ts', "import { a } from './c1.port'; export const b = a;");
    const r = cruise();
    assert.notEqual(r.code, 0);
    assert.match(r.out, /sem-ciclos/);
  });
});
