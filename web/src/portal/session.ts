/**
 * Sessão do portal EM MEMÓRIA. Regras: o token do link e o token de sessão NUNCA vão a localStorage/sessionStorage/
 * cookie/IndexedDB nem a log (REQ-ACS-011, OBS-003). Recarregar a página exige reabrir o link (aceito; "lembrar
 * neste aparelho" fica desativado por padrão). Tenant nunca existe aqui: a API o deriva da sessão.
 */
export interface SessionStore {
  get(): string | undefined;
  set(token: string): void;
  clear(): void;
}

export function createSessionStore(): SessionStore {
  let token: string | undefined;
  return {
    get: () => token,
    set: (t) => {
      token = t;
    },
    clear: () => {
      token = undefined;
    },
  };
}

/**
 * Extrai o token do link. Preferência: FRAGMENTO (#t=...), que não vai ao servidor nem a logs/Referer; aceita ?t=
 * por compatibilidade. Contrato diz "nunca em URL" para o token (PortalRedeemRequest) e a tarefa diz que ele vem na
 * URL: conflito registrado em PEND-V-100 (decisão: formato do link do backend).
 */
export function extractLinkToken(url: URL): string | undefined {
  const frag = new URLSearchParams(url.hash.replace(/^#/, '')).get('t');
  const q = url.searchParams.get('t');
  const t = frag ?? q;
  return t && t.length > 0 ? t : undefined;
}

/** URL sem o token (para history.replaceState logo após ler). */
export function scrubLinkToken(url: URL): string {
  const u = new URL(url.toString());
  u.searchParams.delete('t');
  const h = new URLSearchParams(u.hash.replace(/^#/, ''));
  h.delete('t');
  const hs = h.toString();
  u.hash = hs ? `#${hs}` : '';
  return `${u.pathname}${u.search}${u.hash}`;
}
