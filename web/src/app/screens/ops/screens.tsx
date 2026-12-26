import { useId, useState, type ReactNode } from 'react';
import { Button, StatusBadge } from '../../../components';
import { setEnabledTemplates } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { AppState } from '../../domain/types';
import { Link } from '../../router';
import { Card, EmptyState, Field, Notice, PageHeader, fmtDateTime } from '../../../components';
import {
  EMERGENCY_HOURS,
  EMERGENCY_MIN_JUSTIFICATION,
  NO_AI_CLASSIFICATION_NOTE,
  QUEUE_HEALTH_LABEL,
  ROLLOUT,
  effectOfSelection,
  queueHealth,
  queueRows,
  rolloutProgress,
  sameSelection,
  templateRows,
  tenantOverview,
  validateEmergency,
  type EmergencyRequest,
} from './logic';

/** Aviso fixo das telas da plataforma: o operador não vê conteúdo de clientes (doc 09 §11.2). Uma linha. */
function NoContentNote() {
  return <Notice tone="info">Console da plataforma: esta área mostra apenas contagens e saúde. Casos, documentos, campos extraídos e minutas dos escritórios não aparecem aqui.</Notice>;
}

function OpsLinks() {
  return (
    <nav aria-label="Telas da plataforma">
      <ul className="ops-linklist">
        <li><Link to="/plataforma">Console do escritório</Link></li>
        <li><Link to="/plataforma/tipos">Tipos de caso</Link></li>
        <li><Link to="/plataforma/acesso-emergencial">Acesso emergencial</Link></li>
        <li><Link to="/plataforma/implantacao">Implantação</Link></li>
        <li><Link to="/plataforma/filas">Filas</Link></li>
      </ul>
    </nav>
  );
}

function HowItWorks({ title = 'Como funciona', children }: { title?: string; children: ReactNode }) {
  return (
    <details className="ops-how">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

function Kpis({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="ops-kpis" aria-label={label}>
      {children}
    </ul>
  );
}

function Kpi({ label, value, sub, alert }: { label: string; value: ReactNode; sub?: ReactNode; alert?: boolean }) {
  return (
    <li>
      <div className={['ops-kpi', alert && 'ops-kpi--alert'].filter(Boolean).join(' ')}>
        <span className="ops-kpi__value">{value}</span>
        <span className="ops-kpi__label">{label}</span>
        {sub && <span className="ops-kpi__sub">{sub}</span>}
      </div>
    </li>
  );
}

// ---------- TLA-OPS-001 ----------

export function TenantConsoleView({ state }: { state: AppState }) {
  const o = tenantOverview(state);
  const people = o.membersByRole.reduce((n, r) => n + r.count, 0);
  return (
    <div className="ops-page">
      <PageHeader title="Console do escritório" subtitle={`Escritório: ${o.tenantName}`} />
      <NoContentNote />
      <Kpis label="Resumo do escritório">
        <Kpi label="Pessoas ativas" value={people} />
        <Kpi label="Casos no total" value={o.totalCases} />
        <Kpi label="Tipos de caso habilitados" value={`${o.enabledTemplates} de ${o.totalTemplates}`} sub={<Link to="/plataforma/tipos">Definir tipos habilitados</Link>} />
        <Kpi
          label="Trilha de auditoria"
          value={o.auditEvents}
          sub={o.auditBrokenSeq === null ? <StatusBadge tone="success">Cadeia íntegra</StatusBadge> : <StatusBadge tone="danger">{`Cadeia quebrada no evento ${o.auditBrokenSeq}`}</StatusBadge>}
          alert={o.auditBrokenSeq !== null}
        />
      </Kpis>
      <div className="app-grid">
        <Card title="Pessoas por papel">
          <div className="ops-table-wrap">
            <table className="app-table">
              <caption className="app-sub">Pessoas ativas, por papel (sem nomes)</caption>
              <thead>
                <tr>
                  <th scope="col">Papel</th>
                  <th scope="col" className="ops-num">Pessoas</th>
                </tr>
              </thead>
              <tbody>
                {o.membersByRole.map((r) => (
                  <tr key={r.role}>
                    <th scope="row">{r.label}</th>
                    <td className="ops-num">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title={`Casos por estágio (${o.totalCases} no total)`}>
          <div className="ops-table-wrap">
            <table className="app-table">
              <caption className="app-sub">Número de casos em cada estágio (sem títulos nem nomes)</caption>
              <thead>
                <tr>
                  <th scope="col">Estágio</th>
                  <th scope="col" className="ops-num">Casos</th>
                </tr>
              </thead>
              <tbody>
                {o.casesByStage.map((r) => (
                  <tr key={r.stage}>
                    <th scope="row">{r.label}</th>
                    <td className="ops-num">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <HowItWorks title="Sobre o plano e a trilha">
        <p>{o.planText}</p>
        <p>{o.auditEvents} eventos encadeados verificados. A verificação recalcula o encadeamento de hashes. O conteúdo dos eventos não é exibido aqui.</p>
      </HowItWorks>
      <OpsLinks />
    </div>
  );
}

export function TenantConsole() {
  const { state } = useApp();
  return <TenantConsoleView state={state} />;
}

// ---------- tipos de caso do escritório (decisão da fundadora) ----------

export function TemplatesView({
  state,
  selected,
  onToggle,
  onSave,
  error,
  savedMessage,
}: {
  state: AppState;
  selected: string[];
  onToggle: (id: string) => void;
  onSave: () => void;
  error?: string;
  savedMessage?: string;
}) {
  const rows = templateRows(state);
  const reasonId = useId();
  const dirty = !sameSelection(selected, state.tenant.enabledTemplateIds);
  const empty = selected.length === 0;
  const disabledReason = empty ? 'Habilite ao menos um tipo para salvar.' : !dirty ? 'Nenhuma alteração para salvar.' : undefined;
  return (
    <div className="ops-page">
      <PageHeader
        title="Tipos de caso do escritório"
        subtitle={`Quais modelos o escritório pode usar. Escritório: ${state.tenant.name}`}
        actions={
          <div className="ops-headact">
            <Button onClick={onSave} disabled={empty || !dirty} aria-describedby={disabledReason ? reasonId : undefined}>
              Salvar tipos habilitados
            </Button>
            {disabledReason && (
              <span id={reasonId} className="app-hint">
                {disabledReason}
              </span>
            )}
          </div>
        }
      />
      <NoContentNote />
      {error && <Notice tone="danger" live>{error}</Notice>}
      {savedMessage && <Notice tone="success">{savedMessage}</Notice>}
      {rows.length === 0 ? (
        <EmptyState title="Nenhum modelo cadastrado" hint="Cadastre modelos de caso na administração da plataforma para poder habilitá-los." />
      ) : (
        <Card title="Modelos disponíveis">
          <Notice tone={empty ? 'warning' : 'info'}>{effectOfSelection(selected.length)}</Notice>
          <div className="ops-table-wrap">
            <table className="app-table">
              <caption className="app-sub">Marque os tipos que o escritório poderá usar</caption>
              <thead>
                <tr>
                  <th scope="col">Habilitar</th>
                  <th scope="col">Modelo</th>
                  <th scope="col" className="ops-num">Itens do checklist</th>
                  <th scope="col">Campos esperados</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <label className="ops-checkrow">
                        <input type="checkbox" checked={selected.includes(r.id)} onChange={() => onToggle(r.id)} aria-label={`Habilitar ${r.name}`} />
                        <span>{selected.includes(r.id) ? 'Habilitado' : 'Não habilitado'}</span>
                      </label>
                    </td>
                    <th scope="row">
                      {r.name}
                      <span className="ops-cell-sub">{r.specialty}</span>
                    </th>
                    <td className="ops-num">
                      {r.checklistCount}
                      <span className="ops-cell-sub">{r.requiredCount} obrigatórios</span>
                    </td>
                    <td>{r.expectedFields.length > 0 ? r.expectedFields.join(', ') : 'Nenhum'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <HowItWorks>
            <p>{NO_AI_CLASSIFICATION_NOTE}</p>
          </HowItWorks>
        </Card>
      )}
      <OpsLinks />
    </div>
  );
}

export function Templates() {
  const { state, act } = useApp();
  const [selected, setSelected] = useState<string[]>(state.tenant.enabledTemplateIds);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const onSave = () => {
    setSaved(undefined);
    const r = act((s, ctx) => setEnabledTemplates(s, { templateIds: selected, byId: ctx.byId, at: ctx.at }));
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(undefined);
    setSaved(`Tipos habilitados salvos: ${selected.length}. A alteração foi registrada na trilha de auditoria.`);
  };
  return (
    <TemplatesView
      state={state}
      selected={selected}
      onToggle={(id) => {
        setSaved(undefined);
        setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
      }}
      onSave={onSave}
      {...(error !== undefined && { error })}
      {...(saved !== undefined && { savedMessage: saved })}
    />
  );
}

// ---------- TLA-OPS-002 ----------

export function EmergencyView({
  tenantName,
  requests,
  onSubmit,
}: {
  tenantName: string;
  requests: EmergencyRequest[];
  onSubmit: (justification: string, hours: number) => string | null;
}) {
  const [justification, setJustification] = useState('');
  const [hours, setHours] = useState<number>(EMERGENCY_HOURS[0]);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);
  const submit = () => {
    const e = onSubmit(justification, hours);
    if (e) {
      setError(e);
      setDone(false);
      return;
    }
    setError(undefined);
    setDone(true);
    setJustification('');
  };
  return (
    <div className="ops-page">
      <PageHeader title="Acesso emergencial auditado" subtitle={`Pedido excepcional, com prazo limitado. Escritório: ${tenantName}`} />
      <Notice tone="warning">Pedido excepcional: exige justificativa e tem prazo limitado. O escritório será notificado do pedido e a trilha de auditoria o registra.</Notice>
      <Card title="Novo pedido">
        <Field label="Justificativa (obrigatória)" hint={`Mínimo de ${EMERGENCY_MIN_JUSTIFICATION} caracteres. Não escreva dados de clientes.`} {...(error !== undefined && { error })}>
          {(id) => <textarea id={id} className="app-textarea" value={justification} onChange={(e) => setJustification(e.target.value)} aria-invalid={error ? true : undefined} />}
        </Field>
        <Field label="Prazo do acesso">
          {(id) => (
            <select id={id} className="app-select" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {EMERGENCY_HOURS.map((h) => (
                <option key={h} value={h}>
                  {h === 1 ? '1 hora' : `${h} horas`}
                </option>
              ))}
            </select>
          )}
        </Field>
        {done && <Notice tone="success">Pedido registrado na lista abaixo. O escritório será notificado (simulado nesta demonstração).</Notice>}
        <div className="app-row">
          <Button onClick={submit}>Registrar pedido de acesso</Button>
        </div>
        <HowItWorks>
          <p>Nesta demonstração o pedido só é registrado numa lista local: nenhum conteúdo de cliente é exibido.</p>
        </HowItWorks>
      </Card>
      <Card title="Pedidos desta sessão">
        {requests.length === 0 ? (
          <EmptyState title="Nenhum pedido registrado" hint="Os pedidos feitos nesta sessão aparecem aqui, com a justificativa e o prazo." />
        ) : (
          <div className="ops-table-wrap">
            <table className="app-table">
              <caption className="app-sub">Pedidos de acesso emergencial desta sessão</caption>
              <thead>
                <tr>
                  <th scope="col">Registrado em</th>
                  <th scope="col">Prazo</th>
                  <th scope="col">Justificativa</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtDateTime(r.at)}</td>
                    <td>{r.hours === 1 ? '1 hora' : `${r.hours} horas`}</td>
                    <td>{r.justification}</td>
                    <td>
                      <StatusBadge tone="info">Escritório notificado (simulado)</StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <OpsLinks />
    </div>
  );
}

export function Emergency() {
  const { state } = useApp();
  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  return (
    <EmergencyView
      tenantName={state.tenant.name}
      requests={requests}
      onSubmit={(justification, hours) => {
        const e = validateEmergency(justification, hours);
        if (e) return e;
        setRequests((cur) => [{ id: `emerg_${cur.length + 1}`, at: new Date().toISOString(), justification: justification.trim(), hours }, ...cur]);
        return null;
      }}
    />
  );
}

// ---------- TLA-OPS-006 ----------

export function RolloutView({ done, onToggle }: { done: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const p = rolloutProgress(done);
  return (
    <div className="ops-page">
      <PageHeader title="Checklist de implantação e go-live" subtitle="Roteiro de 14 a 21 dias, uma hipótese a medir com os primeiros escritórios." />
      <Kpis label="Progresso da implantação">
        <Kpi label="Concluído" value={`${p.percent}%`} sub={`${p.done} de ${p.total} etapas`} />
        <Kpi label="Faltam" value={p.total - p.done} sub="etapas pendentes" />
      </Kpis>
      <Card title={`Progresso: ${p.done} de ${p.total} etapas (${p.percent}%)`}>
        <div className="app-meter" role="progressbar" aria-label="Progresso da implantação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
          <span style={{ width: `${p.percent}%` }} />
        </div>
        <div className="ops-table-wrap">
          <table className="app-table">
            <caption className="app-sub">Marque cada etapa concluída (estado só nesta tela, sem gravação)</caption>
            <thead>
              <tr>
                <th scope="col">Concluída</th>
                <th scope="col">Etapa</th>
                <th scope="col">Entregável</th>
                <th scope="col">Responsável</th>
              </tr>
            </thead>
            <tbody>
              {ROLLOUT.map((i) => (
                <tr key={i.id}>
                  <td>
                    <label className="ops-checkrow">
                      <input type="checkbox" checked={done.has(i.id)} onChange={() => onToggle(i.id)} aria-label={`Etapa concluída: ${i.step}`} />
                      <span>{done.has(i.id) ? 'Concluída' : 'Pendente'}</span>
                    </label>
                  </td>
                  <th scope="row">
                    {i.step}
                    <span className="ops-cell-sub">{i.days}</span>
                  </th>
                  <td>{i.deliverable}</td>
                  <td>{i.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <OpsLinks />
    </div>
  );
}

export function Rollout() {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  return (
    <RolloutView
      done={done}
      onToggle={(id) =>
        setDone((cur) => {
          const n = new Set(cur);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        })
      }
    />
  );
}

// ---------- TLA-OPS-003 ----------

const HEALTH_ORDER: Record<ReturnType<typeof queueHealth>, number> = { failing: 0, slow: 1, ok: 2 };

export function QueuesView({ tenantName }: { tenantName: string }): ReactNode {
  const rows = [...queueRows(tenantName)].sort((a, b) => HEALTH_ORDER[queueHealth(a)] - HEALTH_ORDER[queueHealth(b)]);
  const waiting = rows.reduce((n, r) => n + r.waiting, 0);
  const failed = rows.reduce((n, r) => n + r.failed, 0);
  const problems = rows.filter((r) => queueHealth(r) !== 'ok').length;
  return (
    <div className="ops-page">
      <PageHeader title="Monitoramento de filas" subtitle="Trabalhos de OCR e de extração por escritório. Estados sintéticos de demonstração." />
      <NoContentNote />
      <Kpis label="Resumo das filas">
        <Kpi label="Aguardando" value={waiting} />
        <Kpi label="Falhas" value={failed} alert={failed > 0} />
        <Kpi label="Filas com atenção" value={problems} sub={`de ${rows.length} filas`} alert={problems > 0} />
      </Kpis>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="Nenhuma fila ativa" hint="Quando houver documentos em processamento, as filas aparecem aqui." />
        ) : (
          <div className="ops-table-wrap" tabIndex={0} role="region" aria-label="Tabela de filas, role para ver todas as colunas">
            <table className="app-table">
              <caption className="app-sub">Contagens por escritório e fila (sem nomes de documentos nem de partes), das que mais precisam de atenção para as normais</caption>
              <thead>
                <tr>
                  <th scope="col">Fila</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="ops-num">Aguardando</th>
                  <th scope="col" className="ops-num">Falhas</th>
                  <th scope="col" className="ops-num">Espera mais antiga (min)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const h = queueHealth(r);
                  return (
                    <tr key={`${r.tenant}-${r.queue}`}>
                      <th scope="row">
                        {r.queue}
                        <span className="ops-cell-sub">{r.tenant}</span>
                      </th>
                      <td>
                        <StatusBadge tone={h === 'ok' ? 'success' : h === 'slow' ? 'warning' : 'danger'}>{QUEUE_HEALTH_LABEL[h]}</StatusBadge>
                      </td>
                      <td className="ops-num">
                        {r.waiting}
                        <span className="ops-cell-sub">{r.running} em execução</span>
                      </td>
                      <td className="ops-num">
                        {r.failed}
                        <span className="ops-cell-sub">{r.deadLetter} na fila de erros</span>
                      </td>
                      <td className="ops-num">{r.oldestWaitMinutes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <OpsLinks />
    </div>
  );
}

export function Queues() {
  const { state } = useApp();
  return <QueuesView tenantName={state.tenant.name} />;
}

