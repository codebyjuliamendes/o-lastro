import type { PortalApi, SignedUploader } from '../api/client';
import { classifyError, type ErrorKind } from '../api/errors';
import { checkFile, type LocalProblem } from './validation';

export type FileStatus = 'queued' | 'invalid' | 'sending' | 'done' | 'error';
export type FilePhase = 'preparing' | 'uploading' | 'finalizing';

export interface FileEntry {
  id: string;
  name: string;
  size: number;
  mime: string;
  status: FileStatus;
  phase?: FilePhase;
  /** 0..1 durante 'uploading'. */
  progress: number;
  localProblem?: LocalProblem;
  error?: { kind: ErrorKind; requestId?: string; retryAfterSeconds?: number };
}

export interface UploadState {
  files: FileEntry[];
  itemId?: string;
  busy: boolean;
}

export interface UploadDeps {
  api: PortalApi;
  uploader: SignedUploader;
  newId: () => string;
  sha256Hex: (b: Blob) => Promise<string>;
}

export async function sha256HexOfBlob(b: Blob): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', await b.arrayBuffer());
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}

interface Internal {
  blob: Blob;
  /** Retomada: se a falha foi em "complete", reaproveita upload e a MESMA chave (idempotente, sem duplicar versão). */
  resume?: { uploadId: string; completeKey: string };
}

/**
 * Orquestra o envio: EP-POR-005 -> PUT na URL assinada -> EP-POR-006, um arquivo por vez, com Idempotency-Key
 * nas duas mutações. Estado vem da API; aqui só progresso e erro por arquivo (REQ-EST-004). Rascunho preservado em
 * memória (REQ-ACS-006). Sem logs; nenhum dado do arquivo sai deste módulo além dos endpoints.
 */
export class UploadController {
  private s: UploadState = { files: [], busy: false };
  private internal = new Map<string, Internal>();
  private listeners = new Set<() => void>();
  constructor(
    private readonly deps: UploadDeps,
    private readonly requestId: string,
  ) {}

  get state(): UploadState {
    return this.s;
  }
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<UploadState>): void {
    this.s = { ...this.s, ...patch };
    this.listeners.forEach((l) => l());
  }
  private patchFile(id: string, patch: Partial<FileEntry>): void {
    this.set({ files: this.s.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  }

  setItem(itemId: string): void {
    this.set({ itemId });
  }

  add(files: { name: string; size: number; type: string; blob: Blob }[]): void {
    const entries: FileEntry[] = files.map((f) => {
      const c = checkFile(f);
      const id = this.deps.newId();
      this.internal.set(id, { blob: f.blob });
      return {
        id,
        name: f.name,
        size: f.size,
        mime: c.mime ?? f.type,
        status: c.problem ? 'invalid' : 'queued',
        progress: 0,
        ...(c.problem && { localProblem: c.problem }),
      };
    });
    this.set({ files: [...this.s.files, ...entries] });
  }

  remove(id: string): void {
    this.internal.delete(id);
    this.set({ files: this.s.files.filter((f) => f.id !== id) });
  }

  /** Envia os arquivos 'queued'. Para a fila em erro de sessão/limite/rede/servidor; erro por arquivo não derruba os demais. */
  async start(): Promise<void> {
    if (this.s.busy || !this.s.itemId) return;
    this.set({ busy: true });
    try {
      for (const f of this.s.files.filter((x) => x.status === 'queued')) {
        const stop = await this.sendOne(f.id);
        if (stop) break;
      }
    } finally {
      this.set({ busy: false });
    }
  }

  async retry(id: string): Promise<void> {
    const f = this.s.files.find((x) => x.id === id);
    if (!f || f.status !== 'error') return;
    this.patchFile(id, { status: 'queued', progress: 0 });
    await this.start();
  }

  private async sendOne(id: string): Promise<boolean> {
    const f = this.s.files.find((x) => x.id === id)!;
    const int = this.internal.get(id)!;
    const itemId = this.s.itemId!;
    let stage: 'init' | 'put' | 'complete' = int.resume ? 'complete' : 'init';
    try {
      let uploadId: string;
      let completeKey: string;
      if (int.resume) {
        ({ uploadId, completeKey } = int.resume);
      } else {
        this.patchFile(id, { status: 'sending', phase: 'preparing', progress: 0 });
        const sha256 = await this.deps.sha256Hex(int.blob);
        const init = await this.deps.api.initUpload(
          this.requestId,
          itemId,
          { fileName: f.name, mimeType: f.mime, sizeBytes: f.size, sha256, requestItemId: itemId },
          this.deps.newId(),
        );
        stage = 'put';
        this.patchFile(id, { phase: 'uploading', progress: 0 });
        await this.deps.uploader.put(init.signedUploadUrl, int.blob, {
          contentType: f.mime,
          onProgress: (p) => this.patchFile(id, { progress: Math.max(0, Math.min(1, p)) }),
        });
        uploadId = init.uploadId;
        completeKey = this.deps.newId();
        stage = 'complete';
      }
      this.patchFile(id, { status: 'sending', phase: 'finalizing', progress: 1 });
      int.resume = { uploadId, completeKey };
      await this.deps.api.completeUpload(uploadId, completeKey);
      this.internal.delete(id);
      this.patchFile(id, { status: 'done', progress: 1 });
      return false;
    } catch (e) {
      const c = classifyError(e);
      // Falha em init/put: a URL assinada pode ter expirado => próxima tentativa recomeça (novas chaves).
      if (stage !== 'complete') delete int.resume;
      this.patchFile(id, { status: 'error', error: c });
      return c.kind !== 'rejected' && c.kind !== 'forbidden';
    }
  }
}
