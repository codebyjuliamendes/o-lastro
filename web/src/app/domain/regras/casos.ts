import type { AppState, Case, RequestItem } from '../types';
import { type Outcome, ok, fail, same } from './resultado';
import { nextId, getMember, getCase, getTemplate, can } from './base';
import { audited } from './trilha';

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
export const touchCase = (state: AppState, caseId: string, at: string, patch: Partial<Case>): AppState => ({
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
