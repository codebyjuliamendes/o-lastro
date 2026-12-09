import { LlmGateway, LlmRequest, LlmResponse } from '../ai-gateway/llm-gateway.port';

export interface GenFact {
  id: string;
  factType: string;
  label: string;
  valueText: string | null;
  valueNumeric: string | null;
  valueDate: string | null;
}
const render = (f: GenFact) => f.valueText ?? f.valueNumeric ?? f.valueDate ?? '';
/**
 * DOUBLE determinístico de geração de minuta e de revisão assistiva (LlmGateway; sem rede, sem segredo). A "IA" PROPÕE blocos; o CÓDIGO valida (fonte, valor, citação).
 * `forcedBlocks`/`forcedContradictions` deixam o teste injetar saída alucinada (afirmação sem fato, citação jurídica inexistente) e provar que o código a barra.
 */
export class DraftingLlmDouble implements LlmGateway {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  readonly calls: LlmRequest[] = [];
  constructor(
    private readonly forcedBlocks: Array<Record<string, unknown>> = [],
    private readonly forcedContradictions: Array<{ anchor: string | null; message: string }> = [],
  ) {}
  complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    const facts = (req.input['facts'] as GenFact[] | undefined) ?? [];
    let output: Record<string, unknown>;
    if (req.purpose === 'draft_generation') {
      const blocks: Array<Record<string, unknown>> = [{ type: 'text', id: 't-0', text: 'MINUTA (RASCUNHO PARA REVISÃO HUMANA)' }];
      facts.forEach((f, i) => blocks.push({ type: 'assertion', id: `a-${i + 1}`, text: `${f.label}: ${render(f)}`, factIds: [f.id] }));
      output = { blocks: [...blocks, ...this.forcedBlocks] };
    } else if (req.purpose === 'review') {
      output = { contradictions: this.forcedContradictions };
    } else output = {};
    return Promise.resolve({
      aiRunId: req.aiRunId,
      output,
      model: 'drafting-double',
      usage: { inputTokens: JSON.stringify(req.input).length, outputTokens: JSON.stringify(output).length },
    });
  }
}
export const DRAFTING_LLM = Symbol('DRAFTING_LLM');
