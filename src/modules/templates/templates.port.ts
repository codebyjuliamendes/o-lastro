import { Tx } from '../../shared/database';
import { RequestContext } from '../../shared/request-context';

// Porta pública do catálogo de modelos para a minuta (ARQ-MOD-001): a minuta nunca lê tabela de modelo diretamente.
export interface SkeletonVariable {
  key: string;
  label: string;
  type: string;
  isRequired: boolean;
  /** dica de preenchimento automático: SÓ a partir de fato CONFERIDO com citação (RI-2) */
  sourceFactType: string | null;
  aiInstruction: string | null;
}
export interface TemplateSkeleton {
  versionId: string;
  status: string;
  paragraphs: string[];
  variables: SkeletonVariable[];
}
export interface TemplateCatalog {
  /** esqueleto da versão (qualquer estado); null se não existe no tenant */
  skeleton(tx: Tx, tenantId: string, versionId: string): Promise<TemplateSkeleton | null>;
  /** esqueleto da versão vinculada à minuta, ou null (minuta em branco) */
  skeletonOfDraft(tx: Tx, tenantId: string, draftId: string): Promise<TemplateSkeleton | null>;
  /** vincula a minuta a versão HOMOLOGADA (o banco recusa se não for; RI-1/US-13-03) */
  linkDraft(tx: Tx, ctx: RequestContext, draftId: string, versionId: string): Promise<void>;
  /**
   * T4-011: partes do .docx do modelo vinculado à minuta (lidas do Storage e conferidas contra o SHA-256 gravado na versão do modelo), ou null se a minuta
   * não tem modelo. Arquivo ausente/adulterado = ProblemError 409 (nunca exporta com modelo divergente do homologado).
   */
  packageOfDraft(tx: Tx, tenantId: string, draftId: string): Promise<{ versionId: string; parts: Map<string, Buffer> } | null>;
}
export const TEMPLATE_CATALOG = Symbol('TEMPLATE_CATALOG');

export interface ResolvedVariable {
  /** texto que entra na minuta (valor do fato conferido) */
  text: string;
  /** fatos conferidos que fundamentam o valor (RI-2); ausente = valor humano */
  factIds?: string[];
}
const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;
type Block =
  | { type: 'text'; id: string; text: string }
  | { type: 'assertion'; id: string; text: string; factIds: string[] }
  | { type: 'placeholder'; id: string; name: string; hint?: string };

/**
 * Esqueleto -> blocos da minuta. Um bloco por trecho: texto fixo do modelo = `text`; variável resolvida de FATO = `assertion` (com fact_id); variável sem valor =
 * `placeholder` (lacuna). Ids estáveis `p<i>.s<j>` (parágrafo/segmento) e `p<i>.v.<chave>`, únicos por construção.
 */
export function buildSkeletonBlocks(s: Pick<TemplateSkeleton, 'paragraphs' | 'variables'>, resolved: Map<string, ResolvedVariable>): Block[] {
  const vars = new Map(s.variables.map((v) => [v.key, v]));
  const blocks: Block[] = [];
  s.paragraphs.forEach((p, i) => {
    let last = 0;
    let seg = 0;
    let vn = 0;
    const pushText = (t: string) => {
      if (t.trim()) blocks.push({ type: 'text', id: `p${i}.s${seg++}`, text: t });
    };
    for (const m of p.matchAll(TOKEN)) {
      pushText(p.slice(last, m.index));
      last = m.index + m[0].length;
      const key = (m[1] ?? '').split(':')[0]!.trim();
      const v = vars.get(key);
      if (!v) continue;
      const r = resolved.get(key);
      const id = `p${i}.v${vn++}.${key}`;
      if (r && r.factIds?.length) blocks.push({ type: 'assertion', id, text: r.text, factIds: r.factIds });
      else if (r) blocks.push({ type: 'text', id, text: r.text });
      else
        blocks.push({ type: 'placeholder', id, name: key, ...(v.aiInstruction ? { hint: v.aiInstruction.slice(0, 500) } : { hint: v.label.slice(0, 500) }) });
    }
    pushText(p.slice(last));
  });
  return blocks.length ? blocks : [{ type: 'placeholder', id: 'p0.v0.conteudo', name: 'conteudo' }];
}
