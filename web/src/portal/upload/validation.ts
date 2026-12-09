/**
 * Validação de UX SÓ de tipo e tamanho (PDF/JPG/PNG). Não é regra de negócio: o servidor decide e pode recusar
 * (REQ-POR-019/023). Limite é PROVISÓRIO ("por plano", VER-047/PEND-V-100): o front não conhece o limite real.
 */
export const ACCEPT_ATTR = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

export type LocalProblem = 'type' | 'size' | 'empty';

/** Devolve o MIME efetivo (do navegador ou pela extensão) e o problema local, se houver. */
export function checkFile(f: { name: string; size: number; type: string }): { mime?: string; problem?: LocalProblem } {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '';
  const mime = ALLOWED_MIME.has(f.type) ? f.type : f.type === '' ? EXT_MIME[ext] : undefined;
  if (!mime) return { problem: 'type' };
  if (f.size <= 0) return { mime, problem: 'empty' };
  if (f.size > MAX_FILE_BYTES) return { mime, problem: 'size' };
  return { mime };
}
