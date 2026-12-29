import { useState } from 'react';
import { Button } from '../../../components';
import { can } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { AppState, Member } from '../../domain/types';
import { Card, Notice, PageHeader } from '../../../components';
import { PortalEntry } from './PortalEntry';
import { firstPendingUpload, simulateClientUpload } from './logic';

/** Visão de demonstração do portal. Para o operador da plataforma o portal aparece só com dados sintéticos do mock (sem casos do escritório). */
export function PortalDemoView({
  state,
  me,
  onClientSent,
  message,
  error,
  portalKey,
  onRestart,
}: {
  state: AppState;
  me: Member;
  onClientSent: () => void;
  message?: string;
  error?: string;
  portalKey: number;
  onRestart: () => void;
}) {
  const pending = firstPendingUpload(state);
  const allowed = can(me, 'work_case');
  return (
    <>
      <PageHeader
        title="Portal do cliente"
        subtitle="A visão do cliente no celular (360 px): acesso por link, sem senha e sem o menu da equipe."
        actions={
          allowed ? (
            <Button onClick={onClientSent} disabled={!pending}>
              Cliente enviou um documento
            </Button>
          ) : undefined
        }
      />
      <div className="pv-demo">
        <div className="app-stack">
          {allowed ? (
            <Card title="Fechar o ciclo da demonstração">
              <p>
                {pending
                  ? `Próximo item pendente: ${pending.itemName}, do caso "${pending.caseTitle}".`
                  : 'Não há item pendente em caso que aguarda documentos.'}
              </p>
              {error && <Notice tone="danger" live>{error}</Notice>}
              {message && <Notice tone="success">{message}</Notice>}
              <div className="pv-demo-actions">
                <Button variant="secondary" onClick={onRestart}>
                  Reiniciar o portal
                </Button>
              </div>
            </Card>
          ) : (
            <Notice tone="warning">Como operador da plataforma você não acessa casos nem documentos de escritórios. O portal ao lado é só a demonstração visual.</Notice>
          )}
          <details className="pv-howto">
            <summary>Como funciona</summary>
            <p className="app-sub">
              O portal ao lado usa dados fictícios próprios da demonstração. Ele não mostra resultado de IA ao cliente e não exibe prazo processual.
            </p>
            {allowed && (
              <p className="app-sub">
                O botão "Cliente enviou um documento" simula o envio: o documento chega ao caso, a IA propõe campos com documento e página e nada nasce aprovado. Depois, confira em Documentos e Casos.
              </p>
            )}
          </details>
        </div>
        <div className="pv-frame" role="region" aria-label="Portal do cliente, visão de celular">
          <div className="pv-frame__bar">Celular do cliente (360 px)</div>
          <div className="pv-frame__body">
            <PortalEntry key={portalKey} />
          </div>
        </div>
      </div>
    </>
  );
}

export function PortalDemo() {
  const { state, me, act } = useApp();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const [portalKey, setPortalKey] = useState(0);
  const onClientSent = () => {
    setMessage(undefined);
    const r = act((s, ctx) => simulateClientUpload(s, ctx.at));
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(undefined);
    setMessage(`Documento "${r.value.documentName}" recebido; a IA propôs ${r.value.proposedFields} campos, todos sugeridos e nenhum aprovado.`);
  };
  return <PortalDemoView state={state} me={me} onClientSent={onClientSent} portalKey={portalKey} onRestart={() => setPortalKey((k) => k + 1)} {...(message !== undefined && { message })} {...(error !== undefined && { error })} />;
}
