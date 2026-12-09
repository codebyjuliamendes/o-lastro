import { inflateRawSync } from 'node:zlib';

// Leitor mínimo de ZIP (.docx é ZIP), sem dependência. Defesas contra arquivo hostil: limite de entradas, de tamanho por entrada e total (zip bomb),
// sem criptografia, só métodos 0 (store) e 8 (deflate), sem caminho absoluto/`..`. Nunca executa nem extrai para disco.
export const ZIP_LIMITS = { maxEntries: 300, maxEntryBytes: 4_000_000, maxTotalBytes: 12_000_000 };
export class ZipError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export function readZip(buf: Buffer): Map<string, Buffer> {
  if (buf.length < 22) throw new ZipError('not_a_zip');
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not_a_zip');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  if (count > ZIP_LIMITS.maxEntries) throw new ZipError('too_many_entries');
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new ZipError('corrupt_zip');
    const flags = buf.readUInt16LE(off + 8);
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const usize = buf.readUInt32LE(off + 24);
    const nlen = buf.readUInt16LE(off + 28);
    const xlen = buf.readUInt16LE(off + 30);
    const clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.subarray(off + 46, off + 46 + nlen).toString('utf8');
    off += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.split('/').includes('..') || name.includes('\\')) throw new ZipError('unsafe_path');
    if (out.has(name)) throw new ZipError('corrupt_zip'); // nome duplicado: "último vence" esconderia conteúdo (checado ANTES de inflar)
    if (flags & 1) throw new ZipError('encrypted');
    if (usize > ZIP_LIMITS.maxEntryBytes) throw new ZipError('entry_too_large');
    total += usize;
    if (total > ZIP_LIMITS.maxTotalBytes) throw new ZipError('archive_too_large');
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw new ZipError('corrupt_zip');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    if (start + csize > buf.length) throw new ZipError('corrupt_zip');
    const raw = buf.subarray(start, start + csize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      try {
        data = inflateRawSync(raw, { maxOutputLength: ZIP_LIMITS.maxEntryBytes });
      } catch {
        throw new ZipError('corrupt_zip');
      }
    } else throw new ZipError('unsupported_method');
    if (data.length !== usize) throw new ZipError('corrupt_zip');
    out.set(name, data);
  }
  return out;
}
