import { useMemo, useRef, useState } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { can } from '../../domain/rules';
import { useSlice } from '../../domain/slice';
import { Link } from '../../router';
import { Card, EmptyState, Field, Notice, PageHeader, Tabs, fmtDateTime } from '../../../components';
import { DOC_KINDS, PACKAGE_LABEL, createPackage, derivePackageState, validateCreate, type DocKind, type PackageState } from './logic';
import { act, clienteStore } from './store';
import { DemoBanner, PackageBadge } from './parts';
import './cliente.css';

type Filter = 'all' | PackageState;
type Touched = Partial<Record<'caseId' | 'title' | 'kinds', boolean>>;

/** TLA-CLI-010 / TLA-ADV-003: pacotes de assinatura (simulado). */
export function Assinaturas() {
  const { state, me } = useApp();
  const slice = useSlice(clienteStore);
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const canWork = can(me, 'work_case');
  const now = new Date().toISOString();
  const rows = useMemo(() => slice.packages.map((p) => ({ p, st: derivePackageState(p, now) })).reverse(), [slice, now]);
  const counts = (s: PackageState) => rows.filter((r) => r.st === s).length;
  const shown = rows.filter((r) => filter === 'all' || r.st === filter);
  const tabs: { id: Filter; label: string; badge?: number }[] = [
    { id: 'all', label: 'Todos', badge: rows.length },
    { id: 'draft', label: PACKAGE_LABEL.draft, badge: counts('draft') },
    { id: 'sent', label: 'Aguardando', badge: counts('sent') + counts('viewed') + counts('partial') },
    { id: 'signed', label: PACKAGE_LABEL.signed, badge: counts('signed') },
    { id: 'refused', label: 'Com problema', badge: counts('refused') + counts('expired') },
  ];
  const list = filter === 'sent' ? rows.filter((r) => ['sent', 'viewed', 'partial'].includes(r.st)) : filter === 'refused' ? rows.filter((r) => ['refused', 'expired'].includes(r.st)) : shown;

  return (
    <>
      <PageHeader
        title="Assinaturas"
        subtitle="Contratos, procurações e declarações para o cliente assinar."
        actions={canWork && <Button onClick={() => setCreating(true)}>Criar pedido de assinatura</Button>}
      />
      <DemoBanner />
      {creating && <NovoPacote onDone={() => setCreating(false)} />}
      <Tabs label="Filtrar pedidos por situação" tabs={tabs} value={filter} onChange={setFilter} />
      {list.length === 0 ? (
        <EmptyState title="Nenhum pedido nesta lista" hint="Crie um pedido para ver a situação de cada pessoa." />
      ) : (
        <div className="cl-wrap" role="region" aria-label="Tabela (role para o lado se necessário)" tabIndex={0}>
          <table className="app-table cl-table">
            <caption className="app-sub">Pedidos de assinatura, do mais novo ao mais antigo</caption>
            <thead>
              <tr>
                <th scope="col">Pedido</th>
                <th scope="col">Cliente</th>
                <th scope="col">Situação</th>
                <th scope="col">Assinaram</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ p, st }) => {
                const kase = state.cases.find((c) => c.id === p.caseId);
                const client = state.clients.find((c) => c.id === kase?.clientId);
                return (
                  <tr key={p.id}>
                    <td>
                      <Link to={`/assinaturas/${p.id}`}>{p.title}</Link>
                      <div className="app-sub">{p.docs.map((d) => d.title).join(', ')} · criado em {fmtDateTime(p.createdAt)}</div>
                    </td>
                    <td>
                      {client?.name ?? 'Caso não encontrado'}
                      <div className="app-sub">{client?.cpfMasked}</div>
                    </td>
                    <td>
                      <PackageBadge state={st} />
                    </td>
                    <td>
                      {p.signers.filter((s) => s.state === 'signed').length} de {p.signers.length}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function NovoPacote({ onDone }: { onDone: () => void }) {
  const { state, me } = useApp();
  const [caseId, setCaseId] = useState('');
  const [title, setTitle] = useState('Documentos de abertura');
  const [kinds, setKinds] = useState<DocKind[]>(['contrato_honorarios', 'procuracao']);
  const [withLawyer, setWithLawyer] = useState(true);
  const [days, setDays] = useState(30);
  const [touched, setTouched] = useState<Touched>({});
  const [serverError, setServerError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  const errors = validateCreate({ caseId, title, kinds, expiresInDays: days });
  const touch = (k: keyof Touched) => setTouched((t) => ({ ...t, [k]: true }));
  const shown = (k: keyof Touched) => (touched[k] ? errors[k] : undefined);
  const activeCases = state.cases.filter((c) => c.stage !== 'closed');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ caseId: true, title: true, kinds: true });
    const first = (['caseId', 'title', 'kinds'] as const).find((k) => errors[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(first === 'kinds' ? 'fieldset input' : `[data-f="${first}"]`)?.focus();
      return;
    }
    const kase = state.cases.find((c) => c.id === caseId);
    const client = state.clients.find((c) => c.id === kase?.clientId);
    const lawyer = state.members.find((m) => m.id === kase?.responsibleId);
    if (!kase || !client) {
      setServerError('Não encontramos o cliente deste caso. Escolha outro caso.');
      return;
    }
    const r = act((s, ctx) => createPackage(s, { caseId, title, kinds, clientName: client.name, clientEmail: client.email, lawyer: withLawyer && lawyer ? { id: lawyer.id, name: lawyer.name, email: lawyer.email } : undefined, expiresInDays: days, byId: ctx.byId, at: ctx.at }), {
      action: 'signature.package_created',
      objectId: caseId,
      summary: `Pacote de assinatura criado (simulado): ${title.trim()}.`,
    });
    if (!r.ok) {
      setServerError(r.message);
      return;
    }
    onDone();
    window.location.hash = `/assinaturas/${r.value.id}`;
  };

  return (
    <Card title="Novo pedido de assinatura">
      <form ref={formRef} onSubmit={submit} noValidate aria-label="Novo pedido de assinatura" className="app-stack">
        <div className="cl-form">
          <Field label="Caso do cliente" error={shown('caseId')}>
            {(id) => (
              <select id={id} data-f="caseId" className="app-select" value={caseId} required aria-invalid={shown('caseId') ? true : undefined} onBlur={() => touch('caseId')} onChange={(e) => setCaseId(e.target.value)}>
                <option value="">Escolha um caso</option>
                {activeCases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Nome do pedido" hint="O cliente vê este nome." error={shown('title')}>
            {(id) => <input id={id} data-f="title" className="app-input" value={title} required autoComplete="off" aria-invalid={shown('title') ? true : undefined} onBlur={() => touch('title')} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <Field label="Prazo para assinar">
            {(id) => (
              <select id={id} className="app-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={7}>7 dias</option>
                <option value={15}>15 dias</option>
                <option value={30}>30 dias</option>
              </select>
            )}
          </Field>
        </div>
        <fieldset className="cl-fieldset" aria-describedby={shown('kinds') ? 'cl-kinds-err' : undefined}>
          <legend>Documentos do pedido</legend>
          {DOC_KINDS.map((k) => (
            <label key={k.kind} className="cl-check">
              <input
                type="checkbox"
                checked={kinds.includes(k.kind)}
                onBlur={() => touch('kinds')}
                onChange={(e) => setKinds((cur) => (e.target.checked ? [...cur, k.kind] : cur.filter((x) => x !== k.kind)))}
              />
              <span>{k.title}</span>
            </label>
          ))}
          {shown('kinds') && (
            <span id="cl-kinds-err" className="app-error" role="alert">
              {shown('kinds')}
            </span>
          )}
        </fieldset>
        <label className="cl-check">
          <input type="checkbox" checked={withLawyer} onChange={(e) => setWithLawyer(e.target.checked)} />
          <span>O advogado responsável também assina, depois do cliente</span>
        </label>
        {serverError && (
          <Notice tone="danger" live>
            {serverError}
          </Notice>
        )}
        <div className="app-actions">
          <Button variant="secondary" onClick={onDone}>
            Cancelar
          </Button>
          <Button type="submit">Criar pedido como rascunho</Button>
        </div>
        <p className="app-sub">Primeiro assina o cliente, depois o advogado. Criado por {me.name}; o pedido só sai quando você escolher enviar.</p>
      </form>
    </Card>
  );
}
