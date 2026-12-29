import type { AppState } from '../types';

/**
 * Regras do MOCK. Funções puras: recebem estado, devolvem novo estado + resultado. O servidor real é a autoridade;
 * isto só faz a UI se comportar como o produto (RI-1..RI-5) para validar fluxo e texto antes do backend.
 */

export type ErrorCode = 'forbidden' | 'ai_actor' | 'no_evidence' | 'invalid' | 'not_found' | 'not_approved' | 'stale' | 'conflict';
export type Result<T = void> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };
export interface Outcome<T = void> {
  state: AppState;
  result: Result<T>;
}

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = void>(code: ErrorCode, message: string): Result<T> => ({ ok: false, code, message });
export const same = <T>(state: AppState, result: Result<T>): Outcome<T> => ({ state, result });
