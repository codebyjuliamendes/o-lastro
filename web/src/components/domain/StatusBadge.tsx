import type { ReactNode } from "react";
import { Icon, type IconName } from "../ui/Icon";

export type StatusTone = "neutral" | "info" | "warning" | "success" | "danger";
const ICON: Record<StatusTone, IconName> = { neutral: "dot", info: "info", warning: "alert", success: "check", danger: "x" };

/** DSC-008. Texto + ícone obrigatórios; cor só reforça. O mapa EST-* -> tone vive num único módulo (PEND-V-11). */
export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={`pj-badge pj-badge--status-${tone}`}>
      <Icon name={ICON[tone]} />
      {children}
    </span>
  );
}
