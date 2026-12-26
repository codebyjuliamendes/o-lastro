import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PortalApi, SignedUploader } from './api/client';
import { classifyError } from './api/errors';
import { extractLinkToken, scrubLinkToken, type SessionStore } from './session';
import { CaseProgressScreen } from './screens/CaseProgress';
import { RedeemGateView, redeem, type RedeemState } from './screens/RedeemGate';
import { ErrorPanel, PortalPage, Skeleton, type ErrorInfo } from './screens/common';
import { UploadScreen } from './screens/Upload';
import { STR } from './strings';

export interface PortalAppProps {
  api: PortalApi;
  uploader: SignedUploader;
  session: SessionStore;
  /** URL atual (injetável em teste). O token é lido uma vez e removido da barra de endereço. */
  location: URL;
  replaceUrl?: (relative: string) => void;
  newId?: () => string;
}

type Route = { name: 'case'; caseId: string } | { name: 'upload'; fromCase?: string } | { name: 'resolving' } | { name: 'error'; error: ErrorInfo };

/**
 * Portal do cliente (acesso só por link, sem senha): Continuar -> sessão em memória -> acompanhamento -> upload.
 * O caso a abrir vem de EP-POR-001 (primeiro da lista; escolha entre vários não está desenhada: PEND-V-100).
 */
export function PortalApp({ api, uploader, session, location, replaceUrl, newId = () => crypto.randomUUID() }: PortalAppProps) {
  // O token do link vive só em ref (memória do componente), e some da URL imediatamente.
  const linkToken = useRef<string | undefined>(extractLinkToken(location));
  const scrubbed = useRef(false);
  const [gate, setGate] = useState<RedeemState>(linkToken.current || session.get() ? { status: 'idle' } : { status: 'no_token' });
  const [authed, setAuthed] = useState(!!session.get());
  const [route, setRoute] = useState<Route>({ name: 'resolving' });

  useEffect(() => {
    if (!scrubbed.current && linkToken.current) {
      scrubbed.current = true;
      replaceUrl?.(scrubLinkToken(location));
    }
  }, [location, replaceUrl]);

  const onContinue = useCallback(async () => {
    const t = linkToken.current;
    if (!t) return;
    setGate({ status: 'busy' });
    const r = await redeem(api, session, t, newId);
    if (r.ok) {
      linkToken.current = undefined;
      setAuthed(true);
    } else setGate({ status: 'error', error: r.error });
  }, [api, session, newId]);

  const resolve = useCallback(() => {
    setRoute({ name: 'resolving' });
    api.listCases().then(
      (p) => {
        const c = p.data[0];
        setRoute(c ? { name: 'case', caseId: c.id } : { name: 'upload' });
      },
      (e) => setRoute({ name: 'error', error: classifyError(e) }),
    );
  }, [api]);
  useEffect(() => {
    if (authed) resolve();
  }, [authed, resolve]);

  const content = useMemo(() => {
    if (!authed) return <RedeemGateView state={gate} onContinue={() => void onContinue()} />;
    if (route.name === 'resolving')
      return (
        <PortalPage busy>
          <Skeleton label={STR.caseLoading} rows={4} />
        </PortalPage>
      );
    if (route.name === 'error')
      return (
        <PortalPage>
          <ErrorPanel title={STR.errOpenCaseTitle} error={route.error} onRetry={resolve} />
        </PortalPage>
      );
    if (route.name === 'upload') {
      const back = route.fromCase;
      return <UploadScreen api={api} uploader={uploader} {...(back && { onBack: () => setRoute({ name: 'case', caseId: back }) })} />;
    }
    return <CaseProgressScreen api={api} caseId={route.caseId} onSendDocuments={() => setRoute({ name: 'upload', fromCase: route.caseId })} />;
  }, [authed, gate, route, api, uploader, onContinue, resolve]);
  return content;
}
