// 3ª rodada (PEND-V-98): timeout na fonte externa do verificador de citação e mapeamento de erro do lote do audit-verify. Sem banco.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado antes das correções).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CitationVerifierService } from '../../src/modules/research/citation-verifier.service';
import { LegalResearchPort } from '../../src/modules/research/legal-research.port';
import { AuditVerifyHandler } from '../../src/modules/audit/audit-verify.handler';
import { OperationsPort } from '../../src/modules/operations/operations.port';
import { Tx } from '../../src/shared/database';

describe('citation-verifier: fonte externa pendurada não segura a requisição nem o inflight', () => {
  it('resolve() que nunca retorna => unverified dentro do timeout; a chave sai do inflight e a próxima consulta tenta de novo', async () => {
    let calls = 0;
    const hang: LegalResearchPort = {
      search: async () => [],
      resolve: () => {
        calls++;
        return new Promise(() => undefined);
      },
    };
    const v = new CitationVerifierService(hang, { timeoutMs: 50 });
    const t0 = Date.now();
    const r = await v.verify('statute', 'Lei Sintética nº 1/2000, art. 5º');
    assert.equal(r.status, 'unverified');
    assert.ok(Date.now() - t0 < 1_000, 'devolve dentro do timeout');
    assert.equal((v as unknown as { inflight: Map<string, unknown> }).inflight.size, 0, 'inflight liberado');
    v.clearCache(); // (o veredito unverified fica 5 s em cache; sem ele, a chave tenta a fonte de novo: nada ficou preso)
    await v.verify('statute', 'Lei Sintética nº 1/2000, art. 5º');
    assert.equal(calls, 2);
  });
});

describe('audit-verify handler: erro de timeout do banco fecha a operação como timeout', () => {
  it('57014 (statement_timeout) no lote => ops.fail(timeout); demais erros => verification_error', async () => {
    const mk = (code: string | undefined) => {
      const failed: string[] = [];
      const ops = {
        advance: async () => undefined,
        fail: async (_t: Tx, _tn: string, _id: string, c: string) => void failed.push(c),
      } as unknown as OperationsPort;
      const tx: Tx = {
        query: (async (text: string) => {
          if (/lastSeal/.test(text)) return { rows: [{ n: null, p: null }], rowCount: 1 };
          if (/from app\.operations/.test(text))
            return { rows: [{ status: 'queued', type: 'audit_verify', resource_type: 'audit', resource_id: 't' }], rowCount: 1 };
          if (/verify_chain_current/.test(text)) throw Object.assign(new Error('x'), { code });
          return { rows: [], rowCount: 0 };
        }) as Tx['query'],
      };
      return {
        failed,
        run: () =>
          new AuditVerifyHandler(ops).process(
            {
              eventId: 'e',
              tenantId: 't',
              type: 'audit.verify_requested',
              version: 1,
              aggregateType: 'audit',
              aggregateId: 't',
              payload: { operationId: 'o' },
              attempts: 1,
            },
            tx,
          ),
      };
    };
    const a = mk('57014');
    await a.run();
    assert.deepEqual(a.failed, ['timeout']);
    const b = mk('XX000');
    await b.run();
    assert.deepEqual(b.failed, ['verification_error']);
  });
});
