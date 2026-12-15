import { StatusBadge, type StatusTone } from '../../../components';
import { BLOCK_LABEL, BLOCK_SIGN, blockSummary, diffStats, sideOps, type BlockDiff, type BlockKind, type DiffOp } from './logic';
import './modelos.css';

/** Diff que não depende só de cor: sinal + / − visível, leitor de tela recebe "incluído:"/"removido:", e há sublinhado/tachado. */
export function DiffText({ ops, side }: { ops: DiffOp[]; side: 'before' | 'after' }) {
  const shown = sideOps(ops, side);
  if (shown.length === 0) return <span className="app-sub">(vazio)</span>;
  return (
    <>
      {shown.map((o, i) =>
        o.kind === 'equal' ? (
          <span key={i}>{o.text}</span>
        ) : o.kind === 'add' ? (
          <ins key={i} className="mod-ins">
            <span className="mod-sign" aria-hidden="true">
              +
            </span>
            <span className="mod-sr">incluído: </span>
            {o.text}
          </ins>
        ) : (
          <del key={i} className="mod-del">
            <span className="mod-sign" aria-hidden="true">
              −
            </span>
            <span className="mod-sr">removido: </span>
            {o.text}
          </del>
        ),
      )}
    </>
  );
}

const TONE: Record<BlockKind, StatusTone> = { equal: 'neutral', changed: 'warning', added: 'success', removed: 'danger' };

export function DiffLegend() {
  return (
    <p className="mod-legend app-sub">
      <span>
        <ins className="mod-ins">+ texto incluído</ins>
      </span>
      <span>
        <del className="mod-del">− texto removido</del>
      </span>
      <span>Cada bloco traz também o rótulo por escrito (Alterado, Incluído, Removido).</span>
    </p>
  );
}

export function DiffPanel({ diffs, beforeLabel, afterLabel }: { diffs: BlockDiff[]; beforeLabel: string; afterLabel: string }) {
  const sum = blockSummary(diffs);
  const total = diffs.reduce((acc, d) => ({ added: acc.added + diffStats(d.ops).added, removed: acc.removed + diffStats(d.ops).removed }), { added: 0, removed: 0 });
  return (
    <div className="mod-diff">
      <p role="status" className="app-sub">
        {sum.changed} alterado(s), {sum.added} incluído(s), {sum.removed} removido(s), {sum.equal} sem alteração · {total.added} palavra(s) incluída(s), {total.removed} removida(s).
      </p>
      <DiffLegend />
      {diffs.map((d, i) => {
        const cols = (
          <div className="mod-diff__cols">
            <div>
              <span className="mod-diff__label">{beforeLabel}</span>
              <p className="mod-diff__cell">{d.kind === 'added' ? <span className="app-sub">(não existia)</span> : <DiffText ops={d.ops} side="before" />}</p>
            </div>
            <div>
              <span className="mod-diff__label">{afterLabel}</span>
              <p className="mod-diff__cell mod-diff__cell--after">{d.kind === 'removed' ? <span className="app-sub">(removido)</span> : <DiffText ops={d.ops} side="after" />}</p>
            </div>
          </div>
        );
        return (
          <article key={`${d.heading}-${i}`} className="mod-diff__block" aria-label={`${d.heading}: ${BLOCK_LABEL[d.kind]}`}>
            <div className="mod-diff__head">
              <h3 className="app-h2">{d.heading}</h3>
              <StatusBadge tone={TONE[d.kind]}>
                {BLOCK_SIGN[d.kind]} {BLOCK_LABEL[d.kind]}
              </StatusBadge>
            </div>
            {d.kind === 'equal' ? (
              <details>
                <summary>Ver texto (igual nas duas versões)</summary>
                {cols}
              </details>
            ) : (
              cols
            )}
          </article>
        );
      })}
    </div>
  );
}
