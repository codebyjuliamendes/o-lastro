import { DAY_MS, type DsrRequest, type Incident } from './tipos';

// ---------- utilitários ----------

export function addDays(iso: string, n: number): string {
  return new Date(new Date(iso).getTime() + n * DAY_MS).toISOString();
}

/** Soma dias úteis (sáb/dom pulados, UTC). Feriados não considerados: VERIFICAR (P-LGPD). */
export function addBusinessDays(iso: string, n: number): string {
  const d = new Date(iso);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d.toISOString();
}

export function maskCpf(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  if (d.length !== 11) return null;
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const CPF_RE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;
/** Texto livre não pode carregar CPF (logs/trilha sem dado pessoal em claro; OBS-003). */
export const hasCpf = (text: string): boolean => CPF_RE.test(text);
export const FREE_TEXT_ERR = 'Não escreva CPF em campos de texto livre. Use apenas o campo próprio, que guarda o número mascarado.';

export type DeadlineState = 'ok' | 'atencao' | 'vencido' | 'encerrado_no_prazo' | 'encerrado_fora_do_prazo';
export interface Deadline {
  daysLeft: number;
  state: DeadlineState;
  label: string;
}

/** Prazo contado e exibido: dias restantes até o vencimento (arredonda para cima). Vencido quando passou do instante final. */
export function requestDeadline(r: Pick<DsrRequest, 'status' | 'dueAt' | 'closedAt'>, nowIso: string): Deadline {
  if (r.status === 'atendido' || r.status === 'recusado') {
    const onTime = !!r.closedAt && r.closedAt <= r.dueAt;
    return { daysLeft: 0, state: onTime ? 'encerrado_no_prazo' : 'encerrado_fora_do_prazo', label: onTime ? 'Encerrado no prazo' : 'Encerrado fora do prazo' };
  }
  const ms = new Date(r.dueAt).getTime() - new Date(nowIso).getTime();
  const days = Math.ceil(ms / DAY_MS);
  if (ms < 0) return { daysLeft: days, state: 'vencido', label: `Vencido há ${Math.abs(Math.floor(ms / DAY_MS))} dia(s)` };
  if (days <= 3) return { daysLeft: days, state: 'atencao', label: days === 0 ? 'Vence hoje' : `Faltam ${days} dia(s)` };
  return { daysLeft: days, state: 'ok', label: `Faltam ${days} dia(s)` };
}

export function incidentDeadline(i: Pick<Incident, 'status' | 'anpdDueAt'>, nowIso: string): { late: boolean; hoursLeft: number } {
  const ms = new Date(i.anpdDueAt).getTime() - new Date(nowIso).getTime();
  return { late: ms < 0 && (i.status === 'rascunho' || i.status === 'avaliado'), hoursLeft: Math.ceil(ms / 3_600_000) };
}
