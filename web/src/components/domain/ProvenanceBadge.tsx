import { Icon, type IconName } from "../ui/Icon";

export type ProvenanceKey =
  | "ai-text:suggested" | "ai-text:checked" | "ai-text:corrected"
  | "ai-ocr:suggested" | "ai-ocr:checked" | "ai-ocr:corrected"
  | "human:checked" | "rule:checked" | "attendant:checked"
  | "draft-ai:suggested" | "draft-ai:checked" | "draft-ai:corrected";

type Kind = "suggested" | "human" | "neutral";
const DEF: Record<ProvenanceKey, { kind: Kind; icon: IconName; label: (by?: string) => string }> = {
  "ai-text:suggested": { kind: "suggested", icon: "spark", label: () => "Sugerido pela IA" },
  "ai-text:checked": { kind: "human", icon: "check", label: (by) => `Conferido${by ? ` por ${by}` : ""}` },
  "ai-text:corrected": { kind: "human", icon: "pencil", label: (by) => `Corrigido${by ? ` por ${by}` : ""}` },
  "ai-ocr:suggested": { kind: "suggested", icon: "spark", label: () => "Lido por OCR · sugerido" },
  "ai-ocr:checked": { kind: "human", icon: "check", label: () => "Lido por OCR · conferido" },
  "ai-ocr:corrected": { kind: "human", icon: "pencil", label: () => "Lido por OCR · corrigido" },
  "human:checked": { kind: "human", icon: "check", label: (by) => `Informado${by ? ` por ${by}` : ""}` },
  "rule:checked": { kind: "neutral", icon: "eq", label: () => "Calculado por regra" },
  "attendant:checked": { kind: "neutral", icon: "person", label: () => "Recebido por atendente" },
  "draft-ai:suggested": { kind: "suggested", icon: "spark", label: () => "Minuta sugerida pela IA" },
  "draft-ai:checked": { kind: "human", icon: "check", label: () => "Minuta aprovada por pessoa" },
  "draft-ai:corrected": { kind: "human", icon: "pencil", label: () => "Minuta corrigida por pessoa" },
};

/** DSC-009. Tracejado = sugerido pela IA (ninguém conferiu); contínuo = conferido/corrigido por pessoa. Nunca verde para IA. */
export function ProvenanceBadge({ value, by }: { value: ProvenanceKey; by?: string }) {
  const d = DEF[value];
  return (
    <span className={`pj-badge pj-badge--prov-${d.kind}`}>
      <Icon name={d.icon} />
      {d.label(by)}
    </span>
  );
}
