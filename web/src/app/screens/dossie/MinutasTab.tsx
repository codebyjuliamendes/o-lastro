import { useMemo, useState } from 'react';
import { Button, ProvenanceBadge, SourceChip, StatusBadge } from '../../../components';
import { editDraftBlock, exportDraft, generateDraft, readiness, submitForReview } from '../../domain/rules';
import type { Draft, DraftBlock } from '../../domain/types';
import { useApp } from '../../domain/store';
import { navigate } from '../../router';
import { Card, EmptyState, Field, Notice, fmtDateTime } from '../../../components';
import { ApprovalDialog } from './ApprovalDialog';
import {
  DIFF_LABEL,
  DOSSIER_WARNING,
  INFERENCE_HEADING,
  STATUS_LABEL,
  STATUS_TONE,
  approveExplanation,
  cycleSteps,
  pct,
  demoExportText,
  diffDrafts,
  divergences,
  exportInfo,
  showApproveButton,
  sourceRoute,
  splitBlocks,
} from './logic';
import './dossie.css';

interface ExportReceipt {
  versionNo: number;
  hash: string;
  format: 'pdf' | 'docx';
  at: string;
  text: string;
}

function downloadDemo(r: ExportReceipt): void {
  const blob = new Blob([r.text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dossie-v${r.versionNo}-demonstracao.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Aba "Dossiê" do caso: gerar (IA propõe), ler com fontes, editar, versões, aprovar (humano) e exportar a aprovada. */
export function MinutasTab({ caseId }: { caseId: string }) {
  const { state, me, act } = useApp();
  const drafts = useMemo(() => state.drafts.filter((d) => d.caseId === caseId).sort((a, b) => b.versionNo - a.versionNo), [state.drafts, caseId]);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [editing, setEditing] = useState<string | undefined>();
  const [editText, setEditText] = useState('');
  const [approveOpen, setApproveOpen] = useState(false);
  const [receipt, setReceipt] = useState<ExportReceipt | undefined>();
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');

  const selected: Draft | undefined = drafts.find((d) => d.id === selectedId) ?? drafts[0];
  const canWork = me.role === 'adv' || me.role === 'apo' || me.role === 'adm';
  const info = exportInfo(state, caseId);
  const caseDivergences = divergences(state.facts, caseId);
  const steps = cycleSteps(state, caseId);
  const rd = readiness(state, caseId);
  const author = (id: string): string => (id === 'ai' ? 'IA (proposta)' : (state.members.find((m) => m.id === id)?.name ?? id));

  const generate = () => {
    setError(undefined);
    // A IA só PROPÕE: o ato é registrado com ator "ai" e nasce como rascunho. Nunca aprova nem exporta (RI-1).
    const r = act((s, ctx) => generateDraft(s, { caseId, byId: 'ai', at: ctx.at }));
    if (r.ok) setSelectedId(r.value.id);
    else setError(r.message);
  };

  const saveEdit = (draft: Draft, block: DraftBlock) => {
    setError(undefined);
    const r = act((s, ctx) => editDraftBlock(s, { draftId: draft.id, blockId: block.id, text: editText, byId: ctx.byId, at: ctx.at }));
    if (r.ok) {
      setSelectedId(r.value.id);
      setEditing(undefined);
    } else setError(r.message);
  };

  const submit = (draft: Draft) => {
    setError(undefined);
    const r = act((s, ctx) => submitForReview(s, { draftId: draft.id, byId: ctx.byId, at: ctx.at }));
    if (!r.ok) setError(r.message);
  };

  const doExport = (format: 'pdf' | 'docx') => {
    setError(undefined);
    let at = '';
    const r = act((s, ctx) => {
      at = ctx.at;
      return exportDraft(s, { caseId, format, byId: ctx.byId, at: ctx.at });
    });
    if (r.ok && info.approved) setReceipt({ versionNo: r.value.versionNo, hash: r.value.hash, format, at, text: demoExportText(info.approved, r.value.hash) });
    else if (!r.ok) setError(r.message);
  };

  const openSource = (documentId: string, page: number, lineIndex: number) => navigate(sourceRoute(caseId, documentId, page, lineIndex));

  const renderBlock = (draft: Draft, b: DraftBlock) => {
    const facts = b.factIds.map((id) => state.facts.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f);
    const isEditing = editing === b.id;
    return (
      <article key={b.id} className="dos-block" aria-label={b.heading}>
        <div className="dos-block__head">
          <h3 className="app-h2">{b.heading}</h3>
          <ProvenanceBadge value={b.origin === 'ai' ? 'draft-ai:suggested' : 'draft-ai:corrected'} />
        </div>
        {isEditing ? (
          <>
            {draft.status === 'approved' && (
              <Notice tone="warning">
                Esta versão está aprovada e selada. Salvar esta edição cria uma NOVA versão (rascunho); a v{draft.versionNo} aprovada continua selada e
                exportável.
              </Notice>
            )}
            <Field label={`Texto de "${b.heading}"`}>
              {(id) => <textarea id={id} className="app-textarea" value={editText} onChange={(e) => setEditText(e.target.value)} />}
            </Field>
            <div className="app-row">
              <Button onClick={() => saveEdit(draft, b)}>{draft.status === 'approved' ? 'Salvar como nova versão' : 'Salvar edição'}</Button>
              <Button variant="secondary" onClick={() => setEditing(undefined)}>
                Cancelar
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="dos-block__text">{b.text}</p>
            {facts.length > 0 && (
              <div className="dos-sources" aria-label="Fontes desta afirmação">
                {facts.map((f) =>
                  f.evidence ? (
                    <SourceChip
                      key={f.id}
                      label={`${f.field}: ${state.documents.find((d) => d.id === f.evidence!.documentId)?.name ?? 'documento'} · p. ${f.evidence.page}`}
                      onClick={() => openSource(f.evidence!.documentId, f.evidence!.page, f.evidence!.lineIndex)}
                    />
                  ) : (
                    <SourceChip key={f.id} state="no-source" />
                  ),
                )}
              </div>
            )}
            {canWork && draft.status !== 'superseded' && (
              <div className="app-row">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEditing(b.id);
                    setEditText(b.text);
                  }}
                >
                  Editar bloco
                </Button>
              </div>
            )}
          </>
        )}
      </article>
    );
  };

  const cmpA = drafts.find((d) => d.id === compareA);
  const cmpB = drafts.find((d) => d.id === compareB);
  const diff = cmpA && cmpB && cmpA.id !== cmpB.id ? diffDrafts(cmpA, cmpB) : undefined;

  const split = selected ? splitBlocks(selected.blocks) : undefined;

  return (
    <div className="app-stack">
      <Notice tone="info">{DOSSIER_WARNING}</Notice>
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}

      <div className="dos-head">
        <div>
          <h2 className="app-h2 dos-head__title">Dossiê do caso</h2>
          <p className="app-sub">
            {canWork
              ? 'A IA propõe o texto; aprovar e exportar são atos de pessoas.'
              : 'Seu perfil só consulta o dossiê. A IA propõe; aprovar e exportar são atos de pessoas.'}
          </p>
        </div>
        {canWork && (
          <Button variant={drafts.length === 0 ? 'primary' : 'secondary'} onClick={generate}>
            Gerar dossiê a partir dos campos conferidos
          </Button>
        )}
      </div>

      <nav aria-label="Ciclo do caso" className="dos-trail-wrap">
        <ol className="dos-trail">
          {steps.map((st, i) => (
            <li key={st.key} className={`dos-step dos-step--${st.state}`} aria-current={st.state === 'current' ? 'step' : undefined}>
              <span className="dos-step__n" aria-hidden="true">
                {st.state === 'done' ? '✓' : i + 1}
              </span>
              <span className="dos-step__l">{st.label}</span>
              <span className="dos-sr">{st.state === 'done' ? ' (concluída)' : st.state === 'current' ? ' (etapa atual)' : ' (a fazer)'}</span>
            </li>
          ))}
        </ol>
      </nav>

      <section className="dos-index" aria-labelledby="dos-index-title">
        <div className="dos-index__head">
          <h3 id="dos-index-title" className="app-h2 dos-head__title">
            Índice de Preparação
          </h3>
          <p className="dos-index__n">
            {rd.score}
            <small> / 100</small>
          </p>
        </div>
        <p className="app-sub">Conta fixa e transparente do que já foi feito no caso. Não usa IA e não avalia o mérito.</p>
        <ul className="dos-bars">
          {rd.parts.map((p) => (
            <li key={p.label} className="dos-bar">
              <span className="dos-bar__l">{p.label}</span>
              <span className="dos-bar__t" aria-hidden="true">
                <i style={{ width: `${pct(p.done, p.total)}%` }} />
              </span>
              <span className="dos-bar__v">{p.total === 0 ? 'nada a conferir' : `${p.done} de ${p.total}`}</span>
            </li>
          ))}
        </ul>
      </section>

      {!selected || !split ? (
        <EmptyState
          title="Nenhum dossiê gerado ainda"
          hint={
            canWork
              ? 'O dossiê é montado só com os campos já conferidos. Confira os campos na aba Documentos e depois use o botão Gerar dossiê acima.'
              : 'Quando a equipe gerar o dossiê, ele aparece aqui para consulta.'
          }
        />
      ) : (
        <div className="dos-layout">
          <div className="app-stack">
            <Card
              title={`Versão v${selected.versionNo}`}
              actions={<StatusBadge tone={STATUS_TONE[selected.status]}>{STATUS_LABEL[selected.status]}</StatusBadge>}
            >
              <p className="app-sub">
                Criada por {author(selected.createdById)} em {fmtDateTime(selected.createdAt)}.
                {selected.status === 'superseded' && ' Esta versão foi substituída por uma versão aprovada mais recente e não pode ser editada.'}
              </p>
              {split.supported.length === 0 && <p className="app-hint">Nenhuma afirmação com fonte nesta versão.</p>}
              {split.supported.map((b) => renderBlock(selected, b))}
              <div className="app-row">
                {selected.status === 'draft' && canWork && <Button onClick={() => submit(selected)}>Enviar para aprovação</Button>}
                {selected.status === 'in_review' &&
                  (showApproveButton(me) ? (
                    <Button onClick={() => setApproveOpen(true)}>Aprovar minuta</Button>
                  ) : (
                    <p className="app-hint">{approveExplanation(state.members)}</p>
                  ))}
                {selected.status === 'approved' && (
                  <Notice tone="success">
                    Aprovada por {author(selected.approvedById ?? '')}
                    {selected.approvedAt ? ` em ${fmtDateTime(selected.approvedAt)}` : ''}. Hash selado: <span className="dos-hash">{selected.sealedHash}</span>
                  </Notice>
                )}
              </div>
            </Card>

            {split.inferences.length > 0 && (
              <Card tone="ai" title={INFERENCE_HEADING}>
                <p className="app-sub">Sugestão da IA, sem documento e página: não é fato verificado. Confira antes de usar.</p>
                {split.inferences.map((b) => renderBlock(selected, b))}
              </Card>
            )}

            {caseDivergences.length > 0 && (
              <Card tone="warning" title="Divergências entre documentos">
                {caseDivergences.map((d) => (
                  <div key={d.field} className="app-stack">
                    <p>
                      <strong>{d.field}</strong>: valores diferentes nos documentos. Confira qual vale.
                    </p>
                    <div className="dos-sources">
                      {d.items.map((it) => (
                        <SourceChip
                          key={it.factId}
                          state="divergent"
                          label={`${it.value} (${state.documents.find((x) => x.id === it.documentId)?.name ?? 'documento'} · p. ${it.page})`}
                          onClick={() => openSource(it.documentId, it.page, it.lineIndex)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </div>

          <div className="app-stack">
            <Card title="Exportar">
              {info.approved ? (
                <>
                  <p>
                    Será exportada a <strong>{info.label}</strong>, exatamente como foi aprovada.
                  </p>
                  {info.warning && <Notice tone="warning">{info.warning}</Notice>}
                  {canWork ? (
                    <div className="app-row">
                      <Button onClick={() => doExport('pdf')}>Exportar PDF</Button>
                      <Button variant="secondary" onClick={() => doExport('docx')}>
                        Exportar .docx
                      </Button>
                    </div>
                  ) : (
                    <p className="app-hint">Seu perfil não exporta. Peça a uma pessoa da equipe do caso.</p>
                  )}
                </>
              ) : (
                <p className="app-sub">
                  Ainda não há versão aprovada. Só a última versão aprovada pode ser exportada: envie a minuta para aprovação e aguarde a decisão de quem tem a
                  permissão.
                </p>
              )}
              {receipt && (
                <div className="app-stack">
                  <Notice tone="success">Exportação registrada. O mock não gera arquivo real; o .txt abaixo é só demonstração.</Notice>
                  <dl className="dos-receipt" aria-label="Recibo da exportação">
                    <dt>Versão</dt>
                    <dd>Versão aprovada v{receipt.versionNo}</dd>
                    <dt>Formato</dt>
                    <dd>{receipt.format === 'pdf' ? 'PDF' : '.docx'}</dd>
                    <dt>Hash</dt>
                    <dd className="dos-hash">{receipt.hash}</dd>
                    <dt>Data e hora</dt>
                    <dd>{fmtDateTime(receipt.at)}</dd>
                  </dl>
                  <Button variant="secondary" onClick={() => downloadDemo(receipt)}>
                    Baixar .txt de demonstração
                  </Button>
                </div>
              )}
            </Card>

            <Card title="Versões">
              <p className="app-sub">
                Em foco: v{selected.versionNo}.{' '}
                {drafts.length === 1 ? 'Esta é a única versão.' : `${drafts.length - 1} ${drafts.length - 1 === 1 ? 'versão anterior' : 'versões anteriores'}.`}
              </p>
              {drafts.length > 1 && (
                <details className="dos-details">
                  <summary>Ver todas as versões ({drafts.length})</summary>
                  <ul className="dos-versions">
                    {drafts.map((d) => (
                      <li key={d.id} className={['dos-version', d.id === selected.id && 'dos-version--on'].filter(Boolean).join(' ')}>
                        <button
                          type="button"
                          className="dos-version__btn"
                          aria-current={d.id === selected.id ? 'true' : undefined}
                          onClick={() => setSelectedId(d.id)}
                        >
                          Versão v{d.versionNo}
                        </button>
                        <StatusBadge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
                        <span className="app-hint">
                          {author(d.createdById)} · {fmtDateTime(d.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {drafts.length >= 2 && (
                <details className="dos-details">
                  <summary>Comparar versões</summary>
                  <div className="app-stack">
                    <Field label="De">
                      {(id) => (
                        <select id={id} className="app-select" value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                          <option value="">Escolha a versão</option>
                          {drafts.map((d) => (
                            <option key={d.id} value={d.id}>{`v${d.versionNo} (${STATUS_LABEL[d.status].toLowerCase()})`}</option>
                          ))}
                        </select>
                      )}
                    </Field>
                    <Field label="Para">
                      {(id) => (
                        <select id={id} className="app-select" value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                          <option value="">Escolha a versão</option>
                          {drafts.map((d) => (
                            <option key={d.id} value={d.id}>{`v${d.versionNo} (${STATUS_LABEL[d.status].toLowerCase()})`}</option>
                          ))}
                        </select>
                      )}
                    </Field>
                    {!diff && <p className="app-hint">Escolha duas versões diferentes para ver a diferença por bloco.</p>}
                    {diff?.map((d, i) => (
                      <div key={`${d.heading}-${i}`} className="app-stack">
                        <p>
                          <strong>{d.heading}</strong>{' '}
                          <StatusBadge tone={d.kind === 'equal' ? 'neutral' : d.kind === 'removed' ? 'danger' : 'warning'}>{DIFF_LABEL[d.kind]}</StatusBadge>
                        </p>
                        {d.kind !== 'equal' && (
                          <div className="dos-diff">
                            <div className="dos-diff__cell">
                              <span className="app-hint">Antes</span>
                              <br />
                              {d.before ?? 'Não existia'}
                            </div>
                            <div className="dos-diff__cell dos-diff__cell--after">
                              <span className="app-hint">Depois</span>
                              <br />
                              {d.after ?? 'Removido'}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </Card>
          </div>
        </div>
      )}

      {selected && approveOpen && showApproveButton(me) && <ApprovalDialog draft={selected} open={approveOpen} onClose={() => setApproveOpen(false)} />}
    </div>
  );
}
