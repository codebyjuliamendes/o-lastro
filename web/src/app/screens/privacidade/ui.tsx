import { useState, type ReactNode } from 'react';
import type { Result } from '../../domain/rules';
import { Link } from '../../router';
import { Notice } from '../../../components';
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

/** Aviso fixo de toda tela da área: texto jurídico é minuta, nunca garantia. Recolhido em uma linha; o texto completo fica no detalhe. */
export function MinutaNotice({ extra }: { extra?: ReactNode }) {
  const [head, ...rest] = MINUTA.split('. ');
  return (
    <details className="prv-minuta">
      <summary>{head}</summary>
      <p>
        {rest.join('. ')} Esta área organiza o registro e os prazos; não afirma conformidade nem substitui a assessoria jurídica.
        {extra && <> {extra}</>}
      </p>
    </details>
  );
}

/** "Como funciona": explicações longas e raras, recolhidas por padrão (o texto continua no DOM). */
export function HowItWorks({ title = 'Como funciona', children }: { title?: string; children: ReactNode }) {
  return (
    <details className="prv-how">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

/** Cartão de número grande. Com `to`, o cartão inteiro é um link. */
export function Kpi({ label, value, sub, to, alert }: { label: string; value: ReactNode; sub?: ReactNode; to?: string; alert?: boolean }) {
  const body = (
    <>
      <span className="prv-kpi__n">{value}</span>
      <span className="prv-kpi__label">{label}</span>
      {sub && <span className="prv-kpi__sub">{sub}</span>}
    </>
  );
  const cls = ['prv-kpi', alert && 'prv-kpi--alert'].filter(Boolean).join(' ');
  return (
    <li>{to ? <Link to={to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>}</li>
  );
}

export function Kpis({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="prv-kpis" aria-label={label}>
      {children}
    </ul>
  );
}

/** Formulário dobrável; `open` controlado para o botão de ação do cabeçalho poder abri-lo. */
export function Fold({ title, open, onOpenChange, children }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode }) {
  return (
    <details className="prv-fold" open={open} onToggle={(e) => onOpenChange(e.currentTarget.open)}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

/** Link com cara de botão em pílula (ação de navegação no canto do cabeçalho). */
export function PillLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="pj-btn pj-btn--primary prv-link-btn">
      <span>{children}</span>
    </Link>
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
