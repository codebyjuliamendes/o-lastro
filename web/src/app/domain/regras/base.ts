import type { AppState, Case, Member, WorkflowTemplate } from '../types';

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
