import { useId, type KeyboardEvent } from 'react';

export interface TabItem<T extends string = string> { id: T; label: string; badge?: string | number }

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: TabItem<T>[]; value: T; onChange: (id: T) => void; label: string }) {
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

