import { useMemo } from 'react';
import { DeadlineBadge, StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader } from '../../../components';
import { PrepMeter } from '../casos/CaseTable';
import { deadlineKind, longDate } from '../casos/logic';
import { buildDashboard } from './logic';
import './dashboard.css';

const MAX_ALERTS = 5;
const MAX_LIST = 4;

/** Lista curta com o restante recolhido: nada some, só espera ser aberto. */
function ShortList<T>({ items, render, keyOf }: { items: T[]; render: (i: T) => React.ReactNode; keyOf: (i: T) => string }) {
  const rest = items.slice(MAX_LIST);
  return (
    <>
      <ul className="db-list">{items.slice(0, MAX_LIST).map((i) => <li key={keyOf(i)}>{render(i)}</li>)}</ul>
      {rest.length > 0 && (
        <details className="db-more">
          <summary>Ver mais {rest.length}</summary>
          <ul className="db-list">{rest.map((i) => <li key={keyOf(i)}>{render(i)}</li>)}</ul>
        </details>
      )}
    </>
  );
}

/** TLA-ADM-001 Dashboard geral (administração e apoio) e visão inicial do advogado (casos sob sua responsabilidade). */
export function DashboardScreen() {
  const { state, me } = useApp();
  const data = useMemo(() => buildDashboard(state, me, new Date()), [state, me]);
  const office = data.scope === 'office';
  const hiddenAlerts = Math.max(0, data.alerts.length - MAX_ALERTS);
  const alertRow = (a: (typeof data.alerts)[number]) => (
    <li key={a.id} className="db-alert">
      <span>
        <StatusBadge tone={a.tone === 'info' ? 'info' : a.tone}>{a.tone === 'danger' ? 'Urgente' : a.tone === 'warning' ? 'Atenção' : 'Aviso'}</StatusBadge> {a.text}
      </span>
      <Link to={`/casos/${a.caseId}?aba=${a.tab}`} className="db-link">Abrir</Link>
    </li>
  );

  return (
    <>
      <PageHeader title="Início" subtitle={office ? 'O que pede atenção hoje no escritório.' : `O que pede atenção hoje, ${me.name}.`}
        actions={
          <Link to={office ? '/processos' : '/carteira'} className="pj-btn pj-btn--primary" style={{ textDecoration: 'none' }}>
            <span>{office ? 'Ver processos' : 'Abrir carteira'}</span>
          </Link>
        }
      />

      <section aria-label="Resumo" className="db-stats">
        {[
          { n: data.counts.active, l: office ? 'Casos ativos' : 'Seus casos ativos' },
          { n: data.counts.awaitingDocs, l: 'Aguardando documentos' },
          { n: data.counts.draftsInReview, l: 'Minutas para aprovar' },
          { n: data.counts.deadlinesSoon, l: 'Prazos em até 7 dias' },
        ].map((k) => (
          <Card key={k.l}>
            <div className="db-stat">
              <span className="db-stat__n">{k.n}</span>
              <span className="db-stat__l">{k.l}</span>
            </div>
          </Card>
        ))}
      </section>

      <Card title="Alertas prioritários" tone={data.alerts.some((a) => a.tone === 'danger') ? 'danger' : undefined}>
        {data.alerts.length === 0 ? (
          <EmptyState title="Nenhum alerta agora" hint="Nada vencido nem esperando você." />
        ) : (
          <>
            <ul className="db-list">{data.alerts.slice(0, MAX_ALERTS).map(alertRow)}</ul>
            {hiddenAlerts > 0 && (
              <details className="db-more">
                <summary>Ver mais {hiddenAlerts} {hiddenAlerts === 1 ? 'alerta' : 'alertas'}</summary>
                <ul className="db-list">{data.alerts.slice(MAX_ALERTS).map(alertRow)}</ul>
              </details>
            )}
          </>
        )}
      </Card>

      <div className="db-cols">
        <Card title="Processos aguardando documentos">
          {data.awaitingDocs.length === 0 ? (
            <EmptyState title="Nenhum processo aguardando documentos" hint="Casos com item obrigatório pendente aparecem aqui." />
          ) : (
            <ShortList
              items={data.awaitingDocs}
              keyOf={(r) => r.kase.id}
              render={(r) => (
                <>
                  <Link to={`/casos/${r.kase.id}?aba=solicitacoes`}>
                    {r.kase.code}: {r.client?.name ?? 'Cliente removido'}
                  </Link>
                  <span className="app-sub">
                    {r.missing} {r.missing === 1 ? 'item faltante' : 'itens faltantes'} · parado há {r.kase.idleDays} dias{office ? ` · ${r.responsible?.name ?? 'sem responsável'}` : ''}
                  </span>
                </>
              )}
            />
          )}
        </Card>

        <Card title="Minutas aguardando aprovação">
          {data.draftsInReview.length === 0 ? (
            <EmptyState title="Nenhuma minuta aguardando aprovação" hint="A aprovação é sempre de advogado com permissão." />
          ) : (
            <ShortList
              items={data.draftsInReview}
              keyOf={(x) => x.draft.id}
              render={({ draft, row }) => (
                <>
                  <Link to={`/casos/${row.kase.id}?aba=dossie`}>
                    {row.kase.code}: versão {draft.versionNo}
                  </Link>
                  <span className="app-sub">
                    {row.client?.name ?? 'Cliente removido'} · {row.responsible?.name ?? 'sem responsável'}
                  </span>
                </>
              )}
            />
          )}
        </Card>

        <Card title="Prazos">
          {data.deadlines.length === 0 ? (
            <EmptyState title="Nenhum prazo registrado" hint="Registre na aba Prazos de cada caso." />
          ) : (
            <ShortList
              items={data.deadlines}
              keyOf={(x) => x.deadline.id}
              render={({ deadline, row, urgency }) => (
                <>
                  <Link to={`/casos/${row.kase.id}?aba=prazos`}>{deadline.title}</Link>
                  <DeadlineBadge kind={deadlineKind(deadline)} urgency={deadline.status === 'candidate' ? 'normal' : urgency} dateLabel={longDate(deadline.dueDate)} />
                  <span className="app-sub">Caso {row.kase.code}</span>
                </>
              )}
            />
          )}
        </Card>
      </div>

      {office && (
        <Card title="Status das carteiras">
          {data.carteiras.length === 0 ? (
            <EmptyState title="Nenhum advogado ativo" hint="Convide advogados em Administração para distribuir casos." />
          ) : (
            <div className="cs-tablewrap" tabIndex={0} role="region" aria-label="Casos ativos por advogado responsável">
              <table className="app-table">
                <caption className="db-sr">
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
        </Card>
      )}
    </>
  );
}
