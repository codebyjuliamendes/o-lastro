import { LlmGateway, LlmRequest, LlmResponse } from '../ai-gateway/llm-gateway.port';

export interface SummaryFact {
  id: string;
  factType: string;
  label: string;
  valueText: string | null;
  valueNumeric: string | null;
  valueDate: string | null;
}
const render = (f: SummaryFact) => f.valueText ?? f.valueNumeric ?? f.valueDate ?? '';
const SECTION: Record<string, string> = { party_qualification: 'parties', claim: 'claims', date: 'timeline', event: 'timeline' };
/**
 * DOUBLE determinístico do resumo (LlmGateway; sem rede). A "IA" só PROPÕE itens por seção; o CÓDIGO valida (fato conferido + texto reproduz o valor) e a citação
 * vem do fato, nunca da IA. `forcedItems` deixa o teste injetar item alucinado (fato inexistente/não conferido, valor trocado) e provar que é descartado.
 */
export class SummaryLlmDouble implements LlmGateway {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  readonly calls: LlmRequest[] = [];
  constructor(private readonly forcedItems: Array<Record<string, unknown>> = []) {}
  complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    const facts = (req.input['facts'] as SummaryFact[] | undefined) ?? [];
    const items = facts.map((f) => ({ section: SECTION[f.factType] ?? 'facts', factId: f.id, text: `${f.label}: ${render(f)}` }));
    const output = { items: [...items, ...this.forcedItems] };
    return Promise.resolve({
      aiRunId: req.aiRunId,
      output,
      model: 'summary-double',
      usage: { inputTokens: JSON.stringify(req.input).length, outputTokens: JSON.stringify(output).length },
    });
  }
}
export const SUMMARY_LLM = Symbol('SUMMARY_LLM');
