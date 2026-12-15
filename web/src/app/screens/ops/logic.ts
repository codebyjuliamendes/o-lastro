import { verifyAuditChain } from '../../domain/rules';
import type { AppState, CaseStage, Role } from '../../domain/types';

/**
 * Lógica pura do console da plataforma (PAP-OPS). REGRA (doc 09 §11.2): o operador NÃO acessa conteúdo de clientes.
 * Nada aqui devolve título de caso, nome de cliente, documento, campo extraído ou minuta: só contagens e saúde.
 */

export const ROLE_LABEL: Record<Role, string> = { adm: 'Administração', adv: 'Advogado', apo: 'Apoio', ops: 'Plataforma' };

export const STAGE_ORDER: CaseStage[] = ['intake', 'awaiting_documents', 'document_analysis', 'legal_analysis', 'drafting', 'professional_review', 'ready_to_file', 'closed'];

export const STAGE_LABEL: Record<CaseStage, string> = {
  intake: 'Atendimento inicial',
  awaiting_documents: 'Aguardando documentos',
  document_analysis: 'Análise dos documentos',
  legal_analysis: 'Análise jurídica',
  drafting: 'Redação da minuta',
  professional_review: 'Revisão do advogado',
  ready_to_file: 'Pronto para protocolo',
  closed: 'Encerrado',
};

export interface TenantOverview {
  tenantName: string;
  planText: string;
  membersByRole: { role: Role; label: string; count: number }[];
  casesByStage: { stage: CaseStage; label: string; count: number }[];
  totalCases: number;
  auditEvents: number;
  /** null = cadeia íntegra; número = seq do primeiro elo quebrado. */
  auditBrokenSeq: number | null;
  enabledTemplates: number;
  totalTemplates: number;
}

export function tenantOverview(state: AppState): TenantOverview {
  const roles: Role[] = ['adm', 'adv', 'apo', 'ops'];
  return {
    tenantName: state.tenant.name,
    planText: 'Plano de demonstração (texto sintético) · estado: em implantação assistida',
    membersByRole: roles.map((role) => ({ role, label: ROLE_LABEL[role], count: state.members.filter((m) => m.role === role && m.active).length })),
    casesByStage: STAGE_ORDER.map((stage) => ({ stage, label: STAGE_LABEL[stage], count: state.cases.filter((c) => c.stage === stage).length })),
    totalCases: state.cases.length,
    auditEvents: state.audit.length,
    auditBrokenSeq: verifyAuditChain(state.audit),
    enabledTemplates: state.tenant.enabledTemplateIds.length,
    totalTemplates: state.templates.length,
  };
}

// ---------- tipos de caso do escritório ----------

export interface TemplateRow {
  id: string;
  specialty: string;
  name: string;
  checklistCount: number;
  requiredCount: number;
  expectedFields: string[];
}

export function templateRows(state: AppState): TemplateRow[] {
  return state.templates.map((t) => ({
    id: t.id,
    specialty: state.specialties.find((s) => s.id === t.specialtyId)?.name ?? 'Sem especialidade',
    name: t.name,
    checklistCount: t.checklist.length,
    requiredCount: t.checklist.filter((i) => i.isRequired).length,
    expectedFields: [...new Set(t.checklist.flatMap((i) => i.expectedFields))],
  }));
}

/** Efeito, para o escritório, da seleção feita pela plataforma. Não há classificação por IA nesta versão. */
export function effectOfSelection(count: number): string {
  if (count <= 0) return 'Nenhum tipo habilitado: o escritório não conseguirá criar casos. Habilite ao menos um tipo antes de entregar o acesso.';
  if (count === 1) return 'Com um único tipo habilitado, o tipo vem fixo na criação de casos: o advogado não escolhe.';
  return 'Com vários tipos habilitados, o advogado escolhe o tipo na criação de casos.';
}

export const NO_AI_CLASSIFICATION_NOTE = 'Nesta versão não há classificação do tipo de caso por IA: o tipo é fixo (um só habilitado) ou escolhido por uma pessoa.';

export function sameSelection(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
}

// ---------- acesso emergencial (TLA-OPS-002) ----------

export const EMERGENCY_HOURS = [1, 4, 24] as const;
export const EMERGENCY_MIN_JUSTIFICATION = 30;

export interface EmergencyRequest {
  id: string;
  at: string;
  justification: string;
  hours: number;
}

/** Devolve a mensagem de erro, ou null se o pedido é válido. */
export function validateEmergency(justification: string, hours: number): string | null {
  if (justification.trim().length < EMERGENCY_MIN_JUSTIFICATION) return `Escreva a justificativa com pelo menos ${EMERGENCY_MIN_JUSTIFICATION} caracteres: o escritório e a trilha de auditoria vão ler este texto.`;
  if (!(EMERGENCY_HOURS as readonly number[]).includes(hours)) return 'Escolha um prazo de acesso entre as opções oferecidas.';
  return null;
}

// ---------- implantação (TLA-OPS-006) ----------

export interface RolloutItem {
  id: string;
  /** Faixa de dias do roteiro (doc 01 §11, HP-06: prazo a medir). */
  days: string;
  step: string;
  deliverable: string;
  owner: string;
}

export const ROLLOUT: RolloutItem[] = [
  { id: 'IMP-01', days: 'Dia 1', step: 'Diagnóstico', deliverable: 'Lista de gargalos, áreas de atuação e sistemas atuais', owner: 'Implantação (plataforma)' },
  { id: 'IMP-02', days: 'Dia 1', step: 'Contratação e criação do escritório', deliverable: 'Contratos de licença e de implantação separados; escritório criado', owner: 'Implantação (plataforma)' },
  { id: 'TIPOS', days: 'Dias 1 a 2', step: 'Definir os tipos de caso habilitados', deliverable: 'Tipos habilitados definidos pela plataforma antes de entregar o acesso', owner: 'Implantação (plataforma)' },
  { id: 'IMP-03', days: 'Dias 1 a 10', step: 'Mapeamento e parametrização', deliverable: 'Especialidades, fluxos, listas de documentos, permissões e política de IA', owner: 'Administração do escritório' },
  { id: 'IMP-09', days: 'Dias 1 a 10', step: 'Texto de ciência de IA ao cliente', deliverable: 'Texto configurado e fluxo de ciência do cliente (texto jurídico a validar)', owner: 'Administração do escritório' },
  { id: 'IMP-05', days: 'Dias 1 a 10', step: 'Homologação do WhatsApp', deliverable: 'Conta oficial conectada; modelos de mensagem submetidos e aprovados', owner: 'Implantação (plataforma)' },
  { id: 'IMP-04', days: 'Dias 3 a 10', step: 'Conversão dos modelos .docx', deliverable: 'Modelos com variáveis e teste de fidelidade por modelo', owner: 'Implantação (plataforma)' },
  { id: 'IMP-06', days: 'Até o dia 21', step: 'Migração da carteira (Premium Setup)', deliverable: 'Importação com validação e relatório de divergências', owner: 'Implantação (plataforma)' },
  { id: 'IMP-07', days: 'Dias 11 a 14', step: 'Treinamento prático e go-live', deliverable: 'Sócios e advogados cadastram os primeiros casos reais', owner: 'Advogados do escritório' },
  { id: 'IMP-08', days: 'Semanas 1 a 4 após o go-live', step: 'Acompanhamento do go-live', deliverable: 'Revisão de uso e correção de configuração', owner: 'Implantação (plataforma)' },
  { id: 'IMP-10', days: 'Após a semana 4', step: 'Transição para sustentação', deliverable: 'Suporte e revisão trimestral de indicadores', owner: 'Suporte (plataforma)' },
];

export function rolloutProgress(done: ReadonlySet<string>): { done: number; total: number; percent: number } {
  const n = ROLLOUT.filter((i) => done.has(i.id)).length;
  return { done: n, total: ROLLOUT.length, percent: Math.round((n / ROLLOUT.length) * 100) };
}

// ---------- filas (TLA-OPS-003): estados sintéticos, sem conteúdo ----------

export interface QueueRow {
  tenant: string;
  queue: 'OCR' | 'Extração';
  waiting: number;
  running: number;
  failed: number;
  deadLetter: number;
  oldestWaitMinutes: number;
}

export type QueueHealth = 'ok' | 'slow' | 'failing';

export function queueHealth(r: QueueRow): QueueHealth {
  if (r.failed > 0 || r.deadLetter > 0) return 'failing';
  if (r.oldestWaitMinutes > 15) return 'slow';
  return 'ok';
}

export const QUEUE_HEALTH_LABEL: Record<QueueHealth, string> = { ok: 'Normal', slow: 'Com atraso', failing: 'Com falhas' };

/** Dados sintéticos de demonstração: contagens por escritório, nunca nome de documento, parte ou conteúdo. */
export function queueRows(tenantName: string): QueueRow[] {
  return [
    { tenant: tenantName, queue: 'OCR', waiting: 2, running: 1, failed: 0, deadLetter: 0, oldestWaitMinutes: 3 },
    { tenant: tenantName, queue: 'Extração', waiting: 0, running: 1, failed: 0, deadLetter: 0, oldestWaitMinutes: 0 },
    { tenant: 'Escritório B (sintético)', queue: 'OCR', waiting: 14, running: 2, failed: 0, deadLetter: 0, oldestWaitMinutes: 22 },
    { tenant: 'Escritório B (sintético)', queue: 'Extração', waiting: 3, running: 1, failed: 0, deadLetter: 0, oldestWaitMinutes: 4 },
    { tenant: 'Escritório C (sintético)', queue: 'OCR', waiting: 1, running: 0, failed: 2, deadLetter: 1, oldestWaitMinutes: 9 },
  ];
}
