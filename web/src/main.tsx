import { StrictMode, useCallback, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/components.css';
import './portal/portal.css';
import './app/app.css';
import { registerServiceWorker } from './app/pwa';
import { installHttpSource, wantsApi } from './app/domain/http/iniciar';
import { describeError } from './app/domain/http/fonte-http';
import { Carregando, FalhaConexao } from './app/domain/http/Conexao';

/** Carrega o shell DEPOIS da fonte estar pronta (os stores leem o estado inicial ao serem importados). */
async function loadShell(): Promise<ComponentType> {
  return (await import('./app/shell/AppShell')).AppShell;
}

const useApi = wantsApi(import.meta.env);
/** Instalada no carregamento do módulo (uma vez só, antes de qualquer store existir). */
const httpSource = useApi ? installHttpSource() : undefined;
let remoteWired = false;

function ApiBoot() {
  const source = httpSource!;
  const [shell, setShell] = useState<{ C: ComponentType } | { erro: string } | null>(null);
  const start = useCallback(() => {
    setShell(null);
    source
      .hydrate()
      .then(async () => {
        const C = await loadShell();
        const { appStore } = await import('./app/domain/store');
        if (!remoteWired) source.onRemoteChange((s) => appStore.replace(s));
        remoteWired = true;
        setShell({ C });
      })
      .catch((e: unknown) => setShell({ erro: describeError(e) }));
  }, [source]);
  useEffect(start, [start]);
  if (!shell) return <Carregando />;
  if ('erro' in shell) return <FalhaConexao motivo={shell.erro} onRetry={start} />;
  return <shell.C />;
}

function LocalBoot() {
  const [C, setC] = useState<ComponentType | null>(null);
  useEffect(() => void loadShell().then((c) => setC(() => c)), []);
  return C ? <C /> : null;
}

createRoot(document.getElementById('root')!).render(<StrictMode>{useApi ? <ApiBoot /> : <LocalBoot />}</StrictMode>);

registerServiceWorker(import.meta.env.PROD);
