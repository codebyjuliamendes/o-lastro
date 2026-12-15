import { useMemo, useState } from 'react';
import { useApp } from '../../domain/store';
import { Field, PageHeader } from '../../ui/kit';
import { CaseTable } from './CaseTable';
import { ALL, NO_FILTERS, STAGE_LABEL, buildRows, filterRows, sortByPriority, type CaseFilters, type StatusFilter } from './logic';
import type { CaseStage } from '../../domain/types';
import './casos.css';

const STAGES = Object.keys(STAGE_LABEL) as CaseStage[];

/** TLA-ADM-004 Processos (visão global) com filtros por estado, advogado, especialidade e cliente. */
export function Processos() {
  const { state } = useApp();
  const [f, setF] = useState<CaseFilters>(NO_FILTERS);
  const all = useMemo(() => sortByPriority(buildRows(state)), [state]);
  const rows = useMemo(() => filterRows(all, f), [all, f]);
  const set = <K extends keyof CaseFilters>(k: K, v: CaseFilters[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const lawyers = state.members.filter((m) => m.role === 'adv');
  const filtered = JSON.stringify(f) !== JSON.stringify(NO_FILTERS);

  return (
    <>
      <PageHeader title="Processos" subtitle="Visão global do escritório. Por padrão mostra os casos ativos." />
      <div className="cs-filters" role="search" aria-label="Filtros de processos">
        <Field label="Estado">
          {(id) => (
            <select id={id} className="app-select" value={f.status} onChange={(e) => set('status', e.target.value as StatusFilter)}>
              <option value="active">Ativos</option>
              <option value="all">Todos, inclusive encerrados</option>
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Advogado responsável">
          {(id) => (
            <select id={id} className="app-select" value={f.responsibleId} onChange={(e) => set('responsibleId', e.target.value)}>
              <option value={ALL}>Todos</option>
              {lawyers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Especialidade">
          {(id) => (
            <select id={id} className="app-select" value={f.specialtyId} onChange={(e) => set('specialtyId', e.target.value)}>
              <option value={ALL}>Todas</option>
              {state.specialties.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Cliente">
          {(id) => (
            <select id={id} className="app-select" value={f.clientId} onChange={(e) => set('clientId', e.target.value)}>
              <option value={ALL}>Todos</option>
              {state.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {filtered && (
          <button type="button" className="app-linkbtn" onClick={() => setF(NO_FILTERS)}>
            Limpar filtros
          </button>
        )}
      </div>
      <p className="app-sub" role="status">
        {rows.length} de {all.length} {all.length === 1 ? 'processo' : 'processos'}.
      </p>
      <CaseTable
        rows={rows}
        showResponsible
        caption="Processos do escritório conforme os filtros"
        empty={{ title: 'Nenhum processo com estes filtros', hint: 'Mude ou limpe os filtros para ver mais processos.', action: filtered ? <button type="button" className="app-linkbtn" onClick={() => setF(NO_FILTERS)}>Limpar filtros</button> : undefined }}
      />
    </>
  );
}
