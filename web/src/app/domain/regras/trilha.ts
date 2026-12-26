import type { ActorType, AppState, AuditEvent, Member } from '../types';
import { demoHash, getMember } from './base';

// ---------- trilha (RI-5) ----------

export function appendAudit(
  state: AppState,
  e: { actorId: string; actorType: ActorType; action: string; objectType: string; objectId: string; summary: string; at: string },
): AppState {
  const prev = state.audit[state.audit.length - 1];
  const seq = (prev?.seq ?? 0) + 1;
  const prevHash = prev?.hash ?? 'genesis';
  const hash = demoHash(`${prevHash}|${seq}|${e.at}|${e.actorId}|${e.action}|${e.objectType}|${e.objectId}|${e.summary}`);
  const event: AuditEvent = { seq, prevHash, hash, ...e };
  return { ...state, audit: [...state.audit, event] };
}

/** Devolve o seq do primeiro elo quebrado, ou null se a cadeia está íntegra. */
export function verifyAuditChain(audit: AuditEvent[]): number | null {
  let prev = 'genesis';
  for (const e of audit) {
    const expect = demoHash(`${prev}|${e.seq}|${e.at}|${e.actorId}|${e.action}|${e.objectType}|${e.objectId}|${e.summary}`);
    if (e.prevHash !== prev || e.hash !== expect) return e.seq;
    prev = e.hash;
  }
  return null;
}

export function actorOf(state: AppState, actorId: string): { type: ActorType; member?: Member } {
  if (actorId === 'ai') return { type: 'ai' };
  if (actorId === 'system') return { type: 'system' };
  const member = getMember(state, actorId);
  return member ? { type: 'human', member } : { type: 'system' };
}

export const audited = (
  state: AppState,
  actorId: string,
  at: string,
  action: string,
  objectType: string,
  objectId: string,
  summary: string,
): AppState => appendAudit(state, { actorId, actorType: actorOf(state, actorId).type, action, objectType, objectId, summary, at });
