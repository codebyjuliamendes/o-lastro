import type {
  AppState,
  CaseDocument,
  CaseStage,
  Case,
  Client,
  Confidence,
  Deadline,
  Draft,
  DraftStatus,
  Fact,
  FactStatus,
  Member,
  Role,
} from '../types';
import type {
  CaseDto,
  ClientDto,
  DocumentDto,
  DraftDto,
  DraftVersionDto,
  FactDto,
  InternalDeadlineDto,
  MemberDto,
  MemberRoleApi,
  PageTextDto,
  ProceduralDeadlineDto,
  SessionDto,
} from './api';

/**
 * Mapeadores API -> AppState, por fatia. Funções puras (testadas com fixtures). O servidor é a fonte de verdade:
 * o front só traduz nomes/enums e guarda em `ApiMeta` o que precisa para gravar de volta (rowVersion, versão corrente
 * do documento, hash da versão da minuta). RI-2: fato sem citação fica SEM `evidence` (a UI mostra "não verificada").
 */

/** Tudo que a hidratação leu do backend. */
export interface ApiSnapshot {
  session: SessionDto;
  members: MemberDto[];
  clients: ClientDto[];
  cases: CaseDto[];
  /** Documentos com `versions` (EP-DOC-004). */
  documents: DocumentDto[];
  /** Texto das páginas por id de VERSÃO de documento (EP-DOC-009). */
  pages: Record<string, PageTextDto[]>;
  facts: FactDto[];
  /** Minutas com `versions` (EP-DRF-003). */
  drafts: DraftDto[];
  internalDeadlines: InternalDeadlineDto[];
  proceduralDeadlines: ProceduralDeadlineDto[];
}

/** O que as gravações precisam e que o AppState não guarda. */
export interface ApiMeta {
  caseIds: string[];
  /** fato -> rowVersion (If-Match de EP-AIX-004/005). */
  factRow: Record<string, number>;
  /** documento -> versão corrente (EP-DOC-012/013 agem na VERSÃO). */
  docVersion: Record<string, string>;
  /** versão de minuta -> contentHash (APR-001 confere o hash). */
  draftHash: Record<string, string>;
  /** prazo processual -> rowVersion (EP-DLN-007). */
  procRow: Record<string, number>;
  /** ids de prazo que vieram do servidor (o resto é novo e vira POST). */
  deadlineIds: string[];
  /** Índice de Preparação calculado no servidor (RI-6), por caso; a tela local ainda calcula o seu. */
  readiness: Record<string, { pct: string; formulaVersion: number }>;
}

export function mapRole(r: MemberRoleApi): Role {
  if (r === 'owner' || r === 'admin') return 'adm';
  if (r === 'lawyer') return 'adv';
  return 'apo';
}

export function mapMembers(session: SessionDto, members: MemberDto[]): Member[] {
  const list = members.map<Member>((m) => {
    const role = mapRole(m.role);
    const isMe = m.id === session.membership?.id;
    return {
      id: m.id,
      name: m.fullName ?? m.email ?? 'Membro',
      email: m.email ?? '',
      role,
      canApprove: isMe ? session.permissions.includes('draft.approve') : m.role === 'lawyer' || m.role === 'owner',
      canValidateDocs: isMe ? session.permissions.includes('document.validate') : role !== 'apo',
      active: m.status === 'active',
    };
  });
  const meId = session.membership?.id;
  if (meId && !list.some((m) => m.id === meId)) {
    // sem permissão de listar membros: ao menos a pessoa logada existe
    list.push({
      id: meId,
      name: session.user.fullName ?? session.user.email ?? 'Você',
      email: session.user.email ?? '',
      role: mapRole(session.role),
      canApprove: session.permissions.includes('draft.approve'),
      canValidateDocs: session.permissions.includes('document.validate'),
      active: true,
    });
  }
  return list;
}

/** CPF nunca vem inteiro da API (só os 4 últimos dígitos); a lista mostra mascarado (REQ-UX-017). */
export function maskLast4(last4?: string | null): string {
  if (!last4 || !/^\d{4}$/.test(last4)) return '***.***.***-**';
  return `***.***.*${last4.slice(0, 2)}-${last4.slice(2)}`;
}

export function mapClient(c: ClientDto): Client {
  return { id: c.id, name: c.name, cpfMasked: maskLast4(c.documentLast4), email: '', phone: '' };
}

const STAGE: Record<string, CaseStage> = {
  intake: 'intake',
  awaiting_documents: 'awaiting_documents',
  document_analysis: 'document_analysis',
  legal_analysis: 'legal_analysis',
  drafting: 'drafting',
  professional_review: 'professional_review',
  ready_to_file: 'ready_to_file',
  filed: 'ready_to_file',
  monitoring: 'closed',
  closed: 'closed',
};
const STEP: Record<CaseStage, number> = {
  intake: 0,
  awaiting_documents: 0,
  document_analysis: 1,
  legal_analysis: 2,
  drafting: 2,
  professional_review: 3,
  ready_to_file: 3,
  closed: 3,
};

export function mapCase(c: CaseDto, base: Pick<AppState, 'templates'>, now: Date): Case {
  const stage = c.status === 'closed' || c.status === 'archived' ? 'closed' : (STAGE[c.stage] ?? 'intake');
  // O tipo de caso do front (modelo + checklist) ainda é local: casa pela especialidade, senão o primeiro modelo.
  const tpl = base.templates.find((t) => t.specialtyId === c.specialtyId) ?? base.templates[0];
  const steps = tpl?.steps.length ?? 1;
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    clientId: c.clientId,
    templateId: tpl?.id ?? '',
    responsibleId: c.responsibleId ?? '',
    stage,
    stepIndex: Math.min(STEP[stage], steps - 1),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    idleDays: Math.max(0, Math.floor((now.getTime() - Date.parse(c.updatedAt)) / 86_400_000)),
  };
}

export function currentVersion(d: DocumentDto) {
  const vs = d.versions ?? [];
  return vs.find((v) => v.id === d.currentVersionId) ?? [...vs].sort((a, b) => b.versionNo - a.versionNo)[0];
}

export function mapDocument(d: DocumentDto, pages: Record<string, PageTextDto[]>): CaseDocument {
  const v = currentVersion(d);
  const texts = v ? (pages[v.id] ?? []).filter((p) => p.isCurrent !== false) : [];
  return {
    id: d.id,
    caseId: d.caseId,
    name: d.title,
    docType: d.docType ?? 'outro',
    receivedAt: v?.createdAt ?? d.createdAt,
    validation: v?.validationStatus ?? 'pending',
    flaggedHiddenText: false,
    pages: [...texts].sort((a, b) => a.pageNo - b.pageNo).map((p) => ({ number: p.pageNo, lines: (p.text ?? '').split(/\r?\n/) })),
  };
}

export function bandOf(confidence?: string | null): Confidence {
  const n = confidence === null || confidence === undefined ? NaN : Number(confidence);
  if (Number.isNaN(n)) return 'low';
  if (n >= 0.85) return 'high';
  if (n >= 0.6) return 'mid';
  return 'low';
}

const FACT_STATUS: Record<FactDto['status'], FactStatus> = { proposed: 'suggested', confirmed: 'confirmed', corrected: 'corrected', rejected: 'rejected' };

export function factValue(f: FactDto): string {
  if (f.valueText !== null && f.valueText !== undefined) return f.valueText;
  if (f.valueNumeric !== null && f.valueNumeric !== undefined) return f.valueNumeric;
  if (f.valueDate !== null && f.valueDate !== undefined) return f.valueDate;
  if (f.valueJson !== null && f.valueJson !== undefined) return JSON.stringify(f.valueJson);
  return '';
}

/** versionToDoc: id de versão de documento -> id do documento (a citação aponta a versão). */
export function mapFact(f: FactDto, versionToDoc: Record<string, string>, docs: CaseDocument[]): Fact {
  const c = f.citations?.find((x) => versionToDoc[x.documentVersionId]);
  const documentId = c ? versionToDoc[c.documentVersionId]! : '';
  let evidence: Fact['evidence'];
  if (c) {
    const page = docs.find((d) => d.id === documentId)?.pages.find((p) => p.number === c.pageNo);
    const lineIndex = Math.max(0, page?.lines.findIndex((l) => l.includes((c.quote ?? '').trim().split(/\r?\n/)[0] ?? '')) ?? 0);
    evidence = { documentId, page: c.pageNo, quote: c.quote, lineIndex };
  }
  return {
    id: f.id,
    caseId: f.caseId,
    documentId,
    field: f.label,
    value: factValue(f),
    ...(evidence && { evidence }),
    confidence: bandOf(f.confidence),
    status: FACT_STATUS[f.status],
    origin: 'ai',
    history: [],
  };
}

const DRAFT_STATUS: Record<DraftVersionDto['reviewState'], DraftStatus> = {
  sealed: 'draft',
  rendering: 'draft',
  render_failed: 'draft',
  in_review: 'in_review',
  approved: 'approved',
  rejected: 'draft',
  superseded: 'superseded',
};

/** Cada VERSÃO da API vira um `Draft` do front (o front trata versão como unidade de aprovação). id = id da versão. */
export function mapDraftVersion(v: DraftVersionDto): Draft {
  const blocks = (v.content.blocks ?? []).map((b, i) => ({
    id: b.id ?? `b${i}`,
    heading: b.heading ?? b.title ?? '',
    text: b.text ?? '',
    factIds: b.factIds ?? [],
    origin: v.createdByActor === 'ai' ? ('ai' as const) : ('human' as const),
  }));
  return {
    id: v.id,
    caseId: v.caseId,
    versionNo: v.versionNo,
    blocks,
    status: DRAFT_STATUS[v.reviewState],
    createdAt: v.createdAt,
    createdById: v.createdBy ?? (v.createdByActor === 'ai' ? 'ai' : 'system'),
    ...(v.reviewState === 'approved' && { sealedHash: v.contentHash }),
    ...(v.reviewState === 'rejected' && { rejection: { byId: '', at: v.createdAt, reason: 'Rejeitada na revisão (ver aprovações no servidor).' } }),
  };
}

export function mapInternalDeadline(d: InternalDeadlineDto): Deadline {
  return {
    id: d.id,
    caseId: d.caseId,
    kind: 'internal',
    status: d.status === 'canceled' ? 'discarded' : 'confirmed',
    title: d.title,
    dueDate: d.dueAt.slice(0, 10),
    source: d.source,
  };
}

export function mapProceduralDeadline(d: ProceduralDeadlineDto): Deadline {
  const status: Deadline['status'] = d.status === 'pending_confirmation' ? 'candidate' : d.status === 'canceled' || d.status === 'dismissed' ? 'discarded' : 'confirmed';
  return { id: d.id, caseId: d.caseId, kind: 'procedural', status, title: d.title, dueDate: d.dueDate, source: d.legalBasis ?? 'Registrado no servidor' };
}

/**
 * Monta o AppState a partir do snapshot da API. `base` fornece as partes que a API ainda não tem (modelos de tipo de
 * caso, configuração do escritório, pedidos de documento, avisos, trilha local, exportações): ver docs/integracao-front-http.md.
 */
export function mapSnapshot(snap: ApiSnapshot, base: AppState, now = new Date()): { state: AppState; meta: ApiMeta } {
  const members = mapMembers(snap.session, snap.members);
  const documents = snap.documents.map((d) => mapDocument(d, snap.pages));
  const versionToDoc: Record<string, string> = {};
  const docVersion: Record<string, string> = {};
  for (const d of snap.documents) {
    for (const v of d.versions ?? []) versionToDoc[v.id] = d.id;
    const cv = currentVersion(d);
    if (cv) docVersion[d.id] = cv.id;
  }
  const versions = snap.drafts.flatMap((d) => d.versions ?? []);
  const meta: ApiMeta = {
    caseIds: snap.cases.map((c) => c.id),
    factRow: Object.fromEntries(snap.facts.map((f) => [f.id, f.rowVersion])),
    docVersion,
    draftHash: Object.fromEntries(versions.map((v) => [v.id, v.contentHash])),
    procRow: Object.fromEntries(snap.proceduralDeadlines.map((d) => [d.id, d.rowVersion])),
    deadlineIds: [...snap.internalDeadlines, ...snap.proceduralDeadlines].map((d) => d.id),
    readiness: Object.fromEntries(snap.cases.filter((c) => c.readiness).map((c) => [c.id, c.readiness!])),
  };
  const state: AppState = {
    ...base,
    currentUserId: snap.session.membership?.id ?? members[0]?.id ?? base.currentUserId,
    tenant: { ...base.tenant, name: snap.session.tenant.displayName ?? base.tenant.name },
    members,
    clients: snap.clients.filter((c) => !c.archivedAt).map(mapClient),
    cases: snap.cases.map((c) => mapCase(c, base, now)),
    documents,
    facts: snap.facts.map((f) => mapFact(f, versionToDoc, documents)),
    drafts: versions.map(mapDraftVersion),
    deadlines: [...snap.internalDeadlines.map(mapInternalDeadline), ...snap.proceduralDeadlines.map(mapProceduralDeadline)],
    // pedidos e exportações da seed apontam casos que não existem no servidor: some com eles
    requests: base.requests.filter((r) => meta.caseIds.includes(r.caseId)),
    exports: base.exports.filter((e) => meta.caseIds.includes(e.caseId)),
  };
  return { state, meta };
}
