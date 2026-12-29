// SÓ `vite serve` (desenvolvimento local): proxy /api/* -> API local (http://localhost:3000/*) injetando um JWT de dev
// cunhado AQUI, no servidor do Vite, com a chave de .dev/ (gerada por scripts/dev-api.sh). Nada disto entra no build:
// o vite.config só monta o proxy quando command === 'serve', e o token nunca vai ao bundle do navegador.
// Sem .dev/ o proxy repassa sem cabeçalho de autorização (a API responde 401).
import { createPrivateKey, sign, type JsonWebKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// Tipo mínimo local: importar o de 'vite' quebra a compilação CommonJS dos testes (TS1541).
interface ProxyOptions {
  target: string;
  changeOrigin: boolean;
  rewrite: (p: string) => string;
  configure: (proxy: { on(ev: 'proxyReq', cb: (req: { setHeader(k: string, v: string): void }) => void): void }) => void;
}

const ISSUER = 'http://localhost/dev-idp'; // iguais a tools/dev-token.ts
const AUDIENCE = 'lastro-dev';
const TTL_S = 3600;
const RENEW_BEFORE_S = 300;

const b64u = (x: Buffer | string) => Buffer.from(x).toString('base64url');

// As chaves podem nascer depois do Vite (dev-api.sh e vite em paralelo): confere a cada requisição.
function makeMinter(devDir: string): () => string | undefined {
  const privPath = join(devDir, 'jwk-private.json');
  const seedPath = join(devDir, 'seed.json');
  let cached: { token: string; exp: number } | undefined;
  return () => {
    if (!existsSync(privPath) || !existsSync(seedPath)) return undefined;
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - now > RENEW_BEFORE_S) return cached.token;
    const jwk = JSON.parse(readFileSync(privPath, 'utf8')) as JsonWebKey & { kid?: string };
    const seed = JSON.parse(readFileSync(seedPath, 'utf8')) as { tenantId: string; userId: string };
    const header = b64u(JSON.stringify({ alg: 'ES256', kid: jwk.kid ?? 'dev-1', typ: 'JWT' }));
    const exp = now + TTL_S;
    const payload = b64u(JSON.stringify({ sub: seed.userId, app_metadata: { tenant_id: seed.tenantId }, iss: ISSUER, aud: AUDIENCE, iat: now, exp }));
    const key = createPrivateKey({ key: jwk, format: 'jwk' });
    const sig = sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
    cached = { token: `${header}.${payload}.${b64u(sig)}`, exp };
    return cached.token;
  };
}

export function devApiProxy(devDir: string, target = process.env['LASTRO_API_URL'] ?? 'http://localhost:3000'): Record<string, ProxyOptions> {
  const mint = makeMinter(devDir);
  return {
    '/api': {
      target,
      changeOrigin: true,
      rewrite: (p) => p.replace(/^\/api/, ''),
      configure: (proxy) => {
        proxy.on('proxyReq', (req) => {
          const token = mint();
          if (token) req.setHeader('authorization', `Bearer ${token}`);
        });
      },
    },
  };
}
