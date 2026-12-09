// 4ª rodada (PEND-V-99): reaper por tenant com try/catch e teto, limites do reaper (piso/erro de boot), verificador de citação com AbortSignal, semáforo e allowlist.
// Sem banco. TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado antes das correções).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CitationVerifierService } from '../../src/modules/research/citation-verifier.service';
import { LegalResearchPort, LegalSourceRecord } from '../../src/modules/research/legal-research.port';
import { OperationReaperJob, parseReapLimits, REAP_FLOOR_MINUTES } from '../../src/modules/operations/operation-reaper.job';
import { Database } from '../../src/shared/database';

const rec = (over: Partial<LegalSourceRecord> = {}): LegalSourceRecord => ({
  sourceRef: 'src-1',
  kind: 'statute',
  canonicalCitation: 'Lei Sintética nº 1/2000, art. 5º',
  title: 't',
  excerpt: 'e',
  officialUrl: 'https://fonte.sintetica.example/lei-1',
  ...over,
});
const port = (fn: LegalResearchPort['resolve']): LegalResearchPort => ({ search: async () => [], resolve: fn });

describe('reaper: try/catch por tenant e teto de tenants por ciclo', () => {
  it('um tenant que falha não impede os demais; a falha é contada (sem conteúdo no log) e o teto vai à enumeração', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const db = {
      inContext: async (ctx: { tenantId: string }, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          query: async (sql: string, params: unknown[]) => {
            calls.push({ sql, params });
            if (/stuck_operation_tenants/.test(sql)) return { rows: ['t1', 't2', 't3'].map((t) => ({ t })) };
            if (ctx.tenantId === 't2') throw new Error('falha do banco neste tenant');
            return { rows: [{ n: 1 }] };
          },
        }),
    } as unknown as Database;
    const job = new OperationReaperJob(db);
    const r = await job.runOnce({ summary: 60 }, { maxTenantsPerCycle: 3 });
    assert.equal(r.reaped, 2, 't1 e t3 fechados apesar da falha de t2');
    assert.equal(r.errors, 1);
    const enumCall = calls.find((c) => /stuck_operation_tenants/.test(c.sql))!;
    assert.deepEqual(enumCall.params.slice(0, 1), ['summary']);
    assert.equal(enumCall.params[2], 3, 'teto de tenants por ciclo chega ao banco');
  });

  it('limite abaixo do piso é erro (não silencia nem corrige)', async () => {
    const job = new OperationReaperJob({} as unknown as Database);
    await assert.rejects(() => job.runOnce({ summary: REAP_FLOOR_MINUTES - 1 }), /piso|mínim|>=/i);
  });
});

describe('parseReapLimits: env abaixo do piso ou inválido é ERRO DE BOOT', () => {
  it('padrões; override por tipo; abaixo do piso/inválido/abaixo do tempo máximo do handler lança', () => {
    const d = parseReapLimits({}, { audit_verify: 85_000 });
    assert.equal(d.audit_verify, 15);
    assert.equal(d.draft_generation, 60);
    assert.equal(parseReapLimits({ AUDIT_VERIFY_REAP_MINUTES: '30' }, {}).audit_verify, 30);
    assert.equal(parseReapLimits({ OPERATION_REAP_MINUTES: '120' }, {}).review, 120);
    assert.throws(() => parseReapLimits({ AUDIT_VERIFY_REAP_MINUTES: '4' }, {}), /piso|mínim/i);
    assert.throws(() => parseReapLimits({ OPERATION_REAP_MINUTES: '1' }, {}), /piso|mínim/i);
    assert.throws(() => parseReapLimits({ AUDIT_VERIFY_REAP_MINUTES: 'abc' }, {}), /inválid/i);
    assert.throws(() => parseReapLimits({ AUDIT_VERIFY_REAP_MINUTES: '5' }, { audit_verify: 600_000 }), /handler|tempo/i, 'abaixo de maxRuntime+lease+folga');
  });
});

describe('citation-verifier: AbortSignal, semáforo de concorrência e allowlist de domínios', () => {
  it('estouro do timeout ABORTA o signal repassado à fonte (a chamada pendurada é cancelada)', async () => {
    let signal: AbortSignal | undefined;
    const v = new CitationVerifierService(
      port((_k, _r, o) => {
        signal = o?.signal;
        return new Promise(() => undefined);
      }),
      { timeoutMs: 40 },
    );
    const r = await v.verify('statute', 'Lei Sintética nº 1/2000, art. 5º');
    assert.equal(r.status, 'unverified');
    assert.ok(signal, 'a porta recebe um AbortSignal');
    assert.equal(signal!.aborted, true);
  });

  it('no máximo N consultas simultâneas à fonte (referências distintas enfileiram)', async () => {
    let running = 0;
    let peak = 0;
    const v = new CitationVerifierService(
      port(async (k, ref) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 30));
        running--;
        return rec({ kind: k, canonicalCitation: ref });
      }),
      { maxConcurrent: 2, timeoutMs: 5_000 },
    );
    const out = await Promise.all(Array.from({ length: 8 }, (_, i) => v.verify('statute', `Lei Sintética nº ${i + 1}/2000, art. 5º`)));
    assert.ok(out.every((x) => x.status === 'verified'));
    assert.ok(peak <= 2, `pico ${peak} > 2`);
  });

  it('allowlist: host fora da lista = unverified; dentro = verified; http, userinfo e porta estranha = unverified', async () => {
    const mk = (url: string, allowed?: string[]) =>
      new CitationVerifierService(
        port(async (k, ref) => rec({ kind: k, canonicalCitation: ref, officialUrl: url })),
        { allowedHosts: allowed },
      );
    const ref = 'Lei Sintética nº 1/2000, art. 5º';
    assert.equal((await mk('https://fonte.sintetica.example/x', ['fonte.sintetica.example']).verify('statute', ref)).status, 'verified');
    assert.equal((await mk('https://evil.example/x', ['fonte.sintetica.example']).verify('statute', ref)).status, 'unverified');
    assert.equal((await mk('https://fonte.sintetica.example.evil.example/x', ['fonte.sintetica.example']).verify('statute', ref)).status, 'unverified');
    assert.equal((await mk('http://fonte.sintetica.example/x', ['fonte.sintetica.example']).verify('statute', ref)).status, 'unverified');
    assert.equal((await mk('https://user:pw@fonte.sintetica.example/x', ['fonte.sintetica.example']).verify('statute', ref)).status, 'unverified');
    assert.equal(
      (await mk('https://fonte.sintetica.example/x').verify('statute', ref)).status,
      'verified',
      'sem allowlist configurada: só https (PEND: lista real)',
    );
  });
});
