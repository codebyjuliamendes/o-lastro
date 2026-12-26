import { useState, type FormEvent } from 'react';
import { Button, DeadlineBadge } from '../../../components';
import { addInternalDeadline, can, decideDeadline } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { Deadline } from '../../domain/types';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice } from '../../../components';
import { deadlineKind, longDate, urgencyOf, visibleDeadlines } from './logic';
import './casos.css';

/**
 * Aba Prazos. Duas listas SEGREGADAS (RI-4): interno (gerido pela equipe) e processual (só vale se confirmado por pessoa).
 * Candidato nunca é tratado como prazo: aparece rotulado e exige confirmação humana.
 */
export function PrazosTab({ caseId }: { caseId: string }) {
  const { state, me, act } = useApp();
  const now = new Date();
  const internos = visibleDeadlines(state, caseId, 'internal');
  const processuais = visibleDeadlines(state, caseId, 'procedural');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ d: Deadline; decision: 'confirm' | 'discard' } | null>(null);
  const [busy, setBusy] = useState(false);
  const canWork = can(me, 'work_case');

  const add = (e: FormEvent) => {
    e.preventDefault();
    const r = act((s, ctx) => addInternalDeadline(s, { caseId, title, dueDate: date, byId: ctx.byId, at: ctx.at }));
    if (!r.ok) {
      setError(r.message);
      setOkMsg(null);
      return;
    }
    setError(null);
    setOkMsg(`Prazo interno "${r.value.title}" registrado.`);
    setTitle('');
    setDate('');
  };

  const decide = () => {
    if (!deciding) return;
    setBusy(true);
    const { d, decision } = deciding;
    const r = act((s, ctx) => decideDeadline(s, { deadlineId: d.id, decision, byId: ctx.byId, at: ctx.at }));
    setBusy(false);
    setDeciding(null);
    if (!r.ok) {
      setError(r.message);
      setOkMsg(null);
      return;
    }
    setError(null);
    setOkMsg(decision === 'confirm' ? `Prazo "${d.title}" confirmado por você.` : `Candidato "${d.title}" descartado.`);
  };

  const row = (d: Deadline) => (
    <li key={d.id} className="cs-row">
      <div className="cs-row__main">
        <strong>{d.title}</strong>
        <DeadlineBadge kind={deadlineKind(d)} urgency={d.status === 'candidate' ? 'normal' : urgencyOf(d.dueDate, now)} dateLabel={longDate(d.dueDate)} />
        <span className="app-sub">Origem: {d.source}</span>
      </div>
      {d.status === 'candidate' && canWork && (
        <div className="app-actions">
          <Button onClick={() => setDeciding({ d, decision: 'confirm' })}>Confirmar prazo</Button>
          <Button variant="secondary" onClick={() => setDeciding({ d, decision: 'discard' })}>
            Descartar candidato
          </Button>
        </div>
      )}
    </li>
  );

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
      <Card title="Prazos processuais">
        <p className="app-sub">Só valem depois de confirmados por advogado ou pessoa autorizada; a IA apenas sugere candidatos.</p>
        {processuais.length === 0 ? <EmptyState title="Nenhum prazo processual" hint="Candidatos a prazo aparecem aqui para confirmação." /> : <ul className="cs-list">{processuais.map(row)}</ul>}
      </Card>
      <Card title="Prazos internos">
        <p className="app-sub">Combinados dentro do escritório; não são prazos processuais.</p>
        {internos.length === 0 ? <EmptyState title="Nenhum prazo interno" hint="Registre o primeiro abaixo." /> : <ul className="cs-list">{internos.map(row)}</ul>}
        {canWork && (
          <details className="cs-more">
            <summary>Adicionar prazo interno</summary>
            <form className="cs-form" onSubmit={add} aria-label="Novo prazo interno">
              <Field label="Título do prazo interno">{(id) => <input id={id} className="app-input" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
              <Field label="Data">{(id) => <input id={id} type="date" className="app-input" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
              <div>
                <Button type="submit">Adicionar prazo interno</Button>
              </div>
            </form>
          </details>
        )}
      </Card>
      <Dialog
        open={deciding !== null}
        title={deciding?.decision === 'confirm' ? 'Confirmar prazo processual' : 'Descartar candidato a prazo'}
        onClose={() => setDeciding(null)}
        footer={<ConfirmFooter onCancel={() => setDeciding(null)} onConfirm={decide} confirmLabel={deciding?.decision === 'confirm' ? 'Confirmar prazo' : 'Descartar candidato'} busy={busy} />}
      >
        {deciding?.decision === 'confirm' ? (
          <p>Ao confirmar, você assume que "{deciding.d.title}" vale para o dia {longDate(deciding.d.dueDate)}. A confirmação fica registrada em seu nome na trilha do caso.</p>
        ) : (
          <p>O candidato "{deciding?.d.title}" deixa de aparecer como prazo deste caso. O descarte fica registrado na trilha.</p>
        )}
      </Dialog>
    </div>
  );
}
