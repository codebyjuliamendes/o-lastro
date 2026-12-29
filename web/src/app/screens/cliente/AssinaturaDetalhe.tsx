import { useState } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { can } from '../../domain/rules';
import { useSlice } from '../../domain/slice';
import { Link } from '../../router';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../../components';
import {
  MAX_REMINDERS,
  DEMO_LABEL,
  cancelPackage,
  derivePackageState,
  markViewed,
  nextStepForTeam,
  packageHash,
  refuseAs,
  remind,
  sendPackage,
  signAs,
  signerTurn,
  verifyEvidence,
  type Signer,
} from './logic';
import { act, clienteStore } from './store';
import { DemoBanner, PackageBadge, SignerBadge } from './parts';
import './cliente.css';

type Modal = { kind: 'cancel' } | { kind: 'refuse'; signer: Signer } | null;

/** Detalhe do pedido: signatários e ordem, ações da equipe, simulação do que o cliente faria, evidência e trilha. */
export function AssinaturaDetalhe({ packageId }: { packageId: string }) {
  const { state, me } = useApp();
  const slice = useSlice(clienteStore);
  const [modal, setModal] = useState<Modal>(null);
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const p = slice.packages.find((x) => x.id === packageId);
  if (!p)
    return (
      <EmptyState
        title="Pedido não encontrado"
        hint="O link pode estar velho ou o pedido foi removido."
        action={<Link to="/assinaturas">Voltar para Assinaturas</Link>}
      />
    );

  const canWork = can(me, 'work_case');
  const now = new Date().toISOString();
  const st = derivePackageState(p, now);
  const kase = state.cases.find((c) => c.id === p.caseId);
  const client = state.clients.find((c) => c.id === kase?.clientId);
  const closed = st === 'canceled' || st === 'signed' || st === 'refused' || st === 'expired';
  const ev = verifyEvidence(p);

  const run = (r: ReturnType<typeof act>, okText: string) => setMsg(r.ok ? { tone: 'success', text: okText } : { tone: 'danger', text: r.message });
  const audit = (action: string, summary: string) => ({ action, objectId: p.id, summary });

  const closeModal = () => {
    setModal(null);
    setReason('');
    setReasonErr('');
  };
  const confirmModal = () => {
    if (reason.trim().length < 3) {
      setReasonErr('Escreva em poucas palavras o motivo.');
      return;
    }
    if (modal?.kind === 'cancel')
      run(
        act(
          (s, c) => cancelPackage(s, { packageId: p.id, byId: c.byId, at: c.at, reason }),
          audit('signature.canceled', `Pedido de assinatura cancelado: ${reason.trim()}`),
        ),
        'Pedido cancelado.',
      );
    if (modal?.kind === 'refuse') {
      const sg = modal.signer;
      run(
        act(
          (s, c) => refuseAs(s, { packageId: p.id, signerId: sg.id, byId: c.byId, at: c.at, reason }),
          audit('signature.refused', `Recusa registrada (simulada) de ${sg.name}.`),
        ),
        'Recusa registrada.',
      );
    }
    closeModal();
  };

  return (
    <>
      <PageHeader
        title={p.title}
        subtitle={
          <>
            {client?.name ?? 'Cliente'} ({client?.cpfMasked}) · <Link to="/assinaturas">Todas as assinaturas</Link> ·{' '}
            <Link to={`/casos-cliente/${p.caseId}`}>Ver como o cliente</Link>
          </>
        }
        actions={<PackageBadge state={st} />}
      />
      <DemoBanner />
      <div role="status" aria-live="polite">
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
      <Card title="Próximo passo">
        <p className="cl-plain">{nextStepForTeam(p, now)}</p>
        <p className="app-sub">Válido até {fmtDateTime(p.expiresAt)}.</p>
        {canWork && (
          <div className="app-actions">
            {p.state === 'draft' && (
              <Button
                onClick={() =>
                  run(
                    act(
                      (s, c) => sendPackage(s, { packageId: p.id, byId: c.byId, at: c.at }),
                      audit('signature.sent', 'Pedido de assinatura enviado (simulado).'),
                    ),
                    'Pedido enviado (simulado).',
                  )
                }
              >
                Enviar pedido ao cliente
              </Button>
            )}
            {!closed && p.state !== 'draft' && (
              <Button variant="secondary" onClick={() => setModal({ kind: 'cancel' })}>
                Cancelar pedido
              </Button>
            )}
            {p.state === 'draft' && (
              <Button variant="secondary" onClick={() => setModal({ kind: 'cancel' })}>
                Descartar rascunho
              </Button>
            )}
          </div>
        )}
      </Card>
      <Card title="Documentos">
        <ul className="cl-list">
          {p.docs.map((d) => (
            <li key={d.id}>
              <strong>{d.title}</strong>
              <details className="cl-inline">
                <summary>Resumo digital</summary>
                <span className="app-mono app-sub">{d.hash}</span>
              </details>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Quem assina, em que ordem">
        <ol className="cl-list">
          {[...p.signers]
            .sort((a, b) => a.order - b.order)
            .map((s) => {
              const turn = signerTurn(p, s.id);
              const live = !closed && p.state !== 'draft' && s.state !== 'signed' && s.state !== 'refused';
              return (
                <li key={s.id} className="cl-signer">
                  <div className="cl-signer__main">
                    <strong>
                      {s.order}. {s.name}
                    </strong>
                    <span className="app-sub">
                      {s.role === 'client' ? 'Cliente' : 'Advogado responsável'} · {s.emailMasked}
                    </span>
                    {s.lastReminderAt && (
                      <span className="app-sub">
                        Lembretes: {s.remindersSent} de {MAX_REMINDERS}. Último em {fmtDateTime(s.lastReminderAt)}.
                      </span>
                    )}
                    {s.refusedReason && <span className="app-error">Motivo da recusa: {s.refusedReason}</span>}
                  </div>
                  <SignerBadge state={s.state} />
                  {canWork && live && turn && (
                    <div className="cl-signer__acts" role="group" aria-label={`Ações para ${s.name}`}>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          run(
                            act(
                              (sl, c) => remind(sl, { packageId: p.id, signerId: s.id, byId: c.byId, at: c.at }),
                              audit('signature.reminded', `Lembrete de assinatura para ${s.name} (simulado).`),
                            ),
                            'Lembrete enviado (simulado).',
                          )
                        }
                      >
                        Enviar lembrete
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          run(
                            act(
                              (sl, c) => markViewed(sl, { packageId: p.id, signerId: s.id, byId: c.byId, at: c.at }),
                              audit('signature.viewed', `Visualização registrada (simulada) de ${s.name}.`),
                            ),
                            'Visualização registrada.',
                          )
                        }
                      >
                        Simular: abriu os documentos
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          run(
                            act(
                              (sl, c) => signAs(sl, { packageId: p.id, signerId: s.id, byId: c.byId, at: c.at }),
                              audit('signature.signed', `Assinatura registrada (simulada) de ${s.name}.`),
                            ),
                            'Assinatura registrada (simulada).',
                          )
                        }
                      >
                        Simular: assinou
                      </Button>
                      <Button variant="ghost" onClick={() => setModal({ kind: 'refuse', signer: s })}>
                        Simular: recusou
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
        </ol>
        <p className="app-hint">Os botões "Simular" fazem o papel do cliente só na demonstração e ficam na trilha.</p>
      </Card>
      <details className="cl-more" open={Boolean(p.evidenceHash) || !ev.ok}>
        <summary>Comprovante</summary>
        <Card tone={ev.ok ? undefined : 'danger'}>
          {p.evidenceHash ? (
            <dl className="cs-facts">
              <div>
                <dt>Concluído em</dt>
                <dd>{p.completedAt && fmtDateTime(p.completedAt)}</dd>
              </div>
              <div>
                <dt>Resumo digital do pacote</dt>
                <dd className="app-mono">{packageHash(p)}</dd>
              </div>
              <div>
                <dt>Resumo digital do comprovante</dt>
                <dd className="app-mono">{p.evidenceHash}</dd>
              </div>
              <div>
                <dt>Conferência</dt>
                <dd>{ev.ok ? 'Os resumos conferem com o que foi assinado.' : ev.problems.join(' ')}</dd>
              </div>
            </dl>
          ) : (
            <p className="app-sub">
              O comprovante aparece quando todos assinarem. Cada assinatura guarda data, hora, versão do texto e resumo digital do pacote.
            </p>
          )}
          <ul className="cl-list">
            {p.signers
              .filter((s) => s.evidence)
              .map((s) => (
                <li key={s.id} className="app-sub">
                  {s.name}: assinou em {fmtDateTime(s.evidence!.at)} · {s.evidence!.method.replace('_', ' ')} · texto {s.evidence!.textVersion}
                </li>
              ))}
          </ul>
          <p className="app-hint">{DEMO_LABEL}. O resumo é de demonstração; o produto real usa SHA-256 e o relatório do provedor.</p>
        </Card>
      </details>
      <details className="cl-more">
        <summary>Histórico ({p.events.length})</summary>
        <Card>
          <ol className="cl-timeline">
            {[...p.events].reverse().map((e, n) => (
              <li key={`${e.at}-${n}`}>
                <time dateTime={e.at}>{fmtDateTime(e.at)}</time>
                {e.text}
              </li>
            ))}
          </ol>
        </Card>
      </details>

      <Dialog
        open={modal !== null}
        onClose={closeModal}
        title={modal?.kind === 'cancel' ? (p.state === 'draft' ? 'Descartar este rascunho?' : 'Cancelar este pedido?') : 'Registrar recusa?'}
        footer={
          <ConfirmFooter onCancel={closeModal} onConfirm={confirmModal} confirmLabel={modal?.kind === 'cancel' ? 'Cancelar pedido' : 'Registrar recusa'} />
        }
      >
        <p>
          {modal?.kind === 'cancel'
            ? 'Ninguém mais poderá assinar. Isso não pode ser desfeito; para tentar de novo, crie um novo pedido.'
            : 'O pedido para de andar. A equipe precisará falar com o cliente.'}
        </p>
        <Field label="Motivo" error={reasonErr}>
          {(id) => (
            <textarea
              id={id}
              className="app-textarea"
              rows={3}
              value={reason}
              aria-invalid={reasonErr ? true : undefined}
              onChange={(e) => (setReason(e.target.value), setReasonErr(''))}
            />
          )}
        </Field>
      </Dialog>
    </>
  );
}
