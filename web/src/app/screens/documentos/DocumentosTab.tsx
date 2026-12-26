import { useCallback, useState } from 'react';
import { Button, Icon, StatusBadge } from '../../../components';
import { can, getCase, receiveDocument, runExtraction, validateDocument } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { CaseDocument, RequestItemStatus } from '../../domain/types';
import { Link } from '../../router';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, fmtDateTime } from '../../../components';
import { VALIDATION_LABEL, buildSyntheticPages, syntheticFileName, uploadTargets, viewerPath } from './logic';

const ITEM_STATUS: Record<RequestItemStatus, string> = {
  pending: 'Aguardando o cliente',
  received: 'Recebido',
  under_review: 'Em conferência',
  approved: 'Conferido',
  rejected: 'Reenvio pedido',
  waived: 'Dispensado',
};

/** Aba "Documentos" do workspace do caso (TLA-ADV-004/005): lista, conferência do documento e envio simulado do cliente. */
export function DocumentosTab({ caseId }: { caseId: string }) {
  const { state, me, act } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<CaseDocument | null>(null);
  const [reason, setReason] = useState('');
  const closeReject = useCallback(() => {
    setRejecting(null);
    setError(null);
  }, []);

  const c = getCase(state, caseId);
  if (!c) return <EmptyState title="Caso não encontrado" hint="Volte à lista de casos e abra o caso novamente." />;

  const docs = state.documents.filter((d) => d.caseId === caseId).sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
  const items = state.requests.filter((r) => r.caseId === caseId).flatMap((r) => r.items);
  const targets = uploadTargets(state, caseId);
  const mayValidate = can(me, 'validate_docs');
  const typeLabel = (d: CaseDocument): string => items.find((i) => i.documentId === d.id)?.name ?? d.docType;

  const confirmDoc = (d: CaseDocument): void => {
    setInfo(null);
    const r = act((s, ctx) => validateDocument(s, { documentId: d.id, decision: 'approved', byId: ctx.byId, at: ctx.at }));
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      setInfo(`Documento "${d.name}" conferido.`);
    }
  };

  const submitReject = (): void => {
    if (!rejecting) return;
    const d = rejecting;
    const r = act((s, ctx) => validateDocument(s, { documentId: d.id, decision: 'rejected', reason, byId: ctx.byId, at: ctx.at }));
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    setReason('');
    setRejecting(null);
    setInfo(`Reenvio pedido para "${d.name}".`);
  };

  /** Demonstração: o cliente "envia" os itens pendentes; a IA do mock apenas SUGERE campos (nunca aprova: RI-1). */
  const simulate = (): void => {
    setInfo(null);
    let received = 0;
    let proposed = 0;
    for (const t of targets) {
      const r = act((s, ctx) =>
        receiveDocument(s, {
          caseId,
          requestItemId: t.item.id,
          name: syntheticFileName(t.item.name),
          pages: buildSyntheticPages(t.item.name, t.expectedFields),
          at: ctx.at,
        }),
      );
      if (!r.ok) return setError(r.message);
      received += 1;
      const docId = r.value.id;
      const e = act((s, ctx) => runExtraction(s, { documentId: docId, at: ctx.at }));
      if (!e.ok) return setError(e.message);
      proposed += e.value.length;
    }
    setError(null);
    setInfo(`${received} documento(s) recebido(s). A IA sugeriu ${proposed} campo(s): todos aguardam conferência humana.`);
  };

  const waiting = docs.filter((d) => d.validation !== 'approved' && d.validation !== 'resubmission_requested').length;
  const resubmit = docs.filter((d) => d.validation === 'resubmission_requested').length;
  const conferred = docs.filter((d) => d.validation === 'approved').length;

  return (
    <div className="app-stack">
      <div aria-live="polite">{info && <Notice tone="success">{info}</Notice>}</div>
      {error && !rejecting && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
      {docs.length > 0 && (
        <div className="doc-kpis">
          <div className="doc-kpi">
            <span className="doc-kpi__n">{waiting}</span>
            <span className="doc-kpi__l">Aguardando conferência</span>
          </div>
          <div className="doc-kpi">
            <span className="doc-kpi__n">{conferred}</span>
            <span className="doc-kpi__l">Conferidos</span>
          </div>
          <div className="doc-kpi">
            <span className="doc-kpi__n">{resubmit}</span>
            <span className="doc-kpi__l">Reenvio pedido</span>
          </div>
        </div>
      )}
      <Card
        title="Documentos do caso"
        actions={
          <Button variant="secondary" onClick={simulate} disabled={targets.length === 0} aria-describedby="doc-sim-hint">
            Simular envio do cliente
          </Button>
        }
      >
        <p id="doc-sim-hint" className="app-hint">
          {targets.length > 0
            ? `Demonstração: simula o cliente enviando ${targets.length} item(ns) pendente(s) do checklist.`
            : 'Demonstração: não há itens pendentes do checklist para simular.'}
        </p>
        {!mayValidate && <Notice tone="info">Seu perfil não confere documentos. Você pode ver os documentos, mas não decidir sobre eles.</Notice>}
        {docs.length === 0 ? (
          <EmptyState title="Nenhum documento recebido" hint="Quando o cliente enviar pelo portal, os documentos aparecem aqui." />
        ) : (
          <div className="doc-scroll">
            <table className="app-table">
              <caption className="doc-sr">Documentos recebidos do caso {c.code}</caption>
              <thead>
                <tr>
                  <th scope="col">Documento</th>
                  <th scope="col">Recebido em</th>
                  <th scope="col">Validação</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => {
                  const v = VALIDATION_LABEL[d.validation];
                  return (
                    <tr key={d.id}>
                      <th scope="row" className="doc-rowhead">
                        {d.name}
                        <span className="doc-sub">{typeLabel(d)}</span>
                        {d.flaggedHiddenText && (
                          <p className="doc-warn">
                            <Icon name="alert" /> Texto oculto detectado: não enviado à IA. Revise o documento manualmente.
                          </p>
                        )}
                      </th>
                      <td>{fmtDateTime(d.receivedAt)}</td>
                      <td>
                        <StatusBadge tone={v.tone}>{v.text}</StatusBadge>
                      </td>
                      <td>
                        <div className="doc-actions-cell">
                          <Link to={viewerPath(caseId, d.id)} className="doc-link" aria-label={`Ver documento ${d.name}`}>
                            Ver documento
                          </Link>
                          {mayValidate && d.validation !== 'approved' && (
                            <Button variant="secondary" onClick={() => confirmDoc(d)} aria-label={`Conferir documento ${d.name}`}>
                              Conferir documento
                            </Button>
                          )}
                          {mayValidate && d.validation !== 'resubmission_requested' && (
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setReason('');
                                setError(null);
                                setRejecting(d);
                              }}
                              aria-label={`Pedir reenvio de ${d.name}`}
                            >
                              Pedir reenvio
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {items.length > 0 && (
          <details className="doc-details">
            <summary>Itens do checklist ({items.length})</summary>
            <ul className="doc-list">
              {items.map((i) => (
                <li key={i.id}>
                  <span>
                    {i.name}
                    {i.isRequired ? '' : ' (opcional)'}
                  </span>
                  <span className="app-muted"> · {ITEM_STATUS[i.status]}</span>
                  {i.status === 'rejected' && i.rejectionReason && <span className="app-muted"> · Motivo: {i.rejectionReason}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
      <Dialog
        open={rejecting !== null}
        title="Pedir reenvio ao cliente"
        onClose={closeReject}
        footer={<ConfirmFooter onCancel={closeReject} onConfirm={submitReject} confirmLabel="Pedir reenvio" />}
      >
        <p className="app-sub">O cliente verá o motivo no portal. Documento: {rejecting?.name}.</p>
        <Field label="Motivo do pedido de reenvio" hint="Obrigatório. Explique o que precisa ser corrigido.">
          {(id) => <textarea id={id} className="app-textarea" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {error && (
          <Notice tone="danger" live>
            {error}
          </Notice>
        )}
      </Dialog>
    </div>
  );
}
