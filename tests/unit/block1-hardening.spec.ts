// Bloco 1 (PEND-V-75): cofre com AAD+kid, last4 só cpf/cnpj, Content-Disposition RFC 5987, magic bytes, nome de arquivo, CORS por allowlist.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { contentDisposition, isSafeFileName, matchesDeclaredMime } from '../../src/modules/documents/file-signature';
import { corsMiddleware, parseCorsOrigins } from '../../src/shared/http';

const b64 = () => randomBytes(32).toString('base64');
const T1 = 'aaaaaaaa-0000-4000-8000-000000000000';
const T2 = 'bbbbbbbb-0000-4000-8000-000000000000';

describe('cofre de documento: AAD (tenant|coluna) e kid (S5)', () => {
  const enc = b64(),
    pep = b64();
  const v = new AesDocumentVault(enc, pep);
  it('ciphertext v2 carrega kid e só abre com o mesmo tenant e a mesma coluna (AAD)', () => {
    const s = v.seal(T1, 'cpf', '529.982.247-25', 'clients.document_ciphertext');
    assert.equal(s.ciphertext[0], 2);
    assert.equal(v.open(T1, 'clients.document_ciphertext', s.ciphertext), '52998224725');
    assert.throws(() => v.open(T2, 'clients.document_ciphertext', s.ciphertext)); // outro tenant
    assert.throws(() => v.open(T1, 'parties.document_ciphertext', s.ciphertext)); // coluna trocada (copiar valor entre colunas)
    const bad = Buffer.from(s.ciphertext);
    bad[bad.length - 1] = bad[bad.length - 1]! ^ 1;
    assert.throws(() => v.open(T1, 'clients.document_ciphertext', bad));
  });
  it('rotação: chave antiga continua abrindo pelo kid; selagem usa a chave ativa', () => {
    const old = new AesDocumentVault(enc, pep, { kid: 'k1' });
    const sealed = old.seal(T1, 'cnpj', '11.222.333/0001-81', 'clients.document_ciphertext');
    const rot = new AesDocumentVault(b64(), pep, { kid: 'k2', previousKeys: { k1: enc } });
    assert.equal(rot.open(T1, 'clients.document_ciphertext', sealed.ciphertext), '11222333000181');
    assert.equal(rot.seal(T1, 'cnpj', '11222333000181', 'x').ciphertext.subarray(2, 4).toString(), 'k2');
    assert.throws(() => new AesDocumentVault(b64(), pep, { kid: 'k2' }).open(T1, 'clients.document_ciphertext', sealed.ciphertext));
  });
  it('last4 só para cpf/cnpj; "other" nunca devolve nem guarda sufixo', () => {
    assert.equal(v.seal(T1, 'cpf', '52998224725', 'c').last4, '4725');
    assert.equal(v.seal(T1, 'other', 'RG-1234567', 'c').last4, null);
  });
});

describe('Content-Disposition seguro (RFC 6266/5987) e nome de arquivo (S2)', () => {
  it('sempre attachment, com filename* UTF-8 e fallback ASCII sem aspas', () => {
    const h = contentDisposition('Contrato "João" ç.pdf');
    assert.match(h, /^attachment; filename="[^"\\]*"; filename\*=UTF-8''/);
    assert.ok(h.includes("filename*=UTF-8''Contrato%20%22Jo%C3%A3o%22%20%C3%A7.pdf"));
    assert.ok(!/[\r\n]/.test(contentDisposition('a\r\nSet-Cookie: x=1')));
    assert.ok(!contentDisposition("x';y=z").includes("';"));
  });
  it('recusa controle, separador, bidi override, só pontos e ponto final', () => {
    for (const bad of ['a\r\nb.pdf', '../x.pdf', 'a\\b', 'doc‮gpj.exe', '...', ' ', 'arquivo.', 'x\u0000.pdf', 'a‏b'])
      assert.equal(isSafeFileName(bad), false, JSON.stringify(bad));
    for (const ok of ['Petição inicial (1).pdf', 'RG João.png']) assert.equal(isSafeFileName(ok), true, ok);
  });
});

describe('magic bytes (S2)', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1]);
  it('o MIME declarado só vale se os primeiros bytes o confirmam', () => {
    assert.ok(matchesDeclaredMime(pdf, 'application/pdf'));
    assert.ok(matchesDeclaredMime(png, 'image/png'));
    assert.ok(matchesDeclaredMime(jpg, 'image/jpeg'));
    assert.ok(matchesDeclaredMime(zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
    assert.ok(matchesDeclaredMime(Buffer.from('texto simples'), 'text/plain'));
    assert.equal(matchesDeclaredMime(png, 'application/pdf'), false);
    assert.equal(matchesDeclaredMime(Buffer.from('MZ\x90\x00'), 'text/plain'), false); // executável (NUL) como texto
    assert.equal(matchesDeclaredMime(pdf, 'application/x-msdownload'), false);
  });
});

describe('CORS por allowlist configurável (S7)', () => {
  const run = (origins: string[], h: Record<string, string>, method = 'GET') => {
    const out: { status?: number; headers: Record<string, string>; ended: boolean; nexted: boolean } = { headers: {}, ended: false, nexted: false };
    const res = {
      setHeader: (k: string, v: string) => void (out.headers[k.toLowerCase()] = v),
      statusCode: 0,
      end: () => void ((out.ended = true), (out.status = res.statusCode)),
    };
    corsMiddleware(origins)({ method, headers: h }, res, () => void (out.nexted = true));
    return out;
  };
  it('config: curinga, esquema inválido e caminho são recusados (falha fechada)', () => {
    assert.deepEqual(parseCorsOrigins(undefined), []);
    assert.deepEqual(parseCorsOrigins('https://app.example.test, https://b.example.test'), ['https://app.example.test', 'https://b.example.test']);
    for (const bad of ['*', 'http://*.x.test', 'app.example.test', 'https://a.test/path', 'javascript:alert(1)', 'null'])
      assert.throws(() => parseCorsOrigins(bad));
  });
  it('origem permitida recebe ACAO exato + Vary; outra não recebe cabeçalho; sem Origin passa direto', () => {
    const ok = run(['https://app.example.test'], { origin: 'https://app.example.test' });
    assert.equal(ok.headers['access-control-allow-origin'], 'https://app.example.test');
    assert.match(ok.headers['vary']!, /Origin/);
    assert.equal(ok.headers['access-control-allow-credentials'], undefined);
    assert.ok(ok.nexted);
    const no = run(['https://app.example.test'], { origin: 'https://evil.test' });
    assert.equal(no.headers['access-control-allow-origin'], undefined);
    assert.ok(run([], { origin: 'https://app.example.test' }).headers['access-control-allow-origin'] === undefined);
    assert.ok(run(['https://app.example.test'], {}).nexted);
  });
  it('preflight: permitida => 204 com métodos/cabeçalhos; negada => 403 sem ACAO', () => {
    const h = { origin: 'https://app.example.test', 'access-control-request-method': 'POST' };
    const ok = run(['https://app.example.test'], h, 'OPTIONS');
    assert.equal(ok.status, 204);
    assert.ok(ok.ended && !ok.nexted);
    assert.match(ok.headers['access-control-allow-headers']!, /Idempotency-Key/);
    assert.match(ok.headers['access-control-allow-headers']!, /If-Match/);
    const no = run(['https://app.example.test'], { ...h, origin: 'https://evil.test' }, 'OPTIONS');
    assert.equal(no.status, 403);
    assert.equal(no.headers['access-control-allow-origin'], undefined);
  });
});
