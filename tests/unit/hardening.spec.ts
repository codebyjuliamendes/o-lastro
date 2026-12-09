// Endurecimento de borda (PEND-V-59/64): limite de taxa, JWT e limites do pool. Sem banco.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { FixedWindowLimiter, rateLimitMiddleware } from '../../src/shared/rate-limit';
import { poolConfig } from '../../src/shared/pool';
import { assertNoDoubles } from '../../src/shared/production-guard';
import { CitationVerifierService } from '../../src/modules/research/citation-verifier.service';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';

describe('limite de taxa (429 problem+json, Retry-After)', () => {
  it('permite até o máximo na janela, bloqueia o excedente e libera na janela seguinte', () => {
    let t = 1_000;
    const l = new FixedWindowLimiter({ windowMs: 60_000, max: 3, now: () => t });
    assert.deepEqual([l.check('a'), l.check('a'), l.check('a')], [0, 0, 0]);
    assert.ok(l.check('a') > 0, '4ª chamada deve ser bloqueada');
    assert.equal(l.check('b'), 0, 'chave diferente não é afetada');
    t += 60_000;
    assert.equal(l.check('a'), 0, 'nova janela libera');
  });
  it('memória limitada: acima do teto de chaves descarta as mais antigas', () => {
    const l = new FixedWindowLimiter({ windowMs: 60_000, max: 1, maxKeys: 3 });
    for (const k of ['1', '2', '3', '4']) l.check(k);
    assert.equal(l.check('1'), 0, 'chave descartada recomeça (anti-exaustão), não acumula');
  });
  it('middleware responde 429 application/problem+json com code rate_limited, retryable e Retry-After', () => {
    const l = new FixedWindowLimiter({ windowMs: 60_000, max: 1 });
    const mw = rateLimitMiddleware(l);
    const sent: { status?: number; type?: string; body?: Record<string, unknown>; headers: Record<string, unknown> } = { headers: {} };
    const res = {
      setHeader: (k: string, v: unknown) => void (sent.headers[k] = v),
      status(n: number) {
        sent.status = n;
        return res;
      },
      type(t: string) {
        sent.type = t;
        return res;
      },
      json(b: Record<string, unknown>) {
        sent.body = b;
      },
    };
    let passed = 0;
    mw({ ip: '10.0.0.1', requestId: 'r1' }, res, () => passed++);
    mw({ ip: '10.0.0.1', requestId: 'r2' }, res, () => passed++);
    assert.equal(passed, 1);
    assert.equal(sent.status, 429);
    assert.equal(sent.type, 'application/problem+json');
    assert.equal(sent.body?.['code'], 'rate_limited');
    assert.equal(sent.body?.['retryable'], true);
    assert.equal(sent.body?.['requestId'], 'r2');
    assert.ok(Number(sent.headers['Retry-After']) >= 1);
  });
});

describe('pool: limites explícitos', () => {
  it('timeouts de conexão, consulta, instrução e transação ociosa definidos; PGPOOL_MAX validado', () => {
    const c = poolConfig({});
    assert.equal(c.connectionTimeoutMillis, 5_000);
    assert.ok((c.query_timeout ?? 0) > (c.statement_timeout as number), 'cliente espera mais que o banco para receber o erro do banco');
    assert.equal(c.idle_in_transaction_session_timeout, 15_000);
    assert.equal(c.max, 10);
    assert.throws(() => poolConfig({ PGPOOL_MAX: '0' }));
    assert.throws(() => poolConfig({ PGPOOL_MAX: 'abc' }));
    assert.throws(() => poolConfig({ PGPOOL_MAX: '1000' }));
  });
});

describe('JWT hardening (SEC-AUT-*)', () => {
  const ISS = 'https://idp.test',
    AUD = 'plataforma';
  const SUB = 'a0000000-0000-4000-8000-000000000001';
  const TENANT = 'aaaaaaaa-0000-4000-8000-000000000000';
  async function setup() {
    const kp = await generateKeyPair('ES256', { extractable: true });
    const pub = await exportJWK(kp.publicKey);
    const verifier = new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD);
    const sign = (o: { sub?: string; iss?: string; aud?: string; exp?: string; iat?: number | null; omitExp?: boolean } = {}) => {
      let j = new SignJWT({ app_metadata: { tenant_id: TENANT } }).setProtectedHeader({ alg: 'ES256', kid: 'k1' });
      if (o.sub !== undefined || true) j = j.setSubject(o.sub ?? SUB);
      j = j.setIssuer(o.iss ?? ISS).setAudience(o.aud ?? AUD);
      if (o.iat !== null) j = j.setIssuedAt(o.iat);
      if (!o.omitExp) j = j.setExpirationTime(o.exp ?? '5m');
      return j.sign(kp.privateKey);
    };
    return { verifier, sign, kp };
  }
  it('aceita token válido e extrai tenant do app_metadata', async () => {
    const { verifier, sign } = await setup();
    const t = await verifier.verify(await sign());
    assert.deepEqual([t.userId, t.tenantId], [SUB, TENANT]);
  });
  it('recusa: emissor errado, audiência errada, sem exp, sem iat, sub não-UUID, token muito antigo', async () => {
    const { verifier, sign } = await setup();
    const now = Math.floor(Date.now() / 1000);
    const bad: Array<[string, Promise<string>]> = [
      ['iss', sign({ iss: 'https://outro.test' })],
      ['aud', sign({ aud: 'outra' })],
      ['sem exp', sign({ omitExp: true })],
      ['sem iat', sign({ iat: null })],
      ['sub não UUID', sign({ sub: 'nao-e-uuid' })],
      ['idade > 1h (exp distante não salva)', sign({ iat: now - 2 * 3600, exp: '10h' })],
    ];
    for (const [nome, p] of bad) await assert.rejects(verifier.verify(await p), /./, nome);
  });
  it('recusa HS256 assinado com a chave pública como segredo (confusão de algoritmo) e alg=none', async () => {
    const { verifier, kp } = await setup();
    const pubJwk = JSON.stringify(await exportJWK(kp.publicKey));
    const hs = await new SignJWT({ app_metadata: { tenant_id: TENANT } })
      .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .setSubject(SUB)
      .setIssuer(ISS)
      .setAudience(AUD)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(pubJwk));
    await assert.rejects(verifier.verify(hs));
    const none = `${Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: SUB, iss: ISS, aud: AUD, exp: 9999999999, iat: 1 })).toString('base64url')}.`;
    await assert.rejects(verifier.verify(none));
  });
});

describe('S3/S8 (security-reviewer)', () => {
  const test = it;
  test('assertNoDoubles é allowlist: só development/test/ausente permitem double; "Production", "prod", "staging" recusam', async () => {
    const parts = { llm: { isDouble: true } };
    for (const env of [undefined, 'development', 'test']) assert.doesNotThrow(() => assertNoDoubles(env, parts));
    for (const env of ['production', 'Production', 'prod', 'staging', '']) assert.throws(() => assertNoDoubles(env, parts), /double/, String(env));
  });
  test('verificador só marca verified com officialUrl https', async () => {
    const rec = (url: string) => ({
      resolve: () => Promise.resolve({ kind: 'statute', canonicalCitation: 'Lei X', sourceRef: 'S1', officialUrl: url, excerpt: 'e' }),
    });
    assert.equal((await new CitationVerifierService(rec('javascript:alert(1)') as never).verify('statute', 'Lei X')).status, 'unverified');
    assert.equal((await new CitationVerifierService(rec('http://fonte.invalid/x') as never).verify('statute', 'Lei X')).status, 'unverified');
    assert.equal((await new CitationVerifierService(rec('https://fonte.invalid/x') as never).verify('statute', 'Lei X')).status, 'verified');
  });
});
