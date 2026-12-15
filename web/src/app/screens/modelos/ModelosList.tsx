import { useMemo, useState } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link, navigate } from '../../router';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../ui/kit';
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
        subtitle="Biblioteca por tipo de caso, com campos mesclados {{campo}} que só recebem fato conferido."
        actions={editable ? <Button onClick={() => setOpen(true)}>Novo modelo</Button> : undefined}
      />
      <Notice tone="info">{DOSSIER_WARNING}</Notice>
      {!editable && <Notice tone="info">Seu perfil lê os modelos, mas não os edita.</Notice>}
      <Field label="Tipo de caso">
        {(id) => (
          <select id={id} className="app-select mod-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Todos os tipos</option>
            {state.templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {models.length === 0 ? (
        <EmptyState title="Nenhum modelo para este tipo de caso." hint={editable ? 'Crie um modelo para começar.' : 'Peça à advocacia ou à administração para criar.'} />
      ) : (
        <ul className="mod-grid" aria-label="Modelos">
          {models.map((m) => {
            const v = currentVersion(m);
            const enabled = state.tenant.enabledTemplateIds.includes(m.templateId);
            return (
              <li key={m.id} className="mod-item">
                <h2 className="mod-item__name">{m.name}</h2>
                <p className="mod-meta">
                  {tplName(m.templateId)}
                  {!enabled && ' (tipo não habilitado neste escritório)'}
                </p>
                <p className="mod-meta">
                  Versão vigente v{v.no} · {fmtDateTime(v.at)} · {v.blocks.length} seção(ões) · {new Set(v.blocks.flatMap((b) => extractVars(b.body))).size} variável(is)
                </p>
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
      <Card title="Comparar versões de minuta">
        <p className="app-sub">Compare duas versões de uma minuta do caso, lado a lado, com diferença por palavra.</p>
        <Link to="/comparador" className="pj-btn pj-btn--secondary">
          Abrir comparador
        </Link>
      </Card>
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
