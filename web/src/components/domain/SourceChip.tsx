import type { ButtonHTMLAttributes } from "react";
import { Icon } from "../ui/Icon";

export type SourceChipState = "default" | "open" | "no-source" | "divergent" | "old-version";

export interface SourceChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  state?: SourceChipState;
  /** Ex.: "Contrato.pdf · p. 3". Ignorado com `count > 1` e em `no-source`. */
  label?: string;
  count?: number;
}

/** DSC-012. Botão real: abre o SourcePanel e devolve o foco ao fechar. Sem fonte não vira fato em minuta (RI-2). */
export function SourceChip({ state = "default", label = "", count = 1, type = "button", className, ...rest }: SourceChipProps) {
  const multi = count > 1;
  const base = multi ? `${count} fontes` : label;
  const text = state === "no-source" ? "Sem fonte" : state === "divergent" ? `Divergente · ${multi ? `${count} fontes` : label}` : state === "old-version" ? `${base} · versão anterior` : base;
  return (
    <button {...rest} type={type} aria-pressed={state === "open" ? true : undefined} className={["pj-chip", `pj-chip--${state}`, className].filter(Boolean).join(" ")}>
      <Icon name={state === "no-source" || state === "divergent" ? "alert" : "doc"} />
      {text}
    </button>
  );
}
