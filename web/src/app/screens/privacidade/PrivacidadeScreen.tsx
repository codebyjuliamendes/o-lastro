import { useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { Card, Field, PageHeader, fmtDate } from '../../../components';
import { run, usePriv } from './actions';
import { BASIS_LABEL, PURPOSE_LABEL, addTreatment, markTreatmentReviewed, revokeConsent, summarize, type LegalBasis } from './logic';
import { FeedbackNotice, Fold, HowItWorks, Kpi, Kpis, MinutaNotice, PillLink, Tag, useFeedback } from './ui';

export function PrivacidadeScreen() {
  const priv = usePriv();
  const { feedback, report } = useFeedback();
  const [formOpen, setFormOpen] = useState(false);
  const sum = summarize(priv, new Date().toISOString());
  const [f, setF] = useState({ name: '', purpose: '', categories: '', subjects: '', sharing: '', basis: 'execucao_contrato' as LegalBasis, retentionId: priv.retention[0]?.id ?? '', role: 'operador' as 'controlador' | 'operador' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const retLabel = (id: string) => priv.retention.find((r) => r.id === id)?.label ?? id;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (report(run((s, c) => addTreatment(s, { ...f, actor: c.actor, at: c.at })), 'Tratamento adicionado ao registro como rascunho.')) {
      setF((x) => ({ ...x, name: '', purpose: '', categories: '', subjects: '', sharing: '' }));
      setFormOpen(false);
    }
  };

  const consents = [...priv.consents].sort((a, b) => Number(!!a.revokedAt) - Number(!!b.revokedAt));

  return (
    <div className="prv-page">
      <PageHeader title="Privacidade e direitos do titular" subtitle="O que está aberto agora e o registro de tratamentos e consentimentos." actions={<PillLink to="/privacidade/titulares">Ver pedidos de titulares</PillLink>} />
      <MinutaNotice />
      <FeedbackNotice feedback={feedback} />

      <Kpis label="Resumo">
        <Kpi label="Pedidos abertos" value={sum.openRequests} sub={sum.overdueRequests > 0 ? `${sum.overdueRequests} vencido(s)` : 'Nenhum vencido'} to="/privacidade/titulares" alert={sum.overdueRequests > 0} />
        <Kpi label="Sem responsável" value={sum.unassigned} sub="Pedidos sem pessoa definida" to="/privacidade/titulares" alert={sum.unassigned > 0} />
        <Kpi label="Incidentes abertos" value={sum.openIncidents} sub={sum.lateIncidents > 0 ? `${sum.lateIncidents} com prazo de referência vencido` : undefined} to="/privacidade/incidentes" alert={sum.lateIncidents > 0} />
        <Kpi label="Consentimentos ativos" value={sum.activeConsents} />
      </Kpis>

      <Card title="Registro de tratamentos">
        <HowItWorks title="Como ler este registro">
          <p>Rascunho de registro das operações de tratamento (RoPA, simplificado). "Revisado" significa conferido pelo escritório; não é parecer jurídico e não atesta conformidade. Bases legais são hipóteses a validar (P-LGPD).</p>
        </HowItWorks>
        <div className="prv-wrap">
          <table className="app-table prv-table">
            <caption className="app-muted">Registro de tratamentos</caption>
            <thead>
              <tr>
                <th scope="col">Tratamento</th>
                <th scope="col">Finalidade e base legal</th>
                <th scope="col">Dados e compartilhamento</th>
                <th scope="col">Retenção</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {priv.ropa.map((t) => (
                <tr key={t.id}>
                  <th scope="row">
                    {t.name}
                    <span className="prv-cell-sub">{t.role === 'controlador' ? 'Plataforma como controladora' : 'Plataforma como operadora'}</span>
                  </th>
                  <td>
                    {t.purpose}
                    <span className="prv-cell-sub">Base legal (hipótese): {BASIS_LABEL[t.basis]}</span>
                  </td>
                  <td>
                    {t.categories}
                    <span className="prv-cell-sub">Titulares: {t.subjects}</span>
                    <span className="prv-cell-sub">Compartilhamento: {t.sharing}</span>
                  </td>
                  <td>{retLabel(t.retentionId)}</td>
                  <td>
                    {t.reviewed ? (
                      <Tag tone="ok">Revisado pelo escritório</Tag>
                    ) : (
                      <div className="prv-cell-actions">
                        <Tag tone="warn">Rascunho</Tag>
                        <Button variant="secondary" onClick={() => report(run((s, c) => markTreatmentReviewed(s, { id: t.id, actor: c.actor, at: c.at })), `Tratamento "${t.name}" marcado como revisado.`)}>
                          Marcar revisado
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Fold title="Adicionar tratamento" open={formOpen} onOpenChange={setFormOpen}>
          <form onSubmit={submit} noValidate className="app-stack" aria-label="Adicionar tratamento">
            <div className="prv-form">
              <Field label="Nome do tratamento">{(id) => <input id={id} className="app-input" value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
              <Field label="Finalidade">{(id) => <input id={id} className="app-input" value={f.purpose} onChange={(e) => set('purpose', e.target.value)} />}</Field>
              <Field label="Categorias de dados">{(id) => <input id={id} className="app-input" value={f.categories} onChange={(e) => set('categories', e.target.value)} />}</Field>
              <Field label="Titulares">{(id) => <input id={id} className="app-input" value={f.subjects} onChange={(e) => set('subjects', e.target.value)} />}</Field>
              <Field label="Compartilhamento">{(id) => <input id={id} className="app-input" value={f.sharing} onChange={(e) => set('sharing', e.target.value)} />}</Field>
              <Field label="Base legal (hipótese)">
                {(id) => (
                  <select id={id} className="app-select" value={f.basis} onChange={(e) => set('basis', e.target.value as LegalBasis)}>
                    {(Object.keys(BASIS_LABEL) as LegalBasis[]).map((b) => (
                      <option key={b} value={b}>
                        {BASIS_LABEL[b]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Classe de retenção">
                {(id) => (
                  <select id={id} className="app-select" value={f.retentionId} onChange={(e) => set('retentionId', e.target.value)}>
                    {priv.retention.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Papel da plataforma">
                {(id) => (
                  <select id={id} className="app-select" value={f.role} onChange={(e) => set('role', e.target.value as 'controlador' | 'operador')}>
                    <option value="operador">Operadora</option>
                    <option value="controlador">Controladora</option>
                  </select>
                )}
              </Field>
            </div>
            <div className="app-actions">
              <Button type="submit">Adicionar ao registro</Button>
            </div>
          </form>
        </Fold>
      </Card>

      <Card title="Consentimentos">
        <div className="prv-wrap">
          <table className="app-table prv-table">
            <caption className="app-muted">Consentimentos registrados</caption>
            <thead>
              <tr>
                <th scope="col">Titular</th>
                <th scope="col">Finalidade</th>
                <th scope="col">Concedido em</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {consents.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.anonymized ? <Tag tone="muted">anonimizado</Tag> : c.titularName}
                    <span className="prv-cell-sub app-mono">{c.cpfMasked}</span>
                  </td>
                  <td>{PURPOSE_LABEL[c.purpose]}</td>
                  <td>{fmtDate(c.grantedAt)}</td>
                  <td>
                    {c.revokedAt ? (
                      <Tag tone="muted">Revogado em {fmtDate(c.revokedAt)}</Tag>
                    ) : (
                      <div className="prv-cell-actions">
                        <Tag tone="ok">Ativo</Tag>
                        <Button variant="ghost" onClick={() => report(run((s, ctx) => revokeConsent(s, { id: c.id, actor: ctx.actor, at: ctx.at })), 'Consentimento revogado e registrado na auditoria.')}>
                          Registrar revogação
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
