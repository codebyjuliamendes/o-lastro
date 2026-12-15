import { useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, fmtDate, fmtDateTime } from '../../ui/kit';
import { usePriv, run } from './actions';
import {
  CHANNEL_LABEL,
  DSR_DAYS,
  STATUS_LABEL,
  TYPE_LABEL,
  advanceRequest,
  assignResponsible,
  nextStatuses,
  openRequest,
  requestDeadline,
  requestHashes,
  verifyIdentity,
  type Channel,
  type DsrRequest,
  type RequestStatus,
  type RequestType,
} from './logic';
import { DeadlineTag, FeedbackNotice, MinutaNotice, Tag, useFeedback } from './ui';

interface Closing {
  req: DsrRequest;
  to: RequestStatus;
}

export function TitularesScreen() {
  const priv = usePriv();
  const { state, me } = useApp();
  const { feedback, report } = useFeedback();
  const [type, setType] = useState<RequestType>('acesso');
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [channel, setChannel] = useState<Channel>('portal');
  const [closing, setClosing] = useState<Closing | null>(null);
  const [note, setNote] = useState('');
  const [noImpediment, setNoImpediment] = useState(false);
  const now = new Date().toISOString();
  const handlers = state.members.filter((m) => m.active && (m.role === 'adm' || m.role === 'adv'));
  const nameOf = (id: string | null) => (id ? (state.members.find((m) => m.id === id)?.name ?? id) : null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (report(run((s, c) => openRequest(s, { type, titularName: name, cpf, channel, actor: c.actor, at: c.at })), `Pedido registrado. Prazo de ${DSR_DAYS} dias contado a partir de agora.`)) {
      setName('');
      setCpf('');
    }
  };

  const confirmClose = () => {
    if (!closing) return;
    const { req, to } = closing;
    const okRun = report(run((s, c) => advanceRequest(s, { id: req.id, to, actor: c.actor, at: c.at, note, confirmNoImpediment: noImpediment })), `Pedido ${req.protocol}: ${STATUS_LABEL[to]}.`);
    if (okRun) closeDialog();
  };
  const closeDialog = () => {
    setClosing(null);
    setNote('');
    setNoImpediment(false);
  };
  const step = (req: DsrRequest, to: RequestStatus) => {
    if (to === 'atendido' || to === 'recusado') {
      setClosing({ req, to });
      return;
    }
    report(run((s, c) => advanceRequest(s, { id: req.id, to, actor: c.actor, at: c.at })), `Pedido ${req.protocol}: ${STATUS_LABEL[to]}.`);
  };

  return (
    <>
      <PageHeader title="Pedidos de titulares" subtitle={`Acesso, correção, eliminação, portabilidade e revogação. Prazo sugerido de ${DSR_DAYS} dias, contado e exibido.`} actions={<Link to="/privacidade">Voltar à visão geral</Link>} />
      <MinutaNotice />
      {!closing && <FeedbackNotice feedback={feedback} />}
      <Notice tone="info">
        O atendimento é feito por pessoa. A IA não atende, decide nem responde pedidos de titulares (RI-1). Eliminar anonimiza os dados do titular, mas a trilha de auditoria é preservada (RI-5): aparece "anonimizado" e o hash é mantido. O CPF é guardado só mascarado.
      </Notice>

      <Card title="Registrar pedido">
        <form onSubmit={submit} noValidate className="app-stack" aria-label="Registrar pedido de titular">
          <div className="prv-form">
            <Field label="Tipo de pedido">
              {(id) => (
                <select id={id} className="app-select" value={type} onChange={(e) => setType(e.target.value as RequestType)}>
                  {(Object.keys(TYPE_LABEL) as RequestType[]).map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Nome do titular">{(id) => <input id={id} className="app-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}</Field>
            <Field label="CPF do titular" hint="Só os dígitos do meio ficam visíveis; o número completo não é guardado.">
              {(id) => <input id={id} className="app-input" inputMode="numeric" value={cpf} onChange={(e) => setCpf(e.target.value)} autoComplete="off" />}
            </Field>
            <Field label="Canal de entrada">
              {(id) => (
                <select id={id} className="app-select" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                  {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="app-actions">
            <Button type="submit">Registrar pedido</Button>
          </div>
        </form>
      </Card>

      <Card title={`Fila de pedidos (${priv.requests.length})`}>
        {priv.requests.length === 0 ? (
          <EmptyState title="Nenhum pedido registrado." hint="Registre o primeiro pedido acima. O prazo começa a contar no registro." />
        ) : (
          <div className="prv-wrap">
            <table className="app-table">
              <caption className="app-muted">Pedidos de titulares com prazo, estado, responsável e trilha</caption>
              <thead>
                <tr>
                  <th scope="col">Protocolo</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Titular</th>
                  <th scope="col">Prazo</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Responsável</th>
                  <th scope="col">Ações e trilha</th>
                </tr>
              </thead>
              <tbody>
                {priv.requests.map((r) => {
                  const d = requestDeadline(r, now);
                  const open = r.status !== 'atendido' && r.status !== 'recusado';
                  const hashes = requestHashes(r);
                  return (
                    <tr key={r.id}>
                      <td>
                        <span className="app-mono">{r.protocol}</span>
                        <div className="app-muted">Recebido em {fmtDate(r.receivedAt)}</div>
                      </td>
                      <td>{TYPE_LABEL[r.type]}</td>
                      <td>
                        {r.anonymized ? <Tag tone="muted">anonimizado</Tag> : r.titularName}
                        <div className="app-mono">{r.cpfMasked}</div>
                        {r.anonymized && hashes.length > 0 && <div className="prv-hash">hash mantido: {hashes[hashes.length - 1]}</div>}
                      </td>
                      <td>
                        <DeadlineTag state={d.state} label={d.label} />
                        <div className="app-muted">Vence em {fmtDate(r.dueAt)}</div>
                      </td>
                      <td>
                        <Tag>{STATUS_LABEL[r.status]}</Tag>
                        {open && <div className="app-muted">{r.identityVerified ? 'Identidade conferida' : 'Identidade não conferida'}</div>}
                      </td>
                      <td>
                        {open ? (
                          <select
                            className="app-select"
                            aria-label={`Responsável pelo pedido ${r.protocol}`}
                            value={r.responsibleId ?? ''}
                            onChange={(e) => e.target.value && report(run((s, c) => assignResponsible(s, { id: r.id, responsibleId: e.target.value, members: state.members, actor: c.actor, at: c.at })), `Responsável do pedido ${r.protocol} definido.`)}
                          >
                            <option value="">Sem responsável</option>
                            {handlers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          (nameOf(r.responsibleId) ?? 'Sem responsável')
                        )}
                      </td>
                      <td>
                        {open && (
                          <div className="prv-actions">
                            {!r.identityVerified && (
                              <Button variant="secondary" onClick={() => report(run((s, c) => verifyIdentity(s, { id: r.id, actor: c.actor, at: c.at })), `Identidade conferida no pedido ${r.protocol}.`)}>
                                Conferir identidade
                              </Button>
                            )}
                            {nextStatuses(r.status).map((to) => (
                              <Button key={to} variant={to === 'recusado' ? 'ghost' : 'secondary'} onClick={() => step(r, to)}>
                                {to === 'atendido' ? 'Atender' : to === 'recusado' ? 'Recusar' : to === 'em_analise' ? 'Analisar' : 'Aguardar titular'}
                              </Button>
                            ))}
                          </div>
                        )}
                        <details className="prv-details">
                          <summary>Trilha ({r.trail.length})</summary>
                          <ol className="prv-trail">
                            {r.trail.map((t, i) => (
                              <li key={i}>
                                {fmtDateTime(t.at)}: {t.action}. {t.note}
                                {t.hash && <div className="prv-hash">hash {t.hash}</div>}
                              </li>
                            ))}
                          </ol>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog
        open={!!closing}
        title={closing?.to === 'recusado' ? 'Recusar pedido' : 'Atender pedido'}
        onClose={closeDialog}
        footer={<ConfirmFooter onCancel={closeDialog} onConfirm={confirmClose} confirmLabel={closing?.to === 'recusado' ? 'Recusar com justificativa' : 'Confirmar atendimento'} />}
      >
        {closing && (
          <div className="app-stack">
            <FeedbackNotice feedback={feedback} />
            <p>
              Pedido <span className="app-mono">{closing.req.protocol}</span> ({TYPE_LABEL[closing.req.type]}). Ação de {me.name}, registrada na trilha.
            </p>
            {closing.to === 'atendido' && closing.req.type === 'eliminacao' && (
              <>
                <Notice tone="warning">Atender anonimiza o titular neste registro e nos consentimentos. A trilha de auditoria não é apagada. Antes, confirme que não há obrigação de guarda nem litígio.</Notice>
                {priv.legalHold.active && <Notice tone="danger" live>Bloqueio legal ativo: a eliminação será recusada pelo sistema.</Notice>}
                <label className="prv-check">
                  <input type="checkbox" checked={noImpediment} onChange={(e) => setNoImpediment(e.target.checked)} />
                  <span>Conferi que não há impedimento de guarda para este titular</span>
                </label>
              </>
            )}
            <Field label={closing.to === 'recusado' ? 'Justificativa da recusa (obrigatória, sem CPF)' : 'Observação (opcional, sem CPF)'}>
              {(id) => <textarea id={id} className="app-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </div>
        )}
      </Dialog>
    </>
  );
}
