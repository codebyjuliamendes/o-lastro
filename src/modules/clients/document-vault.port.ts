// Porta do cofre de documento de identificação (CPF/CNPJ). Cifra de envelope no app + HMAC por tenant para unicidade/busca (REQ-DAT-*; doc 07).
// A coluna do banco nunca recebe o valor em claro; a API devolve só os 4 últimos caracteres. Chaves vêm de segredo do ambiente (nunca de arquivo).
export type DocumentKind = 'cpf' | 'cnpj' | 'other';
export interface SealedDocument {
  ciphertext: Buffer;
  hmac: Buffer;
  /** Só para CPF/CNPJ; documento "other" (RG, passaporte...) nunca expõe sufixo (S5, PEND-V-75). */
  last4: string | null;
}
export interface DocumentVault extends TextVault {
  /** Normaliza, valida (DV de CPF/CNPJ) e sela. `column` ("tabela.coluna") entra no AAD: valor copiado para outra coluna/tenant não abre. Lança DocumentInvalidError se inválido. */
  seal(tenantId: string, kind: DocumentKind, raw: string, column?: string): SealedDocument;
  /** Abre o ciphertext (kid no cabeçalho; chaves anteriores por rotação). Lança se tenant/coluna/AAD ou chave não conferem. */
  open(tenantId: string, column: string, ciphertext: Buffer): string;
}
export interface TextVault {
  /** Cifra texto livre (ex.: endereço de canal, corpo de mensagem). `column` ("tabela.coluna") entra no AAD. NÃO normaliza nem valida. */
  sealText(tenantId: string, column: string, plain: string): Buffer;
  /** HMAC por tenant (pepper por tenant) com rótulo de domínio: igualdade/unicidade sem abrir o valor. */
  hmacText(tenantId: string, label: string, value: string): Buffer;
}
export class DocumentInvalidError extends Error {}
export const DOCUMENT_VAULT = Symbol('DOCUMENT_VAULT');
