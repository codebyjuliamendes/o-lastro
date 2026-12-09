// Assinatura de tipo (magic bytes) e cabeçalho de download seguro. Funções puras (S2, PEND-V-75). O MIME declarado só vale se os primeiros bytes o confirmam.
const startsWith = (b: Buffer, sig: number[]): boolean => b.length >= sig.length && sig.every((x, i) => b[i] === x);

export function matchesDeclaredMime(head: Buffer, mime: string): boolean {
  switch (mime) {
    case 'application/pdf':
      return startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case 'image/png':
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(head, [0xff, 0xd8, 0xff]);
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return startsWith(head, [0x50, 0x4b, 0x03, 0x04]); // contêiner ZIP (OOXML)
    case 'text/plain':
      return head.length > 0 && !head.includes(0x00);
    default:
      return false;
  }
}

/** Nome de arquivo aceito: sem controle, separador de caminho, controle bidirecional (U+202A-202E, U+2066-2069), U+FEFF, nem só pontos/espaços. */
export function isSafeFileName(v: string): boolean {
  if (/[\\/\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f\ufeff]/.test(v)) return false;
  return !/^[.\s]*$/.test(v) && !/[.\s]$/.test(v);
}

/** `Content-Disposition: attachment` com `filename` ASCII de reserva e `filename*` UTF-8 percent-encoded (RFC 6266/5987). Nunca `inline`. */
export function contentDisposition(fileName: string): string {
  const ascii =
    fileName
      .normalize('NFKD')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/["\;%]/g, '_')
      .trim() || 'arquivo';
  const star = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${star}`;
}
