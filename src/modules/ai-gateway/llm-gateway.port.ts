// LlmGateway (P-IA-1 ABERTA): SÓ a porta tipada. Nenhum provedor real nem chamada externa existe nesta fase.
// A implementação real só entra neste módulo (fronteira ARQ-MOD-*), após decisão da fundadora (PEND-F-*).
export interface LlmRequest {
  tenantId: string;
  purpose: string;
  promptRef: string;
  input: Record<string, unknown>;
  aiRunId: string;
}
export interface LlmResponse {
  aiRunId: string;
  output: Record<string, unknown>;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}
export interface LlmGateway {
  complete(req: LlmRequest): Promise<LlmResponse>;
}
export const LLM_GATEWAY = Symbol('LLM_GATEWAY');
