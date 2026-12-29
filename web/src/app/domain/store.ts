import { useCallback } from 'react';
import type { AppState, Member } from './types';
import { currentMember, type Outcome, type Result } from './rules';
import { buildSeed } from './seed';
import { APP_STATE_KEY, defaultSource } from './fonte';
import { Store } from './store-base';
import { rootStore, useStoreSelector } from './raiz';

/**
 * Estado principal do MOCK (sem backend): a fatia `app` do store raiz. Persistência pela porta `StateSource`
 * (localStorage na demonstração); "Restaurar demonstração" volta à seed sintética. Nada aqui é dado real (CLAUDE.md §9.2).
 */
export const APP_KEY = APP_STATE_KEY;

export class AppStore extends Store<AppState> {
  constructor(initial?: AppState, persist = true) {
    super(APP_KEY, buildSeed, defaultSource, persist, initial);
  }
  /** Executa uma regra pura sobre o estado atual; só grava se deu certo. */
  act<T>(fn: (s: AppState, ctx: { byId: string; at: string }) => Outcome<T>): Result<T> {
    const state = this.getState();
    const o = fn(state, { byId: state.currentUserId, at: new Date().toISOString() });
    if (o.result.ok) this.set(o.state);
    return o.result;
  }
  switchUser(memberId: string): void {
    const state = this.getState();
    if (state.members.some((m) => m.id === memberId)) this.set({ ...state, currentUserId: memberId });
  }
  /** Para telas que precisam de uma mutação simples e sem regra (ex.: avisos). Regras de negócio vão em rules.ts. */
  replace(next: AppState): void {
    this.set(next);
  }
}

export const appStore = new AppStore();
rootStore.register(appStore);

const whole = (s: AppState): AppState => s;

export function useAppState(store: AppStore = appStore): AppState {
  return useStoreSelector(store, whole);
}

export interface UseApp {
  state: AppState;
  me: Member;
  act: AppStore['act'];
  switchUser: (id: string) => void;
  reset: () => void;
}

export function useApp(store: AppStore = appStore): UseApp {
  const state = useAppState(store);
  const me = currentMember(state) ?? state.members[0]!;
  const act = useCallback<AppStore['act']>((fn) => store.act(fn), [store]);
  return { state, me, act, switchUser: (id) => store.switchUser(id), reset: () => store.reset() };
}
