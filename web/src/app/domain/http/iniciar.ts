import { APP_STATE_KEY, createLocalStorageSource, setDefaultSource } from '../fonte';
import { buildSeed } from '../seed';
import { createApiClient } from './api';
import { createHttpSource, type HttpSource } from './fonte-http';

/** `VITE_DATA_SOURCE=api` liga o app ao backend; qualquer outro valor (ou nada) mantém a demonstração em localStorage. */
export function wantsApi(env: object | undefined): boolean {
  return (env as { VITE_DATA_SOURCE?: unknown } | undefined)?.VITE_DATA_SOURCE === 'api';
}

/**
 * Cria o adaptador HTTP e o instala como fonte padrão. Precisa rodar ANTES de importar os stores (AppShell):
 * eles leem o estado inicial na construção.
 */
export function installHttpSource(fetchImpl?: typeof fetch): HttpSource {
  const source = createHttpSource({
    api: createApiClient({ baseUrl: '/api', ...(fetchImpl && { fetchImpl }) }),
    appKey: APP_STATE_KEY,
    base: buildSeed,
    fallback: createLocalStorageSource(),
  });
  setDefaultSource(source);
  return source;
}
