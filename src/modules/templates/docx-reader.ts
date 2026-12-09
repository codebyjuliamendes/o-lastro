import { readZip, ZipError } from './zip';

// Leitor de .docx (OOXML) por CÓDIGO: variáveis `{{chave}}` ou `{{chave:tipo}}`, esqueleto de parágrafos e facetas de fidelidade (T4-001/T4-002).
// Não executa nada: não abre macros, não segue links externos. Relatório = metadados do MODELO do escritório (não é dado de cliente), mas não carrega o arquivo.
export type VariableType = 'text' | 'date' | 'money' | 'number' | 'party' | 'list' | 'ai_block';
const TYPES: readonly string[] = ['text', 'date', 'money', 'number', 'party', 'list', 'ai_block'];
export interface DocxVariable {
  key: string;
  type: VariableType;
  occurrences: number;
}
export interface DocxFidelity {
  ok: boolean;
  headers: number;
  footers: number;
  margins: { top: number; right: number; bottom: number; left: number } | null;
  styles: number;
  numbering: boolean;
  sections: number;
  issues: string[];
  /** não reprovam a fidelidade, mas ficam visíveis ao homologador (ex.: hiperlink externo) */
  warnings: string[];
}
export interface DocxReport {
  variables: DocxVariable[];
  paragraphs: string[];
  fidelity: DocxFidelity;
}
export class DocxError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// Varredura LINEAR (indexOf; cada posição é visitada uma vez): nada de regex com `[\s\S]*?` sobre XML hostil (B1, security-reviewer).
const MAX_DOC_XML = 1_000_000;
const MAX_P_TAGS = 20_000;
const decodeXml = (s: string): string =>
  s.replace(/&(lt|gt|quot|apos|amp|#\d{1,8}|#x[0-9a-fA-F]{1,6});/g, (_m, e: string) => {
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    if (e === 'amp') return '&';
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    if (!Number.isInteger(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0)
      throw new DocxError('invalid_entity', 'Entidade numérica inválida no documento');
    return String.fromCodePoint(cp);
  });
const isNameEnd = (c: string | undefined): boolean => c === undefined || c === '>' || c === '/' || c === ' ' || c === '\t' || c === '\n' || c === '\r';
/** Fim do marcador de abertura que começa em `i` (posição do `>`), ou -1. */
const tagEnd = (xml: string, i: number): number => xml.indexOf('>', i);
/** Texto de um parágrafo: runs `<w:t>`, tabulação e quebra. */
function paragraphText(xml: string): string {
  let out = '';
  let pos = 0;
  while (pos < xml.length) {
    const i = xml.indexOf('<w:', pos);
    if (i < 0) break;
    let j = i + 3;
    while (j < xml.length && /[A-Za-z]/.test(xml[j]!)) j++;
    const name = xml.slice(i + 3, j);
    const gt = tagEnd(xml, j);
    if (gt < 0) break;
    pos = gt + 1;
    if (name === 'tab' || name === 'br') out += ' ';
    else if (name === 't' && xml[gt - 1] !== '/') {
      const close = xml.indexOf('</w:t>', pos);
      if (close < 0) break;
      out += decodeXml(xml.slice(pos, close));
      pos = close + 6;
    }
  }
  return out;
}
/** Parágrafos `<w:p>...</w:p>` (não aninhados; `<w:pPr>` e afins não contam). */
function splitParagraphs(doc: string): string[] {
  const out: string[] = [];
  let pos = 0;
  let tags = 0;
  while (pos < doc.length) {
    const i = doc.indexOf('<w:p', pos);
    if (i < 0) break;
    if (++tags > MAX_P_TAGS) throw new DocxError('too_many_paragraphs', 'Modelo com parágrafos demais');
    const c = doc[i + 4];
    if (!isNameEnd(c)) {
      pos = i + 4;
      continue;
    }
    const gt = tagEnd(doc, i);
    if (gt < 0) break;
    if (doc[gt - 1] === '/') {
      pos = gt + 1;
      continue;
    }
    const close = doc.indexOf('</w:p>', gt);
    if (close < 0) break;
    out.push(paragraphText(doc.slice(gt + 1, close)));
    pos = close + 6;
  }
  return out;
}
/** Variáveis `{{chave[:tipo]}}` por indexOf (sem regex lazy quadrática). */
function tokens(p: string): string[] {
  const out: string[] = [];
  let pos = 0;
  while (out.length < 1000) {
    const a = p.indexOf('{{', pos);
    if (a < 0) break;
    const b = p.indexOf('}}', a + 2);
    if (b < 0) break;
    const inner = p.slice(a + 2, b);
    if (inner.includes('{') || inner.includes('}')) {
      // S9: pula até a ÚLTIMA `{` do trecho (nenhum `{{` válido começa antes dela): linear mesmo em `{{{{{...}}`
      pos = a + 1 + Math.max(0, inner.lastIndexOf('{'));
      continue;
    }
    out.push(inner.trim());
    pos = b + 2;
  }
  return out;
}
/** Atributos de um elemento `<Relationship ...>` tolerando aspas simples/duplas e qualquer ordem. */
function relationships(xml: string): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  let pos = 0;
  while (out.length < 2000) {
    const i = xml.indexOf('<Relationship', pos);
    if (i < 0) break;
    const gt = xml.indexOf('>', i);
    if (gt < 0) break;
    pos = gt + 1;
    if (!isNameEnd(xml[i + 13])) continue;
    const attrs: Record<string, string> = {};
    for (const m of xml.slice(i + 13, gt).matchAll(/([A-Za-z:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? '';
    out.push(attrs);
  }
  return out;
}
export const KEY_RE = /^[a-z][a-z0-9_.]{0,60}$/;

export function readDocx(bytes: Buffer): DocxReport {
  let files: Map<string, Buffer>;
  try {
    files = readZip(bytes);
  } catch (e) {
    throw new DocxError(e instanceof ZipError ? e.code : 'invalid_docx', 'Arquivo não é um .docx válido');
  }
  const ct = files.get('[Content_Types].xml')?.toString('utf8') ?? '';
  const doc = files.get('word/document.xml')?.toString('utf8');
  if (!doc || !ct.includes('wordprocessingml')) throw new DocxError('invalid_docx', 'Arquivo não é um .docx válido');
  if ([...files.keys()].some((k) => /vbaProject\.bin$|\.docm$/i.test(k)) || /macroEnabled/i.test(ct))
    throw new DocxError('macro_not_allowed', 'Modelo com macro não é aceito');

  const issues: string[] = [];
  const warnings: string[] = [];
  if (doc.length > MAX_DOC_XML) throw new DocxError('document_too_large', 'document.xml acima de 1 MB');
  const paragraphs = splitParagraphs(doc).filter((t) => t.trim().length > 0);
  if (paragraphs.length === 0) issues.push('documento_vazio');
  if (paragraphs.length > 2000) throw new DocxError('too_many_paragraphs', 'Modelo com parágrafos demais (máx. 2000)');
  const vars = new Map<string, DocxVariable>();
  for (const p of paragraphs) {
    if (p.length > 5000) throw new DocxError('paragraph_too_long', 'Parágrafo do modelo acima de 5000 caracteres');
    for (const raw of tokens(p)) {
      const [k = '', t = 'text'] = raw.split(':').map((x) => x.trim());
      if (!KEY_RE.test(k) || !TYPES.includes(t)) {
        issues.push(`variavel_invalida:${raw.slice(0, 40)}`);
        continue;
      }
      const cur = vars.get(k);
      if (cur && cur.type !== t) issues.push(`variavel_tipo_conflitante:${k}`);
      else vars.set(k, { key: k, type: t as VariableType, occurrences: (cur?.occurrences ?? 0) + 1 });
    }
  }
  if (vars.size > 200) throw new DocxError('too_many_variables', 'Modelo com variáveis demais (máx. 200)');

  const names = [...files.keys()];
  const headers = names.filter((n) => /^word\/header\d*\.xml$/.test(n)).length;
  const footers = names.filter((n) => /^word\/footer\d*\.xml$/.test(n)).length;
  const mar = /<w:pgMar\b([^>]*)\/?>/.exec(doc);
  const g = (a: string) => {
    const x = new RegExp(`w:${a}="(-?\\d+)"`).exec(mar?.[1] ?? '');
    return x ? Number(x[1]) : NaN;
  };
  const margins = mar ? { top: g('top'), right: g('right'), bottom: g('bottom'), left: g('left') } : null;
  if (!margins || Object.values(margins).some((v) => !Number.isFinite(v))) issues.push('margens_ausentes');
  const styles = (
    files
      .get('word/styles.xml')
      ?.toString('utf8')
      .match(/<w:style\b/g) ?? []
  ).length;
  if (styles === 0) issues.push('estilos_ausentes');
  // S5: cada Relationship é lida por atributo (aspas simples/duplas, qualquer ordem). Externo que não é hiperlink = vínculo externo; hiperlink externo = sinalizado.
  for (const [k, v] of files)
    if (k.endsWith('.rels'))
      for (const r of relationships(v.toString('utf8')))
        if ((r['targetmode'] ?? '').toLowerCase() === 'external')
          (/\/hyperlink$/i.test(r['type'] ?? '') ? warnings : issues).push(/\/hyperlink$/i.test(r['type'] ?? '') ? 'hiperlink_externo' : 'vinculo_externo');
  if (names.some((n) => /^word\/(embeddings|activeX)\//i.test(n))) issues.push('objeto_embutido');
  const low = doc.toLowerCase();
  if (low.includes('w:altchunk')) issues.push('conteudo_externo');
  if (/includetext|includepicture|ddeauto|\bdde\b/.test(low)) issues.push('campo_externo');
  const uniq = [...new Set(issues)];
  issues.length = 0;
  // teto: documento hostil não infla a resposta (e a linha gravada) com milhares de achados
  issues.push(...(uniq.length > 50 ? [...uniq.slice(0, 50), 'issues_truncadas'] : uniq));
  const fidelity: DocxFidelity = {
    ok: issues.length === 0,
    headers,
    footers,
    margins: margins && Object.values(margins).every((v) => Number.isFinite(v)) ? margins : null,
    styles,
    numbering: files.has('word/numbering.xml'),
    sections: (doc.match(/<w:sectPr\b/g) ?? []).length,
    issues,
    warnings: [...new Set(warnings)],
  };
  return { variables: [...vars.values()], paragraphs, fidelity };
}
