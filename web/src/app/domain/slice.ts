import { useSyncExternalStore } from 'react';
import { appStore } from './store';
import { appendAudit } from './rules';

/**
 * Estado de uma ÁREA nova (comunicação, financeiro, privacidade...) fora do AppState principal, para áreas em paralelo
 * não colidirem em types.ts/rules.ts. Persistência própria (localStorage) e hook de leitura. Dados SINTÉTICOS.
 * Regras da área vivem em funções puras `(slice, input) => Result`; a trilha (RI-5) é gravada pelo AppState via `auditVia`.
 */
const REGISTRY = new Set<{ reset: () => void }>();
/** Restaura TODAS as áreas com estado próprio (usado por "Restaurar demonstração"). */
export function resetAllSlices(): void {
  REGISTRY.forEach((s) => s.reset());
}

export class SliceStore<T> {
  private state: T;
  private listeners = new Set<() => void>();
  constructor(private readonly key: string, private readonly seed: () => T, private readonly persist = true) {
    this.state = this.load();
    REGISTRY.add(this);
  }
  private load(): T {
    try {
      const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(this.key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      /* corrompido: recomeça da seed */
    }
    return this.seed();
  }
  getState = (): T => this.state;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  set(next: T): void {
    this.state = next;
    if (this.persist && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.key, JSON.stringify(next));
      } catch {
        /* cota cheia: segue em memória */
      }
    }
    this.listeners.forEach((l) => l());
  }
  reset(): void {
    this.set(this.seed());
  }
}

export function useSlice<T>(store: SliceStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Registra um evento na trilha encadeada do AppState (RI-5). Ator = pessoa logada. */
export function auditVia(summary: { action: string; objectType: string; objectId: string; summary: string; actorId?: string; at?: string }): void {
  const s = appStore.getState();
  const actorId = summary.actorId ?? s.currentUserId;
  const member = s.members.find((m) => m.id === actorId);
  appStore.replace(
    appendAudit(s, {
      actorId,
      actorType: actorId === 'ai' ? 'ai' : actorId === 'system' ? 'system' : member ? 'human' : 'system',
      action: summary.action,
      objectType: summary.objectType,
      objectId: summary.objectId,
      summary: summary.summary,
      at: summary.at ?? new Date().toISOString(),
    }),
  );
}
