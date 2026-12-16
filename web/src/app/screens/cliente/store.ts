import { appStore } from '../../domain/store';
import { SliceStore, auditVia } from '../../domain/slice';
import { createPackage, emptySlice, expirePackages, markViewed, sendPackage, signAs, type ClienteSlice, type Out, type Res, type SigPackage, type CreateInput } from './logic';

const T = (day: number, h = 9) => `2026-12-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;

/** Seed SINTÉTICA, construída pelas próprias regras. Casos vêm do AppState; sem casos, a lista nasce vazia. */
export function buildClienteSeed(): ClienteSlice {
  const app = appStore.getState();
  let s = emptySlice();
  const run = <V,>(o: Out<V>): void => {
    if (!o.result.ok) throw new Error(`seed cliente: ${o.result.message}`);
    s = o.slice;
  };
  const mk = (caseIdx: number, title: string, kinds: CreateInput['kinds'], at: string, days: number) => {
    const kase = app.cases[caseIdx];
    const client = kase && app.clients.find((c) => c.id === kase.clientId);
    const lawyer = kase && app.members.find((m) => m.id === kase.responsibleId);
    if (!kase || !client || !lawyer) return undefined;
    const before = s.seq;
    run(createPackage(s, { caseId: kase.id, title, kinds, clientName: client.name, clientEmail: client.email, lawyer: { id: lawyer.id, name: lawyer.name, email: lawyer.email }, expiresInDays: days, byId: lawyer.id, at }));
    const id = `sig_${before + 1}`;
    return { id, by: lawyer.id, cs: `${id}_s1`, ls: `${id}_s2` };
  };
  // 1. Maria: concluído (tudo assinado).
  const a = mk(0, 'Documentos de abertura', ['contrato_honorarios', 'procuracao'], T(1, 9), 30);
  if (a) {
    run(sendPackage(s, { packageId: a.id, byId: a.by, at: T(1, 10) }));
    run(markViewed(s, { packageId: a.id, signerId: a.cs, byId: a.by, at: T(2, 9) }));
    run(signAs(s, { packageId: a.id, signerId: a.cs, byId: a.by, at: T(2, 9) }));
    run(markViewed(s, { packageId: a.id, signerId: a.ls, byId: a.by, at: T(2, 15) }));
    run(signAs(s, { packageId: a.id, signerId: a.ls, byId: a.by, at: T(2, 15) }));
  }
  // 2. João: enviado, ainda não aberto.
  const b = mk(1, 'Documentos de abertura', ['contrato_honorarios', 'procuracao', 'declaracao_hipossuficiencia'], T(6, 9), 30);
  if (b) run(sendPackage(s, { packageId: b.id, byId: b.by, at: T(6, 10) }));
  // 3. Carlos: rascunho.
  mk(2, 'Termo de ciência', ['termo_ia_dados'], T(10, 9), 15);
  // 4. Ana: cliente assinou, falta o escritório.
  const d = mk(3, 'Procuração e contrato', ['contrato_honorarios', 'procuracao'], T(8, 9), 30);
  if (d) {
    run(sendPackage(s, { packageId: d.id, byId: d.by, at: T(8, 10) }));
    run(markViewed(s, { packageId: d.id, signerId: d.cs, byId: d.by, at: T(9, 9) }));
    run(signAs(s, { packageId: d.id, signerId: d.cs, byId: d.by, at: T(9, 9) }));
  }
  return s;
}

export const clienteStore = new SliceStore<ClienteSlice>('lastro.mock.cliente.v1', buildClienteSeed);

/** Aplica uma regra no store e, se deu certo, grava na trilha global (RI-5). Expira o que venceu antes. */
export function act<V>(fn: (s: ClienteSlice, ctx: { byId: string; at: string }) => Out<V>, audit: { action: string; objectId: string; summary: string }): Res<V> {
  const at = new Date().toISOString();
  const byId = appStore.getState().currentUserId;
  const base = expirePackages(clienteStore.getState(), at);
  const o = fn(base, { byId, at });
  if (o.result.ok) {
    clienteStore.set(o.slice);
    auditVia({ action: audit.action, objectType: 'signature_package', objectId: audit.objectId, summary: audit.summary, actorId: byId, at });
  } else if (base !== clienteStore.getState()) {
    clienteStore.set(base);
  }
  return o.result;
}

export type { SigPackage };
