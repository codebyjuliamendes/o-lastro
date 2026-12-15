import { useMemo } from 'react';
import { DeadlineBadge, StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader } from '../../ui/kit';
import { PrepMeter } from '../casos/CaseTable';
import { deadlineKind, longDate } from '../casos/logic';
import { buildDashboard } from './logic';
import './dashboard.css';

const MAX_ALERTS = 8;
const MAX_DEADLINES = 8;

/** TLA-ADM-001 Dashboard geral (administração e apoio) e visão inicial do advogado (casos sob sua responsabilidade). */
export function DashboardScreen() {
  const { state, me } = useApp();
  const data = useMemo(() => buildDashboard(state, me, new Date()), [state, me]);
  const office = data.scope === 'office';
  const hiddenAlerts = Math.max(0, data.alerts.length - MAX_ALERTS);

  return (
    <>
      <PageHeader title="Início" subtitle={office ? 'Visão do escritório: o que pede atenção hoje.' : `Seus casos, ${me.name}: o que pede atenção hoje.`} />

      <section aria-label="Resumo" className="db-stats">
        <Card>
          <div className="db-stat">
            <span className="db-stat__n">{data.counts.active}</span>
            <span>{office ? 'Casos ativos' : 'Seus casos ativos'}</span>
          </div>
        </Card>
        <Card>
          <div className="db-stat">
            <span className="db-stat__n">{data.counts.awaitingDocs}</span>
            <span>Aguardando documentos</span>
          </div>
        </Card>
        <Card>
          <div className="db-stat">
            <span className="db-stat__n">{data.counts.draftsInReview}</span>
            <span>Minutas aguardando aprovação</span>
          </div>
        </Card>
        <Card>
          <div className="db-stat">
            <span className="db-stat__n">{data.counts.deadlinesSoon}</span>
            <span>Prazos confirmados vencidos ou nos próximos 7 dias</span>
          </div>
        </Card>
      </section>

      <Card title="Alertas prioritários" tone={data.alerts.some((a) => a.tone === 'danger') ? 'danger' : undefined}>
        {data.alerts.length === 0 ? (
          <EmptyState title="Nenhum alerta agora" hint="Nada vencido, nenhum candidato a prazo esperando você e nenhum reenvio pendente." />
        ) : (
          <ul className="db-list">
            {data.alerts.slice(0, MAX_ALERTS).map((a) => (
              <li key={a.id} className="db-alert">
                <span>
                  <StatusBadge tone={a.tone === 'info' ? 'info' : a.tone}>{a.tone === 'danger' ? 'Urgente' : a.tone === 'warning' ? 'Atenção' : 'Aviso'}</StatusBadge> {a.text}
                </span>
                <Link to={`/casos/${a.caseId}?aba=${a.tab}`}>Abrir</Link>
              </li>
            ))}
          </ul>
        )}
        {hiddenAlerts > 0 && <p className="app-sub">Mais {hiddenAlerts} {hiddenAlerts === 1 ? 'alerta' : 'alertas'} não exibidos. Resolva os primeiros para ver os demais.</p>}
      </Card>

      <div className="db-cols">
        <Card title="Processos aguardando documentos">
          {data.awaitingDocs.length === 0 ? (
            <EmptyState title="Nenhum processo aguardando documentos" hint="Quando um caso tiver item obrigatório pendente, ele aparece aqui." />
          ) : (
            <ul className="db-list">
              {data.awaitingDocs.map((r) => (
                <li key={r.kase.id}>
                  <Link to={`/casos/${r.kase.id}?aba=solicitacoes`}>
                    {r.kase.code}: {r.client?.name ?? 'Cliente removido'}
                  </Link>
                  <span className="app-sub">
                    {r.missing} {r.missing === 1 ? 'item obrigatório faltante' : 'itens obrigatórios faltantes'}; parado há {r.kase.idleDays} dias{office ? `; responsável: ${r.responsible?.name ?? 'sem responsável'}` : ''}.
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Minutas aguardando aprovação">
          {data.draftsInReview.length === 0 ? (
            <EmptyState title="Nenhuma minuta aguardando aprovação" hint="Minutas enviadas para revisão aparecem aqui. A aprovação é sempre de advogado com permissão." />
          ) : (
            <ul className="db-list">
              {data.draftsInReview.map(({ draft, row }) => (
                <li key={draft.id}>
                  <Link to={`/casos/${row.kase.id}?aba=dossie`}>
                    {row.kase.code}: versão {draft.versionNo}
                  </Link>
                  <span className="app-sub">
                    {row.client?.name ?? 'Cliente removido'}; responsável: {row.responsible?.name ?? 'sem responsável'}.
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Prazos e tarefas">
          {data.deadlines.length === 0 ? (
            <EmptyState title="Nenhum prazo registrado" hint="Registre prazos internos na aba Prazos de cada caso." />
          ) : (
            <ul className="db-list">
              {data.deadlines.slice(0, MAX_DEADLINES).map(({ deadline, row, urgency }) => (
                <li key={deadline.id}>
                  <Link to={`/casos/${row.kase.id}?aba=prazos`}>{deadline.title}</Link>
                  <DeadlineBadge kind={deadlineKind(deadline)} urgency={deadline.status === 'candidate' ? 'normal' : urgency} dateLabel={longDate(deadline.dueDate)} />
                  <span className="app-sub">Caso {row.kase.code}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {office && (
        <Card title="Status das carteiras">
          {data.carteiras.length === 0 ? (
            <EmptyState title="Nenhum advogado ativo" hint="Convide advogados em Administração para distribuir casos." />
          ) : (
            <div className="cs-tablewrap">
              <table className="app-table">
                <caption className="app-sub" style={{ textAlign: 'left', paddingBottom: 'var(--space-2)' }}>
                  Casos ativos por advogado responsável
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Advogado</th>
                    <th scope="col" className="db-num">
                      Casos ativos
                    </th>
                    <th scope="col" className="db-num">
                      Itens faltantes
                    </th>
                    <th scope="col">Índice de Preparação médio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.carteiras.map((c) => (
                    <tr key={c.member.id}>
                      <th scope="row">{c.member.name}</th>
                      <td className="db-num">{c.active}</td>
                      <td className="db-num">{c.missing}</td>
                      <td>
                        <PrepMeter score={c.avgReadiness} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="app-sub">
            <Link to="/processos">Ver todos os processos</Link>
          </p>
        </Card>
      )}
    </>
  );
}
