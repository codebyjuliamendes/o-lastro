import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '../../../components';
import { Dialog } from '../../../components';

/** Atalhos de teclado do revisor. Teclas simples (J, K, C, ?) nunca disparam enquanto a pessoa digita. */

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export type ShortcutMap = Partial<Record<'j' | 'k' | 'c' | 'enter' | '?' | 'mod+k' | '/', (e: KeyboardEvent) => void>>;

/** Liga os atalhos ao documento enquanto o componente estiver montado. Diálogo aberto (aria-modal) suspende tudo. */
export function useShortcuts(map: ShortcutMap): void {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const m = ref.current;
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'k' && m['mod+k']) {
        e.preventDefault();
        m['mod+k'](e);
        return;
      }
      if (e.metaKey || e.ctrlKey || isTypingTarget(e.target)) return;
      const id = key === 'enter' ? 'enter' : key === '?' ? '?' : key === '/' ? '/' : key;
      const fn = m[id as keyof ShortcutMap];
      if (!fn) return;
      e.preventDefault();
      fn(e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

const isMac = (): boolean => typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
export const modLabel = (): string => (isMac() ? '⌘' : 'Ctrl');

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rev-kbd">{children}</kbd>;
}

export interface ShortcutItem {
  keys: string[];
  label: string;
}

/** Legenda curta, sempre visível (não depende de descobrir o "?"). */
export function ShortcutLegend({ items, onHelp }: { items: ShortcutItem[]; onHelp: () => void }) {
  return (
    <div className="rev-legend" aria-label="Atalhos de teclado">
      {items.map((it) => (
        <span key={it.label} className="rev-legend__item">
          {it.keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
          <span>{it.label}</span>
        </span>
      ))}
      <button type="button" className="rev-linkbtn" onClick={onHelp}>
        Todos os atalhos <Kbd>?</Kbd>
      </button>
    </div>
  );
}

export function ShortcutHelp({ open, onClose, items }: { open: boolean; onClose: () => void; items: ShortcutItem[] }) {
  return (
    <Dialog
      open={open}
      title="Atalhos de teclado"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <p className="rev-meta">Os atalhos não funcionam enquanto você digita num campo. Esc fecha esta janela.</p>
      <dl className="rev-help">
        {items.map((it) => (
          <div key={it.label} className="rev-help__row">
            <dt>
              {it.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </dt>
            <dd>{it.label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
