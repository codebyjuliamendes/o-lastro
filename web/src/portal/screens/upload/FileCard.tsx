import { Button } from '../../../components';
import { MAX_FILE_BYTES_LABEL, STR } from '../../strings';
import type { FileEntry } from '../../upload/controller';
import { errorText, type ErrorInfo } from '../common';

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function localProblemText(f: FileEntry): string {
  if (f.localProblem === 'type') return STR.uploadLocalType(f.name);
  if (f.localProblem === 'size') return STR.uploadLocalSize(f.name, MAX_FILE_BYTES_LABEL);
  return STR.uploadLocalEmpty(f.name);
}

export function fileErrorText(e: ErrorInfo): string {
  switch (e.kind) {
    case 'network':
      return STR.uploadErrNetwork;
    case 'session':
      return STR.uploadErrSession;
    case 'rate_limited':
      return errorText(e);
    case 'forbidden':
      return STR.uploadErrForbidden;
    case 'rejected':
    case 'not_found':
      return STR.uploadErrRejected;
    default:
      return STR.uploadErrServer;
  }
}

/** Um arquivo na lista: pronto / enviando (barra) / enviado / erro com retry / inválido com motivo. Nome nunca é cortado sem quebra. */
export function FileCard({ f, onRetry, onRemove, disabled }: { f: FileEntry; onRetry: () => void; onRemove: () => void; disabled: boolean }) {
  const pct = Math.round(f.progress * 100);
  const meta = <span className="pj-portal__caption">{formatBytes(f.size)}</span>;
  if (f.status === 'error' && f.error) {
    return (
      <li className="pj-portal__card pj-portal__card--error" data-state="error">
        <p className="pj-portal__label pj-portal__label--error pj-portal__name">{STR.uploadFileFailed(f.name)}</p>
        <p className="pj-portal__small">{fileErrorText(f.error)}</p>
        {f.error.requestId && (
          <p className="pj-portal__small">
            {STR.supportCode}: <code>{f.error.requestId}</code>
          </p>
        )}
        {f.error.kind !== 'session' && (
          <Button className="pj-portal__cta-inline" disabled={disabled} onClick={onRetry} aria-label={`${STR.uploadRetry}: ${f.name}`}>
            {STR.uploadRetry}
          </Button>
        )}
      </li>
    );
  }
  if (f.status === 'invalid') {
    return (
      <li className="pj-portal__card pj-portal__card--error" data-state="invalid">
        <p className="pj-portal__label pj-portal__label--error pj-portal__name">{f.name}</p>
        <p className="pj-portal__small">{localProblemText(f)}</p>
        <Button variant="secondary" className="pj-portal__cta-inline" onClick={onRemove} aria-label={`${STR.uploadRemove}: ${f.name}`}>
          {STR.uploadRemove}
        </Button>
      </li>
    );
  }
  const phaseText = f.status === 'done' ? STR.uploadDone : f.status === 'queued' ? STR.uploadQueued : f.phase === 'preparing' ? STR.uploadPreparing : f.phase === 'finalizing' ? STR.uploadFinalizing : STR.uploadSending(pct);
  return (
    <li className={`pj-portal__card${f.status === 'done' ? ' pj-portal__card--success' : ''}`} data-state={f.status}>
      <div className="pj-portal__file-head">
        <p className="pj-portal__label pj-portal__name">{f.name}</p>
        {meta}
      </div>
      {f.status === 'sending' && (
        <div className="pj-portal__bar" role="progressbar" aria-label={f.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="pj-portal__bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className={`pj-portal__small${f.status === 'done' ? ' pj-portal__label--success' : ''}`}>
        {f.status === 'done' && <span aria-hidden="true">✓ </span>}
        {phaseText}
      </p>
      {f.status === 'queued' && (
        <Button variant="secondary" className="pj-portal__cta-inline" disabled={disabled} onClick={onRemove} aria-label={`${STR.uploadRemove}: ${f.name}`}>
          {STR.uploadRemove}
        </Button>
      )}
    </li>
  );
}
