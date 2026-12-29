import { APP_KEY, appStore } from './store';
import { defaultSource } from './fonte';
import { Store } from './store-base';
import { rootStore, useStoreSelector } from './raiz';
import { appendAudit } from './rules';

/**
 * Estado de uma ÁREA nova (comunicação, financeiro, privacidade...) fora do AppState principal, para áreas em paralelo
 * não colidirem em types.ts/rules.ts. Persistência própria (localStorage) e hook de leitura. Dados SINTÉTICOS.
 * Regras da área vivem em funções puras `(slice, input) => Result`; a trilha (RI-5) é gravada pelo AppState via `auditVia`.
 */

/** Restaura TODAS as áreas com estado próprio (usado por "Restaurar demonstração"); o estado principal tem o seu reset. */
export function resetAllSlices(): void {
  rootStore.reset((key) => key !== APP_KEY);
}

/** Fatia de uma área: o mesmo `Store` do app, registrada no store raiz pela chave. */
export class SliceStore<T> extends Store<T> {
  constructor(key: string, seed: () => T, persist = true) {
    super(key, seed, defaultSource, persist);
    rootStore.register(this);
  }
}

const identity = <T,>(s: T): T => s;

export function useSlice<T>(store: SliceStore<T>): T {
  return useStoreSelector(store, identity as (s: T) => T);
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
