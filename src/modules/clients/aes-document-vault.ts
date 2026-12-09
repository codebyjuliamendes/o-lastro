import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { DocumentInvalidError, DocumentKind, DocumentVault, SealedDocument } from './document-vault.port';

// AES-256-GCM com chave derivada por tenant (HKDF-SHA256 sobre a chave-mestra) e HMAC-SHA256 com pepper também por tenant.
// Formato do ciphertext: 0x01 | iv(12) | tag(16) | dados. Chaves-mestras: 32 bytes (base64) fornecidos pelo ambiente/cofre.
const mod11 = (digits: number[], weights: number[]): number => {
  const s = digits.reduce((a, d, i) => a + d * weights[i]!, 0);
  const r = s % 11;
  return r < 2 ? 0 : 11 - r;
};
export function normalizeDocument(kind: DocumentKind, raw: string): string {
  const v = raw.trim();
  if (kind === 'other') {
    const o = v.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    if (o.length < 3 || o.length > 32) throw new DocumentInvalidError('documento fora de 3..32 caracteres');
    return o;
  }
  const d = v.replace(/[.\-/\s]/g, '');
  if (!/^\d+$/.test(d)) throw new DocumentInvalidError('documento deve conter apenas dígitos');
  const n = [...d].map(Number);
  if (kind === 'cpf') {
    if (n.length !== 11 || n.every((x) => x === n[0])) throw new DocumentInvalidError('CPF inválido');
    if (mod11(n.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]) !== n[9] || mod11(n.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) !== n[10])
      throw new DocumentInvalidError('CPF inválido');
  } else {
    if (n.length !== 14 || n.every((x) => x === n[0])) throw new DocumentInvalidError('CNPJ inválido');
    if (mod11(n.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== n[12] || mod11(n.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== n[13])
      throw new DocumentInvalidError('CNPJ inválido');
  }
  return d;
}

// Formato v2: 0x02 | kidLen(1) | kid | iv(12) | tag(16) | dados. AAD = `${tenantId}|${coluna}` (S5). v1 (0x01, sem AAD/kid) segue legível só se `legacyV1` (migração).
const DEFAULT_COLUMN = 'document';
const keyFor = (master: Buffer, tenantId: string) => Buffer.from(hkdfSync('sha256', master, Buffer.from(tenantId), Buffer.from('pii-doc-enc-v1'), 32));
export interface VaultOptions {
  /** identificador da chave ativa (vai no ciphertext). Padrão "k1". */
  kid?: string;
  /** chaves anteriores (kid -> base64 de 32 bytes), só para abrir; nunca para selar */
  previousKeys?: Record<string, string>;
}
export class AesDocumentVault implements DocumentVault {
  private readonly enc: Buffer;
  private readonly pepper: Buffer;
  private readonly kid: string;
  private readonly keys = new Map<string, Buffer>();
  constructor(encKeyB64: string, pepperB64: string, opts: VaultOptions = {}) {
    this.enc = Buffer.from(encKeyB64, 'base64');
    this.pepper = Buffer.from(pepperB64, 'base64');
    if (this.enc.length !== 32 || this.pepper.length !== 32) throw new Error('chaves do cofre de documento devem ter 32 bytes (base64)');
    if (this.enc.equals(this.pepper)) throw new Error('chave de cifra e pepper devem ser distintos');
    this.kid = opts.kid ?? 'k1';
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(this.kid)) throw new Error('kid inválido');
    this.keys.set(this.kid, this.enc);
    for (const [k, v] of Object.entries(opts.previousKeys ?? {})) {
      const b = Buffer.from(v, 'base64');
      if (b.length !== 32 || !/^[A-Za-z0-9_-]{1,16}$/.test(k)) throw new Error('chave anterior inválida');
      if (!this.keys.has(k)) this.keys.set(k, b);
    }
  }
  private encrypt(tenantId: string, column: string, plain: string): Buffer {
    const iv = randomBytes(12);
    const kidB = Buffer.from(this.kid);
    const c = createCipheriv('aes-256-gcm', keyFor(this.enc, tenantId), iv);
    c.setAAD(Buffer.from(`${tenantId}|${column}`));
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([Buffer.from([2, kidB.length]), kidB, iv, c.getAuthTag(), data]);
  }
  private hmacKey(tenantId: string): Buffer {
    return Buffer.from(hkdfSync('sha256', this.pepper, Buffer.from(tenantId), Buffer.from('pii-doc-hmac-v1'), 32));
  }
  seal(tenantId: string, kind: DocumentKind, raw: string, column: string = DEFAULT_COLUMN): SealedDocument {
    const doc = normalizeDocument(kind, raw);
    return {
      ciphertext: this.encrypt(tenantId, column, doc),
      hmac: createHmac('sha256', this.hmacKey(tenantId)).update(`${kind}:${doc}`).digest(),
      last4: kind === 'cpf' || kind === 'cnpj' ? doc.slice(-4) : null,
    };
  }
  sealText(tenantId: string, column: string, plain: string): Buffer {
    return this.encrypt(tenantId, column, plain);
  }
  hmacText(tenantId: string, label: string, value: string): Buffer {
    // rótulo de domínio com prefixo próprio: nunca colide com o HMAC de documento (`${kind}:${doc}`)
    return createHmac('sha256', this.hmacKey(tenantId)).update(`text:${label}:${value}`).digest();
  }
  open(tenantId: string, column: string, ciphertext: Buffer): string {
    if (ciphertext[0] !== 2) throw new Error('formato de ciphertext não suportado');
    const kl = ciphertext[1]!;
    const kid = ciphertext.subarray(2, 2 + kl).toString();
    const master = this.keys.get(kid);
    if (!master) throw new Error('chave desconhecida (kid)');
    const o = 2 + kl;
    const d = createDecipheriv('aes-256-gcm', keyFor(master, tenantId), ciphertext.subarray(o, o + 12));
    d.setAAD(Buffer.from(`${tenantId}|${column}`));
    d.setAuthTag(ciphertext.subarray(o + 12, o + 28));
    return Buffer.concat([d.update(ciphertext.subarray(o + 28)), d.final()]).toString('utf8');
  }
}
