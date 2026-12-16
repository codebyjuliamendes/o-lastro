import { useState } from 'react';
import { PortalApp } from '../../../portal/PortalApp';
import { FIXTURE, MockPortalApi, MockSignedUploader } from '../../../portal/api/mock';
import { createSessionStore } from '../../../portal/session';
import { EmbeddedPortalContext } from '../../../portal/screens/common';

/**
 * Monta o portal do cliente existente SEM rede: API simulada, enviador simulado (sem rede) e sessão em memória.
 * O link usa o token sintético do próprio mock. Não toca na barra de endereço (o app da equipe usa o hash).
 */
export function PortalEntry() {
  const [deps] = useState(() => ({
    api: new MockPortalApi(),
    uploader: new MockSignedUploader(),
    session: createSessionStore(),
    location: new URL(`https://portal.exemplo.invalid/?t=${FIXTURE.token}`),
  }));
  return (
    <EmbeddedPortalContext.Provider value={true}>
      <PortalApp api={deps.api} uploader={deps.uploader} session={deps.session} location={deps.location} />
    </EmbeddedPortalContext.Provider>
  );
}
