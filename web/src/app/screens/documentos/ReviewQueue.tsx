import { StatusBadge, Icon } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader, fmtDateTime } from '../../ui/kit';
import { VALIDATION_LABEL, buildQueue, viewerPath } from './logic';

/** TLA-ADV-005 (parte documentos): documentos com validação pendente de todos os casos, do mais antigo ao mais novo. */
export function ReviewQueue() {
  const { state } = useApp();
  const queue = buildQueue(state, new Date().toISOString());
  return (
    <div className="app-stack">
      <PageHeader title="Fila de conferência" subtitle="Documentos recebidos que ainda esperam conferência de uma pessoa, do mais antigo para o mais novo." />
      <Card>
        {queue.length === 0 ? (
          <EmptyState title="Nenhum documento aguardando conferência" hint="Quando o cliente enviar um documento, ele aparece aqui até alguém conferir." />
        ) : (
          <table className="app-table">
            <caption className="doc-sr">Documentos aguardando conferência, por antiguidade</caption>
            <thead>
              <tr>
                <th scope="col">Documento</th>
                <th scope="col">Caso</th>
                <th scope="col">Cliente</th>
                <th scope="col">Responsável</th>
                <th scope="col">Recebido em</th>
                <th scope="col">Espera</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((q) => {
                const v = VALIDATION_LABEL[q.doc.validation];
                return (
                  <tr key={q.doc.id}>
                    <th scope="row" className="doc-rowhead">
                      <Link to={viewerPath(q.caseRef.id, q.doc.id)}>{q.doc.name}</Link>
                      {q.doc.flaggedHiddenText && (
                        <p className="doc-warn">
                          <Icon name="alert" /> Texto oculto detectado: não enviado à IA.
                        </p>
                      )}
                    </th>
                    <td>
                      <Link to={`/casos/${q.caseRef.id}`}>{q.caseRef.code}</Link>
                    </td>
                    <td>{q.clientName}</td>
                    <td>{q.responsibleName}</td>
                    <td>{fmtDateTime(q.doc.receivedAt)}</td>
                    <td>{q.daysWaiting === 0 ? 'Hoje' : q.daysWaiting === 1 ? '1 dia' : `${q.daysWaiting} dias`}</td>
                    <td>
                      <StatusBadge tone={v.tone}>{v.text}</StatusBadge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
