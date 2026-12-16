import { useMemo, useSyncExternalStore } from 'react';
import { currentQuery } from '../../router';

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

/** Query da rota atual (#/caminho?x=y) reativa: o AppShell só re-renderiza quando o CAMINHO muda, não a query. */
export function useHashQuery(): URLSearchParams {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  // `hash` é a dependência real: currentQuery() lê window.location.hash.
  return useMemo(() => currentQuery(), [hash]);
}
