import { StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader, fmtDateTime } from '../../../components';
import { ReviewerPanel } from './ReviewerPanel';
import { countBySeverity } from './logic';
import { isStale, latestReview, pendingFindings, revisorStore } from './store';
import './revisor.css';

const OPEN = new Set(['draft', 'in_review']);

/** /revisor: minutas abertas (rascunho ou em revisão) com o estado da última revisão assistiva. */
export function ReviewerQueue() {
  const { state } = useApp();
  const slice = useSlice(revisorStore);
  const drafts = state.drafts.filter((d) => OPEN.has(d.status));
  return (
    <>
      <PageHeader title="Revisor assistivo" subtitle="Checagens sobre as minutas abertas. O revisor sugere; a aprovação é do advogado." />
      {drafts.length === 0 ? (
        <EmptyState title="Nenhuma minuta aberta" hint="Quando houver rascunho ou minuta em revisão, ela aparece aqui." />
      ) : (
        <Card>
          <div className="rev-scroll">
            <table className="app-table">
              <caption className="app-hint">Minutas abertas e estado da última revisão</caption>
              <thead>
                <tr>
                  <th scope="col">Caso</th>
                  <th scope="col">Última revisão</th>
                  <th scope="col">Achados sem destino</th>
                  <th scope="col">Relatório</th>
                </tr>
              </thead>
              <tbody>
                {drafts.map((d) => {
                  const c = state.cases.find((x) => x.id === d.caseId);
                  const r = latestReview(slice, d.id);
                  const pend = pendingFindings(slice, d.id);
                  const n = countBySeverity(pend);
                  return (
                    <tr key={d.id}>
                      <td>
                        {c ? `${c.code} · ${c.title}` : d.caseId}
                        <span className="rev-sub">Minuta v{d.versionNo}</span>
                      </td>
                      <td>{r ? `${fmtDateTime(r.at)}${isStale(r, state) ? ' (desatualizada)' : ''}` : 'Não executada'}</td>
                      <td>
                        {r ? (
                          pend.length === 0 ? (
                            <StatusBadge tone="success">Nenhum pendente</StatusBadge>
                          ) : (
                            <StatusBadge tone={n.high > 0 ? 'danger' : 'warning'}>{`${pend.length} pendentes (${n.high} altos)`}</StatusBadge>
                          )
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <Link to={`/revisor/${d.id}`}>Abrir relatório</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

/** /revisor/:draftId: relatório de uma minuta. */
export function ReviewerReport({ draftId }: { draftId: string }) {
  const { state } = useApp();
  const d = state.drafts.find((x) => x.id === draftId);
  const c = d ? state.cases.find((x) => x.id === d.caseId) : undefined;
  return (
    <>
      <PageHeader
        title="Relatório do revisor assistivo"
        subtitle={d && c ? `${c.code} · ${c.title} · minuta v${d.versionNo}` : undefined}
        actions={<Link to="/revisor">Voltar à fila</Link>}
      />
      <ReviewerPanel draftId={draftId} />
      {c && (
        <p className="app-sub">
          <Link to={`/casos/${c.id}`}>Abrir o caso</Link>
        </p>
      )}
    </>
  );
}
