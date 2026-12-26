import type { ReactNode } from 'react';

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

