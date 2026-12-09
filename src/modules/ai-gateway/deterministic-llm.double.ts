import { createHash } from 'node:crypto';
import { LlmGateway, LlmRequest, LlmResponse } from './llm-gateway.port';

// Double determinístico para CI: saída = função pura do pedido; sem rede, sem relógio, sem aleatoriedade.
export class DeterministicLlmGateway implements LlmGateway {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  readonly calls: LlmRequest[] = [];
  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    const digest = createHash('sha256')
      .update(JSON.stringify([req.purpose, req.promptRef, req.input]))
      .digest('hex');
    return {
      aiRunId: req.aiRunId,
      output: { echo_digest: digest, draft: true },
      model: 'deterministic-double',
      usage: { inputTokens: JSON.stringify(req.input).length, outputTokens: 8 },
    };
  }
}
