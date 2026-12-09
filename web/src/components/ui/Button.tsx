import type { ButtonHTMLAttributes } from "react";
import spinnerPrimary from "../../assets/spinner-primary.svg";
import spinnerSecondary from "../../assets/spinner-secondary.svg";
import spinnerGhost from "../../assets/spinner-ghost.svg";
import spinnerDestructive from "../../assets/spinner-destructive.svg";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "link";

const SPINNER: Record<ButtonVariant, string> = {
  primary: spinnerPrimary,
  secondary: spinnerSecondary,
  ghost: spinnerGhost,
  link: spinnerGhost,
  destructive: spinnerDestructive,
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Spinner + rótulo mantido; não muda de tamanho (DSC-001). */
  loading?: boolean;
}

/**
 * DSC-001. Um Primary por região (DSP-002). Rótulo verbo-primeiro.
 * Disabled sempre acompanhado de motivo em texto (use aria-describedby no chamador).
 */
export function Button({ variant = "primary", loading = false, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={["pj-btn", `pj-btn--${variant}`, className].filter(Boolean).join(" ")}
    >
      {loading && <img className="pj-btn__spinner" src={SPINNER[variant]} alt="" width={16} height={16} />}
      <span>{children}</span>
    </button>
  );
}
