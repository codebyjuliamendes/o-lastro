import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Button } from '../../components';
import type { PortalApi, SignedUploader } from '../api/client';
import { classifyError } from '../api/errors';
import type { DocumentRequest, DocumentRequestItem } from '../api/types';
import { MAX_FILE_BYTES_LABEL, STR } from '../strings';
import { UploadController, sha256HexOfBlob, type FileEntry, type UploadState } from '../upload/controller';
import { ACCEPT_ATTR } from '../upload/validation';
import { ErrorPanel, PortalPage, Skeleton, errorText, type ErrorInfo, PortalHeading } from './common';

export type UploadLoad =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'ready'; request: DocumentRequest; items: DocumentRequestItem[] }
  | { status: 'error'; error: ErrorInfo };

/**
 * EP-POR-003 (lista) -> EP-POR-004 (itens). Sem requestId, usa o primeiro pedido pendente (a lista já vem filtrada
 * pela API; escolha entre vários pedidos não está desenhada no Figma: PEND-V-100).
 */
export async function loadUpload(api: PortalApi, requestId?: string): Promise<UploadLoad> {
  try {
    let id = requestId;
    if (!id) {
      const list = await api.listRequests();
      id = list.data[0]?.id;
      if (!id) return { status: 'empty' };
    }
    const request = await api.getRequest(id);
    const items = [...(request.items ?? [])].sort((a, b) => a.position - b.position);
    return items.length === 0 ? { status: 'empty' } : { status: 'ready', request, items };
  } catch (e) {
    return { status: 'error', error: classifyError(e) };
  }
}

function localProblemText(f: FileEntry): string {
  if (f.localProblem === 'type') return STR.uploadLocalType(f.name);
  if (f.localProblem === 'size') return STR.uploadLocalSize(f.name, MAX_FILE_BYTES_LABEL);
  return STR.uploadLocalEmpty(f.name);
}

function fileErrorText(e: ErrorInfo): string {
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

/** Resumo para leitor de tela (aria-live polite): muda por arquivo concluído/erro, não a cada 1% de progresso. */
export function statusSummary(s: UploadState): string {
  const valid = s.files.filter((f) => f.status !== 'invalid');
  const done = valid.filter((f) => f.status === 'done').length;
  const failed = valid.find((f) => f.status === 'error');
  if (failed?.error) return `${STR.uploadFileFailed(failed.name)}. ${fileErrorText(failed.error)}`;
  if (s.busy) return STR.uploadProgressSummary(done, valid.length);
  if (valid.length > 0 && done === valid.length) return STR.uploadAllDone(done);
  return '';
}

function FileCard({ f, onRetry, onRemove, disabled }: { f: FileEntry; onRetry: () => void; onRemove: () => void; disabled: boolean }) {
  const pct = Math.round(f.progress * 100);
  if (f.status === 'error' && f.error) {
    return (
      <li className="pj-portal__card pj-portal__card--error">
        <p className="pj-portal__label pj-portal__label--error">{STR.uploadFileFailed(f.name)}</p>
        <p className="pj-portal__small">{fileErrorText(f.error)}</p>
        {f.error.requestId && (
          <p className="pj-portal__small">
            {STR.supportCode}: <code>{f.error.requestId}</code>
          </p>
        )}
        {f.error.kind !== 'session' && (
          <Button className="pj-portal__cta-inline" disabled={disabled} onClick={onRetry}>
            {STR.uploadRetry}
          </Button>
        )}
      </li>
    );
  }
  if (f.status === 'invalid') {
    return (
      <li className="pj-portal__card pj-portal__card--error">
        <p className="pj-portal__label pj-portal__label--error">{f.name}</p>
        <p className="pj-portal__small" role="alert">
          {localProblemText(f)}
        </p>
        <Button variant="secondary" onClick={onRemove}>
          {STR.uploadRemove}
        </Button>
      </li>
    );
  }
  const phaseText = f.status === 'done' ? STR.uploadDone : f.status === 'queued' ? STR.uploadQueued : f.phase === 'preparing' ? STR.uploadPreparing : f.phase === 'finalizing' ? STR.uploadFinalizing : STR.uploadSending(pct);
  return (
    <li className="pj-portal__card">
      <p className="pj-portal__label">{f.name}</p>
      {f.status === 'sending' && (
        <div className="pj-portal__bar" role="progressbar" aria-label={f.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="pj-portal__bar-fill" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="pj-portal__small">{phaseText}</p>
      {f.status === 'queued' && (
        <Button variant="secondary" onClick={onRemove}>
          {STR.uploadRemove}
        </Button>
      )}
    </li>
  );
}

export interface UploadViewProps {
  load: UploadLoad;
  upload: UploadState;
  onRetryLoad?: () => void;
  onItem?: (id: string) => void;
  onPick?: (files: FileList | null) => void;
  onSend?: () => void;
  onRetryFile?: (id: string) => void;
  onRemoveFile?: (id: string) => void;
}

/**
 * Upload de documentos (Figma 25:58 Padrão, 25:66 Enviando, 25:74 Erro). EP-POR-003..006.
 * Escritório (nome) não existe no DTO: intro sem o nome (PEND-V-100). Habilitação do envio é só de UX (há arquivo válido).
 */
export function UploadView({ load, upload, onRetryLoad, onItem, onPick, onSend, onRetryFile, onRemoveFile }: UploadViewProps) {
  if (load.status === 'loading') {
    return (
      <PortalPage busy>
        <Skeleton label={STR.uploadLoading} rows={3} />
      </PortalPage>
    );
  }
  if (load.status === 'error') {
    return (
      <PortalPage>
        <ErrorPanel title={STR.errOpenUploadTitle} error={load.error} {...(onRetryLoad && { onRetry: onRetryLoad })} />
      </PortalPage>
    );
  }
  if (load.status === 'empty') {
    return (
      <PortalPage>
        <PortalHeading className="pj-portal__h1">{STR.uploadTitle}</PortalHeading>
        <p className="pj-portal__body">{STR.uploadEmpty}</p>
      </PortalPage>
    );
  }
  const queued = upload.files.filter((f) => f.status === 'queued').length;
  const summary = statusSummary(upload);
  const canSend = queued > 0 && !upload.busy && !!upload.itemId;
  const selected = load.items.find((i) => i.id === upload.itemId);
  return (
    <PortalPage busy={upload.busy}>
      <PortalHeading className="pj-portal__h1">{STR.uploadTitle}</PortalHeading>
      <p className="pj-portal__body">{STR.uploadIntro}</p>
      {load.items.length > 1 && (
        <div className="pj-portal__field">
          <label htmlFor="pj-item" className="pj-portal__label">
            {STR.uploadItemLabel}
          </label>
          <select id="pj-item" className="pj-portal__select" value={upload.itemId ?? ''} onChange={(e) => onItem?.(e.target.value)}>
            {load.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {selected?.rejectionReason && <p className="pj-portal__small">{STR.itemRejectedReason(selected.rejectionReason)}</p>}
      <label className="pj-portal__drop">
        <input className="pj-portal__file" type="file" multiple accept={ACCEPT_ATTR} disabled={upload.busy} onChange={(e) => onPick?.(e.target.files)} />
        <span className="pj-portal__label">{STR.uploadDropTitle}</span>
        <span className="pj-portal__caption">{STR.uploadDropHint}</span>
      </label>
      <div className="pj-portal__live" role="status" aria-live="polite" aria-atomic="true">
        {summary}
      </div>
      {upload.files.length > 0 && (
        <ul className="pj-portal__files">
          {upload.files.map((f) => (
            <FileCard key={f.id} f={f} disabled={upload.busy} onRetry={() => onRetryFile?.(f.id)} onRemove={() => onRemoveFile?.(f.id)} />
          ))}
        </ul>
      )}
      <Button className="pj-portal__cta" loading={upload.busy} disabled={!canSend && !upload.busy} aria-describedby={!canSend && !upload.busy ? 'pj-send-why' : undefined} onClick={onSend}>
        {STR.uploadSend}
      </Button>
      {!canSend && !upload.busy && queued === 0 && (
        <p id="pj-send-why" className="pj-portal__caption">
          {STR.uploadSendDisabledNoFiles}
        </p>
      )}
    </PortalPage>
  );
}

export function UploadScreen({ api, uploader, requestId }: { api: PortalApi; uploader: SignedUploader; requestId?: string }) {
  const [load, setLoad] = useState<UploadLoad>({ status: 'loading' });
  const doLoad = useCallback(() => {
    setLoad({ status: 'loading' });
    void loadUpload(api, requestId).then(setLoad);
  }, [api, requestId]);
  useEffect(doLoad, [doLoad]);

  const rid = load.status === 'ready' ? load.request.id : undefined;
  const controller = useMemo(
    () => (rid ? new UploadController({ api, uploader, newId: () => crypto.randomUUID(), sha256Hex: sha256HexOfBlob }, rid) : undefined),
    [api, uploader, rid],
  );
  useEffect(() => {
    if (controller && load.status === 'ready' && load.items[0]) controller.setItem(load.items[0].id);
  }, [controller, load]);
  const upload = useSyncExternalStore(
    (fn) => controller?.subscribe(fn) ?? (() => undefined),
    () => controller?.state ?? EMPTY,
  );
  return (
    <UploadView
      load={load}
      upload={upload}
      onRetryLoad={doLoad}
      onItem={(id) => controller?.setItem(id)}
      onPick={(fl) => {
        if (fl) controller?.add(Array.from(fl, (f) => ({ name: f.name, size: f.size, type: f.type, blob: f })));
      }}
      onSend={() => void controller?.start()}
      onRetryFile={(id) => void controller?.retry(id)}
      onRemoveFile={(id) => controller?.remove(id)}
    />
  );
}
const EMPTY: UploadState = { files: [], busy: false };
