// ENV-020/021/024/025, QLT-ISO-001, SEC-CI-014: o lint estático precisa REPROVAR migração ruim (vermelho) e aprovar a boa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintSql } from '../../tools/lint-migrations';

const HEAD = "set lock_timeout = '3s'; set statement_timeout = '30s';\n";
const rules = (sql: string) => lintSql('x.sql', sql).map((x) => x.rule);

const GOOD =
  HEAD +
  `
create table app.things (id uuid primary key, tenant_id uuid not null references app.tenants(id), name text not null);
alter table app.things enable row level security;
alter table app.things force row level security;
create policy things_select on app.things for select using (tenant_id = (select app.tenant_id()));
create index things_tenant_idx on app.things (tenant_id);
`;

test('migração boa passa sem achados', () => assert.deepEqual(rules(GOOD), []));

const BAD: Array<[string, string, string]> = [
  ['MIG-001', 'sem lock_timeout', GOOD.replace("set lock_timeout = '3s'; ", '')],
  ['MIG-001', 'sem statement_timeout', GOOD.replace("set statement_timeout = '30s';", '')],
  [
    'MIG-TENANT',
    'tabela sem tenant_id',
    HEAD +
      'create table app.t2 (id uuid primary key); alter table app.t2 enable row level security; alter table app.t2 force row level security; create policy p on app.t2 for select using (true);',
  ],
  ['MIG-RLS', 'sem ENABLE RLS', GOOD.replace('alter table app.things enable row level security;', '')],
  ['MIG-RLS', 'sem FORCE RLS', GOOD.replace('alter table app.things force row level security;', '')],
  ['MIG-RLS', 'sem política', GOOD.replace(/create policy[^;]*;/, '')],
  ['MIG-RLS', 'desliga RLS', HEAD + 'alter table app.memberships no force row level security;'],
  ['MIG-RLS', 'DROP POLICY sem recriar', HEAD + 'drop policy memberships_select on app.memberships;'],
  ['MIG-DESTRUCTIVE', 'DROP TABLE', HEAD + 'drop table app.things;'],
  ['MIG-DESTRUCTIVE', 'TRUNCATE', HEAD + 'truncate app.things;'],
  ['MIG-CONTRACT', 'DROP COLUMN', HEAD + 'alter table app.things drop column name;'],
  ['MIG-CONTRACT', 'RENAME COLUMN', HEAD + 'alter table app.things rename column name to nome;'],
  ['MIG-REWRITE', 'ALTER TYPE de coluna', HEAD + 'alter table app.things alter column name type varchar(10);'],
  ['MIG-NOTNULL', 'SET NOT NULL direto', HEAD + 'alter table app.things alter column name set not null;'],
  ['MIG-INDEX', 'índice sem CONCURRENTLY em tabela existente', HEAD + 'create index i on app.memberships (user_id);'],
  ['MIG-INDEX', 'CONCURRENTLY sem no-transaction', HEAD + 'create index concurrently i on app.memberships (user_id);'],
  ['MIG-CONSTRAINT', 'constraint sem NOT VALID', HEAD + 'alter table app.memberships add constraint c check (role is not null);'],
  ['MIG-IMMUTABLE', 'desativa gatilho', HEAD + 'alter table audit.events disable trigger events_no_update;'],
  ['MIG-IMMUTABLE', 'dropa gatilho de imutabilidade', HEAD + 'drop trigger events_no_delete on audit.events;'],
  ['MIG-GRANT', 'GRANT a authenticated', HEAD + 'grant select on app.memberships to authenticated;'],
  ['MIG-ROLE', 'BYPASSRLS', HEAD + 'create role evil bypassrls;'],
  ['MIG-TIME', 'timestamp sem fuso', HEAD + 'alter table app.memberships add column x timestamp;'],
  ['MIG-DEFINER', 'DEFINER sem search_path', HEAD + 'create function app.f() returns int language sql security definer as $$ select 1 $$;'],
  ['MIG-ENUM', 'enum misturado com DDL', HEAD + "alter type app.member_role add value 'x'; create table app.z (id int);"],
];
for (const [rule, name, sql] of BAD) {
  test(`reprova: ${name} (${rule})`, () => assert.ok(rules(sql).includes(rule), `esperava ${rule}, veio ${JSON.stringify(rules(sql))}`));
}

test('exceção revisada (-- lint:allow) é respeitada e restrita à regra citada', () => {
  const sql = HEAD + '-- lint:allow MIG-CONTRACT TKT-1 contração aprovada\nalter table app.things drop column name;';
  assert.deepEqual(rules(sql), []);
  assert.ok(rules(sql.replace('MIG-CONTRACT', 'MIG-INDEX')).includes('MIG-CONTRACT'));
});

test('SECURITY DEFINER com search_path passa', () =>
  assert.ok(
    !rules(HEAD + 'create function app.f() returns int language sql security definer set search_path = pg_catalog as $$ select 1 $$;').includes('MIG-DEFINER'),
  ));

test('achado 5: SECURITY DEFINER (a partir da 0012) sem REVOKE EXECUTE ... FROM PUBLIC é reprovado; com REVOKE passa', () => {
  const fn = HEAD + 'create function ops.f1() returns int language sql security definer set search_path = pg_temp as $$ select 1 $$;\n';
  const bad = lintSql('0099_x.sql', fn).map((x) => x.rule);
  assert.ok(bad.includes('MIG-DEFINER-REVOKE'), JSON.stringify(bad));
  assert.deepEqual(lintSql('0099_x.sql', fn + 'revoke execute on function ops.f1() from public;'), []);
});
