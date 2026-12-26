import { ok } from '../../../domain/rules';
import type { Member } from '../../../domain/types';
import { DSR_DAYS, type RequestType, type RequestStatus, type Channel, type TrailEntry, type DsrRequest, type PrivState, type Actor, type PrivOutcome } from './tipos';
import { TYPE_LABEL, STATUS_LABEL, CHANNEL_LABEL, ANON, CPF_ANON } from './rotulos';
import { addDays, maskCpf, hasCpf, FREE_TEXT_ERR } from './prazos';
import { bad, guard, HANDLERS, nextProtocol } from './guarda';

// ---------- pedidos de titulares ----------

export interface OpenRequestInput {
  type: RequestType;
  titularName: string;
  cpf: string;
  channel: Channel;
  actor: Actor;
  at: string;
}

export function openRequest(s: PrivState, i: OpenRequestInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const name = i.titularName.trim();
  if (name.length < 3) return bad(s, 'invalid', 'Informe o nome do titular.');
  if (hasCpf(name)) return bad(s, 'invalid', FREE_TEXT_ERR);
  const masked = maskCpf(i.cpf);
  if (!masked) return bad(s, 'invalid', 'Informe o CPF com 11 dígitos. Ele será guardado só mascarado.');
  const known = [...s.requests, ...s.consents].find((x) => !x.anonymized && x.titularName === name && x.cpfMasked === masked);
  const titularId = known?.titularId ?? `t_${s.seq + 1}`;
  const { seq, protocol } = nextProtocol(s, 'DSR', i.at);
  const r: DsrRequest = {
    id: `dsr_${seq}`,
    protocol,
    type: i.type,
    status: 'recebido',
    titularId,
    titularName: name,
    cpfMasked: masked,
    anonymized: false,
    channel: i.channel,
    receivedAt: i.at,
    dueAt: addDays(i.at, DSR_DAYS),
    responsibleId: null,
    identityVerified: false,
    trail: [{ at: i.at, byId: i.actor.id, action: 'recebido', note: `Pedido registrado pelo canal ${CHANNEL_LABEL[i.channel]}.` }],
  };
  return {
    state: { ...s, seq, requests: [r, ...s.requests] },
    result: ok({ id: r.id }),
    audit: { action: 'privacidade.pedido_aberto', objectType: 'pedido_titular', objectId: r.protocol, summary: `Pedido ${protocol} (${TYPE_LABEL[i.type]}) registrado; prazo ${DSR_DAYS} dias.`, ref: { kind: 'request', id: r.id } },
  };
}

function mapReq(s: PrivState, id: string, fn: (r: DsrRequest) => DsrRequest): PrivState {
  return { ...s, requests: s.requests.map((r) => (r.id === id ? fn(r) : r)) };
}
export const isOpen = (r: DsrRequest) => r.status !== 'atendido' && r.status !== 'recusado';

export function assignResponsible(s: PrivState, i: { id: string; responsibleId: string; members: Member[]; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!isOpen(r)) return bad(s, 'conflict', 'Pedido já encerrado.');
  const m = i.members.find((x) => x.id === i.responsibleId);
  if (!m || !m.active || !HANDLERS.includes(m.role)) return bad(s, 'invalid', 'O responsável precisa ser uma pessoa ativa, administradora ou advogada.');
  return {
    state: mapReq(s, i.id, (x) => ({ ...x, responsibleId: m.id, trail: [...x.trail, { at: i.at, byId: i.actor.id, action: 'responsavel', note: `Responsável: ${m.name}.` }] })),
    result: ok(undefined),
    audit: { action: 'privacidade.pedido_responsavel', objectType: 'pedido_titular', objectId: r.protocol, summary: `Responsável do pedido ${r.protocol} definido (${m.id}).`, ref: { kind: 'request', id: r.id } },
  };
}

export function verifyIdentity(s: PrivState, i: { id: string; actor: Actor; at: string; note?: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!isOpen(r)) return bad(s, 'conflict', 'Pedido já encerrado.');
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  return {
    state: mapReq(s, i.id, (x) => ({ ...x, identityVerified: true, trail: [...x.trail, { at: i.at, byId: i.actor.id, action: 'identidade_verificada', note: note || 'Identidade do titular conferida.' }] })),
    result: ok(undefined),
    audit: { action: 'privacidade.pedido_identidade', objectType: 'pedido_titular', objectId: r.protocol, summary: `Identidade do titular conferida no pedido ${r.protocol}.`, ref: { kind: 'request', id: r.id } },
  };
}

const NEXT: Record<RequestStatus, RequestStatus[]> = {
  recebido: ['em_analise'],
  em_analise: ['aguardando_titular', 'atendido', 'recusado'],
  aguardando_titular: ['em_analise', 'recusado'],
  atendido: [],
  recusado: [],
};
export const nextStatuses = (st: RequestStatus): RequestStatus[] => NEXT[st];

export interface AdvanceInput {
  id: string;
  to: RequestStatus;
  actor: Actor;
  at: string;
  note?: string;
  /** Para atender eliminação: confirma que não há impedimento (obrigação legal, litígio). */
  confirmNoImpediment?: boolean;
}

export function advanceRequest(s: PrivState, i: AdvanceInput): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const r = s.requests.find((x) => x.id === i.id);
  if (!r) return bad(s, 'not_found', 'Pedido não encontrado.');
  if (!NEXT[r.status].includes(i.to)) return bad(s, 'conflict', `Não é possível ir de "${STATUS_LABEL[r.status]}" para "${STATUS_LABEL[i.to]}".`);
  if (!r.responsibleId) return bad(s, 'invalid', 'Defina o responsável antes de avançar o pedido.');
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.to === 'recusado' && note.length < 10) return bad(s, 'invalid', 'Recusa exige justificativa (base legal ou impedimento), com ao menos 10 caracteres.');
  if (i.to === 'atendido') {
    if (!r.identityVerified) return bad(s, 'invalid', 'Confira a identidade do titular antes de atender o pedido.');
    if (r.type === 'eliminacao') {
      if (s.legalHold.active) return bad(s, 'conflict', 'Há bloqueio legal (legal hold) ativo. Não elimine; recuse com justificativa ou aguarde o desbloqueio.');
      if (!i.confirmNoImpediment) return bad(s, 'invalid', 'Confirme que não há impedimento de guarda (obrigação legal, litígio) antes de eliminar.');
    }
  }
  const closing = i.to === 'atendido' || i.to === 'recusado';
  const entry: TrailEntry = { at: i.at, byId: i.actor.id, action: i.to, note: note || `Estado: ${STATUS_LABEL[i.to]}.` };
  let next = mapReq(s, r.id, (x) => ({ ...x, status: i.to, closedAt: closing ? i.at : x.closedAt, justification: i.to === 'recusado' ? note : x.justification, trail: [...x.trail, entry] }));
  let summary = `Pedido ${r.protocol}: ${STATUS_LABEL[i.to]}.`;
  if (i.to === 'atendido' && r.type === 'eliminacao') {
    next = anonymizeTitular(next, r.titularId, i.at);
    summary += ' Dados do titular anonimizados; trilha de auditoria preservada.';
  }
  if (i.to === 'atendido' && r.type === 'revogacao') {
    next = { ...next, consents: next.consents.map((c) => (c.titularId === r.titularId && !c.revokedAt ? { ...c, revokedAt: i.at } : c)) };
    summary += ' Consentimentos do titular revogados.';
  }
  return { state: next, result: ok(undefined), audit: { action: `privacidade.pedido_${i.to}`, objectType: 'pedido_titular', objectId: r.protocol, summary, ref: { kind: 'request', id: r.id } } };
}

/** Eliminação: troca o identificável por 'anonimizado'. NUNCA toca a trilha de auditoria; hashes dos pedidos ficam. */
export function anonymizeTitular(s: PrivState, titularId: string, at: string): PrivState {
  return {
    ...s,
    requests: s.requests.map((r) =>
      r.titularId === titularId
        ? { ...r, titularName: ANON, cpfMasked: CPF_ANON, anonymized: true, anonymizedAt: at, trail: r.trail.map((t) => (t.note ? { ...t, note: 'conteúdo removido na anonimização' } : t)) }
        : r,
    ),
    consents: s.consents.map((c) => (c.titularId === titularId ? { ...c, titularName: ANON, cpfMasked: CPF_ANON, anonymized: true } : c)),
  };
}

/** Hashes de auditoria ligados ao pedido (para mostrar ao lado de 'anonimizado'). */
export const requestHashes = (r: DsrRequest): string[] => r.trail.flatMap((t) => (t.hash ? [t.hash] : []));

/** Liga o hash do evento de auditoria recém-gravado à última entrada de trilha do pedido/incidente. */
export function attachHash(s: PrivState, ref: { kind: 'request' | 'incident'; id: string }, hash: string): PrivState {
  const tag = (trail: TrailEntry[]): TrailEntry[] => (trail.length ? [...trail.slice(0, -1), { ...trail[trail.length - 1]!, hash }] : trail);
  return ref.kind === 'request'
    ? { ...s, requests: s.requests.map((r) => (r.id === ref.id ? { ...r, trail: tag(r.trail) } : r)) }
    : { ...s, incidents: s.incidents.map((x) => (x.id === ref.id ? { ...x, trail: tag(x.trail) } : x)) };
}
