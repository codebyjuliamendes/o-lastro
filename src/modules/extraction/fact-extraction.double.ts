import { LlmGateway, LlmRequest, LlmResponse } from '../ai-gateway/llm-gateway.port';

export interface ProposedFact {
  factType: string;
  label: string;
  valueText?: string;
  valueNumeric?: string;
  valueDate?: string;
  confidence: number;
  pageNo: number;
  quote: string;
  /** Possível prazo identificado (T3-024): vira SUGESTÃO pendente de decisão humana, nunca prazo. */
  deadlineHint?: string;
}
// DOUBLE de extração (LlmGateway): a "IA" só PROPÕE fatos com página e trecho; o código valida o trecho contra o texto do OCR (doc 06). Determinístico.
// `forced` permite ao teste injetar proposta alucinada (trecho inexistente) para provar que o código a descarta.
export class FactExtractionLlmDouble implements LlmGateway {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  readonly calls: LlmRequest[] = [];
  constructor(private readonly forced: ProposedFact[] = []) {}
  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    const pages = (req.input['pages'] as Array<{ pageNo: number; text: string }>) ?? [];
    const facts: ProposedFact[] = [...this.forced];
    for (const p of pages) {
      for (const m of p.text.matchAll(/Valor[^:\n]*:\s*(R\$\s*([\d.]+,\d{2}))/g)) {
        facts.push({
          factType: 'amount',
          label: 'valor',
          valueNumeric: m[2]!.replace(/\./g, '').replace(',', '.'),
          confidence: 0.9,
          pageNo: p.pageNo,
          quote: m[1]!,
        });
      }
      for (const m of p.text.matchAll(/Data[^:\n]*:\s*((\d{2})\/(\d{2})\/(\d{4}))/g)) {
        facts.push({ factType: 'date', label: 'data', valueDate: `${m[4]}-${m[3]}-${m[2]}`, confidence: 0.85, pageNo: p.pageNo, quote: m[1]! });
      }
      for (const m of p.text.matchAll(/Prazo[^:\n]*:\s*([^\n]+)/g)) {
        const q = m[1]!.trim();
        facts.push({ factType: 'event', label: 'prazo', valueText: q, confidence: 0.7, pageNo: p.pageNo, quote: q, deadlineHint: q });
      }
    }
    return {
      aiRunId: req.aiRunId,
      output: { facts },
      model: 'fact-extraction-double',
      usage: { inputTokens: pages.reduce((n, p) => n + p.text.length, 0), outputTokens: facts.length * 8 },
    };
  }
}
