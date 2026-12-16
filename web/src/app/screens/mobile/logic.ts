import { SliceStore } from '../../domain/slice';
import type { AppState, CaseDocument, Deadline } from '../../domain/types';
import { agendaItems, candidateItems, urgencyOf, type Scope } from '../portal/agenda-logic';

/**
 * Lógica pura da tela "Hoje" (celular) e das preferências de aviso. Dados SINTÉTICOS.
 * RI-4: candidato a prazo NUNCA conta como prazo; aqui só é listado como "a confirmar" e a confirmação fica na caixa de candidatos.
 * Notificação: SIMULADA (sem servidor, sem push real). O texto leva só contagens: sem nome de cliente nem título de prazo (tela bloqueada).
 */

export const MOBILE_KEY = 'lastro.mock.mobile.v1';

export interface Brief {
  overdue: Deadline[];
  today: Deadline[];
  soon: Deadline[];
  docs: CaseDocument[];
  candidates: Deadline[];
}

export function todayBrief(state: AppState, nowIso: string, scope: Scope = {}): Brief {
  const confirmed = agendaItems(state, scope);
  const by = (u: string) => confirmed.filter((d) => urgencyOf(d.dueDate, nowIso) === u);
  const mine = (caseId: string): boolean => !scope.onlyResponsibleId || state.cases.find((c) => c.id === caseId)?.responsibleId === scope.onlyResponsibleId;
  return {
    overdue: by('overdue'),
    today: by('today'),
    soon: by('soon'),
    docs: state.documents.filter((d) => (d.validation === 'pending' || d.validation === 'under_review') && mine(d.caseId)),
    candidates: candidateItems(state, scope),
  };
}

export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
}
export type PrefKey = 'overdue' | 'today' | 'docs' | 'candidates';
export type PermissionAnswer = 'not_asked' | 'accepted' | 'declined';
export interface SimNotification {
  id: string;
  at: string;
  text: string;
}
export interface MobileState {
  prefs: Record<PrefKey, boolean> & { quiet: QuietHours };
  /** Resposta SIMULADA à tela de permissão. Não chama Notification.requestPermission. */
  permission: PermissionAnswer;
  answeredAt?: string;
  sent: SimNotification[];
}

export const seedMobile = (): MobileState => ({
  prefs: { overdue: true, today: true, docs: false, candidates: false, quiet: { enabled: true, start: '22:00', end: '07:00' } },
  permission: 'not_asked',
  sent: [],
});

export const mobileStore = new SliceStore<MobileState>(MOBILE_KEY, seedMobile);

export const setPref = (m: MobileState, key: PrefKey, value: boolean): MobileState => ({ ...m, prefs: { ...m.prefs, [key]: value } });
export const setQuiet = (m: MobileState, patch: Partial<QuietHours>): MobileState => ({ ...m, prefs: { ...m.prefs, quiet: { ...m.prefs.quiet, ...patch } } });
export const answerPermission = (m: MobileState, answer: Exclude<PermissionAnswer, 'not_asked'>, at: string): MobileState => ({ ...m, permission: answer, answeredAt: at });

/** Janela "HH:MM" que pode atravessar a meia-noite. Fim é exclusivo. */
export function isQuiet(q: QuietHours, hhmm: string): boolean {
  if (!q.enabled || q.start === q.end) return false;
  return q.start < q.end ? hhmm >= q.start && hhmm < q.end : hhmm >= q.start || hhmm < q.end;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Só contagens. */
export function notificationTexts(b: Brief, m: MobileState): string[] {
  const out: string[] = [];
  if (m.prefs.overdue && b.overdue.length) out.push(`${plural(b.overdue.length, 'prazo vencido', 'prazos vencidos')}.`);
  if (m.prefs.today && b.today.length) out.push(`${b.today.length === 1 ? '1 prazo vence hoje' : `${b.today.length} prazos vencem hoje`}.`);
  if (m.prefs.docs && b.docs.length) out.push(`${plural(b.docs.length, 'documento', 'documentos')} para conferir.`);
  if (m.prefs.candidates && b.candidates.length) out.push(`${plural(b.candidates.length, 'candidato a prazo', 'candidatos a prazo')} para confirmar.`);
  return out;
}

export type SendResult = { ok: true; state: MobileState } | { ok: false; message: string };

/** Notificação de TESTE, local e rotulada como simulada. */
export function sendSimulated(m: MobileState, b: Brief, nowIso: string, hhmm: string): SendResult {
  if (m.permission !== 'accepted') return { ok: false, message: 'Aceite os avisos simulados antes de enviar um teste.' };
  if (isQuiet(m.prefs.quiet, hhmm)) return { ok: false, message: 'Agora está no horário de silêncio. Nenhum aviso é enviado.' };
  const texts = notificationTexts(b, m);
  if (!texts.length) return { ok: false, message: 'Nada a avisar com as categorias escolhidas.' };
  const sent = [...texts.map((text, i) => ({ id: `${nowIso}#${i}`, at: nowIso, text })), ...m.sent].slice(0, 10);
  return { ok: true, state: { ...m, sent } };
}

export const connectionLabel = (online: boolean): string => (online ? 'Conectado' : 'Sem conexão: você vê o que já está nesta tela; alterações ficam só neste aparelho');
