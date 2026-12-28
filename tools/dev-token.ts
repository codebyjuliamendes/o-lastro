// Chaves e token de DESENVOLVIMENTO LOCAL (scripts/dev-api.sh). Tudo vive em .dev/ (fora do git). Nunca usar fora da máquina local.
// Uso:
//   node dist/tools/dev-token.js keys <dir>   -> gera (se faltar) .dev/jwk-private.json, .dev/jwks.json e .dev/secrets.env
//   node dist/tools/dev-token.js token <dir>  -> imprime um JWT ES256 (1h) para o usuário do seed (.dev/seed.json)
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, importJWK, SignJWT, type JWK } from 'jose';

export const DEV_ISSUER = 'http://localhost/dev-idp';
export const DEV_AUDIENCE = 'lastro-dev';
const KID = 'dev-1';

async function keys(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const privPath = join(dir, 'jwk-private.json');
  if (!existsSync(privPath)) {
    const kp = await generateKeyPair('ES256', { extractable: true });
    const priv = { ...(await exportJWK(kp.privateKey)), kid: KID, alg: 'ES256' };
    const pub = { ...(await exportJWK(kp.publicKey)), kid: KID, alg: 'ES256', use: 'sig' };
    writeFileSync(privPath, JSON.stringify(priv), { mode: 0o600 });
    writeFileSync(join(dir, 'jwks.json'), JSON.stringify({ keys: [pub] }));
  }
  const secPath = join(dir, 'secrets.env');
  if (!existsSync(secPath)) {
    const b64 = () => randomBytes(32).toString('base64');
    writeFileSync(
      secPath,
      [
        `export PII_ENCRYPTION_KEY='${b64()}'`,
        `export PII_HMAC_PEPPER='${b64()}'`,
        `export PORTAL_LINK_SECRET='${randomBytes(48).toString('base64url')}'`,
        `export AUTH_ISSUER='${DEV_ISSUER}'`,
        `export AUTH_AUDIENCE='${DEV_AUDIENCE}'`,
        '',
      ].join('\n'),
      { mode: 0o600 },
    );
  }
}

async function token(dir: string): Promise<string> {
  const priv = JSON.parse(readFileSync(join(dir, 'jwk-private.json'), 'utf8')) as JWK;
  const seed = JSON.parse(readFileSync(join(dir, 'seed.json'), 'utf8')) as { tenantId: string; userId: string };
  const key = await importJWK(priv, 'ES256');
  return new SignJWT({ app_metadata: { tenant_id: seed.tenantId } })
    .setProtectedHeader({ alg: 'ES256', kid: priv.kid ?? KID })
    .setSubject(seed.userId)
    .setIssuer(DEV_ISSUER)
    .setAudience(DEV_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
}

async function main(): Promise<void> {
  const [cmd, dir = '.dev'] = process.argv.slice(2);
  if (cmd === 'keys') await keys(dir);
  else if (cmd === 'token') process.stdout.write((await token(dir)) + '\n');
  else throw new Error('uso: dev-token.js keys|token [dir]');
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
