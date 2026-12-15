import { useState, type FormEvent } from 'react';
import { Button } from '../../../components';
import { createCase } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { navigate } from '../../router';
import { Field, Notice, PageHeader, Card } from '../../ui/kit';
import { resolveTemplateChoice, responsibleCandidates, suggestTitle } from './logic';
import './casos.css';

/**
 * TLA-ADV-010 Novo caso. O TIPO DE CASO vem do que a plataforma habilitou para o escritório:
 * um só = fixo (a tela não pergunta); vários = a pessoa escolhe. Não há classificação automática por IA.
 */
export function NovoCaso() {
  const { state, me, act } = useApp();
  const choice = resolveTemplateChoice(state);
  const lawyers = responsibleCandidates(state);
  const [clientId, setClientId] = useState('');
  const [chosenId, setChosenId] = useState('');
  const [responsibleId, setResponsibleId] = useState(me.role === 'adv' ? me.id : (lawyers[0]?.id ?? ''));
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const template = choice.mode === 'fixed' ? choice.template : choice.mode === 'choose' ? choice.options.find((t) => t.id === chosenId) : undefined;
  const client = state.clients.find((c) => c.id === clientId);
  const shownTitle = title ?? suggestTitle(template, client);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!template) {
      setError('Escolha o tipo de caso.');
      return;
    }
    setBusy(true);
    const r = act((s, ctx) => createCase(s, { title: shownTitle, clientId, templateId: template.id, responsibleId, at: ctx.at, byId: ctx.byId }));
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    navigate(`/casos/${r.value.id}?aba=solicitacoes&novo=1`);
  };

  if (choice.mode === 'none') {
    return (
      <>
        <PageHeader title="Novo caso" />
        <Notice tone="warning">Nenhum tipo de caso está habilitado para o escritório. Os tipos são definidos pela plataforma na implantação; fale com o suporte para habilitar.</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Novo caso" subtitle="Três passos: cliente, tipo de caso e responsável. A solicitação de documentos nasce do checklist do tipo escolhido." />
      <form className="cs-wizard app-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <Notice tone="danger" live>
            {error}
          </Notice>
        )}
        <Card>
          <div className="cs-step">
            <h2 className="app-h2">
              <span className="cs-step__n" aria-hidden="true">
                1
              </span>
              Cliente
            </h2>
            <Field label="Cliente" hint="CPF aparece sempre mascarado.">
              {(id) => (
                <select id={id} className="app-select" required value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  <option value="">Escolha o cliente</option>
                  {state.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (CPF {c.cpfMasked})
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        </Card>
        <Card>
          <div className="cs-step">
            <h2 className="app-h2">
              <span className="cs-step__n" aria-hidden="true">
                2
              </span>
              Tipo de caso
            </h2>
            {choice.mode === 'fixed' ? (
              <>
                <p className="cs-fixed">Tipo de caso: {choice.template.name}</p>
                <p className="app-sub">{choice.template.description} Este é o único tipo habilitado para o escritório.</p>
              </>
            ) : (
              <Field label="Tipo de caso" hint="Tipos habilitados para o escritório. A escolha é sua; o sistema não classifica o caso por conta própria.">
                {(id) => (
                  <select id={id} className="app-select" required value={chosenId} onChange={(e) => setChosenId(e.target.value)}>
                    <option value="">Escolha o tipo de caso</option>
                    {choice.options.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
            {template && choice.mode === 'choose' && <p className="app-sub">{template.description}</p>}
          </div>
        </Card>
        <Card>
          <div className="cs-step">
            <h2 className="app-h2">
              <span className="cs-step__n" aria-hidden="true">
                3
              </span>
              Responsável e título
            </h2>
            <Field label="Advogado responsável">
              {(id) => (
                <select id={id} className="app-select" required value={responsibleId} onChange={(e) => setResponsibleId(e.target.value)}>
                  {lawyers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Título do caso" hint="Sugerido a partir do tipo e do cliente; edite se quiser.">
              {(id) => <input id={id} className="app-input" value={shownTitle} onChange={(e) => setTitle(e.target.value)} />}
            </Field>
          </div>
        </Card>
        <div className="app-actions">
          <Button type="submit" loading={busy} disabled={!clientId || !template || !responsibleId}>
            Criar caso
          </Button>
          <Button variant="secondary" onClick={() => navigate('/carteira')}>
            Cancelar
          </Button>
        </div>
        {(!clientId || !template) && (
          <p className="app-hint" id="cs-why">
            Para criar, escolha o cliente{choice.mode === 'choose' ? ' e o tipo de caso' : ''}.
          </p>
        )}
      </form>
    </>
  );
}
