// PEND-V-80: limite de taxa do resgate de link do portal por HTTP (429 problem+json com Retry-After), em Postgres real. Env lido na construção do serviço.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, type Harness } from '../support/http-harness';

let h: Harness;
before(async () => {
  process.env['PORTAL_REDEEM_RATE_PER_MIN'] = '3';
  h = await startHarness();
});
after(async () => {
  await h.close();
  process.env['PORTAL_REDEEM_RATE_PER_MIN'] = '1000';
});

describe('resgate do portal: rate limit por IP', () => {
  test('após 3 tentativas/min a 4a é 429 problem+json; tentativas inválidas também contam', async () => {
    const call = () =>
      fetch(h.url('/v1/portal/links/redeem'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'x'.repeat(43) }),
      });
    for (let i = 0; i < 3; i++) assert.equal((await call()).status, 404, `tentativa ${i + 1} chega ao resgate e falha por token inválido`);
    const r = await call();
    assert.equal(r.status, 429);
    assert.match(r.headers.get('content-type') ?? '', /application\/problem\+json/);
    const body = (await r.json()) as { code: string };
    assert.equal(body.code, 'rate_limited');
  });
});
