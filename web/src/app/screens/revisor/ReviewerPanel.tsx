import { useRef, useState } from 'react';
import { Button } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { can } from '../../domain/rules';
import { Card, EmptyState, Notice, fmtDateTime } from '../../../components';
import { FindingItem } from './FindingItem';
import { SEMANTIC_LABEL } from './gateway';
import { ShortcutHelp, ShortcutLegend, useShortcuts, type ShortcutItem } from './keys';
import { REVIEWER_DISCLAIMER, countBySeverity } from './logic';
import { dispositionOf, isStale, latestReview, requestReview, revisorStore } from './store';
import './revisor.css';

export const reportShortcuts = (): ShortcutItem[] => [
  { keys: ['J'], label: 'Próximo achado' },
  { keys: ['K'], label: 'Achado anterior' },
  { keys: ['C'], label: 'Confirmar destino do achado em foco' },
  { keys: ['?'], label: 'Mostrar atalhos' },
];

/** Atalhos só ligam quando o painel é a tela (relatório). Plugado no dossiê, fica sem atalhos para não brigar com a tela dona. */
function PanelShortcuts({ move, confirm, help }: { move: (d: number) => void; confirm: () => void; help: () => void }) {
  useShortcuts({ j: () => move(1), k: () => move(-1), c: confirm, '?': help });
  return null;
}

/**
 * Painel do revisor assistivo para UMA minuta. Plugável no dossiê: <ReviewerPanel draftId={draft.id} />
 * (importar de 'screens/revisor/ReviewerPanel'). Autônomo: lê AppState e o próprio slice. Não altera a minuta.
 */
export function ReviewerPanel({ draftId, shortcuts = false }: { draftId: string; shortcuts?: boolean }) {
  const { state, me } = useApp();
  const slice = useSlice(revisorStore);
  const [err, setErr] = useState<string>();
  const [said, setSaid] = useState('');
  const [active, setActive] = useState(0);
  const [signal, setSignal] = useState<{ i: number; n: number }>({ i: -1, n: 0 });
  const [help, setHelp] = useState(false);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const draft = state.drafts.find((d) => d.id === draftId);
  if (!draft)
    return <EmptyState title="Minuta não encontrada" hint="Ela pode ter sido removida ou o endereço está incorreto. Volte à fila do revisor para escolher outra." />;
  const review = latestReview(slice, draftId);
  const canWork = can(me, 'work_case');
  const findings = review?.findings ?? [];
  const n = review ? countBySeverity(findings) : undefined;
  const done = review ? findings.filter((f) => dispositionOf(slice, draftId, f.key)).length : 0;
  const stale = review ? isStale(review, state) : false;
  const cur = findings.length ? Math.min(active, findings.length - 1) : -1;

  const run = () => {
    const r = requestReview(draftId);
    if (r.ok) {
      setErr(undefined);
      setActive(0);
      setSaid(`Revisão concluída: ${r.value.findings.length} ${r.value.findings.length === 1 ? 'achado' : 'achados'}.`);
    } else setErr(r.message);
  };
  const move = (d: number) => {
    if (cur < 0) return;
    const next = Math.max(0, Math.min(findings.length - 1, cur + d));
    setActive(next);
    items.current[next]?.focus();
  };
  const confirm = () => {
    if (cur < 0 || !canWork) return;
    setSignal((s) => ({ i: cur, n: s.n + 1 }));
  };

  return (
    <Card
      title="Revisor assistivo"
      tone="ai"
      actions={
        canWork ? (
          <Button variant={review ? 'secondary' : 'primary'} onClick={run}>
            {review ? 'Executar de novo' : 'Executar revisor assistivo'}
          </Button>
        ) : undefined
      }
    >
      {shortcuts && <PanelShortcuts move={move} confirm={confirm} help={() => setHelp(true)} />}
      <p className="rev-visually-hidden" role="status" aria-live="polite">
        {said}
      </p>
      <Notice tone="info">{REVIEWER_DISCLAIMER}</Notice>
      {err && (
        <Notice tone="danger" live>
          {err}
        </Notice>
      )}
      {!review ? (
        <EmptyState
          title="O revisor ainda não leu esta minuta"
          hint={
            canWork
              ? 'Execute antes de enviar para aprovação. São seis checagens feitas em código, sobre fatos, fontes, datas e campos.'
              : 'Quem trabalha o caso pode executar o revisor. Você verá os achados aqui.'
          }
        />
      ) : (
        <>
          <div className="rev-summary-bar">
            <p className="rev-summary-line">
              Versão <span className="rev-num">v{review.versionNo}</span> revisada em <span className="rev-num">{fmtDateTime(review.at)}</span>
            </p>
            {n && findings.length > 0 && (
              <dl className="rev-tallies">
                <div className="rev-tally-item rev-tally-item--high">
                  <dt>Altos</dt>
                  <dd className="rev-num">{n.high}</dd>
                </div>
                <div className="rev-tally-item rev-tally-item--medium">
                  <dt>Médios</dt>
                  <dd className="rev-num">{n.medium}</dd>
                </div>
                <div className="rev-tally-item">
                  <dt>Baixos</dt>
                  <dd className="rev-num">{n.low}</dd>
                </div>
                <div className="rev-tally-item">
                  <dt>Com destino</dt>
                  <dd className="rev-num">
                    {done} de {findings.length}
                  </dd>
                </div>
              </dl>
            )}
          </div>
          {stale && <Notice tone="warning">A minuta mudou depois desta revisão. Execute de novo antes de confiar na lista.</Notice>}
          {findings.length === 0 ? (
            <Notice tone="success">Nenhum achado nas seis checagens. Isso não substitui a conferência do advogado.</Notice>
          ) : (
            <>
              {shortcuts && canWork && <ShortcutLegend items={reportShortcuts().slice(0, 3)} onHelp={() => setHelp(true)} />}
              <ol className="rev-list" aria-label="Achados do revisor assistivo">
                {findings.map((f, i) => (
                  <FindingItem
                    key={f.key}
                    ref={(el) => {
                      items.current[i] = el;
                    }}
                    draftId={draftId}
                    f={f}
                    index={i}
                    total={findings.length}
                    canWork={canWork}
                    active={i === cur}
                    openSignal={signal.i === i ? signal.n : 0}
                    onFocusItem={() => setActive(i)}
                    onRecorded={(msg) => {
                      setSaid(msg);
                      items.current[i]?.focus();
                    }}
                  />
                ))}
              </ol>
            </>
          )}
        </>
      )}
      <details className="rev-details">
        <summary>Como o revisor funciona</summary>
        <p className="rev-semantic">
          Seis checagens determinísticas, feitas em código: evidência de cada fato, inferência sem fato, valores divergentes, datas e prazos, campos esperados e documento de origem.
          Nenhuma delas altera a minuta.
        </p>
        <p className="rev-semantic">{SEMANTIC_LABEL}</p>
      </details>
      {shortcuts && <ShortcutHelp open={help} onClose={() => setHelp(false)} items={reportShortcuts()} />}
    </Card>
  );
}
