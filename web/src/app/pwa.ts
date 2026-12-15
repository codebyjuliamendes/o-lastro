/**
 * Registro do service worker (public/sw.js). Só em produção: em dev o SW atrapalharia o HMR.
 * O SW guarda apenas o shell e /assets (sem dado de caso, documento ou cliente). Ver public/sw.js.
 * Uso em main.tsx: registerServiceWorker(import.meta.env.PROD).
 */
export function registerServiceWorker(isProd: boolean, nav: Pick<Navigator, 'serviceWorker'> | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  if (!isProd || !nav || !('serviceWorker' in nav)) return false;
  const go = (): void => {
    nav.serviceWorker.register('sw.js').catch(() => {
      /* sem SW o app segue normal, só não abre sem rede */
    });
  };
  if (typeof document !== 'undefined' && document.readyState !== 'complete') window.addEventListener('load', go, { once: true });
  else go();
  return true;
}

/** Pede ao SW para apagar o cache (use ao trocar de sessão). */
export function clearShellCache(nav: Pick<Navigator, 'serviceWorker'> | undefined = typeof navigator === 'undefined' ? undefined : navigator): void {
  nav?.serviceWorker?.controller?.postMessage({ type: 'lastro:limpar-cache' });
}
