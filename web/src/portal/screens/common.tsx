import { createContext, useContext, type ReactNode } from 'react';
import { Button } from '../../components';
import type { ErrorKind } from '../api/errors';
import { STR } from '../strings';

export interface ErrorInfo {
  kind: ErrorKind;
  requestId?: string;
  retryAfterSeconds?: number;
}

/** Texto em linguagem simples por classe de erro (REQ-EST-003): o que houve e o que fazer. */
export function errorText(e: ErrorInfo): string {
  switch (e.kind) {
    case 'session':
      return STR.errSession;
    case 'not_found':
      return STR.errNotFound;
    case 'forbidden':
      return STR.errForbidden;
    case 'rate_limited':
      return e.retryAfterSeconds ? STR.errRateWait(e.retryAfterSeconds) : STR.errRate;
    case 'network':
      return STR.errNetwork;
    default:
      return STR.errServer;
  }
}

/** Dentro do app da equipe a página já tem landmark principal e h1: o portal embutido usa <section> e títulos de nível 2. */
export const EmbeddedPortalContext = createContext(false);

export function PortalPage({ children, busy }: { children: ReactNode; busy?: boolean }) {
  const embedded = useContext(EmbeddedPortalContext);
  const Tag = embedded ? 'section' : 'main';
  return (
    <Tag className="pj-portal" data-density="portal" aria-busy={busy || undefined} {...(embedded && { 'aria-label': 'Portal do cliente (demonstração)' })}>
      {children}
    </Tag>
  );
}

/** Título principal da tela do portal: h1 no portal autônomo, h2 quando embutido. */
export function PortalHeading({ className, children }: { className: string; children: ReactNode }) {
  const embedded = useContext(EmbeddedPortalContext);
  const Tag = embedded ? 'h2' : 'h1';
  return <Tag className={className}>{children}</Tag>;
}

export function SupportCode({ requestId, onCopy }: { requestId: string; onCopy?: () => void }) {
  return (
    <p className="pj-portal__support">
      {STR.supportCode}: <code>{requestId}</code>
      {onCopy && (
        <Button variant="ghost" onClick={onCopy}>
          {STR.supportCopy}
        </Button>
      )}
    </p>
  );
}

/** Erro de tela inteira (Figma 31:258): título, o que fazer, código de suporte e "Tentar novamente" (exceto sessão encerrada). */
export function ErrorPanel({ title, error, onRetry, onCopy }: { title: string; error: ErrorInfo; onRetry?: () => void; onCopy?: () => void }) {
  const canRetry = error.kind !== 'session' && error.kind !== 'not_found' && error.kind !== 'forbidden';
  return (
    <>
      <PortalHeading className="pj-portal__h1">{title}</PortalHeading>
      <div role="alert">
        <p className="pj-portal__body">{errorText(error)}</p>
        {error.requestId && <SupportCode requestId={error.requestId} {...(onCopy && { onCopy })} />}
      </div>
      {canRetry && onRetry && (
        <Button className="pj-portal__cta" onClick={onRetry}>
          {STR.errRetry}
        </Button>
      )}
    </>
  );
}

export function Skeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="pj-portal__skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="pj-portal__skeleton-row" />
      ))}
    </div>
  );
}
