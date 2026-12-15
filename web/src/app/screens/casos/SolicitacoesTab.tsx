import { useState } from 'react';
import { Button, StatusBadge } from '../../../components';
import { can, sendRequest } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { DocumentRequest } from '../../domain/types';
import { Card, ConfirmFooter, Dialog, EmptyState, Notice, fmtDate } from '../../ui/kit';
import { ITEM_STATUS_LABEL, ITEM_STATUS_TONE, REQUEST_STATUS_LABEL, REQUEST_STATUS_TONE } from './logic';
import './casos.css';

/** Aba Solicitações: itens do checklist por status, envio ao cliente e motivo de reenvio sempre visível. */
export function SolicitacoesTab({ caseId }: { caseId: string }) {
  const { state, me, act } = useApp();
  const requests = state.requests.filter((r) => r.caseId === caseId);
  const [confirming, setConfirming] = useState<DocumentRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = () => {
    if (!confirming) return;
    setBusy(true);
    const r = act((s, ctx) => sendRequest(s, { requestId: confirming.id, byId: ctx.byId, at: ctx.at }));
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      setOkMsg(null);
    } else {
      setError(null);
      setOkMsg(`Solicitação "${confirming.title}" enviada ao cliente.`);
    }
    setConfirming(null);
  };

  if (requests.length === 0) return <EmptyState title="Nenhuma solicitação neste caso" hint="As solicitações nascem do checklist do tipo de caso. Este caso ainda não tem nenhuma." />;

  return (
    <div className="app-stack">
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
      {okMsg && (
        <Notice tone="success" live>
          {okMsg}
        </Notice>
      )}
      {requests.map((req) => {
        const missing = req.items.filter((i) => i.isRequired && (i.status === 'pending' || i.status === 'rejected')).length;
        return (
          <Card key={req.id}>
            <div className="cs-reqhead">
              <div>
                <h2 className="app-h2">{req.title}</h2>
                <p className="app-sub">
                  Prazo para o cliente: {fmtDate(req.dueAt)}
                  {req.sentAt ? `; enviada em ${fmtDate(req.sentAt)}` : ''}. {missing} {missing === 1 ? 'item obrigatório faltante' : 'itens obrigatórios faltantes'}.
                </p>
              </div>
              <div className="app-row">
                <StatusBadge tone={REQUEST_STATUS_TONE[req.status]}>{REQUEST_STATUS_LABEL[req.status]}</StatusBadge>
                {req.status === 'draft' && can(me, 'work_case') && <Button onClick={() => setConfirming(req)}>Enviar solicitação</Button>}
              </div>
            </div>
            <div className="cs-tablewrap">
              <table className="app-table cs-table">
                <caption className="app-sub" style={{ textAlign: 'left', paddingBottom: 'var(--space-2)' }}>
                  Itens da solicitação
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Obrigatoriedade</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {req.items.map((it) => (
                    <tr key={it.id}>
                      <th scope="row">{it.name}</th>
                      <td>{it.isRequired ? 'Obrigatório' : 'Opcional'}</td>
                      <td>
                        <StatusBadge tone={ITEM_STATUS_TONE[it.status]}>{ITEM_STATUS_LABEL[it.status]}</StatusBadge>
                      </td>
                      <td>{it.status === 'rejected' ? <span className="cs-reason">Motivo do reenvio: {it.rejectionReason ?? 'não informado'}</span> : <span className="app-muted">-</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
      <Dialog open={confirming !== null} title="Enviar solicitação ao cliente" onClose={() => setConfirming(null)} footer={<ConfirmFooter onCancel={() => setConfirming(null)} onConfirm={send} confirmLabel="Enviar ao cliente" busy={busy} />}>
        <p>O cliente receberá o pedido de documentos de "{confirming?.title}" e passará a ver os itens abaixo. O envio fica registrado na trilha do caso.</p>
        <ul>
          {confirming?.items.map((i) => (
            <li key={i.id}>
              {i.name} ({i.isRequired ? 'obrigatório' : 'opcional'})
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  );
}
