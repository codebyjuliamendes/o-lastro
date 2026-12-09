// Comparação por CÓDIGO entre o texto de uma afirmação e o valor do fato citado (usada por minuta, revisor e resumo; nunca por LLM).
export interface FactValue {
  factType: string;
  valueText: string | null;
  valueNumeric: string | null;
  valueDate: string | null;
}
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** O texto da afirmação reproduz o valor do fato? Comparação por CÓDIGO (REQ-IA-REV-002/TRI-011): dinheiro por dígitos, data em ISO ou dd/mm/aaaa, texto normalizado. */
export function textShowsFactValue(text: string, f: FactValue): boolean {
  const t = strip(text);
  if (f.valueNumeric !== null) {
    // valores do texto em formato pt-BR ("1.000,00"), ISO ("1000.00") ou inteiro: igualdade numérica exata (sem substring)
    const want = Number(f.valueNumeric);
    return [...text.matchAll(/\d[\d.]*(?:,\d{1,2})?|\d+\.\d{1,2}(?!\d)/g)].some((m) => {
      const tok = m[0];
      const n = tok.includes(',')
        ? Number(tok.replace(/\./g, '').replace(',', '.'))
        : /^\d{1,3}(\.\d{3})+$/.test(tok)
          ? Number(tok.replace(/\./g, ''))
          : Number(tok);
      return Number.isFinite(n) && n === want;
    });
  }
  if (f.valueDate !== null) {
    const [y, m, d] = f.valueDate.split('-');
    return t.includes(f.valueDate) || t.includes(`${d}/${m}/${y}`);
  }
  if (f.valueText !== null) return t.includes(strip(f.valueText));
  return false;
}
