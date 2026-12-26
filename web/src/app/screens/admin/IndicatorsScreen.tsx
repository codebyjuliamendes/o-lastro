import { useMemo, useState } from 'react';
import { readiness } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Card, EmptyState, Notice, PageHeader } from '../../../components';
import { indicatorsByLawyer, teamIndicator } from './logic';

const dash = (n: number | null, suffix = ''): string => (n === null ? '—' : `${String(n).replace('.', ',')}${suffix}`);

export function IndicatorsScreen() {
  const { state } = useApp();
  const [perPerson, setPerPerson] = useState(false);
  const team = useMemo(() => teamIndicator(state), [state]);
  const people = useMemo(() => indicatorsByLawyer(state), [state]);
  const cases = useMemo(() => [...state.cases].sort((a, b) => a.code.localeCompare(b.code, 'pt-BR')), [state.cases]);
  const nameOf = (id: string) => state.members.find((m) => m.id === id)?.name ?? id;

  return (
    <>
      <PageHeader title="Indicadores e Índice de Preparação" subtitle="Visão da equipe. Sem ranking e sem metas por pessoa." />

      <div className="adm-kpis">
        <div className="adm-kpi">
          <span className="adm-kpi__n">{team.openCases}</span>
          <span className="adm-kpi__l">Casos abertos</span>
          <span className="adm-kpi__h">de {team.totalCases} no total</span>
        </div>
        <div className="adm-kpi">
          <span className="adm-kpi__n">{dash(team.avgIdleDays, ' dias')}</span>
          <span className="adm-kpi__l">Tempo médio parado</span>
          <span className="adm-kpi__h">dias sem movimento, casos abertos</span>
        </div>
        <div className="adm-kpi">
          <span className="adm-kpi__n">{dash(team.avgReadiness, '%')}</span>
          <span className="adm-kpi__l">Preparação média</span>
          <span className="adm-kpi__h">média dos casos abertos</span>
        </div>
      </div>
      <p className="app-hint adm-tight">O Índice de Preparação mede etapas operacionais concluídas, não mérito nem chance de êxito.</p>

      <div className="app-row">
        <label className="adm-check">
          <input type="checkbox" checked={perPerson} onChange={(e) => setPerPerson(e.target.checked)} />
          <span>Mostrar por pessoa</span>
        </label>
        <span className="app-hint">Desligado por padrão; vale só nesta tela.</span>
      </div>
      {perPerson && (
        <Notice tone="warning">
          A exibição individual depende de política do escritório e deve ser comunicada à equipe. Use para distribuir carga, não para comparar ou classificar pessoas. As pessoas aparecem em ordem alfabética.
        </Notice>
      )}

      {perPerson && (
        <Card title="Volume por advogado">
          {people.length === 0 ? (
            <EmptyState title="Nenhum caso com responsável" />
          ) : (
            <div className="adm-tablewrap">
              <table className="app-table">
                <caption className="app-sub">Casos por responsável, em ordem alfabética.</caption>
                <thead>
                  <tr>
                    <th scope="col">Pessoa</th>
                    <th scope="col" className="adm-th-num">Casos abertos (total)</th>
                    <th scope="col" className="adm-th-num">Tempo médio parado</th>
                    <th scope="col" className="adm-th-num">Preparação média</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.memberId}>
                      <th scope="row">{p.name}</th>
                      <td className="adm-num">
                        {p.openCases} <span className="app-hint">de {p.totalCases}</span>
                      </td>
                      <td className="adm-num">{dash(p.avgIdleDays, ' dias')}</td>
                      <td className="adm-num">{dash(p.avgReadiness, '%')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card title="Preparação por caso">
        {cases.length === 0 ? (
          <EmptyState title="Nenhum caso ainda" hint="Os indicadores aparecem quando houver casos." />
        ) : (
          <div className="adm-tablewrap">
            <table className="app-table">
              <caption className="app-sub">Etapas operacionais concluídas por caso, em ordem de código.</caption>
              <thead>
                <tr>
                  <th scope="col">Caso</th>
                  {perPerson && <th scope="col">Responsável</th>}
                  <th scope="col" className="adm-th-num">Parado há</th>
                  <th scope="col">Preparação</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const r = readiness(state, c.id);
                  return (
                    <tr key={c.id}>
                      <th scope="row">
                        {c.code}
                        <div className="app-hint">{c.title}</div>
                      </th>
                      {perPerson && <td>{nameOf(c.responsibleId)}</td>}
                      <td className="adm-num">{c.idleDays} dias</td>
                      <td>
                        <div className="app-meter" role="img" aria-label={`Preparação de ${r.score}%`}>
                          <span style={{ width: `${r.score}%` }} />
                        </div>
                        <strong>{r.score}%</strong>
                        <details className="adm-more adm-more--inline">
                          <summary>Etapas</summary>
                          <ul className="adm-list">
                            {r.parts.map((p) => (
                              <li key={p.label} className="app-hint">
                                {p.label}: {p.done} de {p.total}
                              </li>
                            ))}
                          </ul>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
