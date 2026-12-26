import { useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, fmtDate, fmtDateTime } from '../../../components';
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
  summarize,
  verifyIdentity,
  type Channel,
  type DsrRequest,
  type RequestStatus,
  type RequestType,
} from './logic';
import { DeadlineTag, FeedbackNotice, Fold, HowItWorks, Kpi, Kpis, MinutaNotice, Tag, useFeedback } from './ui';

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
  const [formOpen, setFormOpen] = useState(false);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | RequestType>('');
  const formRef = useRef<HTMLDivElement>(null);
  const now = new Date().toISOString();
  const handlers = state.members.filter((m) => m.active && (m.role === 'adm' || m.role === 'adv'));
  const nameOf = (id: string | null) => (id ? (state.members.find((m) => m.id === id)?.name ?? id) : null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (report(run((s, c) => openRequest(s, { type, titularName: name, cpf, channel, actor: c.actor, at: c.at })), `Pedido registrado. Prazo de ${DSR_DAYS} dias contado a partir de agora.`)) {
      setName('');
      setCpf('');
      setFormOpen(false);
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

  const openForm = () => {
    setFormOpen(true);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: 'center' });
      formRef.current?.querySelector<HTMLElement>('select, input')?.focus();
    });
  };

  const isOpen = (r: DsrRequest) => r.status !== 'atendido' && r.status !== 'recusado';
  const needle = q.trim().toLowerCase();
  const visible = priv.requests.filter((r) => (!typeFilter || r.type === typeFilter) && (!needle || r.protocol.toLowerCase().includes(needle) || r.titularName.toLowerCase().includes(needle)));
  // O que vence primeiro fica no topo; encerrados vão para um grupo recolhido.
  const openList = visible.filter(isOpen).sort((x, y) => x.dueAt.localeCompare(y.dueAt));
  const closedList = visible.filter((r) => !isOpen(r)).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
  const sum = summarize(priv, now);

  const table = (rows: DsrRequest[], caption: string) => (
    <div className="prv-wrap">
      <table className="app-table prv-table">
        <caption className="app-muted">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Pedido</th>
            <th scope="col">Titular</th>
            <th scope="col">Prazo</th>
            <th scope="col">Estado e responsável</th>
            <th scope="col">Ações e trilha</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const d = requestDeadline(r, now);
            const open = isOpen(r);
            const hashes = requestHashes(r);
            return (
              <tr key={r.id}>
                <td>
                  <strong>{TYPE_LABEL[r.type]}</strong>
                  <span className="prv-cell-sub app-mono">{r.protocol}</span>
                  <span className="prv-cell-sub">Recebido em {fmtDate(r.receivedAt)}</span>
                </td>
                <td>
                  {r.anonymized ? <Tag tone="muted">anonimizado</Tag> : r.titularName}
                  <span className="prv-cell-sub app-mono">{r.cpfMasked}</span>
                  {r.anonymized && hashes.length > 0 && <span className="prv-hash">hash mantido: {hashes[hashes.length - 1]}</span>}
                </td>
                <td>
                  <DeadlineTag state={d.state} label={d.label} />
                  <span className="prv-cell-sub">Vence em {fmtDate(r.dueAt)}</span>
                </td>
                <td>
                  <div className="prv-cell-actions">
                    <Tag>{STATUS_LABEL[r.status]}</Tag>
                    {open ? (
                      <>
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
                        <span className="prv-cell-sub">{r.identityVerified ? 'Identidade conferida' : 'Identidade não conferida'}</span>
                      </>
                    ) : (
                      <span className="prv-cell-sub">{nameOf(r.responsibleId) ?? 'Sem responsável'}</span>
                    )}
                  </div>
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
  );

  return (
    <div className="prv-page">
      <PageHeader title="Pedidos de titulares" subtitle={`Prazo sugerido de ${DSR_DAYS} dias, contado e exibido. O que vence primeiro fica no topo.`} actions={<Button onClick={openForm}>Registrar pedido</Button>} />
      <MinutaNotice />
      {!closing && <FeedbackNotice feedback={feedback} />}

      <Kpis label="Resumo dos pedidos">
        <Kpi label="Abertos" value={sum.openRequests} />
        <Kpi label="Vencidos" value={sum.overdueRequests} alert={sum.overdueRequests > 0} />
        <Kpi label="Sem responsável" value={sum.unassigned} alert={sum.unassigned > 0} />
      </Kpis>

      <div ref={formRef}>
        <Fold title="Registrar pedido" open={formOpen} onOpenChange={setFormOpen}>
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
        </Fold>
      </div>

      <Card title={`Fila de pedidos (${priv.requests.length})`}>
        <HowItWorks>
          <p>O atendimento é feito por pessoa. A IA não atende, decide nem responde pedidos de titulares (RI-1).</p>
          <p>Eliminar anonimiza os dados do titular, mas a trilha de auditoria é preservada (RI-5): aparece "anonimizado" e o hash é mantido. O CPF é guardado só mascarado.</p>
        </HowItWorks>
        {priv.requests.length === 0 ? (
          <EmptyState title="Nenhum pedido registrado." hint="O prazo começa a contar no registro." action={<Button onClick={openForm}>Registrar o primeiro pedido</Button>} />
        ) : (
          <>
            <div className="prv-filters" role="search" aria-label="Filtrar pedidos">
              <Field label="Buscar por protocolo ou titular">{(id) => <input id={id} className="app-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />}</Field>
              <Field label="Tipo de pedido">
                {(id) => (
                  <select id={id} className="app-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as '' | RequestType)}>
                    <option value="">Todos os tipos</option>
                    {(Object.keys(TYPE_LABEL) as RequestType[]).map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            {openList.length > 0 ? table(openList, 'Pedidos em aberto, do que vence primeiro ao que vence depois') : <EmptyState title="Nenhum pedido em aberto neste filtro." />}
            {closedList.length > 0 && (
              <details className="prv-details">
                <summary>Encerrados ({closedList.length})</summary>
                {table(closedList, 'Pedidos encerrados, com prazo, responsável e trilha')}
              </details>
            )}
          </>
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
    </div>
  );
}
