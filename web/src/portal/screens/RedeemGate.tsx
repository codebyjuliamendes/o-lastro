import { Button } from '../../components';
import type { PortalApi } from '../api/client';
import { classifyError } from '../api/errors';
import type { PortalSession } from '../api/types';
import type { SessionStore } from '../session';
import { STR } from '../strings';
import { ErrorPanel, PortalPage, type ErrorInfo, PortalHeading } from './common';

export type RedeemState = { status: 'idle' } | { status: 'busy' } | { status: 'no_token' } | { status: 'error'; error: ErrorInfo };

/**
 * EP-AUTH-004. O resgate só ocorre por AÇÃO explícita ("Continuar"), nunca por abrir a URL (REQ-ACS-003).
 * O token do link fica só em variável do chamador; o da sessão vai ao SessionStore em memória. Idempotency-Key novo por tentativa.
 */
export async function redeem(api: PortalApi, store: SessionStore, token: string, newId: () => string): Promise<{ ok: true; session: PortalSession } | { ok: false; error: ErrorInfo }> {
  try {
    const session = await api.redeemLink(token, newId());
    store.set(session.sessionToken);
    return { ok: true, session };
  } catch (e) {
    return { ok: false, error: classifyError(e) };
  }
}

export function RedeemGateView({ state, onContinue }: { state: RedeemState; onContinue?: () => void }) {
  if (state.status === 'no_token') {
    return (
      <PortalPage>
        <PortalHeading className="pj-portal__h1">{STR.entryTitle}</PortalHeading>
        <p className="pj-portal__body" role="alert">
          {STR.entryNoToken}
        </p>
      </PortalPage>
    );
  }
  if (state.status === 'error') {
    // 404 link_invalid (MSG-002) e demais: nunca distinguir motivo do link ao cliente (falha é sempre link_invalid).
    if (state.error.kind === 'not_found') {
      return (
        <PortalPage>
          <PortalHeading className="pj-portal__h1">{STR.entryTitle}</PortalHeading>
          <p className="pj-portal__body" role="alert">
            {STR.entryLinkInvalid}
          </p>
        </PortalPage>
      );
    }
    return (
      <PortalPage>
        <ErrorPanel title={STR.entryTitle} error={state.error} {...(onContinue && { onRetry: onContinue })} />
      </PortalPage>
    );
  }
  return (
    <PortalPage busy={state.status === 'busy'}>
      <PortalHeading className="pj-portal__h1">{STR.entryTitle}</PortalHeading>
      <p className="pj-portal__body">{STR.entryBody}</p>
      <Button className="pj-portal__cta" loading={state.status === 'busy'} {...(onContinue && { onClick: onContinue })}>
        {STR.entryContinue}
      </Button>
    </PortalPage>
  );
}
