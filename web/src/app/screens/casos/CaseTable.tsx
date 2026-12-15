import { StatusBadge } from '../../../components';
import { Link } from '../../router';
import { EmptyState } from '../../ui/kit';
import { STAGE_LABEL, STAGE_TONE, type CaseRow } from './logic';
import './casos.css';

export function PrepMeter({ score }: { score: number }) {
  return (
    <div className="cs-prep">
      <div className="app-meter" aria-hidden="true">
        <span style={{ width: `${score}%` }} />
      </div>
      <span className="cs-num">{score}%</span>
    </div>
  );
}

/** Tabela de casos compartilhada pela carteira e pela visão global. Vazio explica e oferece a próxima ação (REQ-EST-001). */
export function CaseTable({ rows, showResponsible, caption, empty }: { rows: CaseRow[]; showResponsible: boolean; caption: string; empty: { title: string; hint: string; action?: React.ReactNode } }) {
  if (rows.length === 0) return <EmptyState title={empty.title} hint={empty.hint} action={empty.action} />;
  return (
    <div className="cs-tablewrap">
      <table className="app-table cs-table">
        <caption className="app-sub" style={{ textAlign: 'left', padding: '0 0 var(--space-2)' }}>
          {caption}
        </caption>
        <thead>
          <tr>
            <th scope="col">Caso</th>
            <th scope="col">Cliente</th>
            <th scope="col">Tipo de caso</th>
            {showResponsible && <th scope="col">Responsável</th>}
            <th scope="col">Estado</th>
            <th scope="col" className="cs-num">
              Dias parado
            </th>
            <th scope="col" className="cs-num">
              Itens faltantes
            </th>
            <th scope="col">Índice de Preparação</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.kase.id}>
              <th scope="row">
                <Link to={`/casos/${r.kase.id}`} className="cs-caselink">
                  {r.kase.code}
                </Link>
                <div className="app-sub">{r.kase.title}</div>
              </th>
              <td>
                {r.client?.name ?? 'Cliente removido'}
                {r.client && <div className="app-sub">CPF {r.client.cpfMasked}</div>}
              </td>
              <td>
                {r.template?.name ?? 'Modelo removido'}
                <div className="app-sub">{r.specialtyName}</div>
              </td>
              {showResponsible && <td>{r.responsible?.name ?? 'Sem responsável'}</td>}
              <td>
                <StatusBadge tone={STAGE_TONE[r.kase.stage]}>{STAGE_LABEL[r.kase.stage]}</StatusBadge>
              </td>
              <td className="cs-num">{r.kase.idleDays}</td>
              <td className="cs-num">
                {r.missing}
                {r.rejected > 0 && <div className="app-sub">{r.rejected} para reenviar</div>}
              </td>
              <td>
                <PrepMeter score={r.readiness} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
