import { useRef, useState } from 'react';
import { Button, StatusBadge, type StatusTone } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link, navigate } from '../../router';
import { Card, EmptyState, PageHeader, fmtDateTime } from '../../../components';
import { Kbd, ShortcutHelp, ShortcutLegend, modLabel, useShortcuts, type ShortcutItem } from './keys';
import { QUEUE_STATUS_LABEL, clampIndex, queueRows, type QueueStatus } from './queueModel';
import { revisorStore } from './store';
import './revisor.css';

const STATUS_TONE: Record<QueueStatus, StatusTone> = { pending: 'warning', stale: 'info', not_run: 'neutral', clear: 'success' };
const STATUS_SHORT: Record<QueueStatus, string> = { pending: 'Pendente', stale: 'Desatualizada', not_run: 'Sem revisão', clear: 'Em dia' };

export const queueShortcuts = (): ShortcutItem[] => [
  { keys: ['J'], label: 'Próxima minuta' },
  { keys: ['K'], label: 'Minuta anterior' },
  { keys: ['↵'], label: 'Abrir relatório' },
  { keys: [modLabel(), 'K'], label: 'Buscar caso' },
  { keys: ['?'], label: 'Mostrar atalhos' },
];

/** /revisor: fila densa das minutas abertas, ordenada pelo que pede ação. Teclado: J/K, Enter, Ctrl/⌘+K, ?. */
export function ReviewerQueue() {
  const { state } = useApp();
  const slice = useSlice(revisorStore);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [help, setHelp] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  const allOpen = queueRows(state, slice);
  const rows = queueRows(state, slice, query);
  const cur = clampIndex(active, rows.length);

  const move = (delta: number) => {
    const next = clampIndex(cur + delta, rows.length);
    if (next < 0) return;
    setActive(next);
    rowRefs.current[next]?.focus();
  };
  const open = (i = cur) => {
    const r = rows[i];
    if (r) navigate(`/revisor/${r.draftId}`);
  };
  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    enter: (e) => {
      // Enter num link ou botão já tem dono; só abre quando o foco está numa linha ou fora de controles.
      const t = e.target as HTMLElement | null;
      if (t && t.closest('a,button')) return;
      open();
    },
    'mod+k': () => search.current?.focus(),
    '/': () => search.current?.focus(),
    '?': () => setHelp(true),
  });

  const counts = { pending: allOpen.filter((r) => r.status === 'pending').length, stale: allOpen.filter((r) => r.status === 'stale').length, notRun: allOpen.filter((r) => r.status === 'not_run').length };

  return (
    <>
      <PageHeader title="Revisor assistivo" subtitle="As checagens apontam; quem decide o destino de cada achado é você. A aprovação da minuta é do advogado." />
      {allOpen.length === 0 ? (
        <EmptyState
          title="Nenhuma minuta aberta para revisar"
          hint="Minutas em rascunho ou em revisão aparecem aqui. Comece uma minuta a partir de um caso."
          action={<Link to="/casos">Ir para os casos</Link>}
        />
      ) : (
        <Card>
          <div className="rev-toolbar">
            <p className="rev-tally" aria-live="polite">
              <strong className="rev-num">{allOpen.length}</strong> {allOpen.length === 1 ? 'minuta aberta' : 'minutas abertas'} ·{' '}
              <strong className="rev-num">{counts.pending}</strong> com achados sem destino · <strong className="rev-num">{counts.stale}</strong> desatualizadas ·{' '}
              <strong className="rev-num">{counts.notRun}</strong> sem revisão
            </p>
            <div className="rev-search">
                            <input
                ref={search}
                type="search"
                aria-label="Buscar caso na fila"
                value={query}
                placeholder="Buscar por código ou título do caso"
                aria-keyshortcuts="Control+K Meta+K"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    setQuery('');
                  } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
                    e.preventDefault();
                    if (rows.length) {
                      setActive(0);
                      rowRefs.current[0]?.focus();
                    }
                  }
                }}
              />
              <span aria-hidden="true">
                <Kbd>{modLabel()}</Kbd> <Kbd>K</Kbd>
              </span>
            </div>
          </div>
          <ShortcutLegend items={queueShortcuts().slice(0, 3)} onHelp={() => setHelp(true)} />
          {rows.length === 0 ? (
            <div className="rev-empty-filter" role="status">
              <p className="rev-empty-filter__title">Nenhum caso corresponde a “{query}”</p>
              <p className="rev-meta">Confira o código ou busque por parte do título.</p>
              <Button variant="secondary" onClick={() => setQuery('')}>
                Limpar busca
              </Button>
            </div>
          ) : (
            <div className="rev-scroll">
              <table className="app-table rev-table">
                <caption className="rev-visually-hidden">Minutas abertas, ordenadas pelo que pede ação primeiro. Use J e K para navegar e Enter para abrir.</caption>
                <thead>
                  <tr>
                    <th scope="col">Caso</th>
                    <th scope="col" className="rev-c-num">
                      Versão
                    </th>
                    <th scope="col">Estado</th>
                    <th scope="col" className="rev-c-num">
                      <abbr title="Achados altos sem destino">Altos</abbr>
                    </th>
                    <th scope="col" className="rev-c-num">
                      <abbr title="Achados médios sem destino">Médios</abbr>
                    </th>
                    <th scope="col" className="rev-c-num">
                      <abbr title="Achados baixos sem destino">Baixos</abbr>
                    </th>
                    <th scope="col">Última revisão</th>
                    <th scope="col">
                      <span className="rev-visually-hidden">Ação</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr
                      key={r.draftId}
                      ref={(el) => {
                        rowRefs.current[i] = el;
                      }}
                      tabIndex={i === cur ? 0 : -1}
                      className={i === cur ? 'rev-row rev-row--active' : 'rev-row'}
                      aria-current={i === cur ? 'true' : undefined}
                      onFocus={() => setActive(i)}
                      onDoubleClick={() => open(i)}
                    >
                      <td>
                        <span className="rev-case">{r.caseLabel}</span>
                      </td>
                      <td className="rev-c-num rev-num">v{r.versionNo}</td>
                      <td>
                        <StatusBadge tone={STATUS_TONE[r.status]}>{STATUS_SHORT[r.status]}</StatusBadge>
                        <span className="rev-visually-hidden">: {QUEUE_STATUS_LABEL[r.status]}</span>
                      </td>
                      <td className={`rev-c-num rev-num${r.high ? ' rev-n--high' : ' rev-n--zero'}`}>{r.reviewedAt ? r.high : '—'}</td>
                      <td className={`rev-c-num rev-num${r.medium ? ' rev-n--medium' : ' rev-n--zero'}`}>{r.reviewedAt ? r.medium : '—'}</td>
                      <td className={`rev-c-num rev-num${r.low ? '' : ' rev-n--zero'}`}>{r.reviewedAt ? r.low : '—'}</td>
                      <td className="rev-num rev-when">{r.reviewedAt ? fmtDateTime(r.reviewedAt) : 'Nunca'}</td>
                      <td>
                        <Link to={`/revisor/${r.draftId}`} tabIndex={i === cur ? 0 : -1}>
                          {r.status === 'not_run' ? 'Revisar' : 'Abrir'}
                          <span className="rev-visually-hidden"> relatório de {r.caseLabel}</span>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      <ShortcutHelp open={help} onClose={() => setHelp(false)} items={queueShortcuts()} />
    </>
  );
}
