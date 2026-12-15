import { useState } from 'react';
import { Button, StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { can } from '../../domain/rules';
import { Link } from '../../router';
import { Card, EmptyState, Field, Notice, fmtDateTime } from '../../ui/kit';
import { SEMANTIC_LABEL } from './gateway';
import { CHECK_LABEL, REVIEWER_DISCLAIMER, SEVERITY_LABEL, SEVERITY_TONE, countBySeverity, type Finding } from './logic';
import { DISPOSITION_LABEL, dispositionOf, isStale, latestReview, recordDisposition, requestReview, revisorStore, type DispositionStatus } from './store';
import './revisor.css';

function FindingRow({ draftId, f, canWork }: { draftId: string; f: Finding; canWork: boolean }) {
  const slice = useSlice(revisorStore);
  const disp = dispositionOf(slice, draftId, f.key);
  const [status, setStatus] = useState<DispositionStatus>('treated');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const submit = () => {
    const r = recordDisposition(draftId, f.key, status, note);
    if (!r.ok) setErr(r.message);
    else {
      setErr(undefined);
      setNote('');
    }
  };
  return (
    <li className={`rev-finding rev-finding--${f.severity}`}>
      <div className="rev-finding__head">
        <StatusBadge tone={SEVERITY_TONE[f.severity]}>{`Severidade ${SEVERITY_LABEL[f.severity].toLowerCase()}`}</StatusBadge>
        <strong>{CHECK_LABEL[f.check]}</strong>
        <span className="rev-meta">Bloco: {f.blockHeading}</span>
      </div>
      <p className="rev-finding__reason">{f.reason}</p>
      <div className="app-row">
        {f.source ? <Link to={f.source.route}>{`Ver fonte: ${f.source.label}`}</Link> : <span className="rev-meta">Sem fonte para abrir</span>}
        <span className="rev-meta">Sugestão da IA, não verificada por pessoa</span>
      </div>
      {disp ? (
        <Notice tone="success">
          {DISPOSITION_LABEL[disp.status]} em {fmtDateTime(disp.at)}
          {disp.note ? `: ${disp.note}` : '.'}
        </Notice>
      ) : canWork ? (
        <div className="rev-dispose">
          <Field label="Destino do achado">
            {(id) => (
              <select id={id} className="rev-select" value={status} onChange={(e) => setStatus(e.target.value as DispositionStatus)}>
                {(Object.keys(DISPOSITION_LABEL) as DispositionStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {DISPOSITION_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Nota" hint={status === 'treated' ? 'Opcional.' : 'Obrigatória para justificar ou dispensar.'} error={err}>
            {(id) => <input id={id} className="rev-note" value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <Button variant="secondary" onClick={submit}>
            Registrar destino
          </Button>
        </div>
      ) : (
        <span className="rev-meta">Seu perfil só acompanha: tratar o achado é de quem trabalha o caso.</span>
      )}
    </li>
  );
}

/**
 * Painel do revisor assistivo para UMA minuta. Plugável no dossiê: <ReviewerPanel draftId={draft.id} />
 * (importar de 'screens/revisor/ReviewerPanel'). Autônomo: lê AppState e o próprio slice. Não altera a minuta.
 */
export function ReviewerPanel({ draftId }: { draftId: string }) {
  const { state, me } = useApp();
  const slice = useSlice(revisorStore);
  const [err, setErr] = useState<string>();
  const draft = state.drafts.find((d) => d.id === draftId);
  if (!draft) return <EmptyState title="Minuta não encontrada" hint="Ela pode ter sido removida ou o endereço está incorreto." />;
  const review = latestReview(slice, draftId);
  const canWork = can(me, 'work_case');
  const n = review ? countBySeverity(review.findings) : undefined;
  const run = () => {
    const r = requestReview(draftId);
    setErr(r.ok ? undefined : r.message);
  };
  return (
    <Card
      title="Revisor assistivo"
      tone="ai"
      actions={
        canWork ? (
          <Button variant="secondary" onClick={run}>
            {review ? 'Executar de novo' : 'Executar revisor assistivo'}
          </Button>
        ) : undefined
      }
    >
      <Notice tone="info">{REVIEWER_DISCLAIMER}</Notice>
      {err && (
        <Notice tone="danger" live>
          {err}
        </Notice>
      )}
      <p className="rev-semantic">{SEMANTIC_LABEL}</p>
      {!review ? (
        <EmptyState title="Revisor ainda não executado nesta minuta" hint={canWork ? 'Execute antes de enviar para aprovação. As seis checagens são determinísticas, feitas em código.' : 'Quem trabalha o caso pode executar o revisor.'} />
      ) : (
        <>
          <div className="rev-summary">
            <span>
              v{review.versionNo} revisada em {fmtDateTime(review.at)}: {review.findings.length} achados
            </span>
            {n && (
              <>
                <StatusBadge tone="danger">{`${n.high} altos`}</StatusBadge>
                <StatusBadge tone="warning">{`${n.medium} médios`}</StatusBadge>
                <StatusBadge tone="info">{`${n.low} baixos`}</StatusBadge>
              </>
            )}
          </div>
          {isStale(review, state) && <Notice tone="warning">A minuta mudou depois desta revisão. Execute de novo antes de confiar na lista.</Notice>}
          {review.findings.length === 0 ? (
            <Notice tone="success">Nenhum achado nas seis checagens. Isso não substitui a conferência do advogado.</Notice>
          ) : (
            <ul className="rev-list" aria-label="Achados do revisor assistivo">
              {review.findings.map((f) => (
                <FindingRow key={f.key} draftId={draftId} f={f} canWork={canWork} />
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
