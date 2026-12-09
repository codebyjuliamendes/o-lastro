// S6: em produção NENHUM double pode estar ligado (falha fechada no boot). Todo double declara `isDouble = true`.
export const isDouble = (x: unknown): boolean =>
  (typeof x === 'object' || typeof x === 'function') && x !== null && (x as { isDouble?: unknown }).isDouble === true;

/** ÚNICA definição de "produção" (PEND-V-92 S7): só development/test/ausente são ambientes de desenvolvimento; "prod", "staging", "preview" etc. contam como produção. */
export const isProductionLike = (nodeEnv: string | undefined): boolean => !(nodeEnv === undefined || nodeEnv === 'development' || nodeEnv === 'test');

/** Boot de serviço: NODE_ENV tem de ser declarado (ausente = erro, não "desenvolvimento" por omissão). */
export function requireNodeEnv(nodeEnv: string | undefined): string {
  if (nodeEnv === undefined || nodeEnv.trim() === '') throw new Error('NODE_ENV é obrigatório no boot (development, test ou o nome do ambiente real)');
  return nodeEnv;
}

/** Lança se `nodeEnv === 'production'` e qualquer peça nomeada for double. `parts` = instâncias resolvidas das portas (storage, canal, política, LLM, OCR...). */
export function assertNoDoubles(nodeEnv: string | undefined, parts: Record<string, unknown>): void {
  // S3 (security-reviewer): allowlist. Doubles só em development/test (ou NODE_ENV ausente); "prod", "Production", "staging" etc. contam como produção.
  if (!isProductionLike(nodeEnv)) return;
  const bad = Object.entries(parts)
    .filter(([, v]) => isDouble(v))
    .map(([k]) => k);
  if (bad.length) throw new Error(`NODE_ENV=production proíbe double em: ${bad.join(', ')} (adaptadores reais pendentes: PEND-V-53, P-IA-1)`);
}
