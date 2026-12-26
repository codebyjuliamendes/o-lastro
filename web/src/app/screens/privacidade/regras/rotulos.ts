import { type RequestType, type RequestStatus, type Channel, type RetentionAction, type LegalBasis, type ConsentPurpose, type Severity, type IncidentStatus } from './tipos';

// ---------- rótulos ----------

export const TYPE_LABEL: Record<RequestType, string> = { acesso: 'Acesso', correcao: 'Correção', eliminacao: 'Eliminação', portabilidade: 'Portabilidade', revogacao: 'Revogação de consentimento' };
export const STATUS_LABEL: Record<RequestStatus, string> = { recebido: 'Recebido', em_analise: 'Em análise', aguardando_titular: 'Aguardando titular', atendido: 'Atendido', recusado: 'Recusado (com justificativa)' };
export const CHANNEL_LABEL: Record<Channel, string> = { portal: 'Portal', email: 'E-mail', whatsapp: 'WhatsApp', presencial: 'Presencial' };
export const ACTION_LABEL: Record<RetentionAction, string> = { eliminar: 'Eliminar', anonimizar: 'Anonimizar', revisar: 'Revisar manualmente', preservar: 'Preservar' };
export const BASIS_LABEL: Record<LegalBasis, string> = {
  execucao_contrato: 'Execução de contrato (a validar)',
  exercicio_regular_direitos: 'Exercício regular de direitos (a validar)',
  obrigacao_legal: 'Obrigação legal (a validar)',
  legitimo_interesse: 'Legítimo interesse (a validar)',
  consentimento: 'Consentimento',
};
export const PURPOSE_LABEL: Record<ConsentPurpose, string> = { whatsapp: 'Mensagens por WhatsApp', tratamento_dados: 'Tratamento de dados', ciencia_ia: 'Ciência sobre uso de IA' };
export const SEVERITY_LABEL: Record<Severity, string> = { baixo: 'Baixa', medio: 'Média', alto: 'Alta', critico: 'Crítica' };
export const INCIDENT_LABEL: Record<IncidentStatus, string> = { rascunho: 'Rascunho', avaliado: 'Avaliado', comunicado: 'Comunicado (registrado)', encerrado: 'Encerrado' };
export const ANON = 'anonimizado';
export const CPF_ANON = '***.***.***-**';
