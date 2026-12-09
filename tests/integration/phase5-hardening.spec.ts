// Fase 5: dívidas de PEND-V-92 (S3 guard de doubles, S4 rate limit, S1 teto de citações). TESTE VERMELHO DE ASSERÇÃO PRIMEIRO. Postgres REAL; dados sintéticos.
// Refs: RI-1, SEC-API (429), PEND-V-92.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ModulesContainer } from '@nestjs/core';
import { doublePorts } from '../../src/runtime-ports';
import { assertNoDoubles, isDouble, isProductionLike, requireNodeEnv } from '../../src/shared/production-guard';
import { assertLoginRoles, createVerifierPool, poolConfig } from '../../src/shared/pool';
import type { Pool } from 'pg';
import { resolveTrustProxy } from '../../src/shared/http';
import { clientKey, resolveRateLimit } from '../../src/shared/rate-limit';
import { CITATION_VERIFIER } from '../../src/modules/research/citation-verifier.port';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS } from '../support/pg';
import { LEGAL_RESEARCH } from '../../src/modules/research/legal-research.port';

process.env['COSTLY_PER_MEMBER_PER_MIN'] = '2';
process.env['COSTLY_PER_TENANT_PER_MIN'] = '3';
let h: Harness;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h.close();
});

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n.endsWith('.ts') ? [join(d, n)] : []));
const SRC = join(__dirname, '..', '..', '..', 'src');
const DOUBLE_NAME = /^(?:\w*Double|Recording\w*|Synthetic\w*|InMemory\w*|Deterministic\w*|DenyByDefault\w*)$/;

describe('S3: guard de doubles cobre TODOS os doubles', () => {
  test('toda classe com nome de double declara isDouble = true (enumeração do código-fonte)', () => {
    const missing: string[] = [];
    let seen = 0;
    for (const f of walk(SRC)) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/export class (\w+)[^{]*\{([\s\S]*?)(?=\nexport |\n}\n|$)/g)) {
        if (!DOUBLE_NAME.test(m[1]!)) continue;
        seen++;
        if (!/readonly isDouble = true/.test(m[2]!)) missing.push(`${m[1]} (${f.slice(SRC.length)})`);
      }
    }
    assert.ok(seen >= 12, `enumeração achou só ${seen} doubles`);
    assert.deepEqual(missing, []);
  });

  test('toda instância double viva no contêiner aparece nas partes do assertNoDoubles', () => {
    const parts = Object.values(doublePorts(h.app));
    const live: string[] = [];
    for (const mod of h.app.get(ModulesContainer, { strict: false }).values())
      for (const w of mod.providers.values()) {
        const inst = (w as { instance?: unknown }).instance;
        if (isDouble(inst) && !parts.includes(inst)) live.push((inst as object).constructor.name);
      }
    assert.deepEqual([...new Set(live)].sort(), []);
  });

  test('em produção qualquer double derruba o boot, inclusive LLM de minuta e antivírus', () => {
    assert.throws(() => assertNoDoubles('production', doublePorts(h.app)), /double/);
    const names = Object.keys(doublePorts(h.app));
    assert.ok(names.includes('draftingLlm') && names.includes('malwareScanner') && names.includes('summaryLlm'));
  });
});

describe('S4: rate limit', () => {
  test('valor inválido é recusado; em produção 0 (desliga) também', () => {
    assert.equal(resolveRateLimit('production', undefined), 600);
    assert.equal(resolveRateLimit('production', '120'), 120);
    for (const bad of ['0', 'abc', '-5', '1.5', '', 'NaN', '1e3', ' 10'])
      assert.throws(() => resolveRateLimit('production', bad), /RATE_LIMIT_PER_MIN/, `produção: ${bad}`);
    for (const bad of ['abc', '-5', '1.5', 'NaN']) assert.throws(() => resolveRateLimit('test', bad), /RATE_LIMIT_PER_MIN/, `teste: ${bad}`);
    assert.equal(resolveRateLimit('test', '0'), 0); // desligar só fora de produção (carga)
  });

  test('TRUST_PROXY_HOPS em produção: 1 a 3', () => {
    for (const bad of ['0', '4', '99', '-1', 'x']) assert.throws(() => resolveTrustProxy('production', bad), /TRUST_PROXY_HOPS/, bad);
    for (const ok of ['1', '2', '3']) assert.equal(resolveTrustProxy('production', ok), Number(ok));
  });

  test('IPv6 é agrupado por /64 e IPv4 mapeado vira IPv4', () => {
    assert.equal(clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), clientKey('2001:db8:1:2::1'));
    assert.notEqual(clientKey('2001:db8:1:2::1'), clientKey('2001:db8:1:3::1'));
    assert.equal(clientKey('::ffff:10.0.0.7'), clientKey('10.0.0.7'));
    assert.equal(clientKey('2001:DB8:1:2::1'), clientKey('2001:db8:1:2:0:0:0:9'));
    assert.equal(clientKey(undefined), 'unknown');
    assert.notEqual(clientKey('10.0.0.1'), clientKey('10.0.0.2'));
  });

  test('rota cara: limiter por membro e por tenant (429 + Retry-After; outro tenant não é afetado)', async () => {
    const path = '/v1/cases/00000000-0000-4000-8000-0000000000aa/legal-research';
    const call = (tk: string) => h.post(path, tk, { query: 'x' });
    assert.notEqual((await call(h.tokens.lawyer)).status, 429);
    assert.notEqual((await call(h.tokens.lawyer)).status, 429);
    const third = await call(h.tokens.lawyer);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
    assert.equal((await J<{ code: string; retryable: boolean }>(third)).code, 'rate_limited');
    assert.notEqual((await call(h.tokens.owner)).status, 429); // outro membro: tem a própria cota (tenant: 3 de 3)
    assert.equal((await call(h.tokens.owner)).status, 429); // teto do TENANT
    assert.notEqual((await call(h.tokens.ownerB)).status, 429); // outro tenant não é afetado
  });
});

describe('S1: citações da minuta', () => {
  const LEI = 'Lei Sintética nº 1/2000, art. 5º';
  let draftId = '';
  let hs: Harness; // harness próprio: createVersion agora é @Costly e este arquivo roda com cota mínima nos outros blocos
  after(async () => hs.close());
  const cit = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ type: 'legal_citation', id: `c${i}`, text: '', citation: { kind: 'statute', reference: LEI } }));
  before(async () => {
    const saved = [process.env['COSTLY_PER_MEMBER_PER_MIN'], process.env['COSTLY_PER_TENANT_PER_MIN']];
    process.env['COSTLY_PER_MEMBER_PER_MIN'] = '1000';
    process.env['COSTLY_PER_TENANT_PER_MIN'] = '1000';
    hs = await startHarness();
    [process.env['COSTLY_PER_MEMBER_PER_MIN'], process.env['COSTLY_PER_TENANT_PER_MIN']] = saved;
    const client = await J<{ id: string }>(await hs.post('/v1/clients', hs.tokens.owner, { kind: 'company', name: 'Cliente S1 Sintético' }));
    const kase = await J<{ id: string }>(await hs.post('/v1/cases', hs.tokens.owner, { clientId: client.id, title: 'Caso S1 Sintético' }));
    draftId = (await J<{ id: string }>(await hs.post(`/v1/cases/${kase.id}/drafts`, hs.tokens.lawyer, { title: 'S1' }))).id;
  });

  test('teto de 50 citações jurídicas por versão (422 too_many_citations; 50 passa)', async () => {
    const over = await hs.post(`/v1/drafts/${draftId}/versions`, hs.tokens.lawyer, { parentVersionId: null, content: { blocks: cit(51) } });
    assert.equal(over.status, 422);
    assert.ok((await J<{ errors?: Array<{ code: string }> }>(over)).errors?.some((e) => e.code === 'too_many_citations'));
    assert.equal((await hs.post(`/v1/drafts/${draftId}/versions`, hs.tokens.lawyer, { parentVersionId: null, content: { blocks: cit(50) } })).status, 201);
  });

  test('a fonte jurídica é consultada ANTES da transação (nenhuma sessão da API "idle in transaction" durante a verificação)', async () => {
    (hs.app.get(CITATION_VERIFIER, { strict: false }) as unknown as { clearCache(): void }).clearCache(); // cache de veredito: o teste mede a consulta externa
    const research = hs.app.get(LEGAL_RESEARCH, { strict: false }) as { resolve: (k: never, r: string) => Promise<unknown> };
    const orig = research.resolve.bind(research);
    let calls = 0;
    let inTx = 0;
    research.resolve = async (k, r) => {
      calls++;
      const q = await hs.db.admin.query(`select count(*)::int as n from pg_stat_activity where usename = $1 and state like 'idle in transaction%'`, [
        LOGINS.api,
      ]);
      inTx += (q.rows[0] as { n: number }).n;
      return orig(k, r);
    };
    try {
      const vs = (await J<{ data: Array<{ id: string }> }>(await hs.get(`/v1/drafts/${draftId}/versions`, hs.tokens.lawyer))).data;
      const parentVersionId = vs[vs.length - 1]!.id;
      assert.equal((await hs.post(`/v1/drafts/${draftId}/versions`, hs.tokens.lawyer, { parentVersionId, content: { blocks: cit(2) } })).status, 201);
    } finally {
      research.resolve = orig as never;
    }
    assert.ok(calls >= 1, 'o verificador foi chamado');
    assert.equal(inTx, 0, 'verificação externa não pode segurar transação aberta do banco');
  });
});

describe('S7/S8: "produção" única e logins de runtime conferidos no boot', () => {
  test('isProductionLike: só development/test/ausente NÃO são produção; pool, TLS, trust proxy e rate limit usam a mesma definição', () => {
    for (const e of ['production', 'prod', 'Production', 'staging', 'preview']) assert.equal(isProductionLike(e), true, e);
    for (const e of [undefined, 'development', 'test']) assert.equal(isProductionLike(e), false, String(e));
    assert.throws(() => poolConfig({ NODE_ENV: 'staging' }), /PGSSLROOTCERT/);
    assert.throws(() => resolveTrustProxy('staging', undefined), /TRUST_PROXY_HOPS/);
    assert.throws(() => resolveRateLimit('prod', '0'), /RATE_LIMIT_PER_MIN/);
    assert.throws(() => requireNodeEnv(undefined), /NODE_ENV/);
    assert.throws(() => requireNodeEnv(''), /NODE_ENV/);
    assert.equal(requireNodeEnv('production'), 'production');
  });

  test('verificador em produção: PG_VERIFIER_USER e PG_VERIFIER_PASSWORD obrigatórios (falha no boot, não na 1ª minuta)', () => {
    const base = { NODE_ENV: 'production', PGSSLROOTCERT: __filename };
    assert.throws(() => createVerifierPool(base), /PG_VERIFIER_USER/);
    assert.throws(() => createVerifierPool({ ...base, PG_VERIFIER_USER: 'v' }), /PG_VERIFIER_PASSWORD/);
    assert.equal(createVerifierPool({ NODE_ENV: 'test' }), undefined, 'fora de produção segue opcional');
  });

  test('assertLoginRoles aborta se o login tem combinação errada de papéis (verificador com papel de backend, backend com papel de worker)', async () => {
    const pool = (l: string) => h.db.pool(l) as unknown as Pool;
    await assertLoginRoles(pool(LOGINS.api), { member: ['app_backend'], notMember: ['app_worker', 'citation_verifier'] }, 'api');
    await assertLoginRoles(pool(LOGINS.verifier), { member: ['citation_verifier'], notMember: ['app_backend', 'app_worker'] }, 'verifier');
    await assertLoginRoles(pool(LOGINS.worker), { member: ['app_worker'], notMember: ['app_backend', 'citation_verifier'] }, 'worker');
    await assert.rejects(() => assertLoginRoles(pool(LOGINS.api), { member: ['citation_verifier'], notMember: [] }, 'api'), /api.*citation_verifier/);
    await assert.rejects(() => assertLoginRoles(pool(LOGINS.worker), { member: ['app_worker'], notMember: ['app_worker'] }, 'worker'), /worker/);
  });
});
