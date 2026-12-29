import type { AppState, Draft, DraftBlock, Fact, WorkflowTemplate } from '../types';
import { type Outcome, ok, fail, same } from './resultado';
import { demoHash, nextId, getMember, getCase, getTemplate, can } from './base';
import { actorOf, audited } from './trilha';
import { touchCase } from './casos';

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
