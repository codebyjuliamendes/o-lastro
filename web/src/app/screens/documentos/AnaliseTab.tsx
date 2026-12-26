import { useState } from 'react';
import { ConfidenceBadge, Icon, ProvenanceBadge, SourceChip, StatusBadge, type ProvenanceKey } from '../../../components';
import { getCase } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { CaseDocument, Fact } from '../../domain/types';
import { Link, navigate } from '../../router';
import { Card, EmptyState } from '../../../components';
import { FactActions } from './FactActions';
import { FactFilters } from './FactFilters';
import { AI_SEAL, FACT_STATUS_LABEL, countAwaitingReview, countByFilter, matchesFilter, type FactFilter, findInconsistencies, hasVerifiedSource, sourceLabel, viewerPath } from './logic';

export function provenanceOf(f: Fact): ProvenanceKey {
  if (f.status === 'corrected') return 'ai-text:corrected';
  if (f.status === 'confirmed') return 'ai-text:checked';
  return 'ai-text:suggested';
}

/** Chip de fonte do campo: abre o visualizador na página e linha citadas. Sem evidência verificada: "Sem fonte". */
export function FactSourceChip({ fact, doc, caseId }: { fact: Fact; doc: CaseDocument | undefined; caseId: string }) {
  const label = sourceLabel(doc, fact);
  if (!label || !fact.evidence) {
    return (
      <SourceChip
        state="no-source"
        onClick={() => navigate(viewerPath(caseId, fact.documentId))}
        aria-label={`Campo ${fact.field}: sem fonte verificada. Abrir documento`}
      />
    );
  }
  const ev = fact.evidence;
  return (
    <SourceChip
      label={label}
      onClick={() => navigate(viewerPath(caseId, fact.documentId, ev.page, ev.lineIndex))}
      aria-label={`Campo ${fact.field}: abrir ${label}`}
    />
  );
}

/** Aba "Análise" do workspace do caso = TLA-ADV-013 Triagem citada. */
export function AnaliseTab({ caseId }: { caseId: string }) {
  const { state } = useApp();
  const [filter, setFilter] = useState<FactFilter>('todos');
  const c = getCase(state, caseId);
  if (!c) return <EmptyState title="Caso não encontrado" hint="Volte à lista de casos e abra o caso novamente." />;

  const docs = state.documents.filter((d) => d.caseId === caseId);
  const facts = state.facts.filter((f) => f.caseId === caseId);
  const awaiting = countAwaitingReview(facts);
  const inconsistencies = findInconsistencies(facts, docs);
  const docOf = (f: Fact) => docs.find((d) => d.id === f.documentId);
  const counts = countByFilter(facts, docOf);
  const firstPending = facts.find((f) => f.status === 'suggested');

  return (
    <div className="app-stack">
      <Card tone="ai">
        <div className="app-row">
          <span className="doc-seal">
            <Icon name="spark" /> {AI_SEAL}
          </span>
          <span role="status" className="doc-count">
            {awaiting === 0 ? 'Nenhum campo falta conferir.' : `${awaiting} ${awaiting === 1 ? 'campo falta' : 'campos faltam'} conferir.`}
          </span>
        </div>
        <p className="app-sub">Os campos abaixo foram lidos pela IA. Cada um cita documento e página; só vira dado do caso depois que uma pessoa confere.</p>
        {firstPending && (
          <Link
            to={viewerPath(caseId, firstPending.documentId, firstPending.evidence?.page, firstPending.evidence?.lineIndex)}
            className="doc-link"
          >
            Conferir lado a lado com o documento (atalhos de teclado)
          </Link>
        )}
        {facts.length > 0 && (
          <FactFilters
            counts={counts}
            value={filter}
            onChange={setFilter}
            options={['todos', 'a_conferir', 'conferidos', 'rejeitados', 'sem_fonte', 'baixa_confianca']}
          />
        )}
      </Card>

      {inconsistencies.length > 0 && (
        <Card title="Inconsistências entre documentos" tone="warning">
          <ul className="doc-list">
            {inconsistencies.map((g) => (
              <li key={g.field}>
                <p className="doc-warn">
                  <Icon name="alert" /> Divergência no campo "{g.field}": valores diferentes em {g.entries.length} documentos. Confira nos documentos antes de
                  usar.
                </p>
                <ul className="doc-list">
                  {g.entries.map((e) => (
                    <li key={e.fact.id} className="app-row">
                      <span>
                        <strong>{e.fact.value}</strong> em {e.docName}
                      </span>
                      <FactSourceChip fact={e.fact} doc={docs.find((d) => d.id === e.fact.documentId)} caseId={caseId} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {docs.length === 0 ? (
        <EmptyState
          title="Nenhum documento para analisar"
          hint="Quando o cliente enviar documentos, a IA sugere os campos e eles aparecem aqui para conferência."
        />
      ) : (
        docs.map((d) => {
          const all = facts.filter((f) => f.documentId === d.id);
          const own = all.filter((f) => matchesFilter(f, filter, d));
          if (filter !== 'todos' && own.length === 0) return null;
          return (
            <Card
              key={d.id}
              title={d.name}
              actions={
                <Link to={viewerPath(caseId, d.id)} aria-label={`Ver documento ${d.name}`}>
                  Ver documento
                </Link>
              }
            >
              {d.flaggedHiddenText && (
                <p className="doc-warn">
                  <Icon name="alert" /> Texto oculto detectado: este documento não foi enviado à IA. Não há campos sugeridos; revise manualmente.
                </p>
              )}
              {all.length === 0 ? (
                !d.flaggedHiddenText && <p className="app-sub">Nenhum campo extraído deste documento.</p>
              ) : (
                <div className="doc-scroll">
                  <table className="app-table doc-dense">
                    <caption className="doc-sr">Campos extraídos de {d.name}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Campo</th>
                        <th scope="col">Valor lido</th>
                        <th scope="col">Fonte</th>
                        <th scope="col">Situação e ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {own.map((f) => {
                        const st = FACT_STATUS_LABEL[f.status];
                        const prev = f.history.length > 0 ? f.history[f.history.length - 1]!.previousValue : undefined;
                        return (
                          <tr key={f.id} className={f.status === 'suggested' ? 'doc-row--proposto' : undefined}>
                            <th scope="row" className="doc-rowhead">
                              {f.field}
                            </th>
                            <td>
                              <span className="doc-value">{f.value || <span className="app-muted">Sem valor</span>}</span>
                              <span className="doc-badges">
                                <ProvenanceBadge value={provenanceOf(f)} />
                                <ConfidenceBadge band={f.confidence} />
                              </span>
                              {f.confidence === 'low' && <p className="app-hint">Leitura com baixa confiança. Confira o valor no documento.</p>}
                              {f.status === 'corrected' && prev !== undefined && <p className="app-hint">Valor anterior: {prev}</p>}
                            </td>
                            <td>
                              <FactSourceChip fact={f} doc={d} caseId={caseId} />
                            </td>
                            <td>
                              <div className="doc-state">
                                <StatusBadge tone={st.tone}>{st.text}</StatusBadge>
                                <FactActions fact={f} hasSource={hasVerifiedSource(d, f)} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })
      )}
      {docs.length > 0 && filter !== 'todos' && counts[filter] === 0 && (
        <EmptyState title="Nenhum campo neste filtro" hint="Escolha outro filtro ou mostre todos os campos." action={<button type="button" className="doc-filter" onClick={() => setFilter('todos')}>Mostrar todos</button>} />
      )}
    </div>
  );
}
