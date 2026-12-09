// Aplicador de migrações forward-only (ENV-024). Lê db/migrations/NNNN_descricao.sql em ordem.
// - Cada arquivo roda em UMA transação, salvo se a 1ª linha for "-- migrate:no-transaction" (create index concurrently).
// - Registra checksum; migração já aplicada com conteúdo alterado ou removida = ERRO (nunca editar migração aplicada).
// - Conexão por variáveis PG* (PGHOST, PGPORT, PGUSER, PGDATABASE). Sem senha em arquivo.
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Client } from 'pg';

const NAME_RE = /^(\d{4})_[a-z0-9_]+\.sql$/;

export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
  noTx: boolean;
}

export const MIGRATIONS_DIR = join(__dirname, '..', '..', 'db', 'migrations');

export function listMigrations(dir: string): MigrationFile[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  files.forEach((f, i) => {
    const m = NAME_RE.exec(f);
    if (!m) throw new Error(`nome de migração inválido: ${f} (esperado NNNN_descricao_snake.sql)`);
    if (Number(m[1]) !== i + 1) throw new Error(`numeração não sequencial em ${f} (esperado ${String(i + 1).padStart(4, '0')})`);
  });
  return files.map((f) => {
    const sql = readFileSync(join(dir, f), 'utf8');
    return { name: f, sql, checksum: createHash('sha256').update(sql).digest('hex'), noTx: sql.startsWith('-- migrate:no-transaction') };
  });
}

/** Divide o SQL em comandos por ponto e vírgula fora de comentários (linha e bloco), aspas simples/duplas e blocos dollar-quoted. */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    const two = sql.slice(i, i + 2);
    if (two === '--') {
      const e = sql.indexOf('\n', i);
      i = e === -1 ? sql.length : e;
    } else if (two === '/*') {
      const e = sql.indexOf('*/', i + 2);
      i = e === -1 ? sql.length : e + 2;
    } else if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === ch && sql[j + 1] !== ch)) j += sql[j] === ch ? 2 : 1;
      cur += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '$') {
      const m = /^\$([A-Za-z_][A-Za-z_0-9]*)?\$/.exec(sql.slice(i));
      if (m) {
        const e = sql.indexOf(m[0], i + m[0].length);
        const end = e === -1 ? sql.length : e + m[0].length;
        cur += sql.slice(i, end);
        i = end;
      } else {
        cur += ch;
        i++;
      }
    } else if (ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i++;
    } else {
      cur += ch;
      i++;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export async function migrate(client: Client, dir: string = MIGRATIONS_DIR, log: (m: string) => void = console.log): Promise<number> {
  await client.query('create schema if not exists ops');
  await client.query(`create table if not exists ops.schema_migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now())`);
  const rows = (await client.query<{ name: string; checksum: string }>('select name, checksum from ops.schema_migrations')).rows;
  const applied = new Map(rows.map((r) => [r.name, r.checksum]));
  const files = listMigrations(dir);
  const known = new Set(files.map((f) => f.name));
  for (const name of applied.keys()) if (!known.has(name)) throw new Error(`migração aplicada ausente no repositório: ${name}`);
  let count = 0;
  for (const f of files) {
    if (applied.has(f.name)) {
      if (applied.get(f.name) !== f.checksum) throw new Error(`migração já aplicada foi ALTERADA: ${f.name} (crie uma nova migração)`);
      continue;
    }
    log(`aplicando ${f.name}`);
    try {
      if (!f.noTx) await client.query('begin');
      if (f.noTx) {
        // CREATE INDEX CONCURRENTLY não roda em bloco de transação: o protocolo simples agrupa vários comandos numa transação implícita,
        // então cada comando vai separado (respeitando aspas e blocos dollar-quoted, p.ex. DO $$ ... $$).
        for (const st of splitStatements(f.sql)) await client.query(st);
      } else await client.query(f.sql);
      await client.query('insert into ops.schema_migrations (name, checksum) values ($1, $2)', [f.name, f.checksum]);
      if (!f.noTx) await client.query('commit');
    } catch (e) {
      if (!f.noTx) await client.query('rollback');
      throw new Error(`falha em ${f.name}: ${(e as Error).message}`);
    }
    count++;
  }
  log(`${count} migração(ões) aplicada(s); ${applied.size} já existente(s)`);
  return count;
}

if (require.main === module) {
  void (async () => {
    const client = new Client();
    await client.connect();
    try {
      await migrate(client);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    } finally {
      await client.end();
    }
  })();
}
