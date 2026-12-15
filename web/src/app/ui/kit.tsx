import { cloneElement, isValidElement, useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../../components';

/** Peças de layout da área da equipe. Só tokens; nenhuma regra de negócio. Estados vazio/erro/carregando: doc 09 §14. */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="app-pageheader">
      <div>
        <h1 className="app-h1">{title}</h1>
        {subtitle && <p className="app-sub">{subtitle}</p>}
      </div>
      {actions && <div className="app-actions">{actions}</div>}
    </header>
  );
}

export function Card({ title, actions, children, tone }: { title?: string; actions?: ReactNode; children: ReactNode; tone?: 'info' | 'warning' | 'danger' | 'ai' }) {
  return (
    <section className={['app-card', tone && `app-card--${tone}`].filter(Boolean).join(' ')}>
      {(title || actions) && (
        <div className="app-card__head">
          {title && <h2 className="app-h2">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="app-empty" role="status">
      <p className="app-empty__title">{title}</p>
      {hint && <p className="app-sub">{hint}</p>}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', children, live }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode; live?: boolean }) {
  return (
    <div className={`app-notice app-notice--${tone}`} role={live ? 'alert' : 'note'}>
      {children}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const noteId = `${id}-nota`;
  const hasNote = Boolean(error || hint);
  let control = children(id);
  // Liga dica e erro ao controle para leitor de tela, sem exigir mudança nos chamadores (só em elementos HTML nativos).
  if (isValidElement<Record<string, unknown>>(control) && typeof control.type === 'string') {
    const prev = control.props['aria-describedby'];
    control = cloneElement(control, {
      ...(hasNote && { 'aria-describedby': [prev, noteId].filter(Boolean).join(' ') }),
      ...(error && { 'aria-invalid': true }),
    });
  }
  return (
    <div className="app-field">
      <label htmlFor={id} className="app-label">
        {label}
      </label>
      {control}
      {hint && !error && (
        <span id={noteId} className="app-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={noteId} className="app-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; badge?: string | number }[]; value: T; onChange: (id: T) => void; label: string }) {
  const base = useId();
  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = tabs.length - 1;
    const next = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    const target = tabs[next]!;
    onChange(target.id);
    requestAnimationFrame(() => document.getElementById(`${base}-${target.id}`)?.focus());
  };
  return (
    <div role="tablist" aria-label={label} className="app-tabs">
      {tabs.map((t, i) => (
        <button
          key={t.id}
          id={`${base}-${t.id}`}
          role="tab"
          type="button"
          aria-selected={t.id === value}
          tabIndex={t.id === value ? 0 : -1}
          className={['app-tab', t.id === value && 'app-tab--on'].filter(Boolean).join(' ')}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => move(e, i)}
        >
          {t.label}
          {t.badge !== undefined && <span className="app-tab__badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Diálogo modal acessível: foco entra, Tab fica preso dentro, Esc fecha, foco volta ao gatilho (ato jurídico exige confirmação com consequência: REQ-UX-007). */
export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose; // onClose costuma ser inline: guardar em ref evita refocar o container a cada tecla digitada
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        ref.current.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === ref.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!ref.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="app-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeRef.current()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="app-dialog">
        <h2 id={titleId} className="app-h2">
          {title}
        </h2>
        <div className="app-dialog__body">{children}</div>
        <div className="app-dialog__foot">{footer}</div>
      </div>
    </div>
  );
}

export function ConfirmFooter({ onCancel, onConfirm, confirmLabel, busy, disabled }: { onCancel: () => void; onConfirm: () => void; confirmLabel: string; busy?: boolean; disabled?: boolean }) {
  return (
    <>
      <Button variant="secondary" onClick={onCancel}>
        Cancelar
      </Button>
      <Button onClick={onConfirm} loading={busy} disabled={disabled}>
        {confirmLabel}
      </Button>
    </>
  );
}

export const fmtDate = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
export const fmtDateTime = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
