import type { StateSource } from '../fonte';
import type { AppState, Notice } from '../types';
import type { ApiClient } from './api';
import { HttpApiError } from './api';
import { mapSnapshot, type ApiMeta } from './mapeadores';
import { diffToOps, loadSnapshot, runOp } from './sincronia';

/**
 * Adaptador HTTP da porta `StateSource`. Leitura síncrona de um cache HIDRATADO antes do primeiro render; gravação
 * traduz as mudanças do estado principal em chamadas da API, em fila, e depois refaz a leitura (invalidação + refetch).
 * Chaves de outras áreas (fatias sem endpoint) continuam no `fallback` (localStorage): ficam só locais.
 */
export interface HttpSource extends StateSource {
  /** Lê tudo do backend e preenche o cache. Rejeita se o backend não responder. */
  hydrate(): Promise<void>;
  /** Chamado quando o servidor devolve estado novo (após gravação). Ligar em `appStore.replace`. */
  onRemoteChange(listener: (state: AppState) => void): void;
  /** Resolve quando a fila de gravações esvaziar (testes e diagnóstico). */
  idle(): Promise<void>;
  meta(): ApiMeta | undefined;
}

export interface HttpSourceOptions {
  api: ApiClient;
  /** Chave do estado principal (`APP_KEY` de store.ts; recebida aqui para não importar o store antes da hidratação). */
  appKey: string;
  /** Estado de base para o que a API não tem (seed sintética). */
  base: () => AppState;
  fallback: StateSource;
  now?: () => Date;
}

export function describeError(e: unknown): string {
  if (e instanceof HttpApiError) {
    if (e.status === 0) return 'o servidor não respondeu';
    if (e.status === 401) return 'sessão ausente ou expirada (401)';
    if (e.status === 403) return 'sem permissão para esta ação (403)';
    if (e.status === 412 || e.status === 409) return 'o registro mudou no servidor; a tela foi atualizada';
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export function createHttpSource(o: HttpSourceOptions): HttpSource {
  const now = o.now ?? (() => new Date());
  let cache: AppState | undefined;
  let meta: ApiMeta | undefined;
  let queue: Promise<void> = Promise.resolve();
  const listeners = new Set<(s: AppState) => void>();

  async function refetch(base: AppState): Promise<void> {
    const snap = await loadSnapshot(o.api);
    const mapped = mapSnapshot(snap, base, now());
    cache = mapped.state;
    meta = mapped.meta;
  }

  function notice(s: AppState, text: string): AppState {
    const n: Notice = { id: `api-${now().getTime()}-${s.notices.length}`, at: now().toISOString(), text };
    return { ...s, notices: [n, ...s.notices] };
  }

  return {
    read<T>(key: string): T | undefined {
      return key === o.appKey ? (cache as T | undefined) : o.fallback.read<T>(key);
    },
    write<T>(key: string, value: T): void {
      if (key !== o.appKey) return o.fallback.write(key, value);
      const prev = cache;
      const next = value as unknown as AppState;
      cache = next;
      if (!prev || !meta) return;
      const ops = diffToOps(prev, next, meta);
      if (ops.length === 0) return;
      queue = queue.then(async () => {
        const failures: string[] = [];
        for (const op of ops) {
          try {
            await runOp(o.api, op);
          } catch (e) {
            failures.push(`${op.label}: ${describeError(e)}`);
          }
        }
        let result: AppState;
        try {
          await refetch(cache ?? next);
          result = cache!;
        } catch (e) {
          result = notice(cache ?? next, `Não foi possível reler o servidor (${describeError(e)}). O que aparece pode estar desatualizado.`);
        }
        for (const f of failures) result = notice(result, `Não gravou no servidor - ${f}.`);
        cache = result;
        listeners.forEach((l) => l(result));
      });
    },
    async hydrate() {
      await refetch(cache ?? o.base());
    },
    onRemoteChange(l) {
      listeners.add(l);
    },
    idle: () => queue,
    meta: () => meta,
  };
}
