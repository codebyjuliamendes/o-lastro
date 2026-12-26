import { useCallback, useImperativeHandle, useState, type Ref } from 'react';
import { Button } from '../../../components';
import { can, confirmFact, correctFact, rejectFact } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { Fact } from '../../domain/types';
import { ConfirmFooter, Dialog, Field, Notice } from '../../../components';

/**
 * Ações humanas sobre um campo sugerido (Confirmar, Corrigir, Rejeitar). A IA nunca confirma (RI-1).
 * Mutação só por act() + regra; o sucesso só aparece depois do retorno (REQ-UX-012); o erro da regra é exibido como veio.
 * Campo sem evidência verificada (RI-2): não há "Confirmar"; resta Corrigir/Rejeitar.
 */
export interface FactActionsHandle {
  confirm: () => boolean;
  correct: () => boolean;
  reject: () => boolean;
}

export function FactActions({
  fact,
  hasSource,
  ref,
  onDecided,
}: {
  fact: Fact;
  hasSource: boolean;
  ref?: Ref<FactActionsHandle>;
  /** Chamado depois que a regra aceitou a decisão (para avançar ao próximo campo). */
  onDecided?: (kind: 'confirmado' | 'corrigido' | 'rejeitado') => void;
}) {
  const { act, me } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [value, setValue] = useState('');
  const closeDialog = useCallback(() => {
    setCorrecting(false);
    setError(null);
  }, []);

  const allowed = fact.status === 'suggested' && can(me, 'validate_docs');

  const run = (fn: Parameters<typeof act>[0], after?: () => void): boolean => {
    const r = act(fn);
    if (!r.ok) {
      setError(r.message);
      return false;
    }
    setError(null);
    after?.();
    return true;
  };
  const doConfirm = (): boolean =>
    run((s, c) => confirmFact(s, { factId: fact.id, byId: c.byId, at: c.at }), () => onDecided?.('confirmado'));
  const doReject = (): boolean => run((s, c) => rejectFact(s, { factId: fact.id, byId: c.byId, at: c.at }), () => onDecided?.('rejeitado'));
  const startCorrect = (): void => {
    setValue(fact.value);
    setError(null);
    setCorrecting(true);
  };

  useImperativeHandle(ref, () => ({
    confirm: () => allowed && hasSource && doConfirm(),
    correct: () => {
      if (!allowed) return false;
      startCorrect();
      return true;
    },
    reject: () => allowed && doReject(),
  }));

  if (fact.status !== 'suggested') return null;
  if (!can(me, 'validate_docs')) return <span className="app-hint">Seu perfil não confere dados extraídos.</span>;

  return (
    <div className="doc-actions">
      <div className="app-row">
        {hasSource && (
          <Button variant="secondary" aria-label={`Confirmar campo ${fact.field}`} onClick={doConfirm} aria-keyshortcuts="C">
            Confirmar
          </Button>
        )}
        <Button
          variant="secondary"
          aria-label={`Corrigir campo ${fact.field}`}
          aria-keyshortcuts="E"
          onClick={startCorrect}
        >
          Corrigir
        </Button>
        <Button variant="ghost" aria-label={`Rejeitar campo ${fact.field}`} onClick={doReject} aria-keyshortcuts="R">
          Rejeitar
        </Button>
      </div>
      {!hasSource && <span className="app-hint">Sem página verificada: este campo não pode ser confirmado. Corrija com base no documento ou rejeite.</span>}
      {error && !correcting && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
      <Dialog
        open={correcting}
        title={`Corrigir: ${fact.field}`}
        onClose={closeDialog}
        footer={<ConfirmFooter onCancel={closeDialog} confirmLabel="Salvar correção" onConfirm={() => run((s, c) => correctFact(s, { factId: fact.id, value, byId: c.byId, at: c.at }), () => { closeDialog(); onDecided?.('corrigido'); })} />}
      >
        <p className="app-sub">
          Valor proposto pela IA: <strong className="doc-prev">{fact.value || 'vazio'}</strong>. Ele fica guardado no histórico; a correção passa a valer como conferida por você.
        </p>
        <Field label="Valor corrigido">{(id) => <input id={id} className="app-input" value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
        {error && (
          <Notice tone="danger" live>
            {error}
          </Notice>
        )}
      </Dialog>
    </div>
  );
}
