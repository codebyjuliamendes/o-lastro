import type { AppState, CaseDocument, Confidence, DocPage, Evidence, Fact } from '../types';
import { type Outcome, ok, fail, same } from './resultado';
import { nextId, getMember, getCase, getTemplate, can } from './base';
import { audited } from './trilha';
import { verifyEvidence } from './evidencia';
import { touchCase } from './casos';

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
