import type { AppState, Case, Member } from './types';
import { currentMember } from './rules';

/**
 * Seletores tipados do estado principal, para `useStoreSelector(appStore, ...)`. Fábricas (`selectCase(id)`) devem ser
 * memorizadas pelo chamador (useMemo) para não recriar a função a cada render.
 */
export const selectCurrentMember = (s: AppState): Member | undefined => currentMember(s);
export const selectMembers = (s: AppState): Member[] => s.members;
export const selectCases = (s: AppState): Case[] => s.cases;
export const selectOpenCases = (s: AppState): Case[] => s.cases.filter((c) => c.stage !== 'closed');
export const selectCase =
  (id: string) =>
  (s: AppState): Case | undefined =>
    s.cases.find((c) => c.id === id);
export const selectCasesOf =
  (memberId: string) =>
  (s: AppState): Case[] =>
    s.cases.filter((c) => c.responsibleId === memberId);
