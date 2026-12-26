import { fail } from '../../../domain/rules';
import type { Role } from '../../../domain/types';
import { type PrivState, type Actor, type PrivOutcome } from './tipos';

type FailCode = 'forbidden' | 'ai_actor' | 'invalid' | 'not_found' | 'conflict';
export const bad = <T = void>(state: PrivState, code: FailCode, message: string): PrivOutcome<T> => ({ state, result: fail<T>(code, message) });

/** RI-1: IA e sistema nunca atendem titular. Papéis: só os listados. */
export function guard(actor: Actor, roles: Role[]): { code: FailCode; message: string } | null {
  if (actor.id === 'ai' || actor.id === 'system') return { code: 'ai_actor', message: 'O atendimento de titulares é feito somente por pessoa (RI-1). IA e sistema não atendem pedidos.' };
  if (!roles.includes(actor.role)) return { code: 'forbidden', message: 'Seu papel não permite esta ação.' };
  return null;
}

export const HANDLERS: Role[] = ['adm', 'adv'];

export function nextProtocol(s: PrivState, prefix: string, at: string): { seq: number; protocol: string } {
  const seq = s.seq + 1;
  return { seq, protocol: `${prefix}-${at.slice(0, 4)}-${String(seq).padStart(4, '0')}` };
}
