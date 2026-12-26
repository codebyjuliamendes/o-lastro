import { useMemo, useRef, useState } from 'react';
import { Button, SourceChip, StatusBadge } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link, navigate } from '../../router';
import { Card, EmptyState, Field, Notice, PageHeader, Tabs, fmtDateTime } from '../../../components';
import { sourceRoute } from '../dossie/logic';
import { DiffPanel } from './DiffView';
import { DOSSIER_WARNING, MISSING_LABEL, diffBlocks, knownFields, mergeModel, validateBlocks, type Segment } from './logic';
import { commitModelos, currentVersion, getModel, modelosStore, restoreVersion, saveVersion, type DocModel, type ModelBlock } from './model';
import { canEditModels } from './ModelosList';
import './modelos.css';

type Tab = 'edit' | 'preview' | 'versions';
let counter = 0;
const newBlockId = (): string => `nb_${Date.now().toString(36)}_${counter++}`;
const sameBlocks = (a: ModelBlock[], b: ModelBlock[]): boolean => JSON.stringify(a) === JSON.stringify(b);

export function ModeloEditor({ id }: { id: string }) {
  const slice = useSlice(modelosStore);
  const model = getModel(slice, id);
  if (!model) return <EmptyState title="Modelo não encontrado." hint="Ele pode ter sido removido ou o endereço está incorreto." action={<Link to="/modelos">Voltar à lista de modelos</Link>} />;
  return <Editor key={model.id} model={model} />;
}

function SegmentView({ seg }: { seg: Segment }) {
  if (seg.kind === 'text') return <>{seg.text}</>;
  if (seg.kind === 'value') return <span className="mod-value">{seg.text}</span>;
  if (seg.kind === 'missing')
    return (
      <mark className="mod-missing">
        <strong>{MISSING_LABEL}</strong> · {seg.field}
      </mark>
    );
  return (
    <mark className="mod-unknown" role="alert">
      <strong>ERRO</strong> · variável desconhecida {`{{${seg.field}}}`}
    </mark>
  );
}

function Editor({ model }: { model: DocModel }) {
  const { state, me } = useApp();
  const slice = useSlice(modelosStore);
  const cur = currentVersion(model);
  const editable = canEditModels(me.role);
  const [tab, setTab] = useState<Tab>('edit');
  const [blocks, setBlocks] = useState<ModelBlock[]>(() => cur.blocks.map((b) => ({ ...b })));
  const [openId, setOpenId] = useState<string | null>(() => cur.blocks[0]?.id ?? null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success'; text: string } | undefined>();
  const [caseId, setCaseId] = useState('');
  const [verA, setVerA] = useState<number>(Math.max(1, cur.no - 1));
  const [verB, setVerB] = useState<number>(cur.no);
  const areas = useRef(new Map<string, HTMLTextAreaElement>());

  const known = useMemo(() => knownFields(state.templates), [state.templates]);
  const offered = useMemo(() => knownFields(state.templates, model.templateId), [state.templates, model.templateId]);
  const issues = useMemo(() => validateBlocks(blocks, known), [blocks, known]);
  const dirty = !sameBlocks(blocks, cur.blocks);
  const tplName = state.templates.find((t) => t.id === model.templateId)?.name ?? 'tipo desconhecido';
  const cases = state.cases.filter((c) => c.templateId === model.templateId);
  const chosenCase = caseId || cases[0]?.id || '';
  const who = (mid: string) => state.members.find((m) => m.id === mid)?.name ?? mid;
  const merged = useMemo(() => (chosenCase ? mergeModel(state, blocks, chosenCase, known) : undefined), [state, blocks, chosenCase, known]);

  const patch = (bid: string, p: Partial<ModelBlock>) => setBlocks((bs) => bs.map((b) => (b.id === bid ? { ...b, ...p } : b)));
  const move = (i: number, d: -1 | 1) =>
    setBlocks((bs) => {
      const j = i + d;
      if (j < 0 || j >= bs.length) return bs;
      const next = [...bs];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  const insertVar = (bid: string, field: string) => {
    const ta = areas.current.get(bid);
    const token = `{{${field}}}`;
    const b = blocks.find((x) => x.id === bid);
    if (!b) return;
    const at = ta ? ta.selectionStart : b.body.length;
    const end = ta ? ta.selectionEnd : at;
    patch(bid, { body: b.body.slice(0, at) + token + b.body.slice(end) });
  };

  const save = () => {
    setMsg(undefined);
    const r = commitModelos(
      saveVersion(slice, { modelId: model.id, blocks, note, known, byId: me.id, role: me.role, at: new Date().toISOString() }),
      (v) => ({ action: 'model.version_saved', objectId: model.id, summary: `Modelo "${model.name}": versão v${v.no} salva` }),
    );
    if (r.ok) {
      setNote('');
      setVerA(Math.max(1, r.value.no - 1));
      setVerB(r.value.no);
      setMsg({ tone: 'success', text: `Versão v${r.value.no} salva. As versões anteriores continuam no histórico.` });
    } else setMsg({ tone: 'danger', text: r.message });
  };

  const restore = (no: number) => {
    setMsg(undefined);
    const r = commitModelos(
      restoreVersion(slice, { modelId: model.id, versionNo: no, byId: me.id, role: me.role, at: new Date().toISOString() }),
      (v) => ({ action: 'model.version_restored', objectId: model.id, summary: `Modelo "${model.name}": v${no} restaurada como v${v.no}` }),
    );
    if (r.ok) {
      const fresh = getModel(modelosStore.getState(), model.id);
      if (fresh) setBlocks(currentVersion(fresh).blocks.map((b) => ({ ...b })));
      setVerA(Math.max(1, r.value.no - 1));
      setVerB(r.value.no);
      setMsg({ tone: 'success', text: `v${no} restaurada como nova versão v${r.value.no}.` });
    } else setMsg({ tone: 'danger', text: r.message });
  };

  const saveBlockedReason = !editable ? 'Seu perfil não edita modelos.' : !dirty ? 'Nada mudou desde a versão vigente.' : issues.length > 0 ? 'Corrija os erros destacados.' : undefined;
  const verOf = (n: number) => model.versions.find((v) => v.no === n);
  const a = verOf(verA);
  const b = verOf(verB);
  const stepName = (blk: ModelBlock, i: number) => `etapa ${i + 1}, ${blk.heading.trim() || 'sem título'}`;

  return (
    <div className="mod-layout">
      <Link to="/modelos" className="mod-back">
        ← Voltar aos modelos
      </Link>
      <PageHeader
        title={model.name}
        subtitle={`${tplName} · versão vigente v${cur.no}${editable ? '' : ' · somente leitura para o seu perfil'}`}
        actions={
          editable ? (
            <>
              {saveBlockedReason && (
                <span id="mod-save-why" className="app-hint">
                  {saveBlockedReason}
                </span>
              )}
              <Button onClick={save} disabled={!!saveBlockedReason} aria-describedby={saveBlockedReason ? 'mod-save-why' : undefined}>
                Salvar como nova versão
              </Button>
            </>
          ) : undefined
        }
      />
      <Notice tone="info">{DOSSIER_WARNING}</Notice>
      {msg && (
        <Notice tone={msg.tone} live>
          {msg.text}
        </Notice>
      )}
      <Tabs
        label="Seções do modelo"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'edit', label: 'Editar', badge: issues.length > 0 ? `${issues.length} erro(s)` : undefined },
          { id: 'preview', label: 'Pré-visualizar' },
          { id: 'versions', label: 'Versões', badge: model.versions.length },
        ]}
      />

      {tab === 'edit' && (
        <>
          <details className="mod-howto">
            <summary>Como funciona</summary>
            <p className="app-sub">
              Use <span className="mod-var">{'{{Campo}}'}</span> onde o fato conferido deve entrar. Campo sem fato conferido aparece como "{MISSING_LABEL}"; nome fora da lista é erro e impede salvar.
            </p>
          </details>
          <ol className="mod-steps" aria-label="Etapas do modelo">
            {blocks.map((blk, i) => {
              const bi = issues.filter((x) => x.blockId === blk.id);
              return (
                <li key={blk.id}>
                  <details
                    className={['mod-step', bi.length > 0 && 'mod-step--err'].filter(Boolean).join(' ')}
                    open={openId === blk.id}
                    onToggle={(e) => {
                      const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                      setOpenId((c) => (isOpen ? blk.id : c === blk.id ? null : c));
                    }}
                  >
                    <summary className="mod-step__sum">
                      <span>
                        {i + 1}. {blk.heading.trim() || 'Sem título'}
                      </span>
                      {bi.length > 0 && <StatusBadge tone="danger">{bi.length} erro(s)</StatusBadge>}
                    </summary>
                    <div className="mod-step__body">
                      <Field label={`Título da etapa ${i + 1}`}>{(fid) => <input id={fid} className="app-input" value={blk.heading} readOnly={!editable} onChange={(e) => patch(blk.id, { heading: e.target.value })} />}</Field>
                      <Field label={`Texto da etapa ${i + 1}`}>
                        {(fid) => (
                          <textarea
                            id={fid}
                            ref={(el) => {
                              if (el) areas.current.set(blk.id, el);
                              else areas.current.delete(blk.id);
                            }}
                            className="app-textarea"
                            value={blk.body}
                            readOnly={!editable}
                            aria-invalid={bi.length > 0}
                            onChange={(e) => patch(blk.id, { body: e.target.value })}
                          />
                        )}
                      </Field>
                      {bi.length > 0 && (
                        <ul className="mod-issues" role="alert">
                          {bi.map((x, k) => (
                            <li key={k}>Erro: {x.message}</li>
                          ))}
                        </ul>
                      )}
                      {editable && (
                        <div className="mod-block__tools">
                          <label className="app-label" htmlFor={`ins-${blk.id}`}>
                            Inserir variável
                          </label>
                          <select
                            id={`ins-${blk.id}`}
                            className="app-select mod-select"
                            value=""
                            onChange={(e) => {
                              if (e.target.value) insertVar(blk.id, e.target.value);
                            }}
                          >
                            <option value="">Escolha um campo</option>
                            {offered.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                          <Button variant="secondary" onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== blk.id))} disabled={blocks.length === 1} aria-label={`Remover ${stepName(blk, i)} (só vale ao salvar)`}>
                            Remover
                          </Button>
                        </div>
                      )}
                    </div>
                  </details>
                  {editable && (
                    <div className="mod-move">
                      <Button variant="secondary" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Mover ${stepName(blk, i)} para cima`}>
                        <span aria-hidden="true">↑</span>
                      </Button>
                      <Button variant="secondary" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} aria-label={`Mover ${stepName(blk, i)} para baixo`}>
                        <span aria-hidden="true">↓</span>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {editable && (
            <div className="app-row">
              <Button
                variant="secondary"
                onClick={() => {
                  const nb = { id: newBlockId(), heading: `Etapa ${blocks.length + 1}`, body: '' };
                  setBlocks((bs) => [...bs, nb]);
                  setOpenId(nb.id);
                }}
              >
                Adicionar etapa
              </Button>
            </div>
          )}
          {editable && (
            <details className="mod-howto">
              <summary>Nota da versão (opcional)</summary>
              <Field label="Nota da versão" hint="Fica no histórico.">
                {(fid) => <input id={fid} className="app-input" value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </details>
          )}
        </>
      )}

      {tab === 'preview' && (
        <>
          <Notice tone="warning">Pré-visualização do texto em edição. Não é minuta, não é aprovação e não gera exportação.</Notice>
          {cases.length === 0 ? (
            <EmptyState title="Não há casos deste tipo para pré-visualizar." hint={`Crie um caso do tipo "${tplName}" e confira os campos para ver a mesclagem.`} />
          ) : (
            <>
              <div className="mod-filter">
                <label className="mod-filter__label" htmlFor="mod-prev-case">
                  Caso para mesclar
                </label>
                <select id="mod-prev-case" className="app-select mod-select" value={chosenCase} onChange={(e) => setCaseId(e.target.value)}>
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
              {merged && (
                <>
                  <div className="mod-kpis" role="status">
                    <div className="mod-kpi">
                      <span className="mod-kpi__n">{merged.filled}</span>
                      <span className="mod-kpi__l">Campos com fato conferido</span>
                    </div>
                    <div className="mod-kpi">
                      <span className="mod-kpi__n">{merged.missing.length}</span>
                      <span className="mod-kpi__l">"{MISSING_LABEL}"</span>
                    </div>
                    <div className="mod-kpi">
                      <span className="mod-kpi__n">{merged.unknown.length}</span>
                      <span className="mod-kpi__l">Erros de variável</span>
                    </div>
                  </div>
                  {merged.unknown.length > 0 && <Notice tone="danger" live>Variável desconhecida: {merged.unknown.map((u) => `{{${u}}}`).join(', ')}. Corrija na aba Editar.</Notice>}
                  {merged.blocks.map((mb) => (
                    <article key={mb.id} className="mod-block" aria-label={mb.heading}>
                      <h2 className="app-h2">{mb.heading || 'Seção sem título'}</h2>
                      <p className="mod-merged">
                        {mb.segments.map((s, i) => (
                          <SegmentView key={i} seg={s} />
                        ))}
                      </p>
                    </article>
                  ))}
                  <Card title="Fontes dos campos preenchidos">
                    {merged.filled === 0 ? (
                      <p className="app-sub">Nenhum campo preenchido ainda.</p>
                    ) : (
                      <div className="app-row">
                        {[...new Set(merged.blocks.flatMap((x) => x.segments).filter((s) => s.kind === 'value').map((s) => (s as { factId: string }).factId))].map((fid) => {
                          const f = state.facts.find((x) => x.id === fid);
                          const ev = f?.evidence;
                          if (!f || !ev) return null;
                          return (
                            <SourceChip
                              key={fid}
                              label={`${f.field}: ${state.documents.find((d) => d.id === ev.documentId)?.name ?? 'documento'} · p. ${ev.page}`}
                              onClick={() => navigate(sourceRoute(f.caseId, ev.documentId, ev.page, ev.lineIndex))}
                            />
                          );
                        })}
                      </div>
                    )}
                  </Card>
                </>
              )}
            </>
          )}
        </>
      )}

      {tab === 'versions' && (
        <>
          <ul className="mod-versions" aria-label="Histórico de versões">
            {[...model.versions].reverse().map((v) => (
              <li key={v.no} className={['mod-version', v.no === cur.no && 'mod-version--on'].filter(Boolean).join(' ')}>
                <span>
                  <strong>v{v.no}</strong> · {fmtDateTime(v.at)}
                  <br />
                  <span className="mod-meta">
                    {who(v.byId)} · {v.note}
                  </span>
                </span>
                <span className="app-row">
                  {v.no === cur.no ? <StatusBadge tone="success">Vigente</StatusBadge> : <StatusBadge tone="neutral">Anterior</StatusBadge>}
                  {editable && v.no !== cur.no && (
                    <Button variant="secondary" onClick={() => restore(v.no)} aria-label={`Restaurar v${v.no} como nova versão`}>
                      Restaurar como nova versão
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {model.versions.length < 2 ? (
            <EmptyState title="Só há uma versão." hint="Salve uma edição para poder comparar versões." />
          ) : (
            <>
              <div className="mod-pick">
                <Field label="Versão base (antes)">
                  {(fid) => (
                    <select id={fid} className="app-select mod-select" value={verA} onChange={(e) => setVerA(Number(e.target.value))}>
                      {model.versions.map((v) => (
                        <option key={v.no} value={v.no}>
                          v{v.no} · {v.note}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Versão comparada (depois)">
                  {(fid) => (
                    <select id={fid} className="app-select mod-select" value={verB} onChange={(e) => setVerB(Number(e.target.value))}>
                      {model.versions.map((v) => (
                        <option key={v.no} value={v.no}>
                          v{v.no} · {v.note}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
              {a && b && verA === verB && <Notice tone="warning">Escolha duas versões diferentes.</Notice>}
              {a && b && verA !== verB && (
                <DiffPanel
                  diffs={diffBlocks(
                    a.blocks.map((x) => ({ id: x.id, heading: x.heading, text: x.body })),
                    b.blocks.map((x) => ({ id: x.id, heading: x.heading, text: x.body })),
                  )}
                  beforeLabel={`v${a.no} (antes)`}
                  afterLabel={`v${b.no} (depois)`}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
