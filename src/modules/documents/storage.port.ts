// Portas do cofre de objetos e da varredura de malware (ADR-015, T1-018/T1-021). Provedor real indefinido (PEND-V-53): hoje só doubles determinísticos.
// Regras: bytes vão direto ao Storage por URL assinada emitida pela API; download só por URL assinada de curta duração; caminho = {tenant}/{caso}/{upload}.
// S2 (PEND-V-75): a URL de upload NUNCA serve de chave final. `promote` copia o objeto para uma chave final imutável e invalida o upload; a varredura,
// a conferência de tamanho/SHA-256 e a assinatura de tipo (magic bytes) rodam sobre a chave FINAL (sem janela de troca de bytes depois da checagem).
export interface SignedUrl {
  url: string;
  expiresAt: Date;
}
export interface ObjectInfo {
  sizeBytes: number;
  sha256Hex: string;
}
export interface DownloadOptions {
  /** Nome original (qualquer conteúdo): o adaptador o entrega só como `Content-Disposition: attachment; filename*` (RFC 5987/6266). */
  fileName: string;
}
export interface ObjectStorage {
  /** URL de upload assinada para UM objeto, com Content-Length exato e Content-Type fixados pela assinatura (o provedor recusa tamanho/tipo diferentes). */
  signUpload(path: string, o: { mimeType: string; sizeBytes: number; sha256Hex: string; ttlSeconds: number }): Promise<SignedUrl>;
  /** Metadados do objeto realmente gravado (tamanho e SHA-256 calculados pelo armazenamento), ou null se ausente. */
  stat(path: string): Promise<ObjectInfo | null>;
  /** Primeiros `n` bytes (assinatura de tipo). null se ausente. */
  readHead(path: string, n: number): Promise<Buffer | null>;
  /**
   * Copia `from` para `to` (chave final, imutável: `to` nunca é sobrescrito), remove `from` e invalida toda URL de upload de `from`.
   * Idempotente: se `to` já existe e `from` não, devolve o resultado atual. false se nenhum dos dois existe.
   */
  promote(from: string, to: string): Promise<boolean>;
  /** Remove objeto final reprovado nas checagens (nunca chamado em versão aceita). */
  discard(path: string): Promise<void>;
  /** URL de download curta com `Content-Disposition: attachment`, `Content-Type: application/octet-stream` e `X-Content-Type-Options: nosniff` fixados na assinatura. */
  signDownload(path: string, ttlSeconds: number, o: DownloadOptions): Promise<SignedUrl>;
  /** Grava objeto escrito PELO SERVIDOR (ex.: arquivo do modelo .docx, já validado). Chave final: nunca sobrescreve. */
  write(path: string, bytes: Buffer): Promise<void>;
  /** Leitura de bytes para o worker (OCR). Só chamada após varredura limpa; null se ausente. */
  read(path: string): Promise<Buffer | null>;
}
export type ScanVerdict = 'clean' | 'infected' | 'error';
export interface MalwareScanner {
  scan(path: string): Promise<ScanVerdict>;
}
export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');
export const MALWARE_SCANNER = Symbol('MALWARE_SCANNER');
