/**
 * Privacidade e direitos do titular (mock), fachada. As regras PURAS `(estado, entrada) => { state, result, audit? }`
 * vivem em `./regras/*`, um módulo por assunto (pedidos, retenção, RoPA, consentimentos, incidentes); este arquivo só
 * reexporta a API pública de sempre. Referências e invariantes (RI-1, RI-5, CPF mascarado, MINUTA): ver `./regras/tipos.ts`.
 */
export { MINUTA, DSR_DAYS } from './regras/tipos';
export type { RequestType, RequestStatus, Channel, TrailEntry, DsrRequest, RetentionAction, RetentionRule, LegalBasis, Treatment, ConsentPurpose, Consent, Severity, IncidentStatus, Incident, PrivState, Actor, AuditDesc, PrivOutcome } from './regras/tipos';
export { TYPE_LABEL, STATUS_LABEL, CHANNEL_LABEL, ACTION_LABEL, BASIS_LABEL, PURPOSE_LABEL, SEVERITY_LABEL, INCIDENT_LABEL, ANON, CPF_ANON } from './regras/rotulos';
export { addDays, addBusinessDays, maskCpf, hasCpf, requestDeadline, incidentDeadline } from './regras/prazos';
export type { DeadlineState, Deadline } from './regras/prazos';
export { openRequest, assignResponsible, verifyIdentity, nextStatuses, advanceRequest, anonymizeTitular, requestHashes, attachHash } from './regras/pedidos';
export type { OpenRequestInput, AdvanceInput } from './regras/pedidos';
export { updateRetention, setLegalHold } from './regras/retencao';
export type { RetentionPatch } from './regras/retencao';
export { addTreatment, markTreatmentReviewed } from './regras/ropa';
export type { TreatmentInput } from './regras/ropa';
export { revokeConsent } from './regras/consentimentos';
export { draftIncident, updateIncident, advanceIncident } from './regras/incidentes';
export type { IncidentInput, IncidentPatch } from './regras/incidentes';
export { summarize } from './regras/resumo';
export { buildPrivSeed } from './regras/seed';
