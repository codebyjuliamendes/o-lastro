import { StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, Notice, PageHeader, fmtDateTime } from '../../../components';
import { STATUS_LABEL, STATUS_TONE, exportsLog, reviewQueue, showApproveButton } from './logic';
import './dossie.css';

/** TLA-ADV-005 (parte minutas): minutas em revisão de todos os casos, da mais antiga à mais recente. */
export function ApprovalsQueue() {
  const { state, me } = useApp();
  const queue = reviewQueue(state);
  const name = (id: string): string => (id === 'ai' ? 'IA (proposta)' : (state.members.find((m) => m.id === id)?.name ?? id));
  const oldest = queue.reduce((m, d) => Math.min(m, Date.parse(d.createdAt)), Infinity);
  return (
    <>
      <PageHeader title="Aprovações" subtitle="Minutas aguardando aprovação, das mais antigas para as mais recentes." />
      {!showApproveButton(me) && <Notice tone="info">Seu perfil acompanha a fila, mas não aprova minutas. A aprovação é de advogado(a) com permissão.</Notice>}
      {queue.length === 0 ? (
        <EmptyState title="Nenhuma minuta aguardando aprovação" hint="Quando alguém enviar uma minuta para aprovação, ela aparece aqui." />
      ) : (
        <>
          <div className="dos-kpis">
            <div className="dos-kpi">
              <span className="dos-kpi__n">{queue.length}</span>
              <span className="dos-kpi__l">Aguardando aprovação</span>
            </div>
            <div className="dos-kpi">
              <span className="dos-kpi__n">{Math.max(0, Math.floor((Date.now() - oldest) / 86_400_000))}</span>
              <span className="dos-kpi__l">Dias da mais antiga</span>
            </div>
          </div>
          <Card>
            <div className="dos-scroll">
              <table className="app-table">
                <caption className="app-hint">Minutas em revisão, por antiguidade</caption>
                <thead>
                  <tr>
                    <th scope="col">Caso</th>
                    <th scope="col">Versão</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Desde</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((d) => {
                    const c = state.cases.find((x) => x.id === d.caseId);
                    return (
                      <tr key={d.id}>
                        <td>{c ? <Link to={`/casos/${c.id}`}>{`${c.code} · ${c.title}`}</Link> : d.caseId}</td>
                        <td>
                          v{d.versionNo}
                          <span className="dos-sub">Autoria: {name(d.createdById)}</span>
                        </td>
                        <td>
                          <StatusBadge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
                        </td>
                        <td>{fmtDateTime(d.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

/** TLA-ADV-015: versões exportadas, hashes e quem exportou. */
export function ExportsLog() {
  const { state } = useApp();
  const log = exportsLog(state);
  return (
    <>
      <PageHeader title="Exportações" subtitle="Registro das versões aprovadas que foram exportadas." />
      {log.length === 0 ? (
        <EmptyState title="Nenhuma exportação registrada" hint="Só a última versão aprovada de uma minuta pode ser exportada, na aba Dossiê do caso." />
      ) : (
        <>
          <div className="dos-kpis">
            <div className="dos-kpi">
              <span className="dos-kpi__n">{log.length}</span>
              <span className="dos-kpi__l">{log.length === 1 ? 'Exportação registrada' : 'Exportações registradas'}</span>
            </div>
          </div>
          <Card>
            <div className="dos-scroll">
              <table className="app-table">
                <caption className="app-hint">Exportações, da mais recente para a mais antiga</caption>
                <thead>
                  <tr>
                    <th scope="col">Caso</th>
                    <th scope="col">Versão aprovada</th>
                    <th scope="col">Exportada por</th>
                    <th scope="col">Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((e) => {
                    const c = state.cases.find((x) => x.id === e.caseId);
                    return (
                      <tr key={e.id}>
                        <td>{c ? <Link to={`/casos/${c.id}`}>{`${c.code} · ${c.title}`}</Link> : e.caseId}</td>
                        <td>
                          v{e.versionNo}
                          <span className="dos-sub">Formato {e.format === 'pdf' ? 'PDF' : '.docx'}</span>
                        </td>
                        <td>
                          {state.members.find((m) => m.id === e.byId)?.name ?? e.byId}
                          <span className="dos-sub">{fmtDateTime(e.at)}</span>
                        </td>
                        <td className="dos-hash">{e.hash}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
