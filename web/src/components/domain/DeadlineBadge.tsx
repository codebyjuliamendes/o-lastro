import { Icon } from "../ui/Icon";

export type DeadlineKind = "internal" | "procedural-confirmed" | "procedural-candidate";
export type DeadlineUrgency = "normal" | "soon" | "today" | "overdue";

const KIND: Record<DeadlineKind, { text: string; icon: "clock" | "scales" }> = {
  internal: { text: "INTERNO", icon: "clock" },
  "procedural-confirmed": { text: "PROCESSUAL · confirmado", icon: "scales" },
  "procedural-candidate": { text: "PROCESSUAL · candidato a confirmar", icon: "scales" },
};
const URGENCY: Record<DeadlineUrgency, string> = { normal: "", soon: "em breve", today: "vence hoje", overdue: "vencido" };

/**
 * DSC-011. `kind` é obrigatório: tipo nunca omitido (RI-4). Candidato NÃO é prazo: exige confirmação humana.
 * `dateLabel` já vem por extenso e formatado pelo chamador (ex.: "quinta-feira, 12 de março").
 */
export function DeadlineBadge({ kind, urgency = "normal", dateLabel }: { kind: DeadlineKind; urgency?: DeadlineUrgency; dateLabel: string }) {
  const k = KIND[kind];
  const u = URGENCY[urgency];
  const alert = urgency === "today" || urgency === "overdue";
  return (
    <span className={`pj-badge pj-badge--deadline-${kind}`}>
      <Icon name={k.icon} />
      {[k.text, dateLabel, u].filter(Boolean).join(" · ")}
      {alert && <Icon name="alert" />}
    </span>
  );
}
