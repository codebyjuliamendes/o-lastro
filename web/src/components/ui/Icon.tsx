// Glifos do conjunto Icon (Figma, página Icon). Provisórios (PEND-V-11). Cor via currentColor.
const PATHS = {
  spark: { d: "M7 0 L8.6 5.4 L14 7 L8.6 8.6 L7 14 L5.4 8.6 L0 7 L5.4 5.4 Z", solid: true },
  check: { d: "M2 7.5 L5.5 11 L12 3" },
  pencil: { d: "M2 12 L2.5 9.5 L10 2 L12 4 L4.5 11.5 Z" },
  eq: { d: "M2 5 L12 5 M2 9 L12 9" },
  person: { d: "M3 12 L3 10 Q3 8 7 8 Q11 8 11 10 L11 12 Z M7 2 L9 4 L7 6 L5 4 Z" },
  scales: { d: "M7 2 L7 12 M3 12 L11 12 M2 4 L12 4 M2 4 L0.7 8 L3.3 8 Z M12 4 L10.7 8 L13.3 8 Z" },
  alert: { d: "M7 2 L13 12 L1 12 Z M7 6 L7 9 M7 10.6 L7 10.7" },
  info: { d: "M7 6 L7 10 M7 3.6 L7 3.7" },
  x: { d: "M3 3 L11 11 M11 3 L3 11" },
  doc: { d: "M3 1 L9 1 L12 4 L12 13 L3 13 Z M9 1 L9 4 L12 4", width: 1.4 },
  clock: { d: "M7 4 L7 7 L9 8.5", width: 1.4, circle: true },
  dot: { d: "", dot: true },
} as const satisfies Record<string, { d: string; solid?: boolean; width?: number; circle?: boolean; dot?: boolean }>;

export type IconName = keyof typeof PATHS;

/** Decorativo: o rótulo acessível vem sempre do texto vizinho (REQ-UX-010). */
export function Icon({ name }: { name: IconName }) {
  const p: { d: string; solid?: boolean; width?: number; circle?: boolean; dot?: boolean } = PATHS[name];
  return (
    <svg className="pj-icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      {p.circle && <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />}
      {p.dot && <circle cx="7" cy="7" r="4" fill="currentColor" />}
      {p.d && (
        <path
          d={p.d}
          fill={p.solid ? "currentColor" : "none"}
          stroke={p.solid ? "none" : "currentColor"}
          strokeWidth={p.width ?? 1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
