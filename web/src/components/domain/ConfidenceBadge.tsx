export type ConfidenceBand = "high" | "mid" | "low" | "none";
const BAND: Record<ConfidenceBand, { text: string; on: number }> = {
  high: { text: "Alta", on: 3 }, mid: { text: "Média", on: 2 }, low: { text: "Baixa", on: 1 }, none: { text: "Sem confiança", on: 0 },
};

/** DSC-010. Alta usa info (azul), nunca verde: confiança não é aprovação. */
export function ConfidenceBadge({ band, why }: { band: ConfidenceBand; why?: string }) {
  const b = BAND[band];
  return (
    <span className="pj-conf">
      <span className={`pj-badge pj-badge--conf-${band}`}>
        <span className="pj-meter" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className={i < b.on ? "pj-meter__seg pj-meter__seg--on" : "pj-meter__seg"} />
          ))}
        </span>
        Confiança: {b.text}
      </span>
      {why && <span className="pj-conf__why">Por quê: {why}</span>}
    </span>
  );
}
