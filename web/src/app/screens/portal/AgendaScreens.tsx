import { useState, type ReactNode } from 'react';
import { Button, DeadlineBadge } from '../../../components';
import { addInternalDeadline, can, decideDeadline } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { AppState, Deadline } from '../../domain/types';
import { Link } from '../../router';
import { Card, Dialog, EmptyState, Field, Notice, PageHeader } from '../../../components';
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

const Kpi = ({ n, label }: { n: number; label: string }) => (
  <div className="pv-kpi">
    <span className="pv-kpi__n">{n}</span>
    <span className="pv-kpi__l">{label}</span>
  </div>
);

// ---------- TLA-ADV-008 Agenda ----------

export function AgendaView({ state, now, scope, filter }: { state: AppState; now: string; scope: Scope; filter?: ReactNode }) {
  const items = agendaItems(state, scope);
  const groups = groupByDate(items);
  const pending = candidateItems(state, scope).length;
  const count = (u: string) => items.filter((d) => urgencyOf(d.dueDate, now) === u).length;
  return (
    <>
      <PageHeader
        title="Agenda"
        subtitle="Audiências e prazos confirmados, por data."
        actions={
          <Link to="/prazos" className="pj-btn pj-btn--primary">
            Novo prazo interno
          </Link>
        }
      />
      <div className="pv-kpis">
        <Kpi n={count('overdue')} label="Vencidos" />
        <Kpi n={count('today')} label="Vencem hoje" />
        <Kpi n={count('soon')} label="Próximos 3 dias" />
      </div>
      {filter && <div className="pv-filter">{filter}</div>}
      {pending > 0 && (
        <Notice tone="warning">
          {pending === 1 ? '1 candidato a prazo aguarda' : `${pending} candidatos a prazo aguardam`} decisão de uma pessoa e não aparece na agenda até ser confirmado. <Link to="/candidatos">Abrir a caixa de candidatos</Link>
        </Notice>
      )}
      {groups.length === 0 ? (
        <EmptyState title="Nenhum prazo confirmado na agenda" hint="Prazos internos e processuais confirmados aparecem aqui." action={<Link to="/prazos">Ir para Prazos</Link>} />
      ) : (
        groups.map((g) => (
          <section key={g.date} className="pv-agenda-day" aria-label={longDate(g.date)}>
            <h2 className="app-h2 pv-day-title">{longDate(g.date)}</h2>
            <ul className="pv-list">
              {g.items.map((d) => (
                <li key={d.id} className="pv-item">
                  <div className="pv-item__row">
                    <p className="pv-item__title">{d.title}</p>
                    <Badge d={d} now={now} />
                  </div>
                  <span className="pv-sub">
                    {caseLabel(state, d.caseId)} · Origem: {d.source}
                  </span>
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
      <PageHeader title="Caixa de candidatos a prazo" subtitle="Andamentos e intimações recebidos, para confirmar ou descartar." />
      <div className="pv-kpis">
        <Kpi n={items.length} label="Aguardando decisão" />
      </div>
      {filter && <div className="pv-filter">{filter}</div>}
      <Notice tone="info">Um candidato nunca vira prazo sozinho: só uma pessoa confirma, depois de conferir a origem. Até lá, ele não conta como prazo nem aparece na agenda.</Notice>
      {error && <Notice tone="danger" live>{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {!canAct && <Notice tone="warning">Seu perfil não confirma nem descarta prazos. Peça a um advogado ou à administração.</Notice>}
      {items.length === 0 ? (
        <EmptyState title="Nenhum candidato a prazo" hint="Quando um andamento ou intimação chegar, ele aparece aqui para decisão." />
      ) : (
        <ul className="pv-list">
          {items.map((d) => (
            <li key={d.id} className="pv-item pv-item--candidate">
              <div className="pv-item__row">
                <p className="pv-item__title">{d.title}</p>
                <Badge d={d} now={now} />
              </div>
              <span className="pv-sub">
                {caseLabel(state, d.caseId)} · Fonte: {d.source}
              </span>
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

function AddInternalForm({ state, onAdd, onDone }: { state: AppState; onAdd: (caseId: string, title: string, dueDate: string) => string | null; onDone: () => void }) {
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
          onDone();
        }
      }}
    >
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
      {error && <Notice tone="danger" live>{error}</Notice>}
      <div className="app-row">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit">Salvar prazo interno</Button>
      </div>
    </form>
  );
}

function DeadlineTable({ state, now, items, caption, empty }: { state: AppState; now: string; items: Deadline[]; caption: string; empty: string }) {
  if (items.length === 0) return <EmptyState title={empty} />;
  return (
    <div className="pv-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="app-table">
        <caption className="app-sub">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Prazo</th>
            <th scope="col">Tipo e data</th>
            <th scope="col">Origem</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id}>
              <th scope="row">
                {d.title}
                <span className="pv-cell-sub">{caseLabel(state, d.caseId)}</span>
              </th>
              <td>
                <Badge d={d} now={now} />
              </td>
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
  const [adding, setAdding] = useState(false);
  const internal = internalList(state, scope);
  const procedural = proceduralList(state, scope);
  return (
    <>
      <PageHeader
        title="Prazos"
        subtitle="Internos (organização do escritório) e processuais (confirmados e candidatos), em listas separadas."
        actions={canAct ? <Button onClick={() => setAdding(true)}>Adicionar prazo interno</Button> : undefined}
      />
      <div className="pv-kpis">
        <Kpi n={internal.length} label="Prazos internos" />
        <Kpi n={procedural.filter((d) => d.status === 'confirmed').length} label="Processuais confirmados" />
        <Kpi n={procedural.filter((d) => d.status === 'candidate').length} label="Candidatos a decidir" />
      </div>
      <div className="pv-filter">
        <MineFilter checked={onlyMine} onChange={onToggleMine} />
        <span className="pv-filter__spacer" />
        <Link to="/candidatos" className="pj-btn pj-btn--ghost">
          Abrir a caixa de candidatos
        </Link>
      </div>
      {!canAct && <Notice tone="warning">Seu perfil não cria prazos.</Notice>}
      <div className="pv-grid2">
        <Card title="Prazos internos">
          <DeadlineTable state={state} now={now} items={internal} caption="Prazos internos, por data" empty="Nenhum prazo interno" />
        </Card>
        <Card title="Prazos processuais">
          <DeadlineTable state={state} now={now} items={procedural} caption="Prazos processuais, por data" empty="Nenhum prazo processual" />
        </Card>
      </div>
      <Dialog open={adding} title="Adicionar prazo interno" onClose={() => setAdding(false)} footer={null}>
        <AddInternalForm state={state} onAdd={onAdd} onDone={() => setAdding(false)} />
      </Dialog>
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
