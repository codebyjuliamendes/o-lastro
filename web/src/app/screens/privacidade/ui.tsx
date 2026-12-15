import { useState, type ReactNode } from 'react';
import type { Result } from '../../domain/rules';
import { Notice } from '../../ui/kit';
import { MINUTA, type DeadlineState } from './logic';

export interface Feedback {
  tone: 'success' | 'danger';
  text: string;
}

/** Sucesso só é anunciado DEPOIS do retorno da regra (nunca otimista). */
export function useFeedback() {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  return {
    feedback,
    report: (r: Result<unknown>, successText: string): boolean => {
      setFeedback(r.ok ? { tone: 'success', text: successText } : { tone: 'danger', text: r.message });
      return r.ok;
    },
    fail: (text: string) => setFeedback({ tone: 'danger', text }),
    set: setFeedback,
  };
}

export function FeedbackNotice({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return (
    <Notice tone={feedback.tone} live>
      {feedback.text}
    </Notice>
  );
}

/** Aviso fixo de toda tela da área: texto jurídico é minuta, nunca garantia. */
export function MinutaNotice({ extra }: { extra?: ReactNode }) {
  return (
    <Notice tone="warning">
      <strong>{MINUTA}</strong> Esta área organiza o registro e os prazos; não afirma conformidade nem substitui a assessoria jurídica.
      {extra && <> {extra}</>}
    </Notice>
  );
}

const DEADLINE_CLASS: Record<DeadlineState, string> = {
  ok: 'prv-tag prv-tag--ok',
  atencao: 'prv-tag prv-tag--warn',
  vencido: 'prv-tag prv-tag--danger',
  encerrado_no_prazo: 'prv-tag prv-tag--ok',
  encerrado_fora_do_prazo: 'prv-tag prv-tag--danger',
};

/** Estado do prazo sempre em texto (nunca só cor). */
export function DeadlineTag({ state, label }: { state: DeadlineState; label: string }) {
  return <span className={DEADLINE_CLASS[state]}>{label}</span>;
}

export function Tag({ tone, children }: { tone?: 'ok' | 'warn' | 'danger' | 'muted'; children: ReactNode }) {
  return <span className={['prv-tag', tone && `prv-tag--${tone}`].filter(Boolean).join(' ')}>{children}</span>;
}

/** Datetime-local <-> ISO UTC. */
export const toLocalInput = (iso: string): string => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocalInput = (v: string): string => (v ? new Date(v).toISOString() : '');
