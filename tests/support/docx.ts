import { deflateRawSync } from 'node:zlib';

// Gerador de .docx SINTÉTICO para testes (zip com deflate + crc32 próprio). Não usa dado real.
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Buffer): number => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

export function zip(files: Record<string, Buffer | string>, opts: { method?: 0 | 8 } = {}): Buffer {
  const method = opts.method ?? 8;
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [name, data] of Object.entries(files)) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const nm = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc32(raw), 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nm.length, 26);
    const local = Buffer.concat([lh, nm, body]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc32(raw), 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(Buffer.concat([ch, nm]));
    locals.push(local);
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

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export interface DocxOpts {
  paragraphs: string[];
  header?: boolean;
  footer?: boolean;
  margins?: boolean;
  styles?: boolean;
  numbering?: boolean;
  macro?: boolean;
  externalLink?: boolean;
  /** corpo bruto de word/document.xml (testes de XML hostil) */
  rawBody?: string;
  extraFiles?: Record<string, string>;
}
/** .docx mínimo e válido (fidelidade OK por padrão). */
export function makeDocx(o: DocxOpts): Buffer {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const body = o.paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('');
  const sect = `<w:sectPr>${o.margins === false ? '' : '<w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/>'}</w:sectPr>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${o.rawBody ?? body + sect}</w:body></w:document>`,
  };
  if (o.styles !== false)
    files['word/styles.xml'] =
      `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  if (o.header) files['word/header1.xml'] = `<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>Cabeçalho sintético</w:t></w:r></w:p></w:hdr>`;
  if (o.footer) files['word/footer1.xml'] = `<?xml version="1.0"?><w:ftr ${W}><w:p><w:r><w:t>Rodapé sintético</w:t></w:r></w:p></w:ftr>`;
  if (o.numbering) files['word/numbering.xml'] = `<?xml version="1.0"?><w:numbering ${W}/>`;
  if (o.macro) files['word/vbaProject.bin'] = 'MACRO';
  if (o.externalLink)
    files['word/_rels/document.xml.rels'] =
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="http://exemplo.invalid/x.dotm" TargetMode="External"/></Relationships>`;
  return zip({ ...files, ...(o.extraFiles ?? {}) });
}
