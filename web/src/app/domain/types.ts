/**
 * Domínio da área da equipe (advogado, apoio, administrador, operador) contra MOCK local (sem backend).
 * Tipos escritos à mão a partir de docs/produto/04 e contracts/openapi/v1.yaml; só os campos que as telas usam.
 * NÃO é fonte de verdade: o servidor decide estado e permissão (ADR-006). Dados 100% SINTÉTICOS (CLAUDE.md §9.2).
 * Regras RI espelhadas no mock para a UI ser honesta: RI-1 (IA nunca aprova), RI-2 (sem página não é fato),
 * RI-3 (exportar só a última versão aprovada), RI-4 (prazo processual confirmado por humano), RI-5 (trilha encadeada).
 */

export type Role = 'adm' | 'adv' | 'apo' | 'ops';
export type ActorType = 'human' | 'ai' | 'system';

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Advogado com permissão de aprovar minuta (PAP-ADM só aprova se também for advogado com a permissão). */
  canApprove: boolean;
  /** Apoio pode ser configurado para validar documento (padrão: não). */
  canValidateDocs: boolean;
  active: boolean;
}

export interface Client {
  id: string;
  name: string;
  /** Sempre mascarado em listas (REQ-UX-017). */
  cpfMasked: string;
  email: string;
  phone: string;
}

export interface Specialty {
  id: string;
  name: string;
}

export interface ChecklistTemplateItem {
  id: string;
  docType: string;
  name: string;
  isRequired: boolean;
  instructions: string;
  /** Campos que o OCR/IA deve propor a partir deste documento (tipo de caso como DADO, não como código). */
  expectedFields: string[];
}

export interface WorkflowStepTemplate {
  id: string;
  name: string;
  /** Etapa que exige aprovação formal de humano com permissão. */
  requiresApproval: boolean;
}

/** "Tipo de caso" = especialidade + fluxo + checklist. Adicionar um tipo é cadastrar um modelo (TLA-ADM-010). */
export interface WorkflowTemplate {
  id: string;
  specialtyId: string;
  name: string;
  description: string;
  steps: WorkflowStepTemplate[];
  checklist: ChecklistTemplateItem[];
  /** Seções do dossiê/minuta deste tipo. */
  dossierSections: string[];
}

export interface TenantSettings {
  name: string;
  /** Tipos que o escritório pode usar. Definido pela plataforma na implantação; com um só, o tipo vem fixo. */
  enabledTemplateIds: string[];
  /** Janela de lembretes ao cliente (REQ-UX, TLA-ADM-017). */
  reminderWindow: { start: string; end: string };
  /** Canais de contato exibidos ao cliente no portal (TLA-ADM-017). */
  clientChannels: { email: boolean; phone: boolean; whatsapp: boolean };
  aiPolicy: { aiEnabled: boolean; clientNoticeRequired: boolean };
}

export type CaseStage =
  | 'intake'
  | 'awaiting_documents'
  | 'document_analysis'
  | 'legal_analysis'
  | 'drafting'
  | 'professional_review'
  | 'ready_to_file'
  | 'closed';

export interface Case {
  id: string;
  code: string;
  title: string;
  clientId: string;
  templateId: string;
  responsibleId: string;
  stage: CaseStage;
  /** Posição no fluxo do modelo (índice do passo corrente). */
  stepIndex: number;
  createdAt: string;
  updatedAt: string;
  /** Dias sem movimento (calculado na seed; a UI só exibe). */
  idleDays: number;
}

export type RequestItemStatus = 'pending' | 'received' | 'under_review' | 'approved' | 'rejected' | 'waived';

export interface RequestItem {
  id: string;
  checklistItemId: string;
  docType: string;
  name: string;
  isRequired: boolean;
  status: RequestItemStatus;
  rejectionReason?: string;
  documentId?: string;
}

export type RequestStatus = 'draft' | 'sent' | 'partial' | 'complete' | 'overdue' | 'canceled';

export interface DocumentRequest {
  id: string;
  caseId: string;
  title: string;
  status: RequestStatus;
  dueAt: string;
  sentAt?: string;
  items: RequestItem[];
}

export interface DocPage {
  number: number;
  /** Linhas do texto (OCR sintético). A visão de fonte destaca a linha citada. */
  lines: string[];
}

export type DocValidation = 'pending' | 'under_review' | 'approved' | 'rejected' | 'resubmission_requested';

export interface CaseDocument {
  id: string;
  caseId: string;
  name: string;
  docType: string;
  receivedAt: string;
  validation: DocValidation;
  /** Documento com texto oculto/suspeito (injeção de prompt) é marcado e não alimenta a IA. */
  flaggedHiddenText: boolean;
  pages: DocPage[];
}

export interface Evidence {
  documentId: string;
  page: number;
  /** Trecho literal que existe na página (verificado em código, nunca confiado ao modelo). */
  quote: string;
  lineIndex: number;
}

export type Confidence = 'high' | 'mid' | 'low';
export type FactStatus = 'suggested' | 'confirmed' | 'corrected' | 'rejected';

export interface FactRevision {
  at: string;
  byId: string;
  action: 'confirm' | 'correct' | 'reject';
  previousValue: string;
}

export interface Fact {
  id: string;
  caseId: string;
  documentId: string;
  field: string;
  value: string;
  /** Sem evidência não é fato (RI-2): o campo existe, mas fica em "inferência não verificada". */
  evidence?: Evidence;
  confidence: Confidence;
  status: FactStatus;
  origin: 'ai' | 'human';
  history: FactRevision[];
}

export interface DraftBlock {
  id: string;
  heading: string;
  text: string;
  /** Fatos que sustentam a afirmação. Vazio = "inferência da IA, não verificada". */
  factIds: string[];
  origin: 'ai' | 'human';
}

export type DraftStatus = 'draft' | 'in_review' | 'approved' | 'superseded';

export interface Draft {
  id: string;
  caseId: string;
  versionNo: number;
  blocks: DraftBlock[];
  status: DraftStatus;
  createdAt: string;
  createdById: string;
  approvedById?: string;
  approvedAt?: string;
  /** Rejeição pelo revisor: a minuta volta a rascunho com o motivo guardado (T4-014). */
  rejection?: { byId: string; at: string; reason: string };
  /** Hash do conteúdo no instante da aprovação (RI-3). Hash de DEMONSTRAÇÃO no mock. */
  sealedHash?: string;
}

export interface ExportRecord {
  id: string;
  caseId: string;
  draftId: string;
  versionNo: number;
  hash: string;
  format: 'pdf' | 'docx';
  byId: string;
  at: string;
}

export type DeadlineKind = 'internal' | 'procedural';
export type DeadlineStatus = 'confirmed' | 'candidate' | 'discarded';

export interface Deadline {
  id: string;
  caseId: string;
  kind: DeadlineKind;
  status: DeadlineStatus;
  title: string;
  dueDate: string;
  /** De onde veio o candidato (ex.: "andamento sintético"). */
  source: string;
}

export interface AuditEvent {
  seq: number;
  at: string;
  actorId: string;
  actorType: ActorType;
  action: string;
  objectType: string;
  objectId: string;
  summary: string;
  prevHash: string;
  hash: string;
}

export interface EmergencyAccessRequest {
  id: string;
  at: string;
  byId: string;
  justification: string;
  hours: 1 | 4 | 24;
}

export interface Notice {
  id: string;
  at: string;
  text: string;
  caseId?: string;
}

export interface AppState {
  currentUserId: string;
  tenant: TenantSettings;
  members: Member[];
  clients: Client[];
  specialties: Specialty[];
  templates: WorkflowTemplate[];
  cases: Case[];
  requests: DocumentRequest[];
  documents: CaseDocument[];
  facts: Fact[];
  drafts: Draft[];
  exports: ExportRecord[];
  deadlines: Deadline[];
  audit: AuditEvent[];
  notices: Notice[];
  emergencyRequests: EmergencyAccessRequest[];
  seq: number;
}
