import type { ReactNode } from 'react';

/** Ícones de traço (24x24, currentColor). SVG próprio, decorativo: o texto do link é o nome acessível. */
const P: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  briefcase: 'M3 7h18v13H3z M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2 M3 13h18',
  plus: 'M12 8v8 M8 12h8 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  check: 'M9 12l2 2 4-4 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  calendar: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M16 3v4 M8 3v4 M4 11h16',
  pen: 'M4 20h4L19 9l-4-4L4 16z M14 6l4 4',
  download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  message: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z',
  file: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M14 3v5h5',
  columns: 'M4 5h16v14H4z M12 5v14',
  dollar: 'M12 3v18 M16 7.5C15 6.5 13.7 6 12 6c-2.2 0-4 1-4 3s1.8 2.7 4 3 4 1 4 3-1.8 3-4 3c-1.8 0-3.2-.6-4.2-1.7',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c0-3.3 2.9-6 6.5-6s6.5 2.7 6.5 6 M17 4.5a3.5 3.5 0 0 1 0 6.5 M21.5 20c0-2.6-1.7-4.8-4-5.6',
  building: 'M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17 M15 9h4a1 1 0 0 1 1 1v11 M2 21h20 M8 8h3 M8 12h3 M8 16h3',
  lock: 'M6 11h12v10H6z M8 11V8a4 4 0 0 1 8 0v3',
  phone: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M11 18h2',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 16l.8 2 2 .8-2 .8L19 22l-.8-2-2-.8 2-.8z',
  server: 'M3 6h18v5H3z M3 13h18v5H3z M7 8.5h.01 M7 15.5h.01',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  back: 'M19 12H5 M12 19l-7-7 7-7',
  rocket: 'M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2 M12 15l-3-3a22 22 0 0 1 2-4 12 12 0 0 1 9-5c0 3-1 7-5 11a22 22 0 0 1-4 2z M9 12H4s.5-3 2-4c1.3-.9 4 0 4 0',
  chart: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  history: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 7v5l3 2',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 12 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  inbox: 'M4 13l2-8h12l2 8 M4 13v6h16v-6 M4 13h5l1 2h4l1-2h5',
  alert: 'M12 4l9 16H3z M12 10v4 M12 17h.01',
  chevron: 'M6 9l6 6 6-6',
  dot: 'M12 12h.01',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18 }: { name: IconName | string; size?: number }): ReactNode {
  const d = P[name] ?? P.dot!;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
