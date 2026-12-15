import { useState, type ReactNode } from 'react';
import { Button, DeadlineBadge } from '../../../components';
import { addInternalDeadline, can, decideDeadline } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { AppState, Deadline } from '../../domain/types';
import { Link } from '../../router';
import { Card, EmptyState, Field, Notice, PageHeader } from '../../ui/kit';
import { agendaItems, badgeKind, candidateItems, groupByDate, internalList, longDate, proceduralList, urgencyOf, type Scope } from './agenda-logic';

const caseLabel = (state: AppState, caseId: string): string => {
  const c = state.cases.find((x) => x.id === caseId);
  return c ? `${c.code} · ${c.title}` : 'Caso não encontrado';
};

function Badge({ d, now }: { d: Deadline; now: string }) {
  return <DeadlineBadge kind={badgeKind(d)} urgency={d.status === 'discarded' ? 'normal' : urgencyOf(d.dueDate, now)} dateLabel={longDate(d.dueDate)} />;
}

function MineFilter({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="pv-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Somente casos sob a minha responsabilidade</span>
    </label>
  );
}

// ---------- TLA-ADV-008 Agenda ----------

export function AgendaView({ state, now, scope, filter }: { state: AppState; now: string; scope: Scope; filter?: ReactNode }) {
  const groups = groupByDate(agendaItems(state, scope));
  const pending = candidateItems(state, scope).length;
  return (
    <>
      <PageHeader title="Agenda" subtitle="Audiências e prazos internos e processuais confirmados, por data." />
      {filter}
      {pending > 0 && (
        <Notice tone="warning">
          {pending === 1 ? '1 candidato a prazo aguarda' : `${pending} candidatos a prazo aguardam`} decisão de uma pessoa e não aparece na agenda até ser confirmado. <Link to="/candidatos">Abrir a caixa de candidatos</Link>
        </Notice>
      )}
      {groups.length === 0 ? (
        <EmptyState title="Nenhum prazo confirmado na agenda" hint="Prazos internos criados pela equipe e prazos processuais confirmados por uma pessoa aparecem aqui. Para criar um prazo interno, use a tela Prazos." action={<Link to="/prazos">Ir para Prazos</Link>} />
      ) : (
        groups.map((g) => (
          <section key={g.date} className="pv-agenda-day" aria-label={longDate(g.date)}>
            <h2 className="app-h2" style={{ textTransform: 'capitalize' }}>{longDate(g.date)}</h2>
            <ul className="pv-list">
              {g.items.map((d) => (
                <li key={d.id} className="pv-item">
                  <p className="pv-item__title">{d.title}</p>
                  <Badge d={d} now={now} />
                  <span className="app-sub">{caseLabel(state, d.caseId)}</span>
                  <span className="app-sub">Origem: {d.source}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

// ---------- TLA-ADV-011 Caixa de candidatos ----------

export function CandidatesView({
  state,
  now,
  scope,
  canAct,
  onDecide,
  error,
  message,
  filter,
}: {
  filter?: ReactNode;
  state: AppState;
  now: string;
  scope: Scope;
  canAct: boolean;
  onDecide: (id: string, decision: 'confirm' | 'discard') => void;
  error?: string;
  message?: string;
}) {
  const items = candidateItems(state, scope);
  return (
    <>
      <PageHeader title="Caixa de candidatos a prazo" subtitle="Andamentos e intimações recebidos por qualquer fonte, para confirmar ou descartar." />
      {filter}
      <Notice tone="info">
        Um candidato nunca vira prazo sozinho. Nenhuma fonte, automática ou não, confirma prazo processual: só uma pessoa confirma, depois de conferir a origem. Enquanto não for confirmado, o candidato não conta como prazo nem aparece na agenda.
      </Notice>
      {error && <Notice tone="danger" live>{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {!canAct && <Notice tone="warning">Seu perfil não confirma nem descarta prazos. Peça a um advogado ou à administração.</Notice>}
      {items.length === 0 ? (
        <EmptyState title="Nenhum candidato a prazo" hint="Quando um andamento ou intimação chegar por qualquer fonte, ele aparece aqui para decisão. Nada a fazer agora." />
      ) : (
        <ul className="pv-list">
          {items.map((d) => (
            <li key={d.id} className="pv-item pv-item--candidate">
              <p className="pv-item__title">{d.title}</p>
              <Badge d={d} now={now} />
              <span className="app-sub">{caseLabel(state, d.caseId)}</span>
              <span className="app-sub">Fonte: {d.source}</span>
              <div className="app-row">
                <Button onClick={() => onDecide(d.id, 'confirm')} disabled={!canAct}>
                  Confirmar como prazo processual
                </Button>
                <Button variant="secondary" onClick={() => onDecide(d.id, 'discard')} disabled={!canAct}>
                  Descartar candidato
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------- TLA-ADM-007 Prazos ----------

function AddInternalForm({ state, onAdd }: { state: AppState; onAdd: (caseId: string, title: string, dueDate: string) => string | null }) {
  const [caseId, setCaseId] = useState(state.cases[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string>();
  if (state.cases.length === 0) return <p className="app-sub">Crie um caso para poder cadastrar prazos internos.</p>;
  return (
    <form
      className="app-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const r = onAdd(caseId, title, due);
        setError(r ?? undefined);
        if (!r) {
          setTitle('');
          setDue('');
        }
      }}
    >
      <div className="pv-form">
        <Field label="Caso">
          {(id) => (
            <select id={id} className="app-select" value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              {state.cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Título do prazo interno">{(id) => <input id={id} className="app-input" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Data">{(id) => <input id={id} type="date" className="app-input" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        <div>
          <Button type="submit">Adicionar prazo interno</Button>
        </div>
      </div>
      {error && <Notice tone="danger" live>{error}</Notice>}
    </form>
  );
}

function DeadlineTable({ state, now, items, caption, empty }: { state: AppState; now: string; items: Deadline[]; caption: string; empty: string }) {
  if (items.length === 0) return <EmptyState title={empty} />;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="app-table">
        <caption className="app-sub">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Prazo</th>
            <th scope="col">Tipo e data</th>
            <th scope="col">Caso</th>
            <th scope="col">Origem</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id}>
              <th scope="row">{d.title}</th>
              <td>
                <Badge d={d} now={now} />
              </td>
              <td>{caseLabel(state, d.caseId)}</td>
              <td>{d.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PrazosView({
  state,
  now,
  scope,
  canAct,
  onlyMine,
  onToggleMine,
  onAdd,
}: {
  state: AppState;
  now: string;
  scope: Scope;
  canAct: boolean;
  onlyMine: boolean;
  onToggleMine: (v: boolean) => void;
  onAdd: (caseId: string, title: string, dueDate: string) => string | null;
}) {
  return (
    <>
      <PageHeader title="Prazos" subtitle="Duas listas separadas: internos (organização do escritório) e processuais (somente confirmados e candidatos)." />
      <MineFilter checked={onlyMine} onChange={onToggleMine} />
      <div className="pv-grid2">
        <Card title="Prazos internos">
          <p className="app-sub">Criados pela equipe para organizar o trabalho. Não são prazos de tribunal.</p>
          <DeadlineTable state={state} now={now} items={internalList(state, scope)} caption="Prazos internos, por data" empty="Nenhum prazo interno" />
          {canAct ? <AddInternalForm state={state} onAdd={onAdd} /> : <Notice tone="warning">Seu perfil não cria prazos.</Notice>}
        </Card>
        <Card title="Prazos processuais">
          <p className="app-sub">
            Só aparecem os confirmados por uma pessoa e os candidatos que aguardam decisão. Candidatos são decididos na <Link to="/candidatos">caixa de candidatos</Link>.
          </p>
          <DeadlineTable state={state} now={now} items={proceduralList(state, scope)} caption="Prazos processuais, por data" empty="Nenhum prazo processual" />
        </Card>
      </div>
    </>
  );
}

// ---------- contêineres ----------

const nowIso = (): string => new Date().toISOString();

export function Agenda() {
  const { state, me } = useApp();
  const [onlyMine, setOnlyMine] = useState(me.role === 'adv');
  return (
    <AgendaView state={state} now={nowIso()} scope={onlyMine ? { onlyResponsibleId: me.id } : {}} filter={<MineFilter checked={onlyMine} onChange={setOnlyMine} />} />
  );
}

export function Candidates() {
  const { state, me, act } = useApp();
  const [onlyMine, setOnlyMine] = useState(me.role === 'adv');
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const onDecide = (id: string, decision: 'confirm' | 'discard') => {
    setMessage(undefined);
    const r = act((s, ctx) => decideDeadline(s, { deadlineId: id, decision, byId: ctx.byId, at: ctx.at }));
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(undefined);
    setMessage(decision === 'confirm' ? 'Prazo processual confirmado por você e registrado na trilha de auditoria.' : 'Candidato descartado e registrado na trilha de auditoria.');
  };
  return (
    <>
      <CandidatesView
        filter={<MineFilter checked={onlyMine} onChange={setOnlyMine} />}
        state={state}
        now={nowIso()}
        scope={onlyMine ? { onlyResponsibleId: me.id } : {}}
        canAct={can(me, 'work_case')}
        onDecide={onDecide}
        {...(error !== undefined && { error })}
        {...(message !== undefined && { message })}
      />
    </>
  );
}

export function Prazos() {
  const { state, me, act } = useApp();
  const [onlyMine, setOnlyMine] = useState(me.role === 'adv');
  return (
    <PrazosView
      state={state}
      now={nowIso()}
      scope={onlyMine ? { onlyResponsibleId: me.id } : {}}
      canAct={can(me, 'work_case')}
      onlyMine={onlyMine}
      onToggleMine={setOnlyMine}
      onAdd={(caseId, title, dueDate) => {
        const r = act((s, ctx) => addInternalDeadline(s, { caseId, title, dueDate, byId: ctx.byId, at: ctx.at }));
        return r.ok ? null : r.message;
      }}
    />
  );
}
