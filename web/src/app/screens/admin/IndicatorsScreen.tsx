import { useMemo, useState } from 'react';
import { readiness } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Card, EmptyState, Notice, PageHeader } from '../../ui/kit';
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
      <Notice tone="info">O Índice de Preparação mede etapas operacionais concluídas, não mérito nem chance de êxito.</Notice>

      <div className="app-grid">
        <Card>
          <div className="adm-stat">
            <span className="app-sub">Casos abertos</span>
            <span className="adm-stat__n">{team.openCases}</span>
            <span className="app-hint">de {team.totalCases} no total</span>
          </div>
        </Card>
        <Card>
          <div className="adm-stat">
            <span className="app-sub">Tempo médio parado</span>
            <span className="adm-stat__n">{dash(team.avgIdleDays, ' dias')}</span>
            <span className="app-hint">dias sem movimento, casos abertos</span>
          </div>
        </Card>
        <Card>
          <div className="adm-stat">
            <span className="app-sub">Preparação média</span>
            <span className="adm-stat__n">{dash(team.avgReadiness, '%')}</span>
            <span className="app-hint">média dos casos abertos</span>
          </div>
        </Card>
      </div>

      <Card title="Exibição por pessoa">
        <label className="adm-check">
          <input type="checkbox" checked={perPerson} onChange={(e) => setPerPerson(e.target.checked)} />
          <span>Mostrar por pessoa</span>
        </label>
        <p className="app-hint">Desligada por padrão. A escolha vale só nesta tela e não é gravada.</p>
        {perPerson && (
          <Notice tone="warning">
            A exibição individual depende de política do escritório e deve ser comunicada à equipe. Use para distribuir carga, não para comparar ou classificar pessoas. As pessoas aparecem em ordem alfabética.
          </Notice>
        )}
      </Card>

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
                    <th scope="col" className="adm-th-num">Casos abertos</th>
                    <th scope="col" className="adm-th-num">Total de casos</th>
                    <th scope="col" className="adm-th-num">Tempo médio parado</th>
                    <th scope="col" className="adm-th-num">Preparação média</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.memberId}>
                      <th scope="row">{p.name}</th>
                      <td className="adm-num">{p.openCases}</td>
                      <td className="adm-num">{p.totalCases}</td>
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
                  <th scope="col">Etapas</th>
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
                      </td>
                      <td>
                        <ul className="adm-list">
                          {r.parts.map((p) => (
                            <li key={p.label} className="app-hint">
                              {p.label}: {p.done} de {p.total}
                            </li>
                          ))}
                        </ul>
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
