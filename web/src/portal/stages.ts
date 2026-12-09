import type { CaseStage } from './api/types';

/** Ordem = ordem do enum CaseStage no contrato (a API é a fonte; o front só apresenta). */
export const STAGE_ORDER: readonly CaseStage[] = [
  'intake',
  'awaiting_documents',
  'document_analysis',
  'legal_analysis',
  'drafting',
  'professional_review',
  'ready_to_file',
  'filed',
  'monitoring',
  'closed',
];

/** Rótulos ao cliente: PROVISÓRIOS (Figma 31:162; VERIFICAR MSG, PEND-V-100). Mapeamento 1:1 por posição. */
export const STAGE_LABEL: Record<CaseStage, string> = {
  intake: 'Recebido',
  awaiting_documents: 'Aguardando documentos',
  document_analysis: 'Análise dos documentos',
  legal_analysis: 'Análise jurídica',
  drafting: 'Elaboração',
  professional_review: 'Revisão do advogado',
  ready_to_file: 'Pronto para protocolo',
  filed: 'Protocolado',
  monitoring: 'Acompanhamento',
  closed: 'Encerrado',
};

/** Etapa desconhecida (API evoluiu): não quebra a tela. */
export function stageLabel(stage: string): string {
  return (STAGE_LABEL as Record<string, string>)[stage] ?? 'Em andamento';
}
