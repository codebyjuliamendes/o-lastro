/** Formatação de data para exibição (pt-BR). */
export const fmtDate = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
export const fmtDateTime = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
