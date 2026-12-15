/**
 * Porta LlmGateway (ADR-004) para um revisor SEMÂNTICO futuro. Nesta demonstração só existe o adaptador FAKE:
 * sem rede, sem provedor, sem credencial. Nenhuma checagem do revisor depende dele.
 *
 * Contrato (RI-1): o modelo só LÊ e PROPÕE. A interface NÃO tem método de aprovar, editar, assinar ou exportar:
 * não há ferramenta de efeito para o modelo chamar. Provedor sem ZDR vigente => 'needs_human' (REQ-IA-PRV-002),
 * nunca outro provedor em silêncio. Só dados sintéticos até a pendência P-IA-1 fechar.
 */

export const SEMANTIC_LABEL = 'Revisor semântico (IA): não habilitado nesta demonstração';

export interface SemanticReviewRequest {
  draftId: string;
  blocks: { id: string; heading: string; text: string }[];
}

export interface SemanticSuggestion {
  blockId: string;
  note: string;
}

export type GatewayStatus = 'not_enabled' | 'ok' | 'needs_human';

export interface SemanticReviewResult {
  status: GatewayStatus;
  suggestions: SemanticSuggestion[];
}

export interface LlmGateway {
  readonly providerId: string;
  readonly enabled: boolean;
  propose(req: SemanticReviewRequest): Promise<SemanticReviewResult>;
}

export class FakeLlmGateway implements LlmGateway {
  readonly providerId = 'fake-sem-rede';
  readonly enabled = false;
  async propose(_req: SemanticReviewRequest): Promise<SemanticReviewResult> {
    return { status: 'not_enabled', suggestions: [] };
  }
}

export const semanticGateway: LlmGateway = new FakeLlmGateway();
