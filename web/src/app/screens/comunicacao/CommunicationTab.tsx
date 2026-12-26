import { useState } from 'react';
import { Button, Icon, StatusBadge } from '../../../components';
import { getCase } from '../../domain/rules';
import { auditVia, useSlice } from '../../domain/slice';
import { useApp } from '../../domain/store';
import { Card, ConfirmFooter, Dialog, EmptyState, Field, Notice, fmtDateTime } from '../../../components';
import {
  CHANNEL_LABEL,
  MODELS,
  caseHistory,
  commStore,
  enabledChannels,
  reminderQueue,
  renderModel,
  sendMessage,
  varsFor,
  type Channel,
  type MessageKind,
} from './logic';
import './comunicacao.css';

const FREE = 'free';

/** Histórico de mensagens de um caso (tabela acessível). Reaproveitada pela central. */
export function MessageTable({ messages, showCase }: { messages: ReturnType<typeof caseHistory>; showCase?: (caseId: string) => string }) {
  const { state } = useApp();
  const who = (id: string): string => state.members.find((m) => m.id === id)?.name ?? id;
  return (
    <div className="com-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
      <table className="app-table">
        <caption className="app-hint">Mensagens ao cliente, da mais recente para a mais antiga</caption>
        <thead>
          <tr>
            <th scope="col">Quando</th>
            {showCase && <th scope="col">Caso</th>}
            <th scope="col">Mensagem</th>
            <th scope="col">Estado</th>
          </tr>
        </thead>
        <tbody>
          {messages.map((m) => (
            <tr key={m.id}>
              <th scope="row">{fmtDateTime(m.at)}</th>
              {showCase && <td>{showCase(m.caseId)}</td>}
              <td className="com-body">
                {m.body}
                <div className="app-hint">
                  {CHANNEL_LABEL[m.channel]} · {m.kind === 'reminder' ? 'Lembrete' : 'Mensagem'} · enviada por {who(m.byId)}
                </div>
              </td>
              <td>
                <StatusBadge tone="neutral">Simulado</StatusBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Aba "Comunicação" do caso (TLA-ADV-003 / REQ-WA-045). A frente de casos plugue: <CommunicationTab caseId={id} />. */
export function CommunicationTab({ caseId }: { caseId: string }) {
  const { state, me } = useApp();
  const comm = useSlice(commStore);
  const c = getCase(state, caseId);
  const channels = enabledChannels(state.tenant);
  const [channel, setChannel] = useState<Channel | ''>('');
  const [modelId, setModelId] = useState<string>('mod_solicitacao');
  const [text, setText] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [compose, setCompose] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  if (!c) return <EmptyState title="Caso não encontrado" hint="Volte à carteira e abra o caso de novo." />;
  const active: Channel | '' = channel && channels.includes(channel) ? channel : (channels[0] ?? '');
  const isFree = modelId === FREE;
  const model = MODELS.find((m) => m.id === modelId);
  const kind: MessageKind = model?.kind ?? 'message';
  const vars = varsFor(state, caseId);
  const rendered = model ? renderModel(model, vars) : null;
  const history = caseHistory(comm, caseId);
  const pending = reminderQueue(state, comm, new Date().toISOString()).find((x) => x.caseId === caseId);

  const pickChannel = (v: Channel): void => {
    setChannel(v);
    if (v === 'whatsapp' && modelId === FREE) setModelId('mod_solicitacao');
  };

  const send = (): void => {
    setConfirm(false);
    if (!active) return;
    const at = new Date().toISOString();
    const r = sendMessage(comm, state, {
      caseId,
      channel: active,
      modelId: isFree ? undefined : modelId,
      text: isFree ? text : undefined,
      kind,
      byId: me.id,
      at,
    });
    if (r.result.ok) {
      commStore.set(r.comm);
      auditVia({
        action: 'comm.message_simulated',
        objectType: 'message',
        objectId: r.result.value.id,
        summary: `Envio simulado (${kind === 'reminder' ? 'lembrete' : 'mensagem'}) por ${CHANNEL_LABEL[active]} no caso ${c.code}`,
      });
      setFeedback({ tone: 'success', text: 'Envio simulado registrado no histórico. Nada foi enviado de verdade.' });
      if (isFree) setText('');
      setCompose(false);
    } else {
      setFeedback({ tone: 'danger', text: r.result.message });
    }
  };

  const prepareReminder = (): void => {
    setModelId('mod_lembrete');
    setFeedback(null);
    setCompose(true);
  };

  return (
    <div className="com-stack">
      <div className="com-bar">
        <p className="app-sub com-bar__text">
          Demonstração: nada é enviado de verdade. Cada envio fica registrado como simulado, com a pessoa responsável. A IA não envia mensagens.
        </p>
        <Button onClick={() => setCompose((v) => !v)} aria-expanded={compose} aria-controls="com-compose">
          {compose ? 'Fechar' : 'Nova mensagem'}
        </Button>
      </div>
      <div aria-live="polite">
        {feedback && (
          <Notice tone={feedback.tone} live={feedback.tone === 'danger'}>
            {feedback.text}
          </Notice>
        )}
      </div>
      {pending && (
        <div className="com-reminder">
          <span className="com-reminder__text">
            <Icon name="doc" />
            <span>
              Faltam {pending.pendingNames.length} documento(s) para o prazo de {fmtDateTime(pending.dueAt).slice(0, 10)}: {pending.pendingNames.join(', ')}.
            </span>
          </span>
          {pending.remindedToday ? (
            <StatusBadge tone="success">Lembrete de hoje registrado</StatusBadge>
          ) : (
            <Button variant="secondary" onClick={prepareReminder}>
              Preparar lembrete
            </Button>
          )}
        </div>
      )}
      <section id="com-compose" hidden={!compose} aria-label="Nova mensagem">
        <Card title="Nova mensagem">
          {channels.length === 0 ? (
            <EmptyState
              title="Nenhum canal de contato habilitado"
              hint="O administrador habilita e-mail, telefone ou WhatsApp na configuração do escritório."
            />
          ) : (
            <div className="com-stack">
              <div className="com-two">
                <Field label="Canal">
                  {(id) => (
                    <select id={id} className="app-select" value={active} onChange={(e) => pickChannel(e.target.value as Channel)}>
                      {channels.map((ch) => (
                        <option key={ch} value={ch}>
                          {CHANNEL_LABEL[ch]}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Modelo" hint={active === 'whatsapp' ? 'No WhatsApp só saem modelos aprovados.' : undefined}>
                  {(id) => (
                    <select id={id} className="app-select" value={modelId} onChange={(e) => setModelId(e.target.value)}>
                      {MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                      {active !== 'whatsapp' && <option value={FREE}>Texto livre</option>}
                    </select>
                  )}
                </Field>
              </div>
              {isFree ? (
                <Field label="Mensagem" hint="Escreva em linguagem simples. Não prometa resultado nem cite aprovação da OAB.">
                  {(id) => <textarea id={id} className="app-textarea" value={text} onChange={(e) => setText(e.target.value)} />}
                </Field>
              ) : rendered && rendered.ok ? (
                <div>
                  <p className="app-label">Prévia</p>
                  <p className="com-preview">{rendered.text}</p>
                </div>
              ) : (
                <Notice tone="warning">
                  Faltam dados para preencher este modelo: {rendered && !rendered.ok ? rendered.missing.join(', ') : ''}. Use outro modelo ou texto livre.
                </Notice>
              )}
              <div className="app-actions">
                <Button onClick={() => setConfirm(true)} disabled={!active || (!isFree && !(rendered && rendered.ok)) || (isFree && !text.trim())}>
                  Registrar envio simulado
                </Button>
              </div>
            </div>
          )}
        </Card>
      </section>
      <Card title="Conversas com o cliente">
        {history.length === 0 ? (
          <EmptyState title="Nenhuma mensagem enviada neste caso" hint="Use Nova mensagem para registrar o primeiro envio." />
        ) : (
          <MessageTable messages={history} />
        )}
      </Card>
      <Dialog
        open={confirm}
        title="Registrar envio simulado"
        onClose={() => setConfirm(false)}
        footer={<ConfirmFooter onCancel={() => setConfirm(false)} onConfirm={send} confirmLabel="Registrar envio simulado" />}
      >
        <p>
          O envio por {active ? CHANNEL_LABEL[active] : 'canal'} será registrado no histórico e na trilha de auditoria em seu nome. Nada será enviado de
          verdade.
        </p>
      </Dialog>
    </div>
  );
}
