import { z } from 'zod';

// Modelo canônico de minuta em BLOCOS (ADR-012; REQ-IA-MIN-001/014). Três tipos de conteúdo com garantia diferente:
//  - text: texto fixo/narrativo SEM afirmação factual; - assertion: afirmação factual, OBRIGA fato com citação documento+página (RI-2);
//  - legal_citation: lei/jurisprudência, OBRIGA resultado do verificador (verificada ou marcada sem fonte); - placeholder: lacuna `[PREENCHER]`.
const Id = z.string().min(1).max(100);
const BlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), id: Id, text: z.string().max(20000) }),
  z.object({ type: z.literal('assertion'), id: Id, text: z.string().min(1).max(20000), factIds: z.array(z.uuid()).min(1).max(20) }),
  z.object({
    type: z.literal('legal_citation'),
    id: Id,
    text: z.string().max(20000),
    citation: z.object({ kind: z.enum(['statute', 'precedent']), reference: z.string().trim().min(3).max(500) }),
  }),
  z.object({ type: z.literal('placeholder'), id: Id, name: z.string().min(1).max(100), hint: z.string().max(500).optional() }),
]);
export const DraftContentSchema = z
  .object({ blocks: z.array(BlockSchema).min(1).max(500) })
  .refine((c) => new Set(c.blocks.map((b) => b.id)).size === c.blocks.length, { message: 'ids de bloco devem ser únicos', path: ['blocks'] })
  // S1 (PEND-V-92): teto de citações jurídicas por versão (cada uma vira consulta à fonte e veredito gravado)
  .refine((c) => c.blocks.filter((b) => b.type === 'legal_citation').length <= MAX_LEGAL_CITATIONS, {
    message: 'too_many_citations',
    path: ['blocks'],
  });
export const MAX_LEGAL_CITATIONS = 50;
export type DraftContent = z.infer<typeof DraftContentSchema>;
export type DraftBlock = DraftContent['blocks'][number];

/** B1/RI-2: texto FIXO que a IA pode emitir em bloco `text` (lista fechada). Qualquer outro texto proposto pela IA vira placeholder. */
export const AI_TEXT_ALLOWLIST: readonly string[] = ['MINUTA (RASCUNHO PARA REVISÃO HUMANA)'];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** O texto do bloco de citação jurídica contém a forma canônica devolvida pela fonte? (comparação por CÓDIGO) */
export const citationTextShows = (text: string, canonical: string): boolean => norm(text).includes(norm(canonical));

/** S4: parâmetros de geração em schema FECHADO (enum/limites); nenhum texto livre chega ao prompt nem ao outbox. */
export const DirectivesSchema = z
  .object({
    tone: z.enum(['formal', 'neutral']).optional(),
    language: z.literal('pt-BR').optional(),
    sections: z
      .array(z.enum(['facts', 'parties', 'claims', 'inventory', 'timeline', 'pending']))
      .max(6)
      .optional(),
    maxBlocks: z.number().int().min(1).max(200).optional(),
  })
  .strict();
export type Directives = z.infer<typeof DirectivesSchema>;

export { textShowsFactValue, type FactValue } from '../../shared/fact-text';
