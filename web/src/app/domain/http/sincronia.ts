import type { AppState } from '../types';
import { enc, type ApiClient, type CaseDto, type ClientDto, type DocumentDto, type DraftDto, type FactDto, type InternalDeadlineDto, type MemberDto, type PageTextDto, type ProceduralDeadlineDto, type SessionDto } from './api';
import type { ApiMeta, ApiSnapshot } from './mapeadores';

/**
 * Leitura (hidratação) e gravação (tradução de mudanças do AppState em chamadas da API).
 * As telas continuam chamando as regras puras (rules.ts); o adaptador compara o estado antes/depois e traduz SÓ as
 * transições que o contrato tem. O resto fica local (lista em docs/integracao-front-http.md). Depois de cada lote:
 * invalidação + refetch (ADR-014), então o servidor sempre tem a palavra final (inclusive quando recusa).
 */

export async function loadSnapshot(api: ApiClient): Promise<ApiSnapshot> {
  const [session, clients, cases] = await Promise.all([
    api.call<SessionDto>('GET', '/v1/session'),
    api.list<ClientDto>('/v1/clients'),
    api.list<CaseDto>('/v1/cases'),
  ]);
  // EP-MEM-001 exige member.read: sem ele, segue só com a pessoa logada.
  const members = await api.list<MemberDto>('/v1/members').catch(() => [] as MemberDto[]);
  const perCase = await Promise.all(
    cases.map(async (c) => {
      const id = enc(c.id);
      const [docs, facts, drafts, internal, procedural] = await Promise.all([
        api.list<DocumentDto>(`/v1/cases/${id}/documents`),
        api.list<FactDto>(`/v1/cases/${id}/facts`),
        api.list<DraftDto>(`/v1/cases/${id}/drafts`),
        api.list<InternalDeadlineDto>(`/v1/cases/${id}/internal-deadlines`),
        api.list<ProceduralDeadlineDto>(`/v1/cases/${id}/procedural-deadlines`),
      ]);
      const docDetails = await Promise.all(docs.map((d) => api.call<DocumentDto>('GET', `/v1/documents/${enc(d.id)}`)));
      const draftDetails = await Promise.all(drafts.map((d) => api.call<DraftDto>('GET', `/v1/drafts/${enc(d.id)}`)));
      return { docDetails, facts, draftDetails, internal, procedural };
    }),
  );
  const documents = perCase.flatMap((p) => p.docDetails);
  const pages: Record<string, PageTextDto[]> = {};
  await Promise.all(
    documents.map(async (d) => {
      const vid = d.currentVersionId ?? d.versions?.[d.versions.length - 1]?.id;
      if (!vid) return;
      // EP-DOC-009 lista só os metadados; o texto vem do detalhe de cada página (EP-DOC-010).
      const list = await api.list<{ pageNo: number }>(`/v1/document-versions/${enc(vid)}/pages`).catch(() => []);
      const full = await Promise.all(
        list.map((p) => api.call<PageTextDto>('GET', `/v1/document-versions/${enc(vid)}/pages/${p.pageNo}`).catch(() => undefined)),
      );
      pages[vid] = full.filter((p): p is PageTextDto => p !== undefined);
    }),
  );
  return {
    session,
    members,
    clients,
    cases,
    documents,
    pages,
    facts: perCase.flatMap((p) => p.facts),
    drafts: perCase.flatMap((p) => p.draftDetails),
    internalDeadlines: perCase.flatMap((p) => p.internal),
    proceduralDeadlines: perCase.flatMap((p) => p.procedural),
  };
}

/** Uma chamada de gravação, já com tudo que a API pede. `label` aparece no aviso se o servidor recusar. */
export interface ApiOp {
  label: string;
  method: 'POST' | 'PATCH';
  path: string;
  body?: unknown;
  ifMatch?: number;
  mergePatch?: boolean;
}

/** Compara antes/depois e devolve as chamadas da API que reproduzem as mudanças que o contrato cobre. */
export function diffToOps(prev: AppState, next: AppState, meta: ApiMeta): ApiOp[] {
  const ops: ApiOp[] = [];
  const known = new Set(meta.caseIds);

  // Fatos (EP-AIX-004/005): conferir, corrigir, rejeitar. Ato humano (RI-1) - o servidor confere a permissão.
  const prevFacts = new Map(prev.facts.map((f) => [f.id, f]));
  for (const f of next.facts) {
    const p = prevFacts.get(f.id);
    const row = meta.factRow[f.id];
    if (!p || row === undefined || p.status === f.status && p.value === f.value) continue;
    const path = `/v1/facts/${enc(f.id)}`;
    if (f.status === 'corrected' || (f.value !== p.value && f.status !== 'rejected')) {
      ops.push({ label: `Corrigir "${f.field}"`, method: 'PATCH', path, body: { valueText: f.value }, ifMatch: row, mergePatch: true });
    } else if (f.status === 'confirmed') {
      ops.push({ label: `Conferir "${f.field}"`, method: 'POST', path: `${path}/review`, body: { decision: 'confirmed' }, ifMatch: row });
    } else if (f.status === 'rejected') {
      ops.push({ label: `Rejeitar "${f.field}"`, method: 'POST', path: `${path}/review`, body: { decision: 'rejected', reason: 'Rejeitado na conferência' }, ifMatch: row });
    }
  }

  // Documentos (EP-DOC-012/013): agem na versão corrente.
  const prevDocs = new Map(prev.documents.map((d) => [d.id, d]));
  for (const d of next.documents) {
    const p = prevDocs.get(d.id);
    const vid = meta.docVersion[d.id];
    if (!p || !vid || p.validation === d.validation) continue;
    if (d.validation === 'approved') ops.push({ label: `Validar "${d.name}"`, method: 'POST', path: `/v1/document-versions/${enc(vid)}/validate`, body: {} });
    else if (d.validation === 'rejected' || d.validation === 'resubmission_requested') {
      const reason = next.requests.flatMap((r) => r.items).find((i) => i.documentId === d.id)?.rejectionReason ?? 'Reenvio solicitado pela equipe';
      ops.push({ label: `Devolver "${d.name}"`, method: 'POST', path: `/v1/document-versions/${enc(vid)}/reject`, body: { reason } });
    }
  }

  // Minutas (DRF-011, APR-001/002): enviar para revisão, aprovar (hash do servidor), rejeitar.
  const prevDrafts = new Map(prev.drafts.map((d) => [d.id, d]));
  for (const d of next.drafts) {
    const p = prevDrafts.get(d.id);
    const hash = meta.draftHash[d.id];
    if (!p || hash === undefined) continue;
    const path = `/v1/draft-versions/${enc(d.id)}`;
    if (p.status === 'draft' && d.status === 'in_review') ops.push({ label: `Enviar minuta v${d.versionNo} para revisão`, method: 'POST', path: `${path}/submit-review`, body: {} });
    else if (p.status !== 'approved' && d.status === 'approved') ops.push({ label: `Aprovar minuta v${d.versionNo}`, method: 'POST', path: `${path}/approve`, body: { contentHash: hash } });
    else if (p.status === 'in_review' && d.status === 'draft' && d.rejection) ops.push({ label: `Rejeitar minuta v${d.versionNo}`, method: 'POST', path: `${path}/reject`, body: { reason: d.rejection.reason } });
  }

  // Prazos (EP-DLN-002/005/007). RI-4: processual nasce pendente e só é confirmado por pessoa (o servidor confere).
  const fromServer = new Set(meta.deadlineIds);
  const prevDl = new Map(prev.deadlines.map((d) => [d.id, d]));
  for (const d of next.deadlines) {
    if (!known.has(d.caseId)) continue;
    const p = prevDl.get(d.id);
    if (!p && !fromServer.has(d.id)) {
      if (d.kind === 'internal') {
        ops.push({ label: `Criar prazo "${d.title}"`, method: 'POST', path: `/v1/cases/${enc(d.caseId)}/internal-deadlines`, body: { kind: 'internal', title: d.title, dueAt: `${d.dueDate}T12:00:00.000Z` } });
      } else {
        ops.push({
          label: `Registrar prazo processual "${d.title}"`,
          method: 'POST',
          path: `/v1/cases/${enc(d.caseId)}/procedural-deadlines`,
          body: { title: d.title, dueDate: d.dueDate, countingNotes: d.source || 'Registrado pela equipe', responsibleId: next.currentUserId },
        });
      }
      continue;
    }
    const row = meta.procRow[d.id];
    if (p && row !== undefined && d.kind === 'procedural' && p.status === 'candidate' && d.status === 'confirmed') {
      ops.push({ label: `Confirmar prazo "${d.title}"`, method: 'POST', path: `/v1/procedural-deadlines/${enc(d.id)}/confirm`, ifMatch: row });
    }
  }
  return ops;
}

export async function runOp(api: ApiClient, op: ApiOp): Promise<void> {
  await api.call(op.method, op.path, {
    ...(op.body !== undefined && { body: op.body }),
    ...(op.ifMatch !== undefined && { ifMatch: op.ifMatch }),
    ...(op.mergePatch && { mergePatch: true }),
    idempotent: op.method === 'POST',
  });
}
