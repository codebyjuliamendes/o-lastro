import { useApp } from '../../domain/store';
import { EmptyState, fmtDateTime } from '../../ui/kit';
import { caseAuditEvents, memberName } from './logic';
import './casos.css';

/** Aba Histórico: eventos da trilha (imutável, encadeada) que dizem respeito a este caso, do mais recente ao mais antigo. */
export function HistoricoTab({ caseId }: { caseId: string }) {
  const { state } = useApp();
  const events = caseAuditEvents(state, caseId);
  if (events.length === 0) return <EmptyState title="Sem eventos neste caso" hint="Cada ação sobre o caso (criação, envio, conferência, aprovação) aparece aqui, com quem fez e quando." />;
  return (
    <div className="cs-tablewrap">
      <table className="app-table cs-table">
        <caption className="app-sub" style={{ textAlign: 'left', paddingBottom: 'var(--space-2)' }}>
          Trilha de auditoria do caso. Os registros não podem ser alterados; uma correção gera um novo registro.
        </caption>
        <thead>
          <tr>
            <th scope="col">Quando</th>
            <th scope="col">Quem</th>
            <th scope="col">O que aconteceu</th>
            <th scope="col">Ação</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.seq}>
              <td>{fmtDateTime(e.at)}</td>
              <td>
                {memberName(state, e.actorId)}
                <div className="app-sub">{e.actorType === 'ai' ? 'Inteligência artificial' : e.actorType === 'system' ? 'Sistema' : 'Pessoa'}</div>
              </td>
              <td>{e.summary}</td>
              <td className="app-mono">{e.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
