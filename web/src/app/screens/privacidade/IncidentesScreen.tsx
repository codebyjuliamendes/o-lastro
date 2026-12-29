import { useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { Card, EmptyState, Field, PageHeader, fmtDateTime } from '../../../components';
import { run, usePriv } from './actions';
import { INCIDENT_LABEL, SEVERITY_LABEL, advanceIncident, draftIncident, incidentDeadline, updateIncident, type Incident, type IncidentStatus, type Severity } from './logic';
import { FeedbackNotice, Fold, HowItWorks, MinutaNotice, Tag, fromLocalInput, toLocalInput, useFeedback, type Feedback } from './ui';

function IncidentCard({ inc, onResult }: { inc: Incident; onResult: (f: Feedback) => void }) {
  const [nature, setNature] = useState(inc.nature);
  const [cats, setCats] = useState(inc.dataCategories);
  const [affected, setAffected] = useState(inc.affectedEstimate === null ? '' : String(inc.affectedEstimate));
  const [measures, setMeasures] = useState(inc.measures);
  const [risks, setRisks] = useState(inc.risks);
  const [note, setNote] = useState('');
  const editable = inc.status === 'rascunho' || inc.status === 'avaliado';
  const d = incidentDeadline(inc, new Date().toISOString());
  const say = (r: { ok: boolean; message?: string }, text: string) => onResult(r.ok ? { tone: 'success', text } : { tone: 'danger', text: r.message ?? 'Erro.' });

  const save = () => {
    const n = affected.trim() === '' ? null : Number(affected);
    say(run((s, c) => updateIncident(s, { id: inc.id, nature, dataCategories: cats, affectedEstimate: n, measures, risks, actor: c.actor, at: c.at })), `Rascunho ${inc.protocol} salvo.`);
  };
  const go = (to: IncidentStatus) => say(run((s, c) => advanceIncident(s, { id: inc.id, to, actor: c.actor, at: c.at, note })), `Incidente ${inc.protocol}: ${INCIDENT_LABEL[to]}.`);

  return (
    <article className="prv-item" aria-label={`Incidente ${inc.protocol}`}>
      <div className="prv-item__head">
        <div>
          <strong>{inc.title}</strong> <span className="app-mono">{inc.protocol}</span>
        </div>
        <div className="app-row">
          <Tag>{INCIDENT_LABEL[inc.status]}</Tag>
          <Tag tone={inc.severity === 'critico' || inc.severity === 'alto' ? 'danger' : 'muted'}>Gravidade {SEVERITY_LABEL[inc.severity]}</Tag>
          {d.late ? <Tag tone="danger">Prazo de referência vencido</Tag> : inc.status === 'comunicado' || inc.status === 'encerrado' ? null : <Tag tone="warn">Faltam {d.hoursLeft} h para o prazo de referência</Tag>}
        </div>
      </div>
      <p className="app-sub">{inc.description}</p>
      {inc.status !== 'encerrado' && (
        <>
          {inc.status === 'avaliado' && <Field label="Justificativa (obrigatória para encerrar sem comunicar; sem CPF)">{(id) => <input id={id} className="app-input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>}
          <div className="prv-actions">
            {inc.status === 'rascunho' && <Button onClick={() => go('avaliado')}>Marcar como avaliado</Button>}
            {inc.status === 'avaliado' && <Button onClick={() => go('comunicado')}>Registrar que a comunicação foi feita</Button>}
            {inc.status === 'comunicado' && <Button onClick={() => go('encerrado')}>Encerrar incidente</Button>}
            {editable && (
              <Button variant="secondary" onClick={save}>
                Salvar rascunho
              </Button>
            )}
            {inc.status === 'avaliado' && (
              <Button variant="ghost" onClick={() => go('encerrado')}>
                Encerrar sem comunicar
              </Button>
            )}
          </div>
        </>
      )}
      {inc.closedNote && <p className="app-muted">Justificativa do encerramento: {inc.closedNote}</p>}
      {inc.communicatedAt && <p className="app-muted">Comunicação registrada em {fmtDateTime(inc.communicatedAt)}.</p>}
      <details className="prv-details">
        <summary>Relatório, prazos e trilha</summary>
        <div className="app-stack">
          <p className="app-muted">
            Ciência em {fmtDateTime(inc.detectedAt)}. Aviso ao escritório (meta interna proposta, 24 h): até {fmtDateTime(inc.tenantNoticeDueAt)}. Comunicação à ANPD e aos titulares, se aplicável (referência de mercado de 3 dias úteis; VERIFICAR o prazo vigente): até {fmtDateTime(inc.anpdDueAt)}.
          </p>
          <div className="prv-form">
            <Field label="Natureza do incidente">{(id) => <input id={id} className="app-input" value={nature} disabled={!editable} onChange={(e) => setNature(e.target.value)} />}</Field>
            <Field label="Categorias de dados envolvidas">{(id) => <input id={id} className="app-input" value={cats} disabled={!editable} onChange={(e) => setCats(e.target.value)} />}</Field>
            <Field label="Titulares afetados (estimativa)">{(id) => <input id={id} className="app-input" type="number" min={0} value={affected} disabled={!editable} onChange={(e) => setAffected(e.target.value)} />}</Field>
          </div>
          <div className="prv-form">
            <Field label="Medidas adotadas">{(id) => <textarea id={id} className="app-textarea" rows={2} value={measures} disabled={!editable} onChange={(e) => setMeasures(e.target.value)} />}</Field>
            <Field label="Riscos aos titulares">{(id) => <textarea id={id} className="app-textarea" rows={2} value={risks} disabled={!editable} onChange={(e) => setRisks(e.target.value)} />}</Field>
          </div>
          <strong>Trilha ({inc.trail.length})</strong>
          <ol className="prv-trail">
            {inc.trail.map((t, i) => (
              <li key={i}>
                {fmtDateTime(t.at)}: {t.action}. {t.note}
                {t.hash && <div className="prv-hash">hash {t.hash}</div>}
              </li>
            ))}
          </ol>
        </div>
      </details>
    </article>
  );
}

export function IncidentesScreen() {
  const priv = usePriv();
  const { feedback, report, set } = useFeedback();
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [severity, setSeverity] = useState<Severity>('medio');
  const [detected, setDetected] = useState(() => toLocalInput(new Date().toISOString()));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (report(run((s, c) => draftIncident(s, { title, description: desc, severity, detectedAt: fromLocalInput(detected), actor: c.actor, at: c.at })), 'Rascunho criado. Os prazos contam a partir da ciência informada.')) {
      setTitle('');
      setDesc('');
      setFormOpen(false);
    }
  };

  const [formOpen, setFormOpen] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const openForm = () => {
    setFormOpen(true);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: 'center' });
      formRef.current?.querySelector<HTMLElement>('input')?.focus();
    });
  };
  const active = priv.incidents.filter((i) => i.status !== 'encerrado');
  const closed = priv.incidents.filter((i) => i.status === 'encerrado');

  return (
    <div className="prv-page">
      <PageHeader title="Incidentes de segurança" subtitle="Rascunho de relatório e prazos de referência. O sistema não envia nada à ANPD nem aos titulares." actions={<Button onClick={openForm}>Novo incidente</Button>} />
      <MinutaNotice extra="Prazo, critério de risco relevante e conteúdo da comunicação: VERIFICAR a regulamentação vigente da ANPD (SEC-LGPD-022..027)." />
      <FeedbackNotice feedback={feedback} />

      <div ref={formRef}>
        <Fold title="Novo rascunho de incidente" open={formOpen} onOpenChange={setFormOpen}>
          <form onSubmit={submit} noValidate className="app-stack" aria-label="Novo rascunho de incidente">
            <div className="prv-form">
              <Field label="Título">{(id) => <input id={id} className="app-input" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />}</Field>
              <Field label="Gravidade">
                {(id) => (
                  <select id={id} className="app-select" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
                    {(Object.keys(SEVERITY_LABEL) as Severity[]).map((x) => (
                      <option key={x} value={x}>
                        {SEVERITY_LABEL[x]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Quando o escritório teve ciência">{(id) => <input id={id} className="app-input" type="datetime-local" value={detected} onChange={(e) => setDetected(e.target.value)} />}</Field>
            </div>
            <Field label="O que aconteceu (sem dados pessoais)">{(id) => <textarea id={id} className="app-textarea" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />}</Field>
            <div className="app-actions">
              <Button type="submit">Criar rascunho</Button>
            </div>
          </form>
        </Fold>
      </div>

      <Card title={`Relatórios (${priv.incidents.length})`}>
        <HowItWorks>
          <p>Não registre dados pessoais nem conteúdo de documentos no relatório.</p>
          <p>A comunicação é decisão e ato de pessoa do escritório; aqui fica só o registro. O incidente também pode envolver sigilo profissional: avalie as obrigações éticas junto à OAB.</p>
        </HowItWorks>
        {priv.incidents.length === 0 ? (
          <EmptyState title="Nenhum incidente registrado." hint="Crie um rascunho assim que houver ciência de um possível incidente." action={<Button variant="secondary" onClick={openForm}>Criar rascunho</Button>} />
        ) : (
          <div className="app-stack">
            {active.map((i) => (
              <IncidentCard key={`${i.id}-${i.trail.length}`} inc={i} onResult={set} />
            ))}
            {closed.length > 0 && (
              <details className="prv-details">
                <summary>Encerrados ({closed.length})</summary>
                <div className="app-stack">
                  {closed.map((i) => (
                    <IncidentCard key={`${i.id}-${i.trail.length}`} inc={i} onResult={set} />
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
