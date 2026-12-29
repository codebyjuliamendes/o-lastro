import type { AppState, Member, WorkflowTemplate } from '../types';
import { type Outcome, ok, fail, same } from './resultado';
import { nextId, getMember, can } from './base';
import { audited } from './trilha';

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
