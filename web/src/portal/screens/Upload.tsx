import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Button } from '../../components';
import type { PortalApi, SignedUploader } from '../api/client';
import { classifyError } from '../api/errors';
import type { DocumentRequest, DocumentRequestItem } from '../api/types';
import { STR } from '../strings';
import { UploadController, sha256HexOfBlob, type UploadState } from '../upload/controller';
import { ACCEPT_ATTR } from '../upload/validation';
import { ErrorPanel, PortalPage, Skeleton, type ErrorInfo, PortalHeading } from './common';
import { FileCard, fileErrorText } from './upload/FileCard';
import { ItemPicker } from './upload/ItemPicker';
export { formatBytes } from './upload/FileCard';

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

export interface UploadViewProps {
  load: UploadLoad;
  upload: UploadState;
  onRetryLoad?: () => void;
  onItem?: (id: string) => void;
  onPick?: (files: FileList | null) => void;
  onSend?: () => void;
  onRetryFile?: (id: string) => void;
  onRemoveFile?: (id: string) => void;
  /** Volta ao acompanhamento (quando o portal veio de lá). */
  onBack?: () => void;
}

/**
 * Upload de documentos (Figma 25:58 Padrão, 25:66 Enviando, 25:74 Erro). EP-POR-003..006.
 * Escritório (nome) não existe no DTO: intro sem o nome (PEND-V-100). Mobile-first: escolher arquivo OU tirar foto.
 * Botão Enviar nunca fica desabilitado sem motivo: sem arquivo, o clique explica o que fazer (skill forms).
 */
export function UploadView({ load, upload, onRetryLoad, onItem, onPick, onSend, onRetryFile, onRemoveFile, onBack }: UploadViewProps) {
  const [noFiles, setNoFiles] = useState(false);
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
        <section className="pj-portal__card pj-portal__empty">
          <p className="pj-portal__body">{STR.uploadEmpty}</p>
        </section>
        {onBack && (
          <Button variant="secondary" className="pj-portal__cta" onClick={onBack}>
            {STR.uploadBack}
          </Button>
        )}
      </PortalPage>
    );
  }
  const queued = upload.files.filter((f) => f.status === 'queued').length;
  const valid = upload.files.filter((f) => f.status !== 'invalid');
  const allDone = valid.length > 0 && !upload.busy && valid.every((f) => f.status === 'done');
  const summary = statusSummary(upload);
  const doneItems = load.items.filter((i) => i.status !== 'pending' && i.status !== 'rejected').length;
  const showNoFiles = noFiles && queued === 0;
  const pick = (fl: FileList | null) => {
    setNoFiles(false);
    onPick?.(fl);
  };
  const send = () => {
    if (upload.busy) return;
    if (queued === 0) {
      setNoFiles(true);
      return;
    }
    onSend?.();
  };
  return (
    <PortalPage busy={upload.busy}>
      <PortalHeading className="pj-portal__h1">{STR.uploadTitle}</PortalHeading>
      <p className="pj-portal__body">{STR.uploadIntro}</p>
      <p className="pj-portal__caption">{STR.uploadProgressItems(doneItems, load.items.length)}</p>
      <ItemPicker items={load.items} {...(upload.itemId && { value: upload.itemId })} {...(onItem && { onChange: onItem })} disabled={upload.busy} />
      <div className="pj-portal__pickers">
        <label className="pj-portal__drop">
          <input className="pj-portal__file" type="file" multiple accept={ACCEPT_ATTR} disabled={upload.busy} aria-describedby="pj-drop-hint" onChange={(e) => pick(e.target.files)} />
          <span className="pj-portal__label">{STR.uploadDropTitle}</span>
          <span id="pj-drop-hint" className="pj-portal__caption">
            {STR.uploadDropHint}
          </span>
        </label>
        <label className="pj-portal__drop pj-portal__drop--camera">
          <input className="pj-portal__file" type="file" accept="image/jpeg,image/png" capture="environment" disabled={upload.busy} aria-describedby="pj-camera-hint" onChange={(e) => pick(e.target.files)} />
          <span className="pj-portal__label">{STR.uploadCamera}</span>
          <span id="pj-camera-hint" className="pj-portal__caption">
            {STR.uploadCameraHint}
          </span>
        </label>
      </div>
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
      {allDone && queued === 0 ? (
        <section className="pj-portal__card pj-portal__card--success" aria-labelledby="pj-ok-h">
          <p id="pj-ok-h" className="pj-portal__label pj-portal__label--success">
            {STR.uploadSuccessTitle}
          </p>
          <p className="pj-portal__small">{STR.uploadAllDone(valid.length)}</p>
          {onBack && (
            <Button className="pj-portal__cta" onClick={onBack}>
              {STR.uploadBack}
            </Button>
          )}
        </section>
      ) : (
        <div className="pj-portal__sticky">
          {showNoFiles && (
            <p id="pj-send-why" className="pj-portal__small pj-portal__label--error" role="alert">
              {STR.uploadNoFilesError}
            </p>
          )}
          <Button className="pj-portal__cta" loading={upload.busy} aria-describedby={showNoFiles ? 'pj-send-why' : undefined} onClick={send}>
            {STR.uploadSend}
          </Button>
        </div>
      )}
      {onBack && !allDone && (
        <Button variant="ghost" className="pj-portal__cta" onClick={onBack} disabled={upload.busy}>
          {STR.uploadBack}
        </Button>
      )}
    </PortalPage>
  );
}

export function UploadScreen({ api, uploader, requestId, onBack }: { api: PortalApi; uploader: SignedUploader; requestId?: string; onBack?: () => void }) {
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
    if (controller && load.status === 'ready' && load.items[0]) controller.setItem((load.items.find((i) => i.status === 'pending' || i.status === 'rejected') ?? load.items[0]).id);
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
      {...(onBack && { onBack })}
    />
  );
}
const EMPTY: UploadState = { files: [], busy: false };
