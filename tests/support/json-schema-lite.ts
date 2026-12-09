// Validador MÍNIMO de JSON Schema (o subconjunto que o contrato OpenAPI v1 usa) para o teste de contrato (QLT-TST-005), sem dependência nova.
// Cobre: type (inclusive união com "null"), required, properties, items, enum, format uuid/date-time. Ignora o que não conhece (não afirma conformidade
// além do que verifica). additionalProperties NÃO é verificado: campo a mais é compatível (mudança aditiva, doc 05 §2 / ADR-020).
export type Schema = {
  type?: string | string[];
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  enum?: unknown[];
  format?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

export function validate(value: unknown, schema: Schema | null | undefined, path = '$'): string[] {
  if (!schema || Object.keys(schema).length === 0) return [];
  const out: string[] = [];
  const t = typeOf(value);
  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = allowed.some((a) => a === t || (a === 'number' && (t === 'integer' || t === 'number')) || (a === 'integer' && t === 'integer'));
    if (!ok) return [`${path}: tipo ${t}, esperado ${allowed.join('|')}`];
  }
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: valor fora do enum`);
  if (typeof value === 'string' && schema.format === 'uuid' && !UUID.test(value)) out.push(`${path}: não é uuid`);
  if (typeof value === 'string' && schema.format === 'date-time' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value))
    out.push(`${path}: não é date-time ISO 8601 com Z/offset`);
  if (t === 'object') {
    const o = value as Record<string, unknown>;
    for (const r of schema.required ?? []) if (!(r in o)) out.push(`${path}: falta campo obrigatório "${r}"`);
    for (const [k, s] of Object.entries(schema.properties ?? {})) if (k in o) out.push(...validate(o[k], s, `${path}.${k}`));
  }
  if (t === 'array' && schema.items) (value as unknown[]).forEach((v, i) => out.push(...validate(v, schema.items, `${path}[${i}]`)));
  return out;
}
