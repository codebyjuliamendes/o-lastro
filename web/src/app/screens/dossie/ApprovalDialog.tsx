import { useState } from 'react';
import { Button } from '../../../components';
import { approveDraft, contentHash } from '../../domain/rules';
import type { Draft } from '../../domain/types';
import { useApp } from '../../domain/store';
import { ConfirmFooter, Dialog, Notice, fmtDateTime } from '../../../components';
import { approvalConsequence } from './logic';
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
      <p>{approvalConsequence(draft.versionNo, contentHash(draft.blocks))}</p>
      <label className="dos-checkrow">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>Li o dossiê e conferi as fontes</span>
      </label>
      {!checked && <p className="app-hint">O botão Aprovar minuta é liberado depois que você marcar a confirmação acima.</p>}
      {error && <Notice tone="danger" live>{error}</Notice>}
    </Dialog>
  );
}
