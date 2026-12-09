import { createHash, randomBytes } from 'node:crypto';
import { contentDisposition } from './file-signature';
import { DownloadOptions, MalwareScanner, ObjectInfo, ObjectStorage, ScanVerdict, SignedUrl } from './storage.port';

// DOUBLES determinísticos (sem provedor real, sem rede). NÃO são adaptadores de produção: bytes ficam em memória do processo.
// O "antivírus" reconhece apenas a string de teste EICAR (inócua e pública), nunca malware real; o resto é "clean" só porque é um double (T1-021: VERIFICAR).
export const EICAR_MARKER = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';

interface UploadGrant {
  path: string;
  sizeBytes: number;
  mimeType: string;
  revoked: boolean;
}

export class InMemoryObjectStorage implements ObjectStorage {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  private readonly objects = new Map<string, Buffer>();
  private readonly grants = new Map<string, UploadGrant>();

  /** Simula o PUT direto do cliente SEM passar pela URL (uso em testes que não exercitam a assinatura). */
  put(path: string, bytes: Buffer): void {
    this.objects.set(path, bytes);
  }
  write(path: string, bytes: Buffer): Promise<void> {
    if (this.objects.has(path)) return Promise.reject(new Error('objeto final já existe'));
    this.objects.set(path, bytes);
    return Promise.resolve();
  }
  /**
   * Simula o PUT na URL assinada: o provedor real recusa Content-Length/Content-Type diferentes dos assinados e URL invalidada.
   * Devolve o status HTTP que o provedor devolveria.
   */
  putSigned(url: string, bytes: Buffer, headers: { contentLength?: number; contentType?: string } = {}): number {
    const g = this.grants.get(new URL(url).searchParams.get('t') ?? '');
    if (!g || g.revoked) return 403;
    if ((headers.contentLength ?? bytes.length) !== g.sizeBytes || bytes.length !== g.sizeBytes) return 400;
    if (headers.contentType !== undefined && headers.contentType !== g.mimeType) return 403;
    this.objects.set(g.path, bytes);
    return 200;
  }
  bytes(path: string): Buffer | undefined {
    return this.objects.get(path);
  }
  has(path: string): boolean {
    return this.objects.has(path);
  }
  async signUpload(path: string, o: { mimeType: string; sizeBytes: number; ttlSeconds: number }): Promise<SignedUrl> {
    const t = randomBytes(8).toString('hex');
    this.grants.set(t, { path, sizeBytes: o.sizeBytes, mimeType: o.mimeType, revoked: false });
    return {
      url: `https://storage.double.invalid/put/${encodeURIComponent(path)}?t=${t}&content-length=${o.sizeBytes}&content-type=${encodeURIComponent(o.mimeType)}`,
      expiresAt: new Date(Date.now() + o.ttlSeconds * 1000),
    };
  }
  async read(path: string): Promise<Buffer | null> {
    return this.objects.get(path) ?? null;
  }
  async readHead(path: string, n: number): Promise<Buffer | null> {
    const b = this.objects.get(path);
    return b ? b.subarray(0, n) : null;
  }
  async stat(path: string): Promise<ObjectInfo | null> {
    const b = this.objects.get(path);
    return b ? { sizeBytes: b.length, sha256Hex: createHash('sha256').update(b).digest('hex') } : null;
  }
  async promote(from: string, to: string): Promise<boolean> {
    for (const g of this.grants.values()) if (g.path === from) g.revoked = true; // invalida URL de upload
    const src = this.objects.get(from);
    if (this.objects.has(to)) {
      this.objects.delete(from);
      return true; // chave final imutável: nunca sobrescrita; repetição idempotente
    }
    if (!src) return false;
    this.objects.set(to, Buffer.from(src));
    this.objects.delete(from);
    return true;
  }
  async discard(path: string): Promise<void> {
    this.objects.delete(path);
  }
  async signDownload(path: string, ttlSeconds: number, o: DownloadOptions): Promise<SignedUrl> {
    const q = new URLSearchParams({
      t: randomBytes(8).toString('hex'),
      'response-content-disposition': contentDisposition(o.fileName),
      'response-content-type': 'application/octet-stream',
      'x-content-type-options': 'nosniff',
    });
    return { url: `https://storage.double.invalid/get/${encodeURIComponent(path)}?${q.toString()}`, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }
}

export class DeterministicScanner implements MalwareScanner {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  constructor(private readonly storage: InMemoryObjectStorage) {}
  async scan(path: string): Promise<ScanVerdict> {
    const b = this.storage.bytes(path);
    if (!b) return 'error';
    return b.includes(EICAR_MARKER) ? 'infected' : 'clean';
  }
}
