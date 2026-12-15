import { fail, getCase, getMember, ok, type Result } from '../../domain/rules';
import { SliceStore } from '../../domain/slice';
import type { AppState, TenantSettings } from '../../domain/types';

/**
 * Regras puras da área Comunicação e notificações (doc 09 §2.3-2.8, REQ-WA-012/013/045, DEC-INT-007).
 * Nada é enviado de verdade (sem provedor): "enviar" grava no histórico com estado 'simulated'.
 * RI-1: só pessoa envia. Dados SINTÉTICOS. Sem telefone/e-mail em claro no histórico nem na trilha.
 */

export type Channel = 'email' | 'phone' | 'whatsapp';
export const CHANNEL_LABEL: Record<Channel, string> = { email: 'E-mail', phone: 'Telefone (registro de contato)', whatsapp: 'WhatsApp' };
const CHANNELS: Channel[] = ['email', 'phone', 'whatsapp'];

export type MessageKind = 'message' | 'reminder';

export interface MessageModel {
  id: string;
  name: string;
  /** Categoria pretendida na Meta (doc 09 §2.3). Só utilidade nas fases F0-F3 (REQ-WA-011). */
  category: 'utilidade';
  kind: MessageKind;
  body: string;
}

/** Catálogo sintético, espelha TPL-WA-001/002/003/004. Variáveis curtas e determinísticas; nada gerado por IA (DEC-INT-007). */
export const MODELS: MessageModel[] = [
  {
    id: 'mod_solicitacao',
    name: 'Solicitação de documentos',
    category: 'utilidade',
    kind: 'message',
    body: 'Olá, {{cliente}}. O escritório {{escritorio}} preparou a lista de documentos do seu caso. Acesse o portal para enviar. Para parar de receber estes avisos, responda PARAR.',
  },
  {
    id: 'mod_lembrete',
    name: 'Lembrete de documento pendente',
    category: 'utilidade',
    kind: 'reminder',
    body: 'Olá, {{cliente}}. Ainda faltam documentos do seu caso no escritório {{escritorio}}. O prazo combinado é {{prazo}}. Acesse o portal para enviar. Para parar de receber estes avisos, responda PARAR.',
  },
  {
    id: 'mod_reenvio',
    name: 'Reenvio solicitado',
    category: 'utilidade',
    kind: 'message',
    body: 'Olá, {{cliente}}. Precisamos que você envie novamente um documento do seu caso. O motivo está no portal. Para parar de receber estes avisos, responda PARAR.',
  },
  {
    id: 'mod_atualizacao',
    name: 'Atualização liberada',
    category: 'utilidade',
    kind: 'message',
    body: 'Olá, {{cliente}}. Há uma atualização sobre o seu caso no escritório {{escritorio}}. Acesse o portal para ver. Para parar de receber estes avisos, responda PARAR.',
  },
];

// ---------- estado próprio da área ----------

export interface SentMessage {
  id: string;
  at: string;
  caseId: string;
  clientId: string;
  channel: Channel;
  modelId?: string;
  body: string;
  kind: MessageKind;
  /** Sem provedor: todo envio é simulado. Nunca 'sent'/'delivered' neste mock. */
  status: 'simulated';
  byId: string;
}

export interface CommState {
  messages: SentMessage[];
  /** Leitura de notificações é por pessoa. */
  read: Record<string, string[]>;
  seq: number;
}

export const seedComm = (): CommState => ({ messages: [], read: {}, seq: 0 });
export const commStore = new SliceStore<CommState>('lastro.mock.comunicacao.v1', seedComm);

// ---------- canais, janela, texto ----------

export const enabledChannels = (tenant: TenantSettings): Channel[] => CHANNELS.filter((c) => tenant.clientChannels[c]);

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':');
  return Number(h) * 60 + Number(m ?? 0);
};
const LOCAL_TZ = 'America/Fortaleza';
const localParts = (iso: string): { minutes: number; day: string } => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: LOCAL_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { minutes: Number(p['hour']) * 60 + Number(p['minute']), day: `${p['year']}-${p['month']}-${p['day']}` };
};

/** Janela de lembretes do escritório (REQ-WA-012), no fuso local. */
export function withinWindow(tenant: TenantSettings, atIso: string): boolean {
  const { minutes } = localParts(atIso);
  return minutes >= toMin(tenant.reminderWindow.start) && minutes <= toMin(tenant.reminderWindow.end);
}

const norm = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const FORBIDDEN: { re: RegExp; label: string }[] = [
  { re: /zero\s+reten/, label: 'promessa de "zero retenção"' },
  { re: /(aprovad|chancelad|homologad|certificad)\w*\s+(pela|pelo|por)\s+(a\s+)?oab/, label: 'afirmação de aprovação pela OAB' },
];
/** Devolve o que está proibido no texto (CLAUDE.md §2), ou null. */
export function forbiddenPhrase(text: string): string | null {
  const t = norm(text);
  return FORBIDDEN.find((f) => f.re.test(t))?.label ?? null;
}

export function renderModel(model: MessageModel, vars: Record<string, string | undefined>): { ok: true; text: string } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const text = model.body.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => {
    const v = vars[k]?.trim();
    if (!v) missing.push(k);
    return v ?? '';
  });
  return missing.length ? { ok: false, missing } : { ok: true, text };
}

const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

/** Valores das variáveis para um caso: nome, escritório e prazo da solicitação em aberto (se houver). */
export function varsFor(state: AppState, caseId: string): Record<string, string | undefined> {
  const c = getCase(state, caseId);
  const client = state.clients.find((x) => x.id === c?.clientId);
  const req = state.requests.find((r) => r.caseId === caseId && ['sent', 'partial', 'overdue'].includes(r.status));
  return {
    cliente: client ? firstName(client.name) : undefined,
    escritorio: state.tenant.name,
    prazo: req ? req.dueAt.slice(0, 10).split('-').reverse().join('/') : undefined,
  };
}

// ---------- envio ----------

export interface SendInput {
  caseId: string;
  channel: Channel;
  modelId?: string | undefined;
  text?: string | undefined;
  kind: MessageKind;
  byId: string;
  at: string;
}

const contactOf = (state: AppState, clientId: string, channel: Channel): string => {
  const cl = state.clients.find((c) => c.id === clientId);
  return (channel === 'email' ? cl?.email : cl?.phone)?.trim() ?? '';
};

/**
 * Única porta de envio (REQ-WA-013): decide por ator, canal, modelo, texto, janela e frequência.
 * Grava só se tudo passa; estado 'simulated'. IA/sistema nunca enviam (RI-1).
 */
export function sendMessage(comm: CommState, state: AppState, input: SendInput): { comm: CommState; result: Result<SentMessage> } {
  const no = <T = SentMessage>(code: Parameters<typeof fail>[0], msg: string): { comm: CommState; result: Result<T> } => ({ comm, result: fail<T>(code, msg) });
  if (input.byId === 'ai' || input.byId === 'system') return no('ai_actor', 'Só uma pessoa pode enviar mensagem ao cliente. A IA apenas sugere.');
  const by = getMember(state, input.byId);
  if (!by || !by.active) return no('forbidden', 'Seu acesso não permite enviar mensagens a clientes.');
  if (by.role === 'ops') return no('forbidden', 'A operação da plataforma não envia mensagens aos clientes do escritório.');
  const c = getCase(state, input.caseId);
  if (!c) return no('not_found', 'Caso não encontrado.');
  if (!enabledChannels(state.tenant).includes(input.channel)) return no('invalid', `${CHANNEL_LABEL[input.channel]} está desabilitado para este escritório. Escolha outro canal.`);
  if (!contactOf(state, c.clientId, input.channel)) return no('invalid', `Este cliente não tem contato cadastrado em ${CHANNEL_LABEL[input.channel]}.`);

  const model = input.modelId ? MODELS.find((m) => m.id === input.modelId) : undefined;
  if (input.modelId && !model) return no('not_found', 'Modelo de mensagem não encontrado.');
  if (input.channel === 'whatsapp' && !model) return no('invalid', 'No WhatsApp só saem modelos aprovados, nunca texto livre.');
  let body: string;
  if (model) {
    const r = renderModel(model, varsFor(state, input.caseId));
    if (!r.ok) return no('invalid', `Faltam dados para preencher o modelo: ${r.missing.join(', ')}.`);
    body = r.text;
  } else {
    body = (input.text ?? '').trim();
    if (!body) return no('invalid', 'Escreva a mensagem antes de enviar.');
  }
  const bad = forbiddenPhrase(body);
  if (bad) return no('invalid', `A mensagem contém ${bad}. Reescreva sem essa afirmação.`);

  if (input.kind === 'reminder') {
    if (!withinWindow(state.tenant, input.at)) return no('conflict', `Fora da janela de lembretes (${state.tenant.reminderWindow.start} às ${state.tenant.reminderWindow.end}). Tente dentro do horário.`);
    const day = localParts(input.at).day;
    const dup = comm.messages.some((m) => m.kind === 'reminder' && m.caseId === input.caseId && m.channel === input.channel && localParts(m.at).day === day);
    if (dup) return no('conflict', 'Este cliente já recebeu um lembrete hoje neste canal. O limite é de um por dia.');
  }

  const seq = comm.seq + 1;
  const msg: SentMessage = { id: `msg_${seq}`, at: input.at, caseId: input.caseId, clientId: c.clientId, channel: input.channel, ...(model ? { modelId: model.id } : {}), body, kind: input.kind, status: 'simulated', byId: input.byId };
  return { comm: { ...comm, messages: [...comm.messages, msg], seq }, result: ok(msg) };
}

export const caseHistory = (comm: CommState, caseId: string): SentMessage[] => comm.messages.filter((m) => m.caseId === caseId).sort((a, b) => b.at.localeCompare(a.at));

// ---------- lembretes de pendência ----------

export interface ReminderItem {
  caseId: string;
  requestId: string;
  dueAt: string;
  pendingNames: string[];
  remindedToday: boolean;
}

export function reminderQueue(state: AppState, comm: CommState, atIso: string): ReminderItem[] {
  const day = localParts(atIso).day;
  return state.requests
    .filter((r) => ['sent', 'partial', 'overdue'].includes(r.status))
    .map((r) => ({
      caseId: r.caseId,
      requestId: r.id,
      dueAt: r.dueAt,
      pendingNames: r.items.filter((i) => i.status === 'pending' || i.status === 'rejected').map((i) => i.name),
      remindedToday: comm.messages.some((m) => m.kind === 'reminder' && m.caseId === r.caseId && localParts(m.at).day === day),
    }))
    .filter((x) => x.pendingNames.length > 0)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

// ---------- central de notificações internas ----------

export type NotificationKind = 'candidate_deadline' | 'review' | 'overdue_request' | 'notice';
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  text: string;
  caseId?: string;
  at?: string;
  read: boolean;
}

/** Notificações derivadas do estado do escritório, filtradas pelo que a pessoa pode agir. A leitura é guardada por pessoa. */
export function notificationsFor(state: AppState, comm: CommState, memberId: string): AppNotification[] {
  const me = getMember(state, memberId);
  if (!me || me.role === 'ops') return [];
  const seen = new Set(comm.read[memberId] ?? []);
  const out: Omit<AppNotification, 'read'>[] = [];
  const canDeadline = me.role === 'adv' || me.role === 'adm';
  if (canDeadline) {
    for (const d of state.deadlines.filter((x) => x.status === 'candidate')) out.push({ id: `candidate_deadline:${d.id}`, kind: 'candidate_deadline', text: `Prazo candidato aguarda confirmação humana: ${d.title}.`, caseId: d.caseId });
  }
  if (me.canApprove) {
    for (const d of state.drafts.filter((x) => x.status === 'in_review')) out.push({ id: `review:${d.id}`, kind: 'review', text: `Minuta v${d.versionNo} aguarda aprovação.`, caseId: d.caseId, at: d.createdAt });
  }
  for (const r of state.requests.filter((x) => x.status === 'overdue')) out.push({ id: `overdue_request:${r.id}`, kind: 'overdue_request', text: `Solicitação vencida: ${r.title}.`, caseId: r.caseId, at: r.dueAt });
  for (const n of state.notices) out.push({ id: `notice:${n.id}`, kind: 'notice', text: n.text, ...(n.caseId ? { caseId: n.caseId } : {}), at: n.at });
  return out.map((n) => ({ ...n, read: seen.has(n.id) })).sort((a, b) => Number(a.read) - Number(b.read));
}

export function markRead(comm: CommState, memberId: string, ids: string[]): CommState {
  const cur = comm.read[memberId] ?? [];
  return { ...comm, read: { ...comm.read, [memberId]: [...new Set([...cur, ...ids])] } };
}
