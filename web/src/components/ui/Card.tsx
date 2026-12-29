import type { ReactNode } from 'react';

export type CardTone = 'info' | 'warning' | 'danger' | 'ai';

export function Card({ title, actions, children, tone }: { title?: string; actions?: ReactNode; children: ReactNode; tone?: CardTone }) {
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

