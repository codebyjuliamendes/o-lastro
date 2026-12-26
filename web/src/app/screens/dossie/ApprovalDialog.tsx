import { useState } from 'react';
import { Button } from '../../../components';
import { approveDraft, contentHash } from '../../domain/rules';
import type { Draft } from '../../domain/types';
import { useApp } from '../../domain/store';
import { ConfirmFooter, Dialog, Notice, fmtDateTime } from '../../../components';
import { approvalConsequence, approvalSummary } from './logic';
import './dossie.css';

/**
 * Diálogo de aprovação (REQ-UX-006/007/012, TLA-ADV-005). Sem ação otimista: o sucesso e o recibo só aparecem
 * depois do retorno da regra. Quem decide é a pessoa logada; nenhum caminho aqui aceita ator de IA (RI-1).
 */
export function ApprovalDialog({ draft, open, onClose }: { draft: Draft; open: boolean; onClose: () => void }) {
  const { act, state } = useApp();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [receipt, setReceipt] = useState<Draft | undefined>();
  const sum = approvalSummary(draft);
  const hash = contentHash(draft.blocks);

  const close = () => {
    setChecked(false);
    setError(undefined);
    setReceipt(undefined);
    onClose();
  };

  const confirm = () => {
    setError(undefined);
    const r = act((s, ctx) => approveDraft(s, { draftId: draft.id, byId: ctx.byId, at: ctx.at }));
    if (r.ok) setReceipt(r.value);
    else setError(r.message);
  };

  if (receipt) {
    const by = state.members.find((m) => m.id === receipt.approvedById)?.name ?? receipt.approvedById ?? '';
    return (
      <Dialog open={open} title="Minuta aprovada" onClose={close} footer={<Button onClick={close}>Fechar</Button>}>
        <Notice tone="success">A versão v{receipt.versionNo} foi aprovada e selada. Recibo abaixo.</Notice>
        <dl className="dos-receipt" aria-label="Recibo da aprovação">
          <dt>Versão</dt>
          <dd>v{receipt.versionNo}</dd>
          <dt>Hash selado</dt>
          <dd className="dos-hash">{receipt.sealedHash}</dd>
          <dt>Aprovada por</dt>
          <dd>{by}</dd>
          <dt>Data e hora</dt>
          <dd>{receipt.approvedAt ? fmtDateTime(receipt.approvedAt) : ''}</dd>
        </dl>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      title={`Aprovar a minuta v${draft.versionNo}`}
      onClose={close}
      footer={<ConfirmFooter onCancel={close} onConfirm={confirm} confirmLabel="Aprovar minuta" disabled={!checked} />}
    >
      <h3 className="app-h2">O que você está aprovando</h3>
      <dl className="dos-receipt dos-approve-what" aria-label="O que está sendo aprovado">
        <dt>Versão</dt>
        <dd>v{draft.versionNo} (em revisão)</dd>
        <dt>Blocos</dt>
        <dd>
          {sum.blocks} no total: {sum.withSource} com fonte (documento e página)
          {sum.inferences > 0 ? `, ${sum.inferences} ${sum.inferences === 1 ? 'inferência da IA não verificada' : 'inferências da IA não verificadas'}` : ''}
        </dd>
        <dt>Hash que será selado</dt>
        <dd className="dos-hash">{hash}</dd>
      </dl>
      {sum.inferences > 0 && (
        <Notice tone="warning">Esta versão tem texto sem fonte, marcado como inferência da IA. Se aprovar, ele entra na versão selada como está.</Notice>
      )}
      <h3 className="app-h2">O que acontece ao aprovar</h3>
      <p>{approvalConsequence(draft.versionNo, hash)} Qualquer edição depois disso cria uma nova versão, que precisa de nova aprovação.</p>
      <label className="dos-checkrow">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>Li esta versão do dossiê e conferi as fontes</span>
      </label>
      {!checked && <p className="app-hint">Marque a confirmação acima para liberar o botão Aprovar minuta.</p>}
      {error && <Notice tone="danger" live>{error}</Notice>}
    </Dialog>
  );
}
