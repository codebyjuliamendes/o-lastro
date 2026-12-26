/**
 * Regras do MOCK (fachada). As regras vivem em `./regras/*`, um módulo por assunto; este arquivo só reexporta a API
 * pública de sempre para as telas não mudarem o import.
 */
export { ok, fail } from './regras/resultado';
export type { ErrorCode, Result, Outcome } from './regras/resultado';
export { demoHash, nextId, getMember, getCase, getTemplate, currentMember, can } from './regras/base';
export type { Permission } from './regras/base';
export { appendAudit, verifyAuditChain } from './regras/trilha';
export { verifyEvidence } from './regras/evidencia';
export { createCase, addDays, sendRequest, closeCase, reopenCase, reassignCase } from './regras/casos';
export type { CreateCaseInput } from './regras/casos';
export { receiveDocument, runExtraction, validateDocument } from './regras/documentos';
export type { ReceiveDocumentInput } from './regras/documentos';
export { confirmFact, correctFact, rejectFact, correctFactWithSource } from './regras/fatos';
export { contentHash, generateDraft, lastApproved, editDraftBlock, submitForReview, approveDraft, exportDraft, rejectDraft } from './regras/minutas';
export { addInternalDeadline, decideDeadline, adjustCandidateDeadline } from './regras/prazos';
export { setEnabledTemplates, updateMember, inviteMember, updateTemplateChecklist, updateTenant, updateTemplateSteps, requestEmergencyAccess } from './regras/administracao';
export { readiness } from './regras/preparo';
export type { ReadinessPart } from './regras/preparo';
