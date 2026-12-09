// EP-REQ-009: modelos de solicitação por tipo de ação. SEM tabela no modelo (lacuna: checklist_template_items é o mais próximo, doc 04).
// Catálogo ESTÁTICO e GENÉRICO (sem conteúdo jurídico específico por ação: isso é decisão da fundadora/escritório, PEND-V-77). Dados sintéticos.
export interface RequestTemplate {
  id: string;
  demandType: string;
  name: string;
  items: Array<{ docType: string; name: string; isRequired: boolean; instructions: string | null }>;
}
export const REQUEST_TEMPLATES: readonly RequestTemplate[] = [
  {
    id: 'tpl-identificacao-basica',
    demandType: 'generic',
    name: 'Identificação básica',
    items: [
      { docType: 'identity', name: 'Documento de identificação com foto', isRequired: true, instructions: 'Frente e verso, legível.' },
      { docType: 'proof_of_address', name: 'Comprovante de endereço', isRequired: true, instructions: 'Emitido nos últimos 90 dias.' },
    ],
  },
  {
    id: 'tpl-procuracao-e-contrato',
    demandType: 'generic',
    name: 'Procuração e contrato assinados',
    items: [
      { docType: 'power_of_attorney', name: 'Procuração assinada', isRequired: true, instructions: null },
      { docType: 'service_contract', name: 'Contrato de prestação de serviços assinado', isRequired: false, instructions: null },
    ],
  },
];
