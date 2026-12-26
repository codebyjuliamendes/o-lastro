import { useMemo, useState } from 'react';
import { Button, Icon, type IconName } from '../../../components';
import { verifyAuditChain } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { ActorType } from '../../domain/types';
import { Card, EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../../components';
import { ACTOR_TYPE_LABEL, EMPTY_AUDIT_FILTERS, actorName, auditToCsv, distinct, filterAudit, type AuditFilters } from './logic';

const ACTOR_ICON: Record<ActorType, IconName> = { human: 'person', ai: 'spark', system: 'eq' };
const MAX_ROWS = 300;

export function ActorTag({ type, name }: { type: ActorType; name: string }) {
  return (
    <span className={`adm-tag adm-tag--${type}`}>
      <Icon name={ACTOR_ICON[type]} />
      <span>
        {ACTOR_TYPE_LABEL[type]}: {name}
      </span>
    </span>
  );
}

type Integrity = { kind: 'ok'; count: number } | { kind: 'broken'; seq: number } | null;

export function AuditScreen() {
  const { state } = useApp();
  const [f, setF] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [integrity, setIntegrity] = useState<Integrity>(null);
  const set = <K extends keyof AuditFilters>(k: K, v: AuditFilters[K]) => setF((x) => ({ ...x, [k]: v }));

  const rows = useMemo(() => filterAudit(state.audit, f), [state.audit, f]);
  const actors = useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of state.audit) if (!seen.has(e.actorId)) seen.set(e.actorId, actorName(state.members, e));
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [state.audit, state.members]);
  const objectTypes = useMemo(() => distinct(state.audit.map((e) => e.objectType)), [state.audit]);
  const actions = useMemo(() => distinct(state.audit.map((e) => e.action)), [state.audit]);
  const filtered = JSON.stringify(f) !== JSON.stringify(EMPTY_AUDIT_FILTERS);

  const verify = () => {
    const broken = verifyAuditChain(state.audit);
    setIntegrity(broken === null ? { kind: 'ok', count: state.audit.length } : { kind: 'broken', seq: broken });
  };

  const exportCsv = () => {
    const blob = new Blob(['﻿', auditToCsv(rows, state.members)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader
        title="Auditoria"
        subtitle="A trilha é somente de inclusão: correções geram novo registro."
        actions={
          <>
            <Button onClick={verify}>
              Verificar integridade da cadeia
            </Button>
            <Button variant="secondary" onClick={exportCsv} disabled={rows.length === 0} aria-describedby={rows.length === 0 ? 'audit-export-hint' : undefined}>
              Exportar vista em CSV
            </Button>
          </>
        }
      />
      {rows.length === 0 && (
        <span id="audit-export-hint" className="app-hint">
          Não há registros na vista atual para exportar.
        </span>
      )}

      <div aria-live="polite">
        {integrity?.kind === 'ok' && <Notice tone="success">Cadeia íntegra: {integrity.count} registros verificados, cada um ligado ao anterior pelo hash.</Notice>}
        {integrity?.kind === 'broken' && (
          <Notice tone="danger" live>
            Cadeia com elo quebrado no registro nº {integrity.seq}. Esse registro, ou o anterior, não confere com o hash gravado.
          </Notice>
        )}
      </div>

      <Card>
        <div className="adm-filters" role="group" aria-label="Filtros da auditoria">
          <Field label="Pessoa">
            {(id) => (
              <select id={id} className="app-select" value={f.actorId} onChange={(e) => set('actorId', e.target.value)}>
                <option value="">Todos</option>
                {actors.map(([aid, n]) => (
                  <option key={aid} value={aid}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Tipo">
            {(id) => (
              <select id={id} className="app-select" value={f.actorType} onChange={(e) => set('actorType', e.target.value as ActorType | '')}>
                <option value="">Todos</option>
                {(Object.keys(ACTOR_TYPE_LABEL) as ActorType[]).map((t) => (
                  <option key={t} value={t}>
                    {ACTOR_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Objeto">
            {(id) => (
              <select id={id} className="app-select" value={f.objectType} onChange={(e) => set('objectType', e.target.value)}>
                <option value="">Todos</option>
                {objectTypes.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Ação">
            {(id) => (
              <select id={id} className="app-select" value={f.action} onChange={(e) => set('action', e.target.value)}>
                <option value="">Todas</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="De">{(id) => <input id={id} className="app-input" type="date" value={f.from} max={f.to || undefined} onChange={(e) => set('from', e.target.value)} />}</Field>
          <Field label="Até">{(id) => <input id={id} className="app-input" type="date" value={f.to} min={f.from || undefined} onChange={(e) => set('to', e.target.value)} />}</Field>
          <div>
            <Button variant="ghost" onClick={() => setF(EMPTY_AUDIT_FILTERS)} disabled={!filtered}>
              Limpar filtros
            </Button>
          </div>
        </div>
      </Card>

      <p className="app-sub" role="status">
        {rows.length} de {state.audit.length} registros{rows.length > MAX_ROWS ? ` (exibindo os ${MAX_ROWS} mais recentes; a exportação leva todos da vista)` : ''}. Somente leitura.
      </p>

      {rows.length === 0 ? (
        <EmptyState title="Nenhum registro nesta vista" hint="Ajuste ou limpe os filtros." action={<Button variant="secondary" onClick={() => setF(EMPTY_AUDIT_FILTERS)}>Limpar filtros</Button>} />
      ) : (
        <div className="adm-tablewrap">
          <table className="app-table">
            <caption className="app-sub">Trilha encadeada por hash, mais recente primeiro. Somente leitura.</caption>
            <thead>
              <tr>
                <th scope="col">Data e hora</th>
                <th scope="col">Ator</th>
                <th scope="col">Ação</th>
                <th scope="col">Objeto</th>
                <th scope="col">Resumo</th>
              </tr>
            </thead>
            <tbody>
              {[...rows]
                .reverse()
                .slice(0, MAX_ROWS)
                .map((e) => (
                  <tr key={e.seq}>
                    <th scope="row">
                      {fmtDateTime(e.at)}
                      <div className="app-hint">Nº {e.seq}</div>
                    </th>
                    <td>
                      <ActorTag type={e.actorType} name={actorName(state.members, e)} />
                    </td>
                    <td className="app-mono">{e.action}</td>
                    <td>
                      {e.objectType}
                      <div className="app-mono app-muted">{e.objectId}</div>
                    </td>
                    <td>
                      {e.summary}
                      <details className="adm-more adm-more--inline">
                        <summary>Hashes</summary>
                        <span className="adm-hash app-mono">
                          <span className="app-muted">anterior: </span>
                          {e.prevHash}
                        </span>
                        <span className="adm-hash app-mono">
                          <span className="app-muted">hash: </span>
                          {e.hash}
                        </span>
                      </details>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
