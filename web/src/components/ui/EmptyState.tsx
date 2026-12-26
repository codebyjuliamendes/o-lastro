import type { ReactNode } from 'react';

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="app-empty" role="status">
      <p className="app-empty__title">{title}</p>
      {hint && <p className="app-sub">{hint}</p>}
      {action}
    </div>
  );
}

