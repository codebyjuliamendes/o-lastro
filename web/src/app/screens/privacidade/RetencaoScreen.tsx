import { useState } from 'react';
import { Button } from '../../../components';
import { Card, Field, PageHeader, fmtDate } from '../../../components';
import { run, usePriv } from './actions';
import { ACTION_LABEL, setLegalHold, updateRetention, type RetentionAction, type RetentionRule } from './logic';
import { FeedbackNotice, HowItWorks, MinutaNotice, Tag, useFeedback, type Feedback } from './ui';

const EDITABLE: RetentionAction[] = ['eliminar', 'anonimizar', 'revisar'];

function RuleRow({ rule, onResult }: { rule: RetentionRule; onResult: (f: Feedback) => void }) {
  const [months, setMonths] = useState(String(rule.months ?? ''));
  const [action, setAction] = useState<RetentionAction>(rule.action);
  const [enabled, setEnabled] = useState(rule.enabled);

  if (rule.locked) {
    return (
      <tr>
        <th scope="row">
          {rule.label}
          <span className="prv-cell-sub">{rule.note}</span>
        </th>
        <td colSpan={3}>
          <Tag tone="muted">Fixa</Tag> Acompanha a retenção do caso. Não editável.
          <span className="prv-cell-sub">Ação: {ACTION_LABEL[rule.action]}</span>
        </td>
        <td />
      </tr>
    );
  }
  const save = () => {
    const n = Number(months);
    const r = run((s, c) => updateRetention(s, { id: rule.id, months: Number.isFinite(n) && months.trim() !== '' ? n : NaN, action, enabled, actor: c.actor, at: c.at }));
    onResult(r.ok ? { tone: 'success', text: `Política de "${rule.label}" salva e registrada na auditoria.` } : { tone: 'danger', text: r.message });
  };
  const idm = `m-${rule.id}`;
  return (
    <tr>
      <th scope="row">
        {rule.label}
        <span className="prv-cell-sub">{rule.note}</span>
      </th>
      <td>
        <label htmlFor={idm} className="app-label">
          Meses
        </label>
        <input id={idm} className="app-input prv-num" type="number" min={rule.minMonths || 1} max={600} value={months} onChange={(e) => setMonths(e.target.value)} />
        <span className="prv-cell-sub">mínimo {rule.minMonths}</span>
      </td>
      <td>
        <label htmlFor={`a-${rule.id}`} className="app-label">
          Ao vencer
        </label>
        <select id={`a-${rule.id}`} className="app-select" value={action} onChange={(e) => setAction(e.target.value as RetentionAction)}>
          {EDITABLE.map((a) => (
            <option key={a} value={a}>
              {ACTION_LABEL[a]}
            </option>
          ))}
        </select>
        <label className="prv-check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>Ativa</span>
        </label>
      </td>
      <td>{rule.suggested ? <Tag tone="warn">Sugestão, não validada</Tag> : <Tag tone="ok">Validada em {rule.validatedAt ? fmtDate(rule.validatedAt) : ''}</Tag>}</td>
      <td>
        <Button variant="secondary" onClick={save} aria-label={`Salvar ${rule.label}`}>
          Salvar
        </Button>
      </td>
    </tr>
  );
}

export function RetencaoScreen() {
  const priv = usePriv();
  const { feedback, report, set } = useFeedback();
  const [reason, setReason] = useState('');
  const hold = priv.legalHold;

  const holdForm = (
    <div className="app-stack">
      <p className="app-sub">Enquanto ativo, nenhum pedido de eliminação é atendido. Não escreva dados pessoais no motivo.</p>
      <Field label="Motivo do bloqueio (litígio, ordem ou auditoria)">{(id) => <input id={id} className="app-input" value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" />}</Field>
      <div className="app-actions">
        <Button
          variant="secondary"
          onClick={() => {
            if (report(run((s, c) => setLegalHold(s, { active: true, reason, actor: c.actor, at: c.at })), 'Bloqueio legal ativado e registrado na auditoria.')) setReason('');
          }}
        >
          Ativar bloqueio
        </Button>
      </div>
    </div>
  );

  return (
    <div className="prv-page">
      <PageHeader title="Política de retenção" subtitle="Quanto tempo cada tipo de dado fica guardado e o que acontece ao vencer." />
      <MinutaNotice />
      <FeedbackNotice feedback={feedback} />

      {hold.active && (
        <Card title="Bloqueio legal de eliminação (legal hold)" tone="warning">
          <p>
            <Tag tone="warn">Ativo</Tag> Motivo: {hold.reason}
          </p>
          <p className="app-sub">Enquanto ativo, nenhum pedido de eliminação é atendido.</p>
          <div className="app-actions">
            <Button variant="secondary" onClick={() => report(run((s, c) => setLegalHold(s, { active: false, reason: '', actor: c.actor, at: c.at })), 'Bloqueio legal removido e registrado na auditoria.')}>
              Remover bloqueio
            </Button>
          </div>
        </Card>
      )}

      <Card title="Retenção por tipo de dado">
        <HowItWorks>
          <p>Os períodos abaixo são sugestões do produto, sintéticas, até o escritório validá-los. A plataforma é operadora do conteúdo do escritório: quem define a retenção é o escritório (administrador).</p>
          <p>Dados eliminados podem permanecer em backup cifrado até o prazo máximo do backup.</p>
        </HowItWorks>
        <div className="prv-wrap">
          <table className="app-table prv-table">
            <caption className="app-muted">Política de retenção por classe de dado</caption>
            <thead>
              <tr>
                <th scope="col">Tipo de dado</th>
                <th scope="col">Período</th>
                <th scope="col">Ação ao vencer</th>
                <th scope="col">Validação</th>
                <th scope="col">Salvar</th>
              </tr>
            </thead>
            <tbody>
              {priv.retention.map((r) => (
                <RuleRow key={`${r.id}-${r.validatedAt ?? 'sug'}`} rule={r} onResult={set} />
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {!hold.active && (
        <details className="prv-fold">
          <summary>Bloqueio legal de eliminação (legal hold): inativo</summary>
          {holdForm}
        </details>
      )}
    </div>
  );
}
