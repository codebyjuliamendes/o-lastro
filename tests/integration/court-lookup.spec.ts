// PEND-F-06 (só a PORTA; T6-001 segue decisão da fundadora): consulta a tribunal por porta + double sintético, flag DESLIGADA por padrão.
// Refs: RI-2 (fonte + identificador), RI-4 (prazo processual só por humano), RI-7 (tenant). HTTP + Postgres REAL; dados sintéticos; sem rede.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COURT_LOOKUP } from '../../src/modules/court-lookup/court-lookup.port';
import { SyntheticCourtLookup } from '../../src/modules/court-lookup/court-lookup.double';
import { assertNoDoubles } from '../../src/shared/production-guard';
import { doublePorts } from '../../src/runtime-ports';
import { Harness, J, startHarness } from '../support/http-harness';
import { P1 } from '../support/pg';

interface Lookup {
  data: {
    cnjNumber: string;
    movements: Array<{ description: string; source: { sourceRef: string; locator: string } }>;
    deadlineCandidates: Array<{ status: string; requiresHumanConfirmation: boolean; hintText: string; source: { sourceRef: string; locator: string } }>;
  };
  discarded: number;
}
let h: Harness;
const path = (caseId: string) => `/v1/cases/${caseId}/court-lookup`;
const ENV = 'COURT_LOOKUP_ENABLED';
const on = () => (process.env[ENV] = 'true');
const off = () => delete process.env[ENV];
const count = async (sql: string) => Number((await h.db.admin.query(sql)).rows[0].n);

before(async () => {
  off();
  h = await startHarness();
});
after(async () => {
  off();
  await h.close();
});

describe('flag desligada por padrão', () => {
  test('sem COURT_LOOKUP_ENABLED o endpoint recusa (403) e nada é consultado', async () => {
    off();
    const r = await h.post(path(P1.A.kase), h.tokens.lawyer, {});
    assert.equal(r.status, 403);
  });
  test('valor diferente de "true" também recusa', async () => {
    process.env[ENV] = '1';
    assert.equal((await h.post(path(P1.A.kase), h.tokens.lawyer, {})).status, 403);
    off();
  });
  test('sem token = 401', async () => {
    on();
    assert.equal((await fetch(h.url(path(P1.A.kase)), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
    off();
  });
});

describe('flag ligada (só ambiente de teste, double)', () => {
  before(on);
  after(off);

  test('RI-2: todo movimento e todo candidato cita fonte + identificador', async () => {
    const r = await J<Lookup>(await h.post(path(P1.A.kase), h.tokens.lawyer, {}));
    assert.ok(r.data.movements.length >= 1);
    for (const x of [...r.data.movements, ...r.data.deadlineCandidates]) {
      assert.match(x.source.sourceRef, /^SINT-/);
      assert.ok(x.source.locator.length > 0);
    }
  });

  test('RI-4: prazo vindo da consulta é só CANDIDATO e NADA é gravado (prazos e sugestões intactos)', async () => {
    const q1 = `select count(*) n from app.procedural_deadlines`;
    const q2 = `select count(*) n from app.procedural_deadline_suggestions`;
    const q3 = `select count(*) n from app.internal_deadlines`;
    const before = [await count(q1), await count(q2), await count(q3)];
    const r = await J<Lookup>(await h.post(path(P1.A.kase), h.tokens.lawyer, {}));
    assert.ok(r.data.deadlineCandidates.length >= 1);
    assert.ok(r.data.deadlineCandidates.every((c) => c.status === 'candidate' && c.requiresHumanConfirmation === true));
    assert.deepEqual([await count(q1), await count(q2), await count(q3)], before);
  });

  test('RI-2: item da fonte sem identificador/página é descartado e contado, nunca exibido', async () => {
    const port = h.app.get(COURT_LOOKUP, { strict: false }) as SyntheticCourtLookup;
    port.injectUnsourced = true;
    try {
      const r = await J<Lookup>(await h.post(path(P1.A.kase), h.tokens.lawyer, {}));
      assert.ok(r.discarded >= 1);
      assert.ok(r.data.deadlineCandidates.every((c) => c.source.sourceRef && c.source.locator));
      assert.ok(!r.data.deadlineCandidates.some((c) => c.hintText.includes('SEM FONTE')));
    } finally {
      port.injectUnsourced = false;
    }
  });

  test('RI-7: caso de outro tenant = 404; o número CNJ vem do processo do caso, não do corpo', async () => {
    assert.equal((await h.post(path(P1.A.kase), h.tokens.ownerB, {})).status, 404);
    assert.equal((await h.post(path(P1.B.kase), h.tokens.lawyer, {})).status, 404);
    const r = await h.post(path(P1.A.kase), h.tokens.lawyer, { cnjNumber: '9999999-99.2026.8.10.0001' });
    assert.equal(r.status, 422); // corpo não pode escolher o processo (campo não aceito)
  });

  test('caso sem processo com número CNJ = 422', async () => {
    await h.db.admin.query(`update app.proceedings set cnj_number = null where tenant_id = (select tenant_id from app.cases where id = $1) and case_id = $1`, [
      P1.A.kase,
    ]);
    try {
      assert.equal((await h.post(path(P1.A.kase), h.tokens.lawyer, {})).status, 422);
    } finally {
      await h.db.admin.query(`update app.proceedings set cnj_number = '0000001-00.2026.8.10.0001' where case_id = $1`, [P1.A.kase]);
    }
  });
});

describe('guarda de doubles no boot', () => {
  test('a porta é double e aparece em doublePorts; NODE_ENV=production falha fechado', () => {
    const parts = doublePorts(h.app);
    assert.ok('courtLookup' in parts);
    assert.ok(new SyntheticCourtLookup().isDouble);
    assert.throws(() => assertNoDoubles('production', parts), /courtLookup/);
    assert.doesNotThrow(() => assertNoDoubles('test', parts));
  });
});
