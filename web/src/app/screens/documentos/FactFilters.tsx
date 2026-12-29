import { FACT_FILTER_LABEL, SHORTCUTS, type FactFilter } from './logic';

/** Filtros com contagem (botões de alternância). Filtros com zero itens continuam visíveis, mas desabilitados, exceto o ativo. */
export function FactFilters({
  counts,
  value,
  onChange,
  options,
  label = 'Filtrar campos',
}: {
  counts: Record<FactFilter, number>;
  value: FactFilter;
  onChange: (f: FactFilter) => void;
  options: FactFilter[];
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className="doc-filters">
      {options.map((k) => (
        <button
          key={k}
          type="button"
          className="doc-filter"
          aria-pressed={value === k}
          disabled={counts[k] === 0 && value !== k}
          onClick={() => onChange(k)}
        >
          {FACT_FILTER_LABEL[k]} <span className="doc-filter__n">{counts[k]}</span>
        </button>
      ))}
    </div>
  );
}

/** Ajuda visível dos atalhos da conferência. */
export function ShortcutHelp({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="doc-help">
      <button type="button" className="doc-filter" aria-expanded={open} aria-controls="doc-shortcuts" aria-keyshortcuts="Shift+/" onClick={onToggle}>
        Atalhos de teclado <kbd>?</kbd>
      </button>
      {open && (
        <dl id="doc-shortcuts" className="doc-dl doc-shortcuts">
          {SHORTCUTS.map((s) => (
            <div key={s.command} className="doc-shortcut">
              <dt>
                <kbd>{s.keys}</kbd>
              </dt>
              <dd>{s.text}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
