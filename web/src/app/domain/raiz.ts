import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { Store } from './store-base';

/**
 * Store RAIZ: um só lugar que conhece todas as fatias do app (estado principal + áreas), cada uma pela sua chave.
 * As fatias continuam donas do próprio estado; o raiz agrega para leitura (snapshot) e para o reset geral.
 */
export type RootSnapshot = Readonly<Record<string, unknown>>;

class RootStore {
  private slices = new Map<string, Store<unknown>>();
  private snapshot: RootSnapshot = {};
  private dirty = true;
  private listeners = new Set<() => void>();

  register<T>(store: Store<T>): void {
    this.slices.set(store.key, store as Store<unknown>);
    store.subscribe(() => {
      this.dirty = true;
      this.listeners.forEach((l) => l());
    });
    this.dirty = true;
  }
  slice<T>(key: string): Store<T> | undefined {
    return this.slices.get(key) as Store<T> | undefined;
  }
  /** Snapshot estável: mesma identidade enquanto nenhuma fatia mudar (exigência do useSyncExternalStore). */
  getSnapshot = (): RootSnapshot => {
    if (this.dirty) {
      this.snapshot = Object.fromEntries([...this.slices].map(([k, s]) => [k, s.getState()]));
      this.dirty = false;
    }
    return this.snapshot;
  };
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  /** Restaura as fatias aceitas pelo filtro (padrão: todas). */
  reset(filter: (key: string) => boolean = () => true): void {
    this.slices.forEach((s, k) => filter(k) && s.reset());
  }
}

export const rootStore = new RootStore();

/** Seletor tipado de uma fatia pelo nome da chave. */
export const selectSlice =
  <T>(key: string) =>
  (snap: RootSnapshot): T =>
    snap[key] as T;

/**
 * Lê um pedaço derivado de um store. O resultado é guardado por identidade do estado, então seletor que devolve
 * lista nova (filter/map) não causa laço de render; só re-renderiza quando o estado muda e o valor selecionado também.
 */
export function useStoreSelector<T, R>(store: Pick<Store<T>, 'getState' | 'subscribe'>, selector: (state: T) => R): R {
  const cache = useRef<{ state: T; selector: (state: T) => R; value: R } | null>(null);
  const get = useCallback(() => {
    const state = store.getState();
    const c = cache.current;
    if (c && c.state === state && c.selector === selector) return c.value;
    const value = selector(state);
    cache.current = { state, selector, value };
    return value;
  }, [store, selector]);
  return useSyncExternalStore(store.subscribe, get, get);
}
