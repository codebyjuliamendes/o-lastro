import { useCallback, useSyncExternalStore } from 'react';
import type { AppState, Member } from './types';
import { currentMember, type Outcome, type Result } from './rules';
import { buildSeed } from './seed';

/**
 * Store local do MOCK (sem backend). Persistência em localStorage só para a demonstração sobreviver a recarregar;
 * "Restaurar demonstração" volta à seed sintética. Nada aqui é dado real (CLAUDE.md §9.2).
 */
const KEY = 'lastro.mock.estado.v2';

function load(): AppState {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as AppState;
  } catch {
    /* estado corrompido: recomeça da seed */
  }
  return buildSeed();
}

type Listener = () => void;

export class AppStore {
  private state: AppState;
  private listeners = new Set<Listener>();
  constructor(initial?: AppState, private readonly persist = true) {
    this.state = initial ?? load();
  }
  getState = (): AppState => this.state;
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private set(next: AppState): void {
    this.state = next;
    if (this.persist && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* cota cheia: segue só em memória */
      }
    }
    this.listeners.forEach((l) => l());
  }
  /** Executa uma regra pura sobre o estado atual; só grava se deu certo. */
  act<T>(fn: (s: AppState, ctx: { byId: string; at: string }) => Outcome<T>): Result<T> {
    const o = fn(this.state, { byId: this.state.currentUserId, at: new Date().toISOString() });
    if (o.result.ok) this.set(o.state);
    return o.result;
  }
  switchUser(memberId: string): void {
    if (this.state.members.some((m) => m.id === memberId)) this.set({ ...this.state, currentUserId: memberId });
  }
  reset(): void {
    this.set(buildSeed());
  }
  /** Para telas que precisam de uma mutação simples e sem regra (ex.: avisos). Regras de negócio vão em rules.ts. */
  replace(next: AppState): void {
    this.set(next);
  }
}

export const appStore = new AppStore();

export function useAppState(store: AppStore = appStore): AppState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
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
