import { useState } from 'react';
import { Button, Icon, StatusBadge } from '../../../components';
import { auditVia, useSlice } from '../../domain/slice';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, Notice, PageHeader, Tabs, fmtDate, fmtDateTime } from '../../../components';
import { MessageTable } from './CommunicationTab';
import { MODELS, commStore, markRead, notificationsFor, reminderQueue } from './logic';
import './comunicacao.css';

type Tab = 'notificacoes' | 'lembretes' | 'historico' | 'modelos';

/** TLA-ADV-009 + central de notificações internas. Rota /comunicacao. */
export function CommunicationCenter({ initialTab = 'notificacoes' }: { initialTab?: Tab }) {
  const { state, me } = useApp();
  const comm = useSlice(commStore);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [msg, setMsg] = useState('');
  const caseLabel = (id: string): string => state.cases.find((c) => c.id === id)?.code ?? id;
  const notes = notificationsFor(state, comm, me.id);
  const unread = notes.filter((n) => !n.read);
  const queue = reminderQueue(state, comm, new Date().toISOString());
  const all = [...comm.messages].sort((a, b) => b.at.localeCompare(a.at));

  const read = (ids: string[]): void => {
    commStore.set(markRead(comm, me.id, ids));
    auditVia({ action: 'notification.read', objectType: 'notification', objectId: ids[0] ?? '-', summary: `${ids.length} notificação(ões) marcada(s) como lida(s)` });
    setMsg(ids.length === 1 ? 'Notificação marcada como lida.' : `${ids.length} notificações marcadas como lidas.`);
  };

  return (
    <>
      <PageHeader title="Comunicação" subtitle="Avisos da equipe, lembretes e mensagens aos clientes." />
      <Tabs
        label="Seções da comunicação"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setMsg('');
        }}
        tabs={[
          { id: 'notificacoes', label: 'Notificações', badge: unread.length },
          { id: 'lembretes', label: 'Lembretes', badge: queue.filter((q) => !q.remindedToday).length },
          { id: 'historico', label: 'Histórico' },
          { id: 'modelos', label: 'Modelos' },
        ]}
      />
      <div role="tabpanel" className="com-stack">
        <div aria-live="polite">{msg && <Notice tone="success">{msg}</Notice>}</div>
        {tab === 'notificacoes' &&
          (notes.length === 0 ? (
            <EmptyState title="Nenhuma notificação" hint="Prazos a confirmar e minutas em revisão aparecem aqui." />
          ) : (
            <Card
              title={unread.length > 0 ? `${unread.length} ${unread.length === 1 ? 'nova' : 'novas'}` : 'Tudo em dia'}
              actions={unread.length > 0 ? <Button variant="secondary" onClick={() => read(unread.map((n) => n.id))}>Marcar todas como lidas</Button> : undefined}
            >
              <ul className="com-list">
                {notes.map((n) => (
                  <li key={n.id} className={['com-item', !n.read && 'com-item--unread'].filter(Boolean).join(' ')}>
                    <span className="com-item__text">
                      <Icon name={n.kind === 'overdue_request' ? 'alert' : n.kind === 'review' ? 'pencil' : n.kind === 'candidate_deadline' ? 'clock' : 'info'} />
                      <span>
                        {n.text}
                        {n.at && <span className="app-hint"> {fmtDateTime(n.at)}</span>}
                      </span>
                      {!n.read && <StatusBadge tone="info">Nova</StatusBadge>}
                    </span>
                    <span className="app-actions">
                      {n.caseId && <Link to={`/casos/${n.caseId}`}>Abrir caso {caseLabel(n.caseId)}</Link>}
                      {!n.read && (
                        <Button variant="ghost" onClick={() => read([n.id])}>
                          Marcar como lida
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        {tab === 'lembretes' &&
          (queue.length === 0 ? (
            <EmptyState title="Nenhuma pendência para lembrar" hint="Documentos pendentes em solicitações enviadas aparecem aqui." />
          ) : (
            <Card title="Pendências com lembrete possível">
              <table className="app-table">
                <caption className="app-hint">Solicitações enviadas com documento pendente, por prazo</caption>
                <thead>
                  <tr>
                    <th scope="col">Caso</th>
                    <th scope="col">Pendências</th>
                    <th scope="col">Prazo</th>
                    <th scope="col">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((q) => (
                    <tr key={q.requestId}>
                      <th scope="row">
                        <Link to={`/casos/${q.caseId}`}>{caseLabel(q.caseId)}</Link>
                      </th>
                      <td>{q.pendingNames.join(', ')}</td>
                      <td>{fmtDate(q.dueAt)}</td>
                      <td>{q.remindedToday ? <StatusBadge tone="success">Lembrete de hoje registrado</StatusBadge> : <StatusBadge tone="warning">A lembrar</StatusBadge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
        {tab === 'historico' &&
          (all.length === 0 ? (
            <EmptyState title="Nenhuma mensagem registrada" hint="Abra um caso e use Nova mensagem na aba Comunicação." />
          ) : (
            <Card title="Todas as mensagens">
              <MessageTable messages={all} showCase={caseLabel} />
            </Card>
          ))}
        {tab === 'modelos' && (
          <Card title="Modelos de mensagem">
            <p className="app-sub">Catálogo sintético. No WhatsApp só saem modelos aprovados; a aprovação na Meta não é simulada aqui.</p>
            <div className="com-models">
              {MODELS.map((m) => (
                <details key={m.id} className="com-model">
                  <summary>
                    <span id={`m-${m.id}`}>{m.name}</span>
                    <span className="app-hint"> · {m.kind === 'reminder' ? 'Lembrete' : 'Mensagem'}</span>
                  </summary>
                  <p className="com-preview">{m.body}</p>
                </details>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
