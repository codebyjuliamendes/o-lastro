import { createHash } from 'node:crypto';
import { ZodType } from 'zod';
import { Tx } from './database';
import { Page, decodeCursor, encodeCursor, parseLimit } from './http';
import { ProblemError } from './problem';
import { RequestContext } from './request-context';

// Utilidades de borda REST compartilhadas (doc 05 §2, §7, §8). Sem regra de negócio.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Timestamp ISO 8601 com Z, vindo do banco como texto (evita Date/fuso). Usar só em constantes SQL (nunca com entrada do usuário). */
export const isoCol = (col: string, alias: string): string => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${alias}`;

/** Corpo validado na borda (zod). 422 validation_failed com ponteiros JSON; sem eco de valores. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  throw new ProblemError(
    422,
    'validation_failed',
    'Falha de validação',
    r.error.issues.map((i) => ({ pointer: `/${i.path.join('/')}`, code: i.code, message: i.message })),
  );
}

export const failBadRequest = (m: string): never => {
  throw new ProblemError(400, 'invalid_request', m);
};

/** If-Match obrigatório em mutação de recurso versionado: ausente 428; malformado 400. Aceita W/"n" e "n". */
export function parseIfMatch(h: unknown): number {
  if (h === undefined || h === '') throw new ProblemError(428, 'precondition_required', 'Cabeçalho If-Match obrigatório');
  const m = typeof h === 'string' ? /^(?:W\/)?"(\d{1,9})"$/.exec(h.trim()) : null;
  if (!m) throw new ProblemError(400, 'invalid_request', 'If-Match inválido');
  return Number(m[1]);
}
export const preconditionFailed = (): never => {
  throw new ProblemError(412, 'precondition_failed', 'Recurso alterado por outra requisição');
};
export const notFound = (): never => {
  throw new ProblemError(404, 'not_found', 'Não encontrado');
};
export const invalidState = (m = 'Estado inválido para a operação'): never => {
  throw new ProblemError(409, 'invalid_state', m);
};

/** Paginação por cursor opaco keyset (REQ-API-050/051). `key` = valor de ordenação em texto; `id` = desempate. */
export interface KeysetCursor {
  k: string;
  id: string;
}
export function readPage(q: { limit?: string; cursor?: string }): { limit: number; after: KeysetCursor | null } {
  const limit = parseLimit(q.limit, failBadRequest);
  if (q.cursor === undefined) return { limit, after: null };
  const bad = (): never => {
    throw new ProblemError(400, 'invalid_cursor', 'Cursor inválido');
  };
  const c = decodeCursor<{ k?: unknown; id?: unknown }>(q.cursor, bad);
  if (typeof c.k !== 'string' || typeof c.id !== 'string' || !UUID_RE.test(c.id) || c.k.length > 64) return bad();
  return { limit, after: { k: c.k, id: c.id } };
}
export function toPage<T>(rows: T[], limit: number, cursorOf: (r: T) => KeysetCursor): Page<T> {
  const data = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = data[data.length - 1];
  return { data, page: { nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null, hasMore } };
}

// ----------------------------- Idempotência (REQ-API-040; ops.idempotency_keys) -----------------------------
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export interface IdemOutcome<T> {
  status: number;
  body: T;
  replayed: boolean;
}
/**
 * Mesma chave + mesmo pedido: repete a resposta gravada (Idempotency-Replayed). Pedido diferente: 422 idempotency_key_reused.
 * A reserva da chave e o efeito de negócio ficam na MESMA transação: rollback libera a chave; chave concorrente espera o commit da primeira.
 */
export async function runIdempotent<T>(
  tx: Tx,
  ctx: RequestContext,
  a: {
    key: unknown;
    required: boolean;
    scope: string;
    request: unknown;
    /** S3 (PEND-V-75): replay refaz a checagem de escopo do caso (usuário pode ter perdido acesso desde a 1ª chamada): 404 se não visível. */
    caseId?: string;
    /** S3: replay mais antigo que isto (s) é recusado (409 idempotency_replay_expired); padrão = TTL da chave (24 h). */
    replayTtlS?: number;
    /** Corpo com PII não vai a `idempotency_keys`: grava só um instantâneo mínimo (`store`) e o replay reconstrói a resposta (`restore`) relendo o recurso. */
    snapshot?: { store: (body: T) => unknown; restore: (stored: unknown) => Promise<T> };
  },
  exec: () => Promise<{ status: number; body: T }>,
): Promise<IdemOutcome<T>> {
  if (a.key === undefined || a.key === '') {
    if (a.required) throw new ProblemError(400, 'idempotency_key_required', 'Cabeçalho Idempotency-Key obrigatório');
    return { ...(await exec()), replayed: false };
  }
  if (typeof a.key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(a.key)) throw new ProblemError(400, 'invalid_request', 'Idempotency-Key inválida');
  const hash = createHash('sha256')
    .update(canonical({ s: a.scope, m: ctx.membershipId, r: a.request }))
    .digest();
  // B1: purga oportunista (lote pequeno, escopo do tenant pela RLS) e chave expirada nunca é reutilizada (TTL de 24 h; ops.idempotency_keys.expires_at).
  await tx.query(
    `delete from ops.idempotency_keys where tenant_id = $1 and ctid in (select ctid from ops.idempotency_keys where tenant_id = $1 and expires_at < now() limit 50)`,
    [ctx.tenantId],
  );
  const ins = await tx.query(
    'insert into ops.idempotency_keys (tenant_id, key, scope, request_hash) values ($1,$2,$3,$4) on conflict do nothing returning key',
    [ctx.tenantId, a.key, a.scope, hash],
  );
  if (ins.rowCount === 1) {
    const out = await exec();
    await tx.query(
      `update ops.idempotency_keys set state = 'completed', response_status = $3, response_body = $4::jsonb, locked_until = now() where tenant_id = $1 and key = $2`,
      [ctx.tenantId, a.key, out.status, JSON.stringify(a.snapshot ? a.snapshot.store(out.body) : out.body)],
    );
    return { ...out, replayed: false };
  }
  const cur = (
    await tx.query<{ scope: string; request_hash: Buffer; state: string; response_status: number | null; response_body: T | null; age_s: number }>(
      'select scope, request_hash, state, response_status, response_body, extract(epoch from (now() - created_at))::float8 as age_s from ops.idempotency_keys where tenant_id = $1 and key = $2',
      [ctx.tenantId, a.key],
    )
  ).rows[0];
  if (!cur || cur.scope !== a.scope || !cur.request_hash.equals(hash))
    throw new ProblemError(422, 'idempotency_key_reused', 'Idempotency-Key já usada com outro pedido');
  if (cur.state !== 'completed' || cur.response_status === null) throw new ProblemError(409, 'idempotency_in_progress', 'Pedido idêntico em execução');
  if (a.replayTtlS !== undefined && cur.age_s > a.replayTtlS)
    throw new ProblemError(409, 'idempotency_replay_expired', 'Replay fora da janela permitida: consulte o recurso');
  if (a.caseId) await requireCase(tx, ctx, a.caseId); // autorização refeita no replay: perdeu acesso = 404, sem devolver a resposta gravada
  return { status: cur.response_status, body: a.snapshot ? await a.snapshot.restore(cur.response_body) : (cur.response_body as T), replayed: true };
}

// ----------------------------- Merge Patch (RFC 7396) com colunas em lista fechada -----------------------------
/** Monta `update <tabela> set ...` só com colunas da lista fechada `cols` (campo da API -> coluna). A tabela e as colunas são constantes do código, nunca entrada. */
export function buildPatch(
  table: string,
  cols: Record<string, string>,
  patch: Record<string, unknown>,
  tail: { idParam: string; extra?: string },
): { sql: string; values: unknown[] } {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [field, col] of Object.entries(cols)) {
    if (!(field in patch) || patch[field] === undefined) continue;
    values.push(patch[field]);
    sets.push(`${col} = $${values.length}`);
  }
  if (sets.length === 0)
    throw new ProblemError(422, 'validation_failed', 'Nenhum campo a alterar', [{ pointer: '/', code: 'empty_patch', message: 'Informe ao menos um campo' }]);
  values.push(tail.idParam);
  return { sql: `update ${table} set ${sets.join(', ')} where id = $${values.length}${tail.extra ? ` ${tail.extra}` : ''}`, values };
}

// ----------------------------- Auxiliares comuns de módulos filhos de caso -----------------------------
/** Chave de ordenação textual com microssegundos (cursor keyset opaco): usar como coluna `sort_key` nas listagens. */
export const tsKey = (col: string): string => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** 404 se o caso não existe NO TENANT ou não está no escopo do usuário (RLS de app.cases): objeto de outro tenant e inexistente são indistinguíveis. */
export async function requireCase(tx: Tx, ctx: RequestContext, caseId: string): Promise<{ stage: string; status: string; rowVersion: number }> {
  const r = await tx.query<{ stage: string; status: string; rowVersion: number }>(
    'select stage::text as stage, status::text as status, row_version as "rowVersion" from app.cases where tenant_id = $1 and id = $2',
    [ctx.tenantId, caseId],
  );
  return r.rows[0] ?? notFound();
}

/** Campo aceito pelo contrato mas sem coluna no modelo (lacuna): se vier preenchido, 422 explícito em vez de ser ignorado em silêncio. */
export function rejectUnsupported(body: Record<string, unknown>, fields: string[]): void {
  const bad = fields.filter((f) => body[f] !== undefined && body[f] !== null);
  if (bad.length)
    throw new ProblemError(
      422,
      'validation_failed',
      'Falha de validação',
      bad.map((f) => ({ pointer: `/${f}`, code: 'not_supported', message: 'Campo ainda não suportado neste corte (lacuna do modelo)' })),
    );
}

/** Erro de FK (23503) vira 422 apontando o campo; demais erros sobem inalterados. */
export function fkToValidation(e: unknown, map: Record<string, string>): unknown {
  if ((e as { code?: string })?.code !== '23503') return e;
  const detail = String((e as { constraint?: string }).constraint ?? '');
  for (const [frag, pointer] of Object.entries(map))
    if (detail.includes(frag))
      return new ProblemError(422, 'validation_failed', 'Falha de validação', [{ pointer, code: 'reference_not_found', message: 'Referência inexistente' }]);
  return e;
}

/** Valida que o membership é ativo no tenant (RLS de memberships: staff do tenant). Devolve false se inexistente/inativo. */
export async function isActiveMember(tx: Tx, tenantId: string, membershipId: string): Promise<boolean> {
  const r = await tx.query(`select 1 from app.memberships where tenant_id = $1 and id = $2 and status = 'active'`, [tenantId, membershipId]);
  return r.rowCount === 1;
}
export const fieldError = (pointer: string, code: string, message: string): ProblemError =>
  new ProblemError(422, 'validation_failed', 'Falha de validação', [{ pointer, code, message }]);
