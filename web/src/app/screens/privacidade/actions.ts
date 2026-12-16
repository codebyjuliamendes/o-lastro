import { appStore } from '../../domain/store';
import type { Result } from '../../domain/rules';
import { SliceStore, auditVia, useSlice } from '../../domain/slice';
import { attachHash, buildPrivSeed, type Actor, type PrivOutcome, type PrivState } from './logic';

/** Estado próprio da área (chave versionada). Persistência local só para a demonstração; dados sintéticos. */
export const PRIV_KEY = 'lastro.mock.privacidade.v1';
export const privStore = new SliceStore<PrivState>(PRIV_KEY, buildPrivSeed);

export const usePriv = (store: SliceStore<PrivState> = privStore): PrivState => useSlice(store);

export function currentActor(): Actor {
  const s = appStore.getState();
  const m = s.members.find((x) => x.id === s.currentUserId);
  return { id: s.currentUserId, role: m?.role ?? 'ops' };
}

/**
 * Executa uma regra pura, grava o estado só se deu certo e registra a trilha encadeada (RI-5) com protocolo/id, nunca com
 * dado pessoal. O hash do evento fica ligado ao pedido/incidente (sobrevive à anonimização).
 */
export function run<T>(fn: (s: PrivState, ctx: { actor: Actor; at: string }) => PrivOutcome<T>, store: SliceStore<PrivState> = privStore): Result<T> {
  const ctx = { actor: currentActor(), at: new Date().toISOString() };
  const out = fn(store.getState(), ctx);
  if (!out.result.ok) return out.result;
  store.set(out.state);
  if (out.audit) {
    const { ref, ...desc } = out.audit;
    auditVia({ ...desc, actorId: ctx.actor.id, at: ctx.at });
    if (ref) {
      const audit = appStore.getState().audit;
      const hash = audit[audit.length - 1]?.hash;
      if (hash) store.set(attachHash(store.getState(), ref, hash));
    }
  }
  return out.result;
}
