import { StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, Notice, PageHeader, fmtDateTime } from '../../ui/kit';
import { STATUS_LABEL, STATUS_TONE, exportsLog, reviewQueue, showApproveButton } from './logic';
import './dossie.css';

/** TLA-ADV-005 (parte minutas): minutas em revisão de todos os casos, da mais antiga à mais recente. */
export function ApprovalsQueue() {
  const { state, me } = useApp();
  const queue = reviewQueue(state);
  const name = (id: string): string => (id === 'ai' ? 'IA (proposta)' : (state.members.find((m) => m.id === id)?.name ?? id));
  return (
    <>
      <PageHeader title="Aprovações" subtitle="Minutas aguardando aprovação, das mais antigas para as mais recentes." />
      {!showApproveButton(me) && <Notice tone="info">Seu perfil acompanha a fila, mas não aprova minutas. A aprovação é de advogado(a) com permissão.</Notice>}
      {queue.length === 0 ? (
        <EmptyState title="Nenhuma minuta aguardando aprovação" hint="Quando alguém enviar uma minuta para aprovação, ela aparece aqui." />
      ) : (
        <Card>
          <table className="app-table">
            <caption className="app-hint">Minutas em revisão, por antiguidade</caption>
            <thead>
              <tr>
                <th scope="col">Caso</th>
                <th scope="col">Versão</th>
                <th scope="col">Estado</th>
                <th scope="col">Autoria</th>
                <th scope="col">Desde</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((d) => {
                const c = state.cases.find((x) => x.id === d.caseId);
                return (
                  <tr key={d.id}>
                    <td>{c ? <Link to={`/casos/${c.id}`}>{`${c.code} · ${c.title}`}</Link> : d.caseId}</td>
                    <td>v{d.versionNo}</td>
                    <td>
                      <StatusBadge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
                    </td>
                    <td>{name(d.createdById)}</td>
                    <td>{fmtDateTime(d.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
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
        <Card>
          <table className="app-table">
            <caption className="app-hint">Exportações, da mais recente para a mais antiga</caption>
            <thead>
              <tr>
                <th scope="col">Caso</th>
                <th scope="col">Versão aprovada</th>
                <th scope="col">Formato</th>
                <th scope="col">Hash</th>
                <th scope="col">Exportada por</th>
                <th scope="col">Data e hora</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e) => {
                const c = state.cases.find((x) => x.id === e.caseId);
                return (
                  <tr key={e.id}>
                    <td>{c ? <Link to={`/casos/${c.id}`}>{`${c.code} · ${c.title}`}</Link> : e.caseId}</td>
                    <td>v{e.versionNo}</td>
                    <td>{e.format === 'pdf' ? 'PDF' : '.docx'}</td>
                    <td className="dos-hash">{e.hash}</td>
                    <td>{state.members.find((m) => m.id === e.byId)?.name ?? e.byId}</td>
                    <td>{fmtDateTime(e.at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
