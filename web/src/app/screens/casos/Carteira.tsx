import { useMemo, useState } from 'react';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Field, PageHeader } from '../../ui/kit';
import { CaseTable } from './CaseTable';
import { buildRows, isActive, sortByPriority } from './logic';
import './casos.css';

/** TLA-ADV-001 Minha carteira: lista priorizada por pendência. */
export function Carteira() {
  const { state, me } = useApp();
  // Advogado e administração começam em "meus casos"; apoio atende a equipe toda.
  const [scope, setScope] = useState<'mine' | 'all'>(me.role === 'apo' ? 'all' : 'mine');
  const [showClosed, setShowClosed] = useState(false);
  const rows = useMemo(() => {
    const all = sortByPriority(buildRows(state));
    return all.filter((r) => (scope === 'all' || r.kase.responsibleId === me.id) && (showClosed || isActive(r.kase)));
  }, [state, scope, showClosed, me.id]);
  const withPending = rows.filter((r) => r.missing > 0).length;

  return (
    <>
      <PageHeader
        title="Minha carteira"
        subtitle="Casos ordenados por pendência: primeiro os com mais itens faltantes e mais dias parados."
        actions={
          <Link to="/casos/novo" className="pj-btn pj-btn--primary" style={{ textDecoration: 'none' }}>
            <span>Novo caso</span>
          </Link>
        }
      />
      <div className="cs-filters">
        <Field label="Exibir">
          {(id) => (
            <select id={id} className="app-select" value={scope} onChange={(e) => setScope(e.target.value === 'all' ? 'all' : 'mine')}>
              <option value="mine">Somente os meus casos</option>
              <option value="all">Todos os casos da equipe</option>
            </select>
          )}
        </Field>
        <label className="app-row" style={{ minHeight: 'var(--size-target-min)' }}>
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          <span>Incluir casos encerrados</span>
        </label>
      </div>
      <p className="app-sub" role="status">
        {rows.length} {rows.length === 1 ? 'caso' : 'casos'}; {withPending} com itens obrigatórios faltantes.
      </p>
      <CaseTable
        rows={rows}
        showResponsible={scope === 'all'}
        caption="Casos da carteira, do mais pendente ao menos pendente"
        empty={{
          title: 'Nenhum caso na carteira',
          hint: scope === 'mine' ? 'Você não é responsável por nenhum caso ativo. Crie um caso novo ou veja os casos da equipe.' : 'Não há casos ativos. Crie o primeiro caso.',
          action: <Link to="/casos/novo">Criar caso novo</Link>,
        }}
      />
    </>
  );
}
