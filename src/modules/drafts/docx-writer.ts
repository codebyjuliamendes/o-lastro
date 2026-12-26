import { crc32, deflateRawSync } from 'node:zlib';
import { DraftContent } from './draft-content';

// T4-011 (RI-3, ADR-012): .docx da versão APROVADA gerado por código a partir do modelo canônico em blocos, sem dependência nova
// (zlib do Node; decisão registrada em docs/PENDENCIAS.md PEND-V-101). DETERMINÍSTICO: mesma versão aprovada + mesmo modelo = mesmos bytes,
// logo o mesmo SHA-256 (definição PROPOSTA de "idêntico", PEND-B01): ZIP com data fixa, ordem fixa de entradas e deflate de nível fixo.
// Com modelo do escritório: todas as partes do modelo (estilos, cabeçalho, rodapé, numeração, relações) são copiadas byte a byte; só o corpo de
// word/document.xml é trocado pelos blocos, mantendo a seção (`w:sectPr`: margens e vínculos de cabeçalho/rodapé) do modelo.

export const DOCX_RENDERER = 'docx-writer@1';

export interface ApprovedRef {
  versionNo: number;
  /** SHA-256 (hex) do conteúdo canônico da versão aprovada (o mesmo gravado na aprovação) */
  contentSha256: string;
  approvalId: string;
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DOS_DATE = 0x0021; // 1980-01-01: data fixa (determinismo)
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '') // inválido em XML 1.0
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function paragraph(text: string): string {
  const runs = text
    .split(/\r?\n/)
    .map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`)
    .join('<w:br/>');
  return `<w:p><w:r>${runs}</w:r></w:p>`;
}

function bodyOf(content: DraftContent, ref: ApprovedRef): string {
  const ps = content.blocks.map((b) => paragraph(b.type === 'placeholder' ? `[PREENCHER: ${b.name}]` : b.text));
  // REQ-GOV-003: referência verificável à versão aprovada (versão, hash do conteúdo, aprovação)
  ps.push(paragraph(`Versão aprovada n.º ${ref.versionNo} · SHA-256 do conteúdo: ${ref.contentSha256} · Aprovação: ${ref.approvalId}`));
  return ps.join('');
}

const DEFAULT_SECT =
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';

/** Última `w:sectPr` do corpo do modelo (a seção do documento), ou null. */
function lastSectPr(doc: string): string | null {
  const end = doc.lastIndexOf('</w:sectPr>');
  if (end < 0) return null;
  const start = doc.lastIndexOf('<w:sectPr', end);
  return start < 0 ? null : doc.slice(start, end + '</w:sectPr>'.length);
}

function documentXml(content: DraftContent, ref: ApprovedRef, baseDoc: string | null): string {
  if (baseDoc) {
    const open = /<w:document\b[^>]*>/.exec(baseDoc);
    if (open) {
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${open[0]}<w:body>${bodyOf(content, ref)}${lastSectPr(baseDoc) ?? DEFAULT_SECT}</w:body></w:document>`;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body>${bodyOf(content, ref)}${DEFAULT_SECT}</w:body></w:document>`;
}

function minimalPackage(): Map<string, Buffer> {
  const m = new Map<string, Buffer>();
  m.set(
    '[Content_Types].xml',
    Buffer.from(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    ),
  );
  m.set(
    '_rels/.rels',
    Buffer.from(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
  );
  m.set(
    'word/_rels/document.xml.rels',
    Buffer.from(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ),
  );
  m.set(
    'word/styles.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`,
    ),
  );
  return m;
}

/** ZIP determinístico (deflate nível 9, data fixa, ordem: [Content_Types].xml primeiro e o resto por nome). */
function zip(files: Map<string, Buffer>): Buffer {
  const names = [...files.keys()].sort((a, b) => (a === '[Content_Types].xml' ? -1 : b === '[Content_Types].xml' ? 1 : a < b ? -1 : a > b ? 1 : 0));
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const name of names) {
    const raw = files.get(name)!;
    const body = deflateRawSync(raw, { level: 9 });
    const nm = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // nome em UTF-8
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE(off, 42);
    const local = Buffer.concat([lh, nm, body]);
    locals.push(local);
    central.push(Buffer.concat([ch, nm]));
    off += local.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

/**
 * Gera o .docx da versão aprovada. `base` = partes do modelo do escritório já lidas e conferidas pelo módulo templates (porta), ou ausente (pacote mínimo).
 * Função pura: não lê banco nem Storage.
 */
export function renderDocx(content: DraftContent, ref: ApprovedRef, base?: ReadonlyMap<string, Buffer>): Buffer {
  const files = new Map<string, Buffer>(base ?? minimalPackage());
  const baseDoc = base?.get('word/document.xml')?.toString('utf8') ?? null;
  files.set('word/document.xml', Buffer.from(documentXml(content, ref, baseDoc), 'utf8'));
  return zip(files);
}
