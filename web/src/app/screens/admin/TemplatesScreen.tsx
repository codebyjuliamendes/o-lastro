import { useState } from 'react';
import { Button, StatusBadge } from '../../../components';
import { updateTemplateChecklist } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { ChecklistTemplateItem, WorkflowTemplate } from '../../domain/types';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader } from '../../../components';
import { FeedbackNotice, useFeedback } from './feedback';
import { moveItem, newChecklistItem, parseFields } from './logic';

function TemplateEditor({ template, specialty }: { template: WorkflowTemplate; specialty: string }) {
  const { act } = useApp();
  const { feedback, report, fail } = useFeedback();
  const [items, setItems] = useState<ChecklistTemplateItem[]>(template.checklist);
  const [fieldsText, setFieldsText] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);

  const fieldsOf = (i: ChecklistTemplateItem): string => fieldsText[i.id] ?? i.expectedFields.join(', ');
  const effective = (): ChecklistTemplateItem[] => items.map((i) => (fieldsText[i.id] === undefined ? i : { ...i, expectedFields: parseFields(fieldsText[i.id]!) }));
  const dirty = JSON.stringify(effective()) !== JSON.stringify(template.checklist);
  const patch = (id: string, p: Partial<ChecklistTemplateItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const askSave = () => {
    if (effective().some((i) => !i.name.trim())) {
      fail('Todo item do checklist precisa de nome. Preencha ou remova os itens sem nome.');
      return;
    }
    setConfirm(true);
  };
  const save = () => {
    const next = effective();
    const done = report(act((s, c) => updateTemplateChecklist(s, { templateId: template.id, checklist: next, byId: c.byId, at: c.at })), 'Checklist salvo. A mudança vale para casos novos; casos em andamento seguem com o checklist que já usam.');
    setConfirm(false);
    if (done) {
      setItems(next);
      setFieldsText({});
    }
  };
  const discard = () => {
    setItems(template.checklist);
    setFieldsText({});
  };

  return (
    <Card title={`${specialty} · ${template.name}`}>
      <p className="app-sub adm-tight">{template.description}</p>

      <details className="adm-more">
        <summary>Etapas do fluxo ({template.steps.length})</summary>
        <div className="adm-more__body">
          <ol className="adm-steps">
            {template.steps.map((s) => (
              <li key={s.id}>
                <span>{s.name}</span>
                {s.requiresApproval ? <StatusBadge tone="warning">Exige aprovação formal</StatusBadge> : <span className="app-muted">sem aprovação formal</span>}
              </li>
            ))}
          </ol>
          <p className="app-hint">As etapas e as aprovações formais são definidas junto com a plataforma. Aqui você ajusta o checklist de documentos.</p>
        </div>
      </details>

      <h3 className="app-h2">Checklist de documentos</h3>
      <FeedbackNotice feedback={feedback} />
      {items.length === 0 && <EmptyState title="Checklist vazio" hint="Adicione o primeiro documento que o cliente deve enviar." />}
      <ul className="adm-list">
        {items.map((i, idx) => (
          <li key={i.id} className="adm-item">
            <div className="adm-item__head">
              <strong>Item {idx + 1}</strong>
              <div className="adm-row-actions">
                <Button variant="secondary" aria-label={`Subir item ${idx + 1}`} disabled={idx === 0} onClick={() => setItems((xs) => moveItem(xs, idx, idx - 1))}>
                  Subir
                </Button>
                <Button variant="secondary" aria-label={`Descer item ${idx + 1}`} disabled={idx === items.length - 1} onClick={() => setItems((xs) => moveItem(xs, idx, idx + 1))}>
                  Descer
                </Button>
                <Button variant="secondary" aria-label={`Remover item ${idx + 1}`} onClick={() => setItems((xs) => xs.filter((x) => x.id !== i.id))}>
                  Remover
                </Button>
              </div>
            </div>
            <div className="adm-form">
              <Field label="Nome do documento">{(id) => <input id={id} className="app-input" value={i.name} onChange={(e) => patch(i.id, { name: e.target.value })} />}</Field>
              <label className="adm-check">
                <input type="checkbox" checked={i.isRequired} onChange={(e) => patch(i.id, { isRequired: e.target.checked })} />
                <span>{i.isRequired ? 'Obrigatório' : 'Opcional'}</span>
              </label>
            </div>
            <details className="adm-more adm-more--inline">
              <summary>Instruções, tipo e campos da IA</summary>
              <div className="adm-more__body">
                <Field label="Tipo documental (código)" hint="Ex.: id_document, cnis.">
                  {(id) => <input id={id} className="app-input" value={i.docType} onChange={(e) => patch(i.id, { docType: e.target.value })} />}
                </Field>
                <Field label="Instruções ao cliente">{(id) => <textarea id={id} className="app-textarea" value={i.instructions} onChange={(e) => patch(i.id, { instructions: e.target.value })} />}</Field>
                <Field label="Campos que a IA deve propor" hint="Separe por vírgula. A IA propõe e cita documento e página; a pessoa confere.">
                  {(id) => <input id={id} className="app-input" value={fieldsOf(i)} onChange={(e) => setFieldsText((m) => ({ ...m, [i.id]: e.target.value }))} />}
                </Field>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <div className="app-row">
        <Button variant="secondary" onClick={() => setItems((xs) => [...xs, newChecklistItem(xs)])}>
          Adicionar item
        </Button>
        <Button onClick={askSave} disabled={!dirty} aria-describedby={dirty ? undefined : `clean-${template.id}`}>
          Salvar checklist
        </Button>
        <Button variant="ghost" onClick={discard} disabled={!dirty}>
          Descartar alterações
        </Button>
        {!dirty && (
          <span id={`clean-${template.id}`} className="app-hint">
            Sem alterações para salvar.
          </span>
        )}
      </div>

      <Dialog open={confirm} title="Salvar checklist" onClose={() => setConfirm(false)} footer={<ConfirmFooter onCancel={() => setConfirm(false)} onConfirm={save} confirmLabel="Salvar checklist" />}>
        <p>O checklist de &quot;{template.name}&quot; passa a valer para os casos novos. Casos em andamento não mudam. A alteração fica registrada na auditoria.</p>
      </Dialog>
    </Card>
  );
}

export function TemplatesScreen() {
  const { state } = useApp();
  const enabled = state.templates.filter((t) => state.tenant.enabledTemplateIds.includes(t.id));
  const others = state.templates.filter((t) => !state.tenant.enabledTemplateIds.includes(t.id));
  const specialtyName = (id: string) => state.specialties.find((s) => s.id === id)?.name ?? id;

  return (
    <>
      <PageHeader title="Especialidades, fluxos e checklists" subtitle="Modelos habilitados, com as etapas do fluxo e o checklist de documentos de cada um." />
      <details className="adm-more">
        <summary>Como funciona</summary>
        <div className="adm-more__body">
          <Notice tone="info">Alterações valem para casos novos. Casos em andamento não mudam.</Notice>
          <Notice tone="info">Não há classificação automática do tipo de caso por IA nesta versão: a pessoa escolhe o tipo ao abrir o caso.</Notice>
        </div>
      </details>
      {enabled.length === 0 && <EmptyState title="Nenhum tipo de caso habilitado" hint="Solicite a habilitação ao suporte." />}
      {enabled.map((t) => (
        <TemplateEditor key={t.id} template={t} specialty={specialtyName(t.specialtyId)} />
      ))}

      <details className="adm-more">
        <summary>Não habilitados para este escritório ({others.length})</summary>
        <div className="adm-more__body">
          <p className="app-sub adm-tight">Os tipos de caso do escritório são definidos pela plataforma na implantação. Solicite a habilitação ao suporte.</p>
          {others.length === 0 ? (
            <p className="app-muted adm-tight">Todos os modelos disponíveis já estão habilitados.</p>
          ) : (
            <ul className="adm-list">
              {others.map((t) => (
                <li key={t.id} className="adm-readonly">
                  <strong>{t.name}</strong>
                  <span className="app-muted">{specialtyName(t.specialtyId)}</span>
                  <span className="adm-tag adm-tag--off">Somente leitura</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </>
  );
}
