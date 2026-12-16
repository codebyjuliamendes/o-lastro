import { createElement, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import type { Role } from './domain/types';

/**
 * Roteador por hash (#/caminho). Sem dependência nova (boring-by-default): ~60 linhas bastam para o mock.
 * Quando houver Next.js (ADR-006, ainda Proposto), as telas migram sem mudar de contrato: recebem `params`.
 */
export interface RouteDef {
  /** Ex.: '/casos/:id' ou '/casos/:id/documentos'. Segmentos ':x' viram params. */
  path: string;
  title: string;
  /** Papéis que enxergam a rota. A trava real é do servidor; aqui só some do menu e mostra "sem acesso". */
  roles: Role[];
  /** Entrada na navegação (barra superior; Administração e Privacidade vão para Configurações). Rotas com parâmetro (':x') não entram. */
  nav?: { group: string; label: string; order?: number };
  render: (params: Record<string, string>) => ReactNode;
}

export function currentPath(): string {
  const h = typeof window === 'undefined' ? '' : window.location.hash;
  const p = h.replace(/^#/, '') || '/';
  return p.split('?')[0] || '/';
}

export function currentQuery(): URLSearchParams {
  const h = typeof window === 'undefined' ? '' : window.location.hash;
  const i = h.indexOf('?');
  return new URLSearchParams(i >= 0 ? h.slice(i + 1) : '');
}

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function usePath(): string {
  return useSyncExternalStore(subscribe, currentPath, () => '/');
}

export function navigate(path: string): void {
  window.location.hash = path;
}

export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean);
  const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    const seg = a[i]!;
    const val = b[i]!;
    if (seg.startsWith(':')) {
      // Endereço com `%` malformado não pode derrubar a tela: vira "não encontrada".
      try {
        params[seg.slice(1)] = decodeURIComponent(val);
      } catch {
        return null;
      }
    } else if (seg !== val) return null;
  }
  return params;
}

export function resolve(routes: RouteDef[], path: string): { route: RouteDef; params: Record<string, string> } | null {
  for (const route of routes) {
    const params = matchRoute(route.path, path);
    if (params) return { route, params };
  }
  return null;
}

export function Link({ to, children, onClick, ...rest }: { to: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return createElement(
    'a',
    {
      ...rest,
      href: `#${to}`,
      onClick: (e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
      },
    },
    children,
  );
}
