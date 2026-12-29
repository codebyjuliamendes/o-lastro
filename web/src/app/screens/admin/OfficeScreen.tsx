import { useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { updateTenant } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Card, Field, PageHeader } from '../../../components';
import { FeedbackNotice, useFeedback } from './feedback';

const CHANNELS = ['Portal do cliente', 'E-mail', 'WhatsApp'] as const;

export function OfficeScreen() {
  const { state, act } = useApp();
  const { feedback, report, fail } = useFeedback();
  const t = state.tenant;
  const [name, setName] = useState(t.name);
  const [start, setStart] = useState(t.reminderWindow.start);
  const [end, setEnd] = useState(t.reminderWindow.end);
  const [channels, setChannels] = useState<string[]>(['Portal do cliente', 'E-mail']);
  const [errors, setErrors] = useState<{ name?: string; window?: string }>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: { name?: string; window?: string } = {};
    if (!name.trim()) next.name = 'Informe o nome do escritório.';
    if (!start || !end || start >= end) next.window = 'O início da janela precisa ser anterior ao fim.';
    setErrors(next);
    if (next.name || next.window) {
      fail('Corrija os campos indicados antes de salvar.');
      return;
    }
    report(act((s, c) => updateTenant(s, { patch: { name: name.trim(), reminderWindow: { start, end } }, byId: c.byId, at: c.at })), 'Configuração salva. A mudança foi registrada na auditoria.');
  };

  return (
    <>
      <PageHeader title="Configuração do escritório" subtitle="Nome, horário dos lembretes e canais mostrados ao cliente." actions={<Button type="submit" form="adm-office-form">Salvar configuração</Button>} />
      <FeedbackNotice feedback={feedback} />
      <form id="adm-office-form" onSubmit={submit} noValidate className="app-stack">
        <Card title="Dados do escritório">
          <Field label="Nome do escritório" error={errors.name} hint="Os tipos de caso são definidos pela plataforma na implantação e não são editados aqui.">
            {(id) => <input id={id} className="app-input" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={errors.name ? true : undefined} />}
          </Field>
        </Card>

        <Card title="Janela de lembretes (horário comercial)">
          <div className="adm-form">
            <Field label="Início" error={errors.window} hint="Lembretes ao cliente só saem dentro desta janela.">
              {(id) => <input id={id} className="app-input" type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={errors.window ? true : undefined} />}
            </Field>
            <Field label="Fim">{(id) => <input id={id} className="app-input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
          </div>
        </Card>

        <Card title="Canais de contato exibidos ao cliente">
          <fieldset className="app-stack" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="app-label">Canais que o cliente vê no portal</legend>
            {CHANNELS.map((c) => (
              <label key={c} className="adm-check">
                <input type="checkbox" checked={channels.includes(c)} onChange={(e) => setChannels((xs) => (e.target.checked ? [...xs, c] : xs.filter((x) => x !== c)))} />
                <span>{c}</span>
              </label>
            ))}
          </fieldset>
          <p className="app-hint adm-tight">Pré-visualização local: a escolha de canais ainda não é gravada nesta demonstração.</p>
        </Card>
      </form>
    </>
  );
}
