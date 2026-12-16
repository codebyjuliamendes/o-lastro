import type {
  ActorType,
  AppState,
  AuditEvent,
  Case,
  CaseDocument,
  Confidence,
  Deadline,
  DocPage,
  Draft,
  DraftBlock,
  Evidence,
  Fact,
  Member,
  RequestItem,
  WorkflowTemplate,
} from './types';

/**
 * Regras do MOCK. Funções puras: recebem estado, devolvem novo estado + resultado. O servidor real é a autoridade;
 * isto só faz a UI se comportar como o produto (RI-1..RI-5) para validar fluxo e texto antes do backend.
 */

export type ErrorCode = 'forbidden' | 'ai_actor' | 'no_evidence' | 'invalid' | 'not_found' | 'not_approved' | 'stale' | 'conflict';
export type Result<T = void> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };
export interface Outcome<T = void> {
  state: AppState;
  result: Result<T>;
}

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = void>(code: ErrorCode, message: string): Result<T> => ({ ok: false, code, message });
const same = <T>(state: AppState, result: Result<T>): Outcome<T> => ({ state, result });

// ---------- utilitários ----------

/** Hash NÃO criptográfico (cyrb53) só para a demonstração da cadeia. O backend usa SHA-256 (ADR-010). */
export function demoHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export const nextId = (state: AppState, prefix: string): { state: AppState; id: string } => ({
  state: { ...state, seq: state.seq + 1 },
  id: `${prefix}_${state.seq + 1}`,
});

export const getMember = (state: AppState, id: string): Member | undefined => state.members.find((m) => m.id === id);
export const getCase = (state: AppState, id: string): Case | undefined => state.cases.find((c) => c.id === id);
export const getTemplate = (state: AppState, id: string): WorkflowTemplate | undefined => state.templates.find((t) => t.id === id);
export const currentMember = (state: AppState): Member | undefined => getMember(state, state.currentUserId);

export type Permission = 'approve' | 'validate_docs' | 'admin' | 'work_case' | 'platform';

export function can(member: Member | undefined, perm: Permission): boolean {
  if (!member || !member.active) return false;
  switch (perm) {
    case 'approve':
      return (member.role === 'adv' || member.role === 'adm') && member.canApprove;
    case 'validate_docs':
      return member.role === 'adv' || (member.role === 'apo' && member.canValidateDocs) || (member.role === 'adm' && member.canApprove);
    case 'admin':
      return member.role === 'adm';
    case 'work_case':
      return member.role === 'adv' || member.role === 'apo' || member.role === 'adm';
    case 'platform':
      return member.role === 'ops';
  }
}

// ---------- trilha (RI-5) ----------

export function appendAudit(
  state: AppState,
  e: { actorId: string; actorType: ActorType; action: string; objectType: string; objectId: string; summary: string; at: string },
): AppState {
  const prev = state.audit[state.audit.length - 1];
  const seq = (prev?.seq ?? 0) + 1;
  const prevHash = prev?.hash ?? 'genesis';
  const hash = demoHash(`${prevHash}|${seq}|${e.at}|${e.actorId}|${e.action}|${e.objectType}|${e.objectId}|${e.summary}`);
  const event: AuditEvent = { seq, prevHash, hash, ...e };
  return { ...state, audit: [...state.audit, event] };
}

/** Devolve o seq do primeiro elo quebrado, ou null se a cadeia está íntegra. */
export function verifyAuditChain(audit: AuditEvent[]): number | null {
  let prev = 'genesis';
  for (const e of audit) {
    const expect = demoHash(`${prev}|${e.seq}|${e.at}|${e.actorId}|${e.action}|${e.objectType}|${e.objectId}|${e.summary}`);
    if (e.prevHash !== prev || e.hash !== expect) return e.seq;
    prev = e.hash;
  }
  return null;
}

function actorOf(state: AppState, actorId: string): { type: ActorType; member?: Member } {
  if (actorId === 'ai') return { type: 'ai' };
  if (actorId === 'system') return { type: 'system' };
  const member = getMember(state, actorId);
  return member ? { type: 'human', member } : { type: 'system' };
}

const audited = (
  state: AppState,
  actorId: string,
  at: string,
  action: string,
  objectType: string,
  objectId: string,
  summary: string,
): AppState => appendAudit(state, { actorId, actorType: actorOf(state, actorId).type, action, objectType, objectId, summary, at });

// ---------- evidência (RI-2) ----------

/** Verificação em código: o trecho citado existe literalmente na linha da página citada. Nunca confiar no modelo. */
export function verifyEvidence(doc: CaseDocument | undefined, ev: Evidence | undefined): boolean {
  if (!doc || !ev || doc.id !== ev.documentId) return false;
  const page = doc.pages.find((p) => p.number === ev.page);
  const line = page?.lines[ev.lineIndex];
  return !!line && ev.quote.length > 0 && line.includes(ev.quote);
}

// ---------- casos ----------

export interface CreateCaseInput {
  title: string;
  clientId: string;
  templateId: string;
  responsibleId: string;
  at: string;
  byId: string;
}

export function createCase(state: AppState, input: CreateCaseInput): Outcome<Case> {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não cria casos.'));
  if (!state.tenant.enabledTemplateIds.includes(input.templateId)) {
    return same(state, fail('forbidden', 'Este tipo de caso não está habilitado para o escritório.'));
  }
  const tpl = getTemplate(state, input.templateId);
  if (!tpl) return same(state, fail('not_found', 'Modelo de caso não encontrado.'));
  if (!input.title.trim()) return same(state, fail('invalid', 'Informe o título do caso.'));
  if (!state.clients.some((c) => c.id === input.clientId)) return same(state, fail('invalid', 'Escolha um cliente.'));

  let s = state;
  const caseId = nextId(s, 'case');
  s = caseId.state;
  const reqId = nextId(s, 'req');
  s = reqId.state;
  const code = `${String(state.cases.length + 1).padStart(4, '0')}/2026`;
  const created: Case = {
    id: caseId.id,
    code,
    title: input.title.trim(),
    clientId: input.clientId,
    templateId: tpl.id,
    responsibleId: input.responsibleId,
    stage: 'awaiting_documents',
    stepIndex: 0,
    createdAt: input.at,
    updatedAt: input.at,
    idleDays: 0,
  };
  const items: RequestItem[] = [];
  for (const c of tpl.checklist) {
    const it = nextId(s, 'item');
    s = it.state;
    items.push({ id: it.id, checklistItemId: c.id, docType: c.docType, name: c.name, isRequired: c.isRequired, status: 'pending' });
  }
  s = {
    ...s,
    cases: [created, ...s.cases],
    requests: [
      ...s.requests,
      { id: reqId.id, caseId: created.id, title: `Documentos: ${tpl.name}`, status: 'draft', dueAt: addDays(input.at, 7), items },
    ],
  };
  s = audited(s, input.byId, input.at, 'case.created', 'case', created.id, `Caso ${code} criado a partir de "${tpl.name}"`);
  return { state: s, result: ok(created) };
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function sendRequest(state: AppState, input: { requestId: string; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não envia solicitações.'));
  const req = state.requests.find((r) => r.id === input.requestId);
  if (!req) return same(state, fail('not_found', 'Solicitação não encontrada.'));
  if (req.status !== 'draft') return same(state, fail('conflict', 'A solicitação já foi enviada.'));
  const requests = state.requests.map((r) => (r.id === req.id ? { ...r, status: 'sent' as const, sentAt: input.at } : r));
  const s = audited({ ...state, requests }, input.byId, input.at, 'request.sent', 'request', req.id, `Solicitação "${req.title}" enviada ao cliente`);
  return { state: s, result: ok(undefined) };
}

// ---------- documentos e triagem ----------

export interface ReceiveDocumentInput {
  caseId: string;
  requestItemId: string;
  name: string;
  pages: DocPage[];
  at: string;
  flaggedHiddenText?: boolean;
}

/** Simula o upload do cliente pelo portal (EP-POR-003..006). Ator: cliente (sistema no mock). */
export function receiveDocument(state: AppState, input: ReceiveDocumentInput): Outcome<CaseDocument> {
  const req = state.requests.find((r) => r.caseId === input.caseId && r.items.some((i) => i.id === input.requestItemId));
  const item = req?.items.find((i) => i.id === input.requestItemId);
  if (!req || !item) return same(state, fail('not_found', 'Item da solicitação não encontrado.'));
  if (req.status === 'draft' || req.status === 'canceled') return same(state, fail('conflict', 'A solicitação ainda não foi enviada ao cliente.'));
  const id = nextId(state, 'doc');
  const doc: CaseDocument = {
    id: id.id,
    caseId: input.caseId,
    name: input.name,
    docType: item.docType,
    receivedAt: input.at,
    validation: 'pending',
    flaggedHiddenText: input.flaggedHiddenText ?? false,
    pages: input.pages,
  };
  const requests = state.requests.map((r) =>
    r.id !== req.id
      ? r
      : {
          ...r,
          status: r.items.every((i) => i.id === item.id || i.status !== 'pending') ? ('complete' as const) : ('partial' as const),
          items: r.items.map((i) => (i.id === item.id ? { ...i, status: 'received' as const, documentId: doc.id, rejectionReason: undefined } : i)),
        },
  );
  let s = audited({ ...id.state, documents: [...state.documents, doc], requests }, 'system', input.at, 'document.received', 'document', doc.id, `Documento "${doc.name}" recebido`);
  const allRequiredIn = requests.filter((r) => r.caseId === input.caseId).flatMap((r) => r.items).filter((i) => i.isRequired).every((i) => i.status !== 'pending' && i.status !== 'rejected');
  const c = getCase(s, input.caseId);
  s = touchCase(s, input.caseId, input.at, c && allRequiredIn && c.stage === 'awaiting_documents' ? { stage: 'document_analysis', stepIndex: Math.max(c.stepIndex, 1) } : {});
  return { state: s, result: ok(doc) };
}

const CONFIDENCE_BY_MATCH: Confidence[] = ['high', 'mid', 'low'];

/**
 * Extração simulada (a "IA" do mock): para cada campo esperado do tipo de documento procura uma linha "Campo: valor".
 * Achou: fato com evidência VERIFICADA. Não achou: fato sem evidência (vira "inferência não verificada") só se houver
 * pista parcial; senão nada. Documento com texto oculto não alimenta a IA (RI-2/prompt injection).
 */
export function runExtraction(state: AppState, input: { documentId: string; at: string }): Outcome<Fact[]> {
  const doc = state.documents.find((d) => d.id === input.documentId);
  if (!doc) return same(state, fail('not_found', 'Documento não encontrado.'));
  if (doc.flaggedHiddenText) return same(state, fail('invalid', 'Documento com texto oculto: não enviado à IA. Revise manualmente.'));
  const c = getCase(state, doc.caseId);
  const tpl = c ? getTemplate(state, c.templateId) : undefined;
  const expected = tpl?.checklist.find((i) => i.docType === doc.docType)?.expectedFields ?? [];
  let s = state;
  const created: Fact[] = [];
  for (const field of expected) {
    if (s.facts.some((f) => f.documentId === doc.id && f.field === field)) continue;
    let found: { value: string; ev: Evidence } | undefined;
    for (const p of doc.pages) {
      p.lines.forEach((line, lineIndex) => {
        if (found) return;
        const m = line.match(new RegExp(`^\\s*${field}\\s*:\\s*(.+)$`, 'i'));
        if (m?.[1]) found = { value: m[1].trim(), ev: { documentId: doc.id, page: p.number, quote: line.trim(), lineIndex } };
      });
    }
    const idr = nextId(s, 'fact');
    s = idr.state;
    const verified = found && verifyEvidence(doc, { ...found.ev, quote: found.ev.quote });
    const fact: Fact = {
      id: idr.id,
      caseId: doc.caseId,
      documentId: doc.id,
      field,
      value: found?.value ?? '',
      evidence: verified && found ? found.ev : undefined,
      confidence: verified ? (found && found.value.length > 3 ? CONFIDENCE_BY_MATCH[0]! : CONFIDENCE_BY_MATCH[1]!) : CONFIDENCE_BY_MATCH[2]!,
      status: 'suggested',
      origin: 'ai',
      history: [],
    };
    if (!found) continue; // sem pista nenhuma: não inventa campo
    created.push(fact);
    s = { ...s, facts: [...s.facts, fact] };
  }
  s = audited(s, 'ai', input.at, 'facts.proposed', 'document', doc.id, `IA propôs ${created.length} campos (todos sugeridos, nenhum aprovado)`);
  return { state: s, result: ok(created) };
}

export function validateDocument(
  state: AppState,
  input: { documentId: string; decision: 'approved' | 'rejected'; reason?: string; byId: string; at: string },
): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'validate_docs')) return same(state, fail('forbidden', 'Seu perfil não valida documentos.'));
  const doc = state.documents.find((d) => d.id === input.documentId);
  if (!doc) return same(state, fail('not_found', 'Documento não encontrado.'));
  if (input.decision === 'rejected' && !input.reason?.trim()) return same(state, fail('invalid', 'Informe o motivo para pedir reenvio.'));
  const documents = state.documents.map((d) => (d.id === doc.id ? { ...d, validation: input.decision === 'approved' ? ('approved' as const) : ('resubmission_requested' as const) } : d));
  const requests = state.requests.map((r) => ({
    ...r,
    items: r.items.map((i) =>
      i.documentId === doc.id ? { ...i, status: input.decision === 'approved' ? ('approved' as const) : ('rejected' as const), rejectionReason: input.decision === 'rejected' ? input.reason?.trim() : undefined } : i,
    ),
  }));
  const s = audited({ ...state, documents, requests }, input.byId, input.at, input.decision === 'approved' ? 'document.validated' : 'document.rejected', 'document', doc.id, `Documento "${doc.name}" ${input.decision === 'approved' ? 'conferido' : 'devolvido para reenvio'}`);
  return { state: s, result: ok(undefined) };
}

// ---------- fatos (conferência humana) ----------

function humanFactEdit(
  state: AppState,
  input: { factId: string; byId: string; at: string },
): { fact: Fact; by: Member } | Result<never> {
  const by = getMember(state, input.byId);
  if (!can(by, 'validate_docs') || !by) return fail('forbidden', 'Seu perfil não confere dados extraídos.');
  const fact = state.facts.find((f) => f.id === input.factId);
  if (!fact) return fail('not_found', 'Campo não encontrado.');
  return { fact, by };
}

const isFail = (x: unknown): x is Result<never> => typeof x === 'object' && x !== null && 'ok' in x;

function replaceFact(state: AppState, fact: Fact): AppState {
  return { ...state, facts: state.facts.map((f) => (f.id === fact.id ? fact : f)) };
}

export function confirmFact(state: AppState, input: { factId: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  if (!verifyEvidence(doc, r.fact.evidence)) {
    return same(state, fail('no_evidence', 'Sem documento e página verificados não é fato: corrija o campo ou rejeite-o.'));
  }
  const fact: Fact = { ...r.fact, status: 'confirmed', history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'confirm', previousValue: r.fact.value }] };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.confirmed', 'fact', fact.id, `Campo "${fact.field}" conferido`);
  return { state: s, result: ok(undefined) };
}

export function correctFact(state: AppState, input: { factId: string; value: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  if (!input.value.trim()) return same(state, fail('invalid', 'Informe o valor corrigido.'));
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  if (!verifyEvidence(doc, r.fact.evidence)) {
    return same(state, fail('no_evidence', 'Corrija apontando a página do documento onde o dado aparece.'));
  }
  const fact: Fact = {
    ...r.fact,
    value: input.value.trim(),
    status: 'corrected',
    origin: 'human',
    history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'correct', previousValue: r.fact.value }],
  };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.corrected', 'fact', fact.id, `Campo "${fact.field}" corrigido (valor anterior guardado)`);
  return { state: s, result: ok(undefined) };
}

export function rejectFact(state: AppState, input: { factId: string; byId: string; at: string }): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const fact: Fact = { ...r.fact, status: 'rejected', history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'reject', previousValue: r.fact.value }] };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.rejected', 'fact', fact.id, `Campo "${fact.field}" rejeitado`);
  return { state: s, result: ok(undefined) };
}

// ---------- dossiê / minuta ----------

export function contentHash(blocks: DraftBlock[]): string {
  return demoHash(JSON.stringify(blocks.map((b) => [b.id, b.heading, b.text, b.factIds])));
}

/** Gera o rascunho a partir dos campos CONFERIDOS. Afirmação sem fato vai para o bloco "inferência não verificada". */
export function generateDraft(state: AppState, input: { caseId: string; byId: string; at: string }): Outcome<Draft> {
  const actor = actorOf(state, input.byId);
  if (actor.type === 'human' && !can(actor.member, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não gera minuta.'));
  const c = getCase(state, input.caseId);
  const tpl = c ? getTemplate(state, c.templateId) : undefined;
  if (!c || !tpl) return same(state, fail('not_found', 'Caso não encontrado.'));
  const confirmed = state.facts.filter((f) => f.caseId === c.id && (f.status === 'confirmed' || f.status === 'corrected'));
  if (confirmed.length === 0) return same(state, fail('invalid', 'Confira ao menos um campo antes de gerar o dossiê.'));
  const unverified = state.facts.filter((f) => f.caseId === c.id && f.status === 'suggested');
  const idr = nextId(state, 'draft');
  let s = idr.state;
  const blocks: DraftBlock[] = [];
  tpl.dossierSections.forEach((section, i) => {
    const ids = confirmed.filter((f) => sectionOf(tpl, f, i)).map((f) => f.id);
    if (ids.length === 0) return;
    const text = confirmed.filter((f) => ids.includes(f.id)).map((f) => `${f.field}: ${f.value}`).join('\n');
    blocks.push({ id: `${idr.id}_b${i}`, heading: section, text, factIds: ids, origin: 'ai' });
  });
  if (blocks.length === 0) {
    blocks.push({ id: `${idr.id}_b0`, heading: tpl.dossierSections[0] ?? 'Dados conferidos', text: confirmed.map((f) => `${f.field}: ${f.value}`).join('\n'), factIds: confirmed.map((f) => f.id), origin: 'ai' });
  }
  if (unverified.length > 0) {
    blocks.push({
      id: `${idr.id}_inf`,
      heading: 'Inferência da IA, não verificada',
      text: unverified.map((f) => `${f.field}: ${f.value || 'não encontrado'}`).join('\n'),
      factIds: [],
      origin: 'ai',
    });
  }
  const versionNo = state.drafts.filter((d) => d.caseId === c.id).length + 1;
  const draft: Draft = { id: idr.id, caseId: c.id, versionNo, blocks, status: 'draft', createdAt: input.at, createdById: input.byId };
  s = { ...s, drafts: [...s.drafts, draft] };
  s = audited(s, input.byId, input.at, 'draft.generated', 'draft', draft.id, `Dossiê v${versionNo} gerado de ${confirmed.length} campos conferidos`);
  return { state: s, result: ok(draft) };
}

/** Distribui fatos por seção de forma estável (round-robin por posição do campo); só para o mock. */
function sectionOf(tpl: WorkflowTemplate, f: Fact, sectionIndex: number): boolean {
  const idx = tpl.checklist.findIndex((i) => i.expectedFields.includes(f.field));
  return (idx < 0 ? 0 : idx) % Math.max(tpl.dossierSections.length, 1) === sectionIndex;
}

export function lastApproved(state: AppState, caseId: string): Draft | undefined {
  return state.drafts.filter((d) => d.caseId === caseId && d.status === 'approved').sort((a, b) => b.versionNo - a.versionNo)[0];
}

/** Edição de bloco: se a versão está aprovada, a edição cria NOVA versão em rascunho (RI-3); a aprovada segue selada. */
export function editDraftBlock(state: AppState, input: { draftId: string; blockId: string; text: string; byId: string; at: string }): Outcome<Draft> {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não edita minutas.'));
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) return same(state, fail('not_found', 'Minuta não encontrada.'));
  if (draft.status === 'superseded') return same(state, fail('conflict', 'Esta versão foi substituída por outra aprovada.'));
  const blocks = draft.blocks.map((b) => (b.id === input.blockId ? { ...b, text: input.text, origin: 'human' as const } : b));
  if (draft.status === 'approved') {
    const idr = nextId(state, 'draft');
    const versionNo = state.drafts.filter((d) => d.caseId === draft.caseId).length + 1;
    const next: Draft = { id: idr.id, caseId: draft.caseId, versionNo, blocks, status: 'draft', createdAt: input.at, createdById: input.byId };
    const s = audited({ ...idr.state, drafts: [...state.drafts, next] }, input.byId, input.at, 'draft.new_version', 'draft', next.id, `Edição após aprovação criou a v${versionNo}; a v${draft.versionNo} segue aprovada e selada`);
    return { state: s, result: ok(next) };
  }
  const next: Draft = { ...draft, blocks, status: 'draft' };
  const s = audited({ ...state, drafts: state.drafts.map((d) => (d.id === draft.id ? next : d)) }, input.byId, input.at, 'draft.edited', 'draft', draft.id, `Minuta v${draft.versionNo} editada`);
  return { state: s, result: ok(next) };
}

export function submitForReview(state: AppState, input: { draftId: string; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não envia para revisão.'));
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) return same(state, fail('not_found', 'Minuta não encontrada.'));
  if (draft.status !== 'draft') return same(state, fail('conflict', 'Só rascunho vai para revisão.'));
  const s = audited({ ...state, drafts: state.drafts.map((d) => (d.id === draft.id ? { ...d, status: 'in_review' as const } : d)) }, input.byId, input.at, 'draft.submitted', 'draft', draft.id, `Minuta v${draft.versionNo} enviada para aprovação`);
  return { state: s, result: ok(undefined) };
}

/** RI-1: a ÚNICA porta ao estado `approved`. Ator de IA é recusado; humano precisa da permissão. */
export function approveDraft(state: AppState, input: { draftId: string; byId: string; at: string }): Outcome<Draft> {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human') return same(state, fail('ai_actor', 'IA e sistema não aprovam. A aprovação é sempre de uma pessoa.'));
  if (!can(actor.member, 'approve')) return same(state, fail('forbidden', 'Seu perfil não aprova minutas.'));
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) return same(state, fail('not_found', 'Minuta não encontrada.'));
  if (draft.status !== 'in_review') return same(state, fail('conflict', 'A minuta precisa estar em revisão para ser aprovada.'));
  const factsInDraft = draft.blocks.flatMap((b) => b.factIds);
  const bad = state.facts.some((f) => factsInDraft.includes(f.id) && f.status !== 'confirmed' && f.status !== 'corrected');
  if (bad) return same(state, fail('no_evidence', 'A minuta cita campo não conferido. Confira ou remova antes de aprovar.'));
  const sealed: Draft = { ...draft, status: 'approved', approvedById: input.byId, approvedAt: input.at, sealedHash: contentHash(draft.blocks) };
  const drafts = state.drafts.map((d) => (d.id === draft.id ? sealed : d.caseId === draft.caseId && d.status === 'approved' ? { ...d, status: 'superseded' as const } : d));
  const s = touchCase(audited({ ...state, drafts }, input.byId, input.at, 'draft.approved', 'draft', draft.id, `Minuta v${draft.versionNo} aprovada por ${actor.member?.name ?? input.byId}`), draft.caseId, input.at, { stage: 'ready_to_file' });
  return { state: s, result: ok(sealed) };
}

/** RI-3: exporta só a última versão aprovada, idêntica ao selo. */
export function exportDraft(state: AppState, input: { caseId: string; format: 'pdf' | 'docx'; byId: string; at: string }): Outcome<{ versionNo: number; hash: string }> {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'work_case')) return same(state, fail('forbidden', 'Só uma pessoa da equipe exporta.'));
  const draft = lastApproved(state, input.caseId);
  if (!draft || !draft.sealedHash) return same(state, fail('not_approved', 'Não há versão aprovada para exportar.'));
  if (contentHash(draft.blocks) !== draft.sealedHash) return same(state, fail('stale', 'O conteúdo difere da versão aprovada. Exportação bloqueada.'));
  const idr = nextId(state, 'exp');
  const rec = { id: idr.id, caseId: input.caseId, draftId: draft.id, versionNo: draft.versionNo, hash: draft.sealedHash, format: input.format, byId: input.byId, at: input.at };
  const s = audited({ ...idr.state, exports: [...state.exports, rec] }, input.byId, input.at, 'draft.exported', 'draft', draft.id, `Versão aprovada v${draft.versionNo} exportada (${input.format.toUpperCase()})`);
  return { state: s, result: ok({ versionNo: draft.versionNo, hash: draft.sealedHash }) };
}

// ---------- prazos (RI-4) ----------

export function addInternalDeadline(state: AppState, input: { caseId: string; title: string; dueDate: string; byId: string; at: string }): Outcome<Deadline> {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não cria prazos.'));
  if (!input.title.trim() || !input.dueDate) return same(state, fail('invalid', 'Informe título e data.'));
  const idr = nextId(state, 'dl');
  const d: Deadline = { id: idr.id, caseId: input.caseId, kind: 'internal', status: 'confirmed', title: input.title.trim(), dueDate: input.dueDate, source: 'Criado pela equipe' };
  const s = audited({ ...idr.state, deadlines: [...state.deadlines, d] }, input.byId, input.at, 'deadline.internal_created', 'deadline', d.id, `Prazo interno "${d.title}"`);
  return { state: s, result: ok(d) };
}

/** Prazo processual só vira confirmado por pessoa. Candidato vindo de fonte automática nunca se autoconfirma. */
export function decideDeadline(state: AppState, input: { deadlineId: string; decision: 'confirm' | 'discard'; byId: string; at: string }): Outcome {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'work_case')) return same(state, fail('ai_actor', 'Prazo processual é confirmado por uma pessoa.'));
  const d = state.deadlines.find((x) => x.id === input.deadlineId);
  if (!d) return same(state, fail('not_found', 'Prazo não encontrado.'));
  if (d.status !== 'candidate') return same(state, fail('conflict', 'Só candidato pode ser confirmado ou descartado.'));
  const status = input.decision === 'confirm' ? ('confirmed' as const) : ('discarded' as const);
  const s = audited({ ...state, deadlines: state.deadlines.map((x) => (x.id === d.id ? { ...x, status } : x)) }, input.byId, input.at, input.decision === 'confirm' ? 'deadline.confirmed' : 'deadline.discarded', 'deadline', d.id, `Prazo "${d.title}" ${input.decision === 'confirm' ? 'confirmado' : 'descartado'}`);
  return { state: s, result: ok(undefined) };
}

// ---------- administração ----------

export function setEnabledTemplates(state: AppState, input: { templateIds: string[]; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'platform')) return same(state, fail('forbidden', 'Só a plataforma define os tipos de caso do escritório.'));
  const known = input.templateIds.filter((id) => state.templates.some((t) => t.id === id));
  const s = audited({ ...state, tenant: { ...state.tenant, enabledTemplateIds: known } }, input.byId, input.at, 'tenant.templates_set', 'tenant', 'tenant', `Tipos de caso habilitados: ${known.length}`);
  return { state: s, result: ok(undefined) };
}

export function updateMember(state: AppState, input: { memberId: string; patch: Partial<Pick<Member, 'role' | 'canApprove' | 'canValidateDocs' | 'active'>>; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'admin')) return same(state, fail('forbidden', 'Só o administrador altera permissões.'));
  const m = getMember(state, input.memberId);
  if (!m) return same(state, fail('not_found', 'Pessoa não encontrada.'));
  if (m.id === input.byId && input.patch.active === false) return same(state, fail('conflict', 'Você não pode desativar o próprio acesso.'));
  const next = { ...m, ...input.patch };
  if (next.role === 'apo' && next.canApprove) return same(state, fail('invalid', 'Apoio não aprova minuta.'));
  const s = audited({ ...state, members: state.members.map((x) => (x.id === m.id ? next : x)) }, input.byId, input.at, 'member.updated', 'member', m.id, `Permissões de ${m.name} alteradas`);
  return { state: s, result: ok(undefined) };
}

export function inviteMember(state: AppState, input: { name: string; email: string; role: Exclude<Member['role'], 'ops'>; byId: string; at: string }): Outcome<Member> {
  const by = getMember(state, input.byId);
  if (!can(by, 'admin')) return same(state, fail('forbidden', 'Só o administrador convida pessoas.'));
  if (!input.name.trim() || !/^\S+@\S+\.\S+$/.test(input.email)) return same(state, fail('invalid', 'Informe nome e e-mail válidos.'));
  if (state.members.some((m) => m.email.toLowerCase() === input.email.toLowerCase())) return same(state, fail('conflict', 'Já existe uma pessoa com este e-mail.'));
  const idr = nextId(state, 'mem');
  const m: Member = { id: idr.id, name: input.name.trim(), email: input.email.trim(), role: input.role, canApprove: false, canValidateDocs: input.role === 'adv', active: true };
  const s = audited({ ...idr.state, members: [...state.members, m] }, input.byId, input.at, 'member.invited', 'member', m.id, `Convite enviado a ${m.name}`);
  return { state: s, result: ok(m) };
}

export function updateTemplateChecklist(state: AppState, input: { templateId: string; checklist: WorkflowTemplate['checklist']; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'admin')) return same(state, fail('forbidden', 'Só o administrador edita checklists.'));
  if (!state.tenant.enabledTemplateIds.includes(input.templateId)) return same(state, fail('forbidden', 'Tipo de caso não habilitado.'));
  if (input.checklist.some((i) => !i.name.trim())) return same(state, fail('invalid', 'Todo item precisa de nome.'));
  const s = audited({ ...state, templates: state.templates.map((t) => (t.id === input.templateId ? { ...t, checklist: input.checklist } : t)) }, input.byId, input.at, 'template.checklist_updated', 'template', input.templateId, 'Checklist do modelo atualizado (vale para casos novos)');
  return { state: s, result: ok(undefined) };
}

export function updateTenant(state: AppState, input: { patch: Partial<AppState['tenant']>; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'admin')) return same(state, fail('forbidden', 'Só o administrador altera a configuração.'));
  const patch = { ...input.patch };
  delete patch.enabledTemplateIds; // tipos de caso são da plataforma, não do escritório
  const s = audited({ ...state, tenant: { ...state.tenant, ...patch } }, input.byId, input.at, 'tenant.updated', 'tenant', 'tenant', 'Configuração do escritório atualizada');
  return { state: s, result: ok(undefined) };
}

// ---------- seletores ----------

export interface ReadinessPart {
  label: string;
  done: number;
  total: number;
}

/** Índice de Preparação (RI-6): contagem determinística de etapas operacionais. Sem IA, sem juízo de mérito. */
export function readiness(state: AppState, caseId: string): { score: number; parts: ReadinessPart[] } {
  const req = state.requests.filter((r) => r.caseId === caseId).flatMap((r) => r.items).filter((i) => i.isRequired);
  const facts = state.facts.filter((f) => f.caseId === caseId && f.status !== 'rejected');
  const drafts = state.drafts.filter((d) => d.caseId === caseId);
  const parts: ReadinessPart[] = [
    { label: 'Documentos obrigatórios conferidos', done: req.filter((i) => i.status === 'approved').length, total: req.length },
    { label: 'Campos extraídos conferidos', done: facts.filter((f) => f.status === 'confirmed' || f.status === 'corrected').length, total: facts.length },
    { label: 'Dossiê aprovado', done: drafts.some((d) => d.status === 'approved') ? 1 : 0, total: 1 },
  ];
  const done = parts.reduce((a, p) => a + p.done, 0);
  const total = parts.reduce((a, p) => a + p.total, 0);
  return { score: total === 0 ? 0 : Math.round((done / total) * 100), parts };
}

// ---------- ciclo de vida do caso, correções e administração (fecha lacunas das telas) ----------

/** Correção de campo SEM fonte: a pessoa aponta página e linha onde o dado aparece; a evidência é verificada em código (RI-2). */
export function correctFactWithSource(
  state: AppState,
  input: { factId: string; value: string; page: number; lineIndex: number; byId: string; at: string },
): Outcome {
  const r = humanFactEdit(state, input);
  if (isFail(r)) return same(state, r);
  const value = input.value.trim();
  if (!value) return same(state, fail('invalid', 'Informe o valor corrigido.'));
  const doc = state.documents.find((d) => d.id === r.fact.documentId);
  const line = doc?.pages.find((p) => p.number === input.page)?.lines[input.lineIndex];
  if (!doc || !line) return same(state, fail('no_evidence', 'Página ou linha inexistente no documento.'));
  if (!line.toLowerCase().includes(value.toLowerCase())) {
    return same(state, fail('no_evidence', 'O valor informado não aparece na linha apontada. Confira a página e a linha.'));
  }
  const evidence: Evidence = { documentId: doc.id, page: input.page, quote: line.trim(), lineIndex: input.lineIndex };
  if (!verifyEvidence(doc, evidence)) return same(state, fail('no_evidence', 'Não foi possível verificar o trecho citado.'));
  const fact: Fact = {
    ...r.fact,
    value,
    evidence,
    status: 'corrected',
    origin: 'human',
    confidence: 'high',
    history: [...r.fact.history, { at: input.at, byId: input.byId, action: 'correct', previousValue: r.fact.value }],
  };
  const s = audited(replaceFact(state, fact), input.byId, input.at, 'fact.corrected', 'fact', fact.id, `Campo "${fact.field}" corrigido com fonte apontada (p. ${input.page})`);
  return { state: s, result: ok(undefined) };
}

/** Revisor devolve a minuta em revisão para rascunho, com motivo obrigatório (T4-014). Quem rejeita é quem pode aprovar. */
export function rejectDraft(state: AppState, input: { draftId: string; reason: string; byId: string; at: string }): Outcome {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'approve')) return same(state, fail('forbidden', 'Só quem pode aprovar rejeita uma minuta.'));
  const draft = state.drafts.find((d) => d.id === input.draftId);
  if (!draft) return same(state, fail('not_found', 'Minuta não encontrada.'));
  if (draft.status !== 'in_review') return same(state, fail('conflict', 'Só minuta em revisão pode ser rejeitada.'));
  if (!input.reason.trim()) return same(state, fail('invalid', 'Informe o motivo da rejeição.'));
  const next: Draft = { ...draft, status: 'draft', rejection: { byId: input.byId, at: input.at, reason: input.reason.trim() } };
  const s = audited({ ...state, drafts: state.drafts.map((d) => (d.id === draft.id ? next : d)) }, input.byId, input.at, 'draft.rejected', 'draft', draft.id, `Minuta v${draft.versionNo} rejeitada: ${input.reason.trim()}`);
  return { state: s, result: ok(undefined) };
}

const touchCase = (state: AppState, caseId: string, at: string, patch: Partial<Case>): AppState => ({
  ...state,
  cases: state.cases.map((c) => (c.id === caseId ? { ...c, ...patch, updatedAt: at, idleDays: 0 } : c)),
});

export function closeCase(state: AppState, input: { caseId: string; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não encerra casos.'));
  const c = getCase(state, input.caseId);
  if (!c) return same(state, fail('not_found', 'Caso não encontrado.'));
  if (c.stage === 'closed') return same(state, fail('conflict', 'O caso já está encerrado.'));
  const s = audited(touchCase(state, c.id, input.at, { stage: 'closed' }), input.byId, input.at, 'case.closed', 'case', c.id, `Caso ${c.code} encerrado`);
  return { state: s, result: ok(undefined) };
}

export function reopenCase(state: AppState, input: { caseId: string; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'work_case')) return same(state, fail('forbidden', 'Seu perfil não reabre casos.'));
  const c = getCase(state, input.caseId);
  if (!c) return same(state, fail('not_found', 'Caso não encontrado.'));
  if (c.stage !== 'closed') return same(state, fail('conflict', 'Só caso encerrado é reaberto.'));
  const s = audited(touchCase(state, c.id, input.at, { stage: 'document_analysis' }), input.byId, input.at, 'case.reopened', 'case', c.id, `Caso ${c.code} reaberto`);
  return { state: s, result: ok(undefined) };
}

/** Trocar o responsável: administrador ou o próprio responsável atual; o novo precisa ser advogado ativo. */
export function reassignCase(state: AppState, input: { caseId: string; responsibleId: string; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  const c = getCase(state, input.caseId);
  if (!c) return same(state, fail('not_found', 'Caso não encontrado.'));
  if (!by || !(can(by, 'admin') || c.responsibleId === by.id)) return same(state, fail('forbidden', 'Só o administrador ou o responsável atual troca o responsável.'));
  const next = getMember(state, input.responsibleId);
  if (!next || !next.active || next.role !== 'adv') return same(state, fail('invalid', 'O novo responsável precisa ser um advogado ativo.'));
  if (next.id === c.responsibleId) return same(state, fail('conflict', 'Esta pessoa já é a responsável.'));
  const s = audited(touchCase(state, c.id, input.at, { responsibleId: next.id }), input.byId, input.at, 'case.reassigned', 'case', c.id, `Responsável de ${c.code} alterado para ${next.name}`);
  return { state: s, result: ok(undefined) };
}

/** Ajusta a data de um prazo CANDIDATO antes de confirmar (TLA-ADV-011). Continua candidato: confirmar é outro ato (RI-4). */
export function adjustCandidateDeadline(state: AppState, input: { deadlineId: string; dueDate: string; byId: string; at: string }): Outcome {
  const actor = actorOf(state, input.byId);
  if (actor.type !== 'human' || !can(actor.member, 'work_case')) return same(state, fail('ai_actor', 'Só uma pessoa ajusta o prazo.'));
  const d = state.deadlines.find((x) => x.id === input.deadlineId);
  if (!d) return same(state, fail('not_found', 'Prazo não encontrado.'));
  if (d.status !== 'candidate') return same(state, fail('conflict', 'Só candidato pode ter a data ajustada.'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return same(state, fail('invalid', 'Informe uma data válida.'));
  const s = audited({ ...state, deadlines: state.deadlines.map((x) => (x.id === d.id ? { ...x, dueDate: input.dueDate } : x)) }, input.byId, input.at, 'deadline.adjusted', 'deadline', d.id, `Data do candidato "${d.title}" ajustada para ${input.dueDate}`);
  return { state: s, result: ok(undefined) };
}

export function updateTemplateSteps(state: AppState, input: { templateId: string; steps: WorkflowTemplate['steps']; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'admin')) return same(state, fail('forbidden', 'Só o administrador edita o fluxo.'));
  if (!state.tenant.enabledTemplateIds.includes(input.templateId)) return same(state, fail('forbidden', 'Tipo de caso não habilitado.'));
  if (input.steps.length === 0 || input.steps.some((x) => !x.name.trim())) return same(state, fail('invalid', 'O fluxo precisa de etapas com nome.'));
  const s = audited({ ...state, templates: state.templates.map((t) => (t.id === input.templateId ? { ...t, steps: input.steps } : t)) }, input.byId, input.at, 'template.steps_updated', 'template', input.templateId, 'Etapas do fluxo atualizadas (valem para casos novos)');
  return { state: s, result: ok(undefined) };
}

/** Pedido de acesso emergencial da plataforma: fica na trilha e visível ao escritório (RI-5, TLA-OPS-002). Não concede leitura de conteúdo. */
export function requestEmergencyAccess(state: AppState, input: { justification: string; hours: 1 | 4 | 24; byId: string; at: string }): Outcome {
  const by = getMember(state, input.byId);
  if (!can(by, 'platform')) return same(state, fail('forbidden', 'Só o operador da plataforma pede acesso emergencial.'));
  if (input.justification.trim().length < 30) return same(state, fail('invalid', 'A justificativa precisa de ao menos 30 caracteres.'));
  const idr = nextId(state, 'emg');
  const req = { id: idr.id, at: input.at, byId: input.byId, justification: input.justification.trim(), hours: input.hours };
  const notice = nextId(idr.state, 'ntc');
  let s: AppState = {
    ...notice.state,
    emergencyRequests: [...state.emergencyRequests, req],
    notices: [...state.notices, { id: notice.id, at: input.at, text: `A plataforma pediu acesso emergencial por ${input.hours} h. Justificativa registrada na trilha.` }],
  };
  s = audited(s, input.byId, input.at, 'ops.emergency_requested', 'tenant', 'tenant', `Acesso emergencial pedido (${input.hours} h): ${req.justification}`);
  return { state: s, result: ok(undefined) };
}
