import { forwardRef, useEffect, useRef, useState } from 'react';
import { Button, StatusBadge } from '../../../components';
import { useSlice } from '../../domain/slice';
import { Link } from '../../router';
import { Field, fmtDateTime } from '../../../components';
import { CHECK_LABEL, SEVERITY_LABEL, SEVERITY_TONE, type Finding } from './logic';
import { DISPOSITION_LABEL, dispositionOf, recordDisposition, revisorStore, type DispositionStatus } from './store';

export interface FindingItemProps {
  draftId: string;
  f: Finding;
  index: number;
  total: number;
  canWork: boolean;
  active: boolean;
  /** Pedido externo (atalho C) para abrir o formulário de destino. Muda de valor a cada pedido. */
  openSignal: number;
  onFocusItem: () => void;
  onRecorded: (msg: string) => void;
}

/** Um achado: o que o revisor apontou, onde está a fonte e o destino que UMA PESSOA dá a ele. */
export const FindingItem = forwardRef<HTMLLIElement, FindingItemProps>(function FindingItem({ draftId, f, index, total, canWork, active, openSignal, onFocusItem, onRecorded }, ref) {
  const slice = useSlice(revisorStore);
  const disp = dispositionOf(slice, draftId, f.key);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<DispositionStatus>('treated');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const formRef = useRef<HTMLDivElement>(null);
  const headId = `rev-f-${f.key}`.replace(/[^a-zA-Z0-9_-]/g, '_');

  useEffect(() => {
    if (!openSignal || disp || !canWork) return;
    setStatus('treated');
    setOpen(true);
  }, [openSignal]);
  useEffect(() => {
    if (open && openSignal) formRef.current?.querySelector<HTMLButtonElement>('[data-rev-submit]')?.focus();
  }, [open, openSignal]);

  const submit = () => {
    const r = recordDisposition(draftId, f.key, status, note);
    if (!r.ok) {
      setErr(r.message);
      return;
    }
    setErr(undefined);
    setNote('');
    setOpen(false);
    onRecorded(`Achado ${index + 1} de ${total} marcado como ${DISPOSITION_LABEL[status].toLowerCase()}.`);
  };

  return (
    <li
      ref={ref}
      tabIndex={active ? 0 : -1}
      aria-labelledby={headId}
      aria-current={active ? 'true' : undefined}
      onFocus={(e) => e.target === e.currentTarget && onFocusItem()}
      className={`rev-finding rev-finding--${f.severity}${disp ? ' rev-finding--done' : ''}${active ? ' rev-finding--active' : ''}`}
    >
      <div className="rev-finding__head">
        <StatusBadge tone={SEVERITY_TONE[f.severity]}>{`Severidade ${SEVERITY_LABEL[f.severity].toLowerCase()}`}</StatusBadge>
        <h3 id={headId} className="rev-finding__title">
          {CHECK_LABEL[f.check]}
        </h3>
        <span className="rev-meta rev-num">
          {index + 1} de {total}
        </span>
      </div>
      <p className="rev-finding__block">
        <span className="rev-meta">Trecho da minuta</span>
        <span className="rev-doc">{f.blockHeading}</span>
      </p>
      <p className="rev-finding__reason">{f.reason}</p>
      <div className="rev-finding__source">
        {f.source ? (
          <Link to={f.source.route} className="rev-source">
            {`Ver na fonte: ${f.source.label}`}
          </Link>
        ) : (
          <span className="rev-meta">Este achado não tem documento de origem para abrir.</span>
        )}
      </div>
      {disp ? (
        <p className="rev-decided">
          <StatusBadge tone="success">{DISPOSITION_LABEL[disp.status]}</StatusBadge>
          <span className="rev-meta">
            por pessoa em {fmtDateTime(disp.at)}
            {disp.note ? ` · “${disp.note}”` : ''}
          </span>
        </p>
      ) : canWork ? (
        <div className="rev-decide">
          <p className="rev-decide__who">
            <strong>O revisor apontou</strong> este ponto. Quem decide o destino é você; a decisão fica na trilha do caso.
          </p>
          {!open ? (
            <Button variant="secondary" onClick={() => setOpen(true)} aria-expanded={false} aria-keyshortcuts="C">
              Dar destino ao achado
            </Button>
          ) : (
            <div className="rev-dispose" ref={formRef}>
              <Field label="Destino">
                {(id) => (
                  <select id={id} className="rev-select" value={status} onChange={(e) => setStatus(e.target.value as DispositionStatus)}>
                    {(Object.keys(DISPOSITION_LABEL) as DispositionStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {DISPOSITION_LABEL[s]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Nota" hint={status === 'treated' ? 'Opcional.' : 'Obrigatória: diga por que justificar ou dispensar.'} error={err}>
                {(id) => <input id={id} className="rev-note" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />}
              </Field>
              <div className="rev-dispose__actions">
                <Button data-rev-submit onClick={submit}>
                  Registrar destino
                </Button>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="rev-meta">Seu perfil acompanha o relatório. Dar destino aos achados é de quem trabalha o caso.</p>
      )}
    </li>
  );
});
