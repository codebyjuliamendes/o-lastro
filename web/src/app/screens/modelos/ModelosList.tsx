import { useMemo, useState } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link, navigate } from '../../router';
import { ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../../components';
import { DOSSIER_WARNING, extractVars } from './logic';
import { commitModelos, createModel, currentVersion, modelosStore } from './model';
import './modelos.css';

export const canEditModels = (role: string): boolean => role === 'adv' || role === 'adm';

export function ModelosList() {
  const { state, me } = useApp();
  const slice = useSlice(modelosStore);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(state.templates[0]?.id ?? '');
  const [error, setError] = useState<string | undefined>();
  const tplName = (id: string) => state.templates.find((t) => t.id === id)?.name ?? 'Tipo desconhecido';
  const models = useMemo(() => slice.models.filter((m) => !filter || m.templateId === filter), [slice.models, filter]);
  const editable = canEditModels(me.role);
  const typesCovered = new Set(slice.models.map((m) => m.templateId)).size;
  const edited = slice.models.filter((m) => m.versions.length > 1).length;

  const create = () => {
    setError(undefined);
    const r = commitModelos(
      createModel(slice, { name, templateId, byId: me.id, role: me.role, at: new Date().toISOString(), knownTemplateIds: state.templates.map((t) => t.id) }),
      (m) => ({ action: 'model.created', objectId: m.id, summary: `Modelo "${m.name}" criado` }),
    );
    if (r.ok) {
      setOpen(false);
      setName('');
      navigate(`/modelos/${r.value.id}`);
    } else setError(r.message);
  };

  return (
    <div className="mod-layout">
      <PageHeader
        title="Modelos de peça"
        subtitle={editable ? 'Biblioteca por tipo de caso; os campos {{campo}} só recebem fato conferido.' : 'Biblioteca por tipo de caso. Seu perfil lê os modelos, mas não os edita.'}
        actions={editable ? <Button onClick={() => setOpen(true)}>Novo modelo</Button> : undefined}
      />
      <Notice tone="info">{DOSSIER_WARNING}</Notice>
      <div className="mod-kpis">
        <div className="mod-kpi">
          <span className="mod-kpi__n">{slice.models.length}</span>
          <span className="mod-kpi__l">Modelos</span>
        </div>
        <div className="mod-kpi">
          <span className="mod-kpi__n">{typesCovered}</span>
          <span className="mod-kpi__l">Tipos de caso</span>
        </div>
        <div className="mod-kpi">
          <span className="mod-kpi__n">{edited}</span>
          <span className="mod-kpi__l">Com versões editadas</span>
        </div>
      </div>
      <div className="mod-filter">
        <label className="mod-filter__label" htmlFor="mod-filter-tipo">
          Tipo de caso
        </label>
        <select id="mod-filter-tipo" className="app-select mod-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Todos os tipos</option>
          {state.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="mod-filter__spacer" />
        <Link to="/comparador" className="pj-btn pj-btn--ghost">
          Comparar versões de minuta
        </Link>
      </div>
      {models.length === 0 ? (
        <EmptyState
          title="Nenhum modelo para este tipo de caso."
          hint={editable ? 'Crie um modelo para começar.' : 'Peça à advocacia ou à administração para criar.'}
          action={editable ? <Button onClick={() => setOpen(true)}>Novo modelo</Button> : undefined}
        />
      ) : (
        <ul className="mod-grid" aria-label="Modelos">
          {models.map((m) => {
            const v = currentVersion(m);
            const enabled = state.tenant.enabledTemplateIds.includes(m.templateId);
            return (
              <li key={m.id} className="mod-item">
                <h2 className="mod-item__name">{m.name}</h2>
                <p className="mod-meta">
                  {tplName(m.templateId)} · v{v.no} · {fmtDateTime(v.at)}
                </p>
                <details className="mod-item__more">
                  <summary>Detalhes</summary>
                  <p className="mod-meta">
                    {v.blocks.length} seção(ões) · {new Set(v.blocks.flatMap((b) => extractVars(b.body))).size} variável(is)
                    {!enabled && ' · tipo não habilitado neste escritório'}
                  </p>
                </details>
                <div className="app-row">
                  <Link to={`/modelos/${m.id}`} className="pj-btn pj-btn--secondary">
                    {editable ? 'Abrir e editar' : 'Abrir'}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={open} title="Novo modelo" onClose={() => setOpen(false)} footer={<ConfirmFooter onCancel={() => setOpen(false)} onConfirm={create} confirmLabel="Criar modelo" />}>
        {error && <Notice tone="danger" live>{error}</Notice>}
        <Field label="Nome do modelo">{(id) => <input id={id} className="app-input" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Tipo de caso">
          {(id) => (
            <select id={id} className="app-select mod-select" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {state.templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Dialog>
    </div>
  );
}
