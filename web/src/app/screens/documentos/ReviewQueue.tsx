import { StatusBadge, Icon } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader, fmtDateTime } from '../../../components';
import { VALIDATION_LABEL, buildQueue, viewerPath } from './logic';

/** TLA-ADV-005 (parte documentos): documentos com validação pendente de todos os casos, do mais antigo ao mais novo. */
export function ReviewQueue() {
  const { state } = useApp();
  const queue = buildQueue(state, new Date().toISOString());
  const oldest = queue.reduce((m, q) => Math.max(m, q.daysWaiting), 0);
  const hidden = queue.filter((q) => q.doc.flaggedHiddenText).length;
  return (
    <div className="app-stack">
      <PageHeader title="Fila de conferência" subtitle="Documentos que esperam conferência de uma pessoa, do mais antigo ao mais novo. Ao abrir um documento, use J/K para navegar entre os campos, C ou Enter para confirmar e ? para ver todos os atalhos." />
      {queue.length > 0 && (
        <div className="doc-kpis">
          <div className="doc-kpi">
            <span className="doc-kpi__n">{queue.length}</span>
            <span className="doc-kpi__l">Aguardando conferência</span>
          </div>
          <div className="doc-kpi">
            <span className="doc-kpi__n">{oldest}</span>
            <span className="doc-kpi__l">{oldest === 1 ? 'Dia do mais antigo' : 'Dias do mais antigo'}</span>
          </div>
          <div className="doc-kpi">
            <span className="doc-kpi__n">{hidden}</span>
            <span className="doc-kpi__l">Com texto oculto</span>
          </div>
        </div>
      )}
      <Card>
        {queue.length === 0 ? (
          <EmptyState title="Nenhum documento aguardando conferência" hint="Quando o cliente enviar um documento, ele aparece aqui até alguém conferir." />
        ) : (
          <div className="doc-scroll">
            <table className="app-table doc-dense">
              <caption className="doc-sr">Documentos aguardando conferência, por antiguidade</caption>
              <thead>
                <tr>
                  <th scope="col">Documento</th>
                  <th scope="col">Caso</th>
                  <th scope="col">Recebido</th>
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
                        <span className="doc-sub">
                          {q.clientName} · {q.responsibleName}
                        </span>
                      </td>
                      <td>
                        {fmtDateTime(q.doc.receivedAt)}
                        <span className="doc-sub">
                          {q.daysWaiting === 0 ? 'Hoje' : q.daysWaiting === 1 ? '1 dia de espera' : `${q.daysWaiting} dias de espera`}
                        </span>
                      </td>
                      <td>
                        <StatusBadge tone={v.tone}>{v.text}</StatusBadge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
