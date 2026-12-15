import { useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { Link } from '../../router';
import { Card, Field, Notice, PageHeader, fmtDate } from '../../ui/kit';
import { run, usePriv } from './actions';
import { BASIS_LABEL, PURPOSE_LABEL, addTreatment, markTreatmentReviewed, revokeConsent, summarize, type LegalBasis } from './logic';
import { FeedbackNotice, MinutaNotice, Tag, useFeedback } from './ui';

export function PrivacidadeScreen() {
  const priv = usePriv();
  const { feedback, report } = useFeedback();
  const sum = summarize(priv, new Date().toISOString());
  const [f, setF] = useState({ name: '', purpose: '', categories: '', subjects: '', sharing: '', basis: 'execucao_contrato' as LegalBasis, retentionId: priv.retention[0]?.id ?? '', role: 'operador' as 'controlador' | 'operador' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const retLabel = (id: string) => priv.retention.find((r) => r.id === id)?.label ?? id;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (report(run((s, c) => addTreatment(s, { ...f, actor: c.actor, at: c.at })), 'Tratamento adicionado ao registro como rascunho.')) setF((x) => ({ ...x, name: '', purpose: '', categories: '', subjects: '', sharing: '' }));
  };

  const stats: [string, number, string][] = [
    ['Pedidos abertos', sum.openRequests, '/privacidade/titulares'],
    ['Pedidos vencidos', sum.overdueRequests, '/privacidade/titulares'],
    ['Sem responsável', sum.unassigned, '/privacidade/titulares'],
    ['Incidentes abertos', sum.openIncidents, '/privacidade/incidentes'],
    ['Consentimentos ativos', sum.activeConsents, '/privacidade'],
  ];

  return (
    <>
      <PageHeader title="Privacidade e direitos do titular" subtitle="Pedidos de titulares, retenção, registro de tratamentos, consentimentos e incidentes." />
      <MinutaNotice />
      <FeedbackNotice feedback={feedback} />

      <div className="app-grid" role="list" aria-label="Resumo">
        {stats.map(([label, n, to]) => (
          <div key={label} role="listitem">
            <Card>
              <div className="prv-stat">
                <span className="app-muted">{label}</span>
                <span className="prv-stat__n">{n}</span>
                <Link to={to}>Abrir</Link>
              </div>
            </Card>
          </div>
        ))}
      </div>

      <Card title="Áreas">
        <ul className="app-stack">
          <li>
            <Link to="/privacidade/titulares">Pedidos de titulares</Link>: fila com prazo de 15 dias, responsável e trilha.
          </li>
          <li>
            <Link to="/privacidade/retencao">Política de retenção</Link>: períodos por tipo de dado e bloqueio legal.
          </li>
          <li>
            <Link to="/privacidade/incidentes">Incidentes de segurança</Link>: rascunho de relatório e prazos de referência.
          </li>
        </ul>
      </Card>

      <Card title="Registro de tratamentos (RoPA, simplificado)">
        <Notice tone="info">Rascunho de registro das operações de tratamento. "Revisado" significa conferido pelo escritório; não é parecer jurídico e não atesta conformidade. Bases legais são hipóteses a validar (P-LGPD).</Notice>
        <div className="prv-wrap">
          <table className="app-table">
            <caption className="app-muted">Registro de tratamentos</caption>
            <thead>
              <tr>
                <th scope="col">Tratamento</th>
                <th scope="col">Finalidade</th>
                <th scope="col">Base legal (hipótese)</th>
                <th scope="col">Dados e titulares</th>
                <th scope="col">Compartilhamento</th>
                <th scope="col">Retenção</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {priv.ropa.map((t) => (
                <tr key={t.id}>
                  <th scope="row">
                    {t.name}
                    <div className="app-muted">{t.role === 'controlador' ? 'Plataforma como controladora' : 'Plataforma como operadora'}</div>
                  </th>
                  <td>{t.purpose}</td>
                  <td>{BASIS_LABEL[t.basis]}</td>
                  <td>
                    {t.categories}
                    <div className="app-muted">{t.subjects}</div>
                  </td>
                  <td>{t.sharing}</td>
                  <td>{retLabel(t.retentionId)}</td>
                  <td>
                    {t.reviewed ? (
                      <Tag tone="ok">Revisado pelo escritório</Tag>
                    ) : (
                      <>
                        <Tag tone="warn">Rascunho</Tag>
                        <Button variant="secondary" onClick={() => report(run((s, c) => markTreatmentReviewed(s, { id: t.id, actor: c.actor, at: c.at })), `Tratamento "${t.name}" marcado como revisado.`)}>
                          Marcar revisado
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form onSubmit={submit} noValidate className="app-stack" aria-label="Adicionar tratamento">
          <h3 className="app-h2">Adicionar tratamento</h3>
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
      </Card>

      <Card title="Consentimentos">
        <div className="prv-wrap">
          <table className="app-table">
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
              {priv.consents.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.anonymized ? <Tag tone="muted">anonimizado</Tag> : c.titularName}
                    <div className="app-mono">{c.cpfMasked}</div>
                  </td>
                  <td>{PURPOSE_LABEL[c.purpose]}</td>
                  <td>{fmtDate(c.grantedAt)}</td>
                  <td>
                    {c.revokedAt ? (
                      <Tag tone="muted">Revogado em {fmtDate(c.revokedAt)}</Tag>
                    ) : (
                      <>
                        <Tag tone="ok">Ativo</Tag>
                        <Button variant="ghost" onClick={() => report(run((s, ctx) => revokeConsent(s, { id: c.id, actor: ctx.actor, at: ctx.at })), 'Consentimento revogado e registrado na auditoria.')}>
                          Registrar revogação
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
