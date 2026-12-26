import { cloneElement, isValidElement, useId, type ReactNode } from 'react';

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

