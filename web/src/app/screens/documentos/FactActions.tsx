import { useCallback, useState } from 'react';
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
export function FactActions({ fact, hasSource }: { fact: Fact; hasSource: boolean }) {
  const { act, me } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [value, setValue] = useState('');
  const closeDialog = useCallback(() => {
    setCorrecting(false);
    setError(null);
  }, []);

  if (fact.status !== 'suggested') return null;
  if (!can(me, 'validate_docs')) return <span className="app-hint">Seu perfil não confere dados extraídos.</span>;

  const run = (fn: Parameters<typeof act>[0], after?: () => void): void => {
    const r = act(fn);
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      after?.();
    }
  };

  return (
    <div className="doc-actions">
      <div className="app-row">
        {hasSource && (
          <Button variant="secondary" aria-label={`Confirmar campo ${fact.field}`} onClick={() => run((s, c) => confirmFact(s, { factId: fact.id, byId: c.byId, at: c.at }))}>
            Confirmar
          </Button>
        )}
        <Button
          variant="secondary"
          aria-label={`Corrigir campo ${fact.field}`}
          onClick={() => {
            setValue(fact.value);
            setError(null);
            setCorrecting(true);
          }}
        >
          Corrigir
        </Button>
        <Button variant="ghost" aria-label={`Rejeitar campo ${fact.field}`} onClick={() => run((s, c) => rejectFact(s, { factId: fact.id, byId: c.byId, at: c.at }))}>
          Rejeitar
        </Button>
      </div>
      {!hasSource && <span className="app-hint">Sem página verificada: este campo não pode ser conferido.</span>}
      {error && !correcting && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
      <Dialog
        open={correcting}
        title={`Corrigir: ${fact.field}`}
        onClose={closeDialog}
        footer={<ConfirmFooter onCancel={closeDialog} confirmLabel="Salvar correção" onConfirm={() => run((s, c) => correctFact(s, { factId: fact.id, value, byId: c.byId, at: c.at }), closeDialog)} />}
      >
        <p className="app-sub">
          Valor anterior (sugerido pela IA): <strong className="doc-prev">{fact.value || 'vazio'}</strong>. O valor anterior fica guardado no histórico.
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
