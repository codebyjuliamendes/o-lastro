import { Tx } from '../../shared/database';
import { LlmGateway } from './llm-gateway.port';

export type AiTaskPurpose = 'summary' | 'draft_generation' | 'review' | 'quality_check';
export interface AiTask {
  tenantId: string;
  caseId: string;
  purpose: AiTaskPurpose;
  /** `nome@versao` do prompt (modelo fixado: sem alias móvel; P-IA-1 aberta) */
  promptRef: string;
  input: Record<string, unknown>;
  /** manifesto SEM conteúdo (IDs/contagens), gravado no ledger (REQ-DAT-022) */
  manifest: Record<string, unknown>;
  /** quem pediu (membership humano da operação); null quando disparado por regra do sistema */
  requestedBy?: string | null;
}
export type AiTaskResult = { ok: true; runId: string; output: Record<string, unknown>; model: string } | { ok: false; runId: string; reason: string };
/**
 * Execução de tarefa de IA no WORKER (ator system; RI-1): ZDR/modelo fixado (T3-001) -> LLM por porta -> ledger sem conteúdo (T3-002/013) -> metering.
 * Sem ZDR aprovado o provedor NÃO é chamado: registro `failed needs_human_*` e evento `ai_run.failed` (PRECISA_HUMANO). Nunca decide nada.
 */
export interface AiTaskRunner {
  run(tx: Tx, llm: LlmGateway, t: AiTask): Promise<AiTaskResult>;
}
export const AI_TASK_RUNNER = Symbol('AI_TASK_RUNNER');
