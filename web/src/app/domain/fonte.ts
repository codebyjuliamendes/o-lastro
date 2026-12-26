/**
 * Porta da FONTE DE DADOS do estado do app (mesmo padrão de `portal/api/client.ts`): os stores só conhecem esta
 * interface. Hoje há dois adaptadores (localStorage da demonstração e memória para testes); o adaptador HTTP entra aqui
 * quando o backend existir, sem mexer em store nem em tela. Dados SINTÉTICOS (CLAUDE.md §9.2).
 *
 * A leitura é síncrona porque o store precisa de um estado inicial na hora; um adaptador HTTP lê de um cache local
 * hidratado antes do primeiro render e grava em segundo plano (invalidação + refetch, ADR-014).
 */
export interface StateSource {
  /** Devolve o valor gravado na chave, ou undefined (nunca gravado ou ilegível: o store cai na seed). */
  read<T>(key: string): T | undefined;
  /** Grava o valor inteiro da chave. Falha de gravação não derruba a tela: o estado segue em memória. */
  write<T>(key: string, value: T): void;
}

export function createLocalStorageSource(): StateSource {
  const available = (): boolean => typeof localStorage !== 'undefined';
  return {
    read<T>(key: string): T | undefined {
      try {
        const raw = available() ? localStorage.getItem(key) : null;
        return raw ? (JSON.parse(raw) as T) : undefined;
      } catch {
        return undefined; // corrompido: recomeça da seed
      }
    },
    write<T>(key: string, value: T): void {
      if (!available()) return;
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* cota cheia: segue só em memória */
      }
    },
  };
}

export function createMemorySource(): StateSource {
  const data = new Map<string, unknown>();
  return {
    read: <T>(key: string) => data.get(key) as T | undefined,
    write: <T>(key: string, value: T) => void data.set(key, value),
  };
}

/** Fonte usada pelo app. Trocar por HTTP = trocar esta linha. */
export const defaultSource: StateSource = createLocalStorageSource();
