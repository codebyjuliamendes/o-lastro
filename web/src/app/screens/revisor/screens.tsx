import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { PageHeader } from '../../../components';
import { ReviewerPanel } from './ReviewerPanel';
import './revisor.css';

export { ReviewerQueue } from './Queue';

/** /revisor/:draftId: relatório de uma minuta, com atalhos de teclado (J/K, C, ?). */
export function ReviewerReport({ draftId }: { draftId: string }) {
  const { state } = useApp();
  const d = state.drafts.find((x) => x.id === draftId);
  const c = d ? state.cases.find((x) => x.id === d.caseId) : undefined;
  return (
    <>
      <nav className="rev-crumbs" aria-label="Você está em">
        <Link to="/revisor">Fila do revisor</Link>
        {c && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={`/casos/${c.id}`}>{c.code}</Link>
          </>
        )}
      </nav>
      <PageHeader title="Relatório do revisor assistivo" subtitle={d && c ? `${c.code} · ${c.title} · minuta v${d.versionNo}` : undefined} />
      <div className="rev-desk">
        <ReviewerPanel draftId={draftId} shortcuts />
      </div>
    </>
  );
}
