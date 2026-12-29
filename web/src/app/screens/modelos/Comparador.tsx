import { useMemo, useState } from 'react';
import { StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import type { Draft } from '../../domain/types';
import { currentQuery } from '../../router';
import { Link } from '../../router';
import { EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../../components';
import { STATUS_LABEL, STATUS_TONE } from '../dossie/logic';
import { DiffPanel } from './DiffView';
import { DOSSIER_WARNING, diffBlocks } from './logic';
import './modelos.css';

/** Comparador de versões de minuta. SOMENTE LEITURA: não aprova, não exporta, não grava nada. */
export function Comparador() {
  const { state } = useApp();
  const drafts = useMemo(
    () => [...state.drafts].sort((x, y) => x.caseId.localeCompare(y.caseId) || x.versionNo - y.versionNo),
    [state.drafts],
  );
  const initial = useMemo(() => {
    const q = currentQuery();
    const qa = q.get('a');
    const qb = q.get('b');
    if (qa && qb && drafts.some((d) => d.id === qa) && drafts.some((d) => d.id === qb)) return { a: qa, b: qb };
    for (const c of state.cases) {
      const list = drafts.filter((d) => d.caseId === c.id);
      if (list.length >= 2) return { a: list[list.length - 2]!.id, b: list[list.length - 1]!.id };
    }
    return { a: drafts[0]?.id ?? '', b: drafts[1]?.id ?? '' };
  }, [drafts, state.cases]);
  const [idA, setIdA] = useState(initial.a);
  const [idB, setIdB] = useState(initial.b);

  const label = (d: Draft) => `${state.cases.find((c) => c.id === d.caseId)?.code ?? d.caseId} · v${d.versionNo} · ${STATUS_LABEL[d.status]}`;
  const who = (id: string) => (id === 'ai' ? 'IA (proposta)' : (state.members.find((m) => m.id === id)?.name ?? id));
  const a = drafts.find((d) => d.id === idA);
  const b = drafts.find((d) => d.id === idB);

  const options = drafts.map((d) => (
    <option key={d.id} value={d.id}>
      {label(d)}
    </option>
  ));

  const side = (d: Draft | undefined, title: string, fieldLabel: string, value: string, set: (v: string) => void) => (
    <div className="mod-side">
      <Field label={fieldLabel}>
        {(id) => (
          <select id={id} className="app-select mod-select" value={value} onChange={(e) => set(e.target.value)}>
            {options}
          </select>
        )}
      </Field>
      {d && (
        <>
          <p className="mod-meta">
            <strong>{title}:</strong> v{d.versionNo} <StatusBadge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
          </p>
          <details className="mod-item__more">
            <summary>Autoria e selo</summary>
            <p className="mod-meta">
              Criada por {who(d.createdById)} em {fmtDateTime(d.createdAt)}
              {d.sealedHash && ` · selo ${d.sealedHash}`}
            </p>
          </details>
        </>
      )}
    </div>
  );

  return (
    <div className="mod-layout">
      <PageHeader title="Comparador de versões" subtitle="Somente leitura: duas versões de minuta lado a lado, com a diferença por palavra." />
      <Notice tone="info">{DOSSIER_WARNING}</Notice>
      {drafts.length < 2 ? (
        <EmptyState title="Ainda não há duas versões para comparar." hint="Gere e edite um dossiê na aba Dossiê de um caso." action={<Link to="/modelos">Ver modelos</Link>} />
      ) : (
        <>
          <div className="mod-sides">
            {side(a, 'Antes', 'Versão base (antes)', idA, setIdA)}
            {side(b, 'Depois', 'Versão comparada (depois)', idB, setIdB)}
          </div>
          {a && b && a.id === b.id && <Notice tone="warning">Escolha duas versões diferentes.</Notice>}
          {a && b && a.id !== b.id && a.caseId !== b.caseId && <Notice tone="warning">As duas versões são de casos diferentes; a diferença mostra textos de casos distintos.</Notice>}
          {a && b && a.id !== b.id && (
            <DiffPanel
              diffs={diffBlocks(
                a.blocks.map((x) => ({ id: x.id, heading: x.heading, text: x.text })),
                b.blocks.map((x) => ({ id: x.id, heading: x.heading, text: x.text })),
              )}
              beforeLabel={`v${a.versionNo} (antes)`}
              afterLabel={`v${b.versionNo} (depois)`}
            />
          )}
          <details className="mod-howto">
            <summary>Como funciona</summary>
            <p className="app-sub">Nada aqui aprova nem exporta. Aprovação e exportação ficam na aba Dossiê do caso, com permissão de advogado(a).</p>
          </details>
        </>
      )}
    </div>
  );
}
