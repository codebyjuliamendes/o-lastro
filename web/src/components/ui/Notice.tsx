import type { ReactNode } from 'react';

export type NoticeTone = 'info' | 'warning' | 'danger' | 'success';

export function Notice({ tone = 'info', children, live }: { tone?: NoticeTone; children: ReactNode; live?: boolean }) {
  return (
    <div className={`app-notice app-notice--${tone}`} role={live ? 'alert' : 'note'}>
      {children}
    </div>
  );
}

