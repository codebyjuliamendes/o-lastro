// Lint de catálogo (SEC-CI-001/002/005/008/009, ARQ-CI-001/003/008/009, TST-DAT-001/007) + CONTROLE NEGATIVO (SEC-CI-012, QLT-ISO-022):
// cada trava é provada vermelha por mutação em transação revertida; se a mutação passar sem violação, a suíte está quebrada.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalogViolations, type Violation } from '../../tools/catalog-lint';
import { createTestDb, type TestDb } from '../support/pg';

let db: TestDb;
before(async () => {
  db = await createTestDb();
});
after(async () => {
  await db.dispose();
});

async function mutated(ddl: string): Promise<Violation[]> {
  const c = db.admin;
  await c.query('begin');
  try {
    await c.query(ddl);
    return await catalogViolations(c);
  } finally {
    await c.query('rollback');
  }
}
const has = (vs: Violation[], rule: string, objPart: string) => vs.some((v) => v.rule === rule && v.object.includes(objPart));

describe('catálogo do esquema migrado (do zero)', () => {
  it('SEC-CI-001/ARQ-CI-001: zero violações no esquema real', async () => {
    assert.deepEqual(await catalogViolations(db.admin), []);
  });
});

describe('controle negativo: a suíte FALHA quando a trava é removida (SEC-CI-012)', () => {
  const cases: Array<[string, string, string, string]> = [
    ['tabela com tenant_id sem RLS', `create table app.leak1 (id uuid primary key, tenant_id uuid not null)`, 'SEC-CI-001', 'app.leak1'],
    ['tabela de negócio sem tenant_id', `create table app.leak2 (id uuid primary key)`, 'SEC-CI-001', 'app.leak2'],
    [
      'tenant_id nulo permitido',
      `create table app.leak3 (id uuid primary key, tenant_id uuid); alter table app.leak3 enable row level security; alter table app.leak3 force row level security; create policy p on app.leak3 using (tenant_id = app.tenant_id())`,
      'SEC-CI-001',
      'app.leak3',
    ],
    ['RLS habilitada mas não forçada', `alter table app.memberships no force row level security`, 'SEC-CI-001', 'app.memberships'],
    ['RLS desabilitada', `alter table app.memberships disable row level security`, 'SEC-CI-001', 'app.memberships'],
    ['política permissiva using(true)', `create policy leak on app.memberships for select using (true)`, 'SEC-CI-001', 'app.memberships'],
    ['política sem referência a tenant', `create policy leak on app.memberships for select using (role = 'owner')`, 'SEC-CI-001', 'app.memberships'],
    [
      'UPDATE sem WITH CHECK (mover linha entre tenants)',
      `drop policy memberships_update on app.memberships; create policy memberships_update on app.memberships for update using (tenant_id = (select app.tenant_id()))`,
      'SEC-THR-021',
      'app.memberships',
    ],
    ['privilégio DELETE sem política', `grant delete on app.memberships to app_backend`, 'SEC-CI-001', 'app.memberships'],
    [
      'FK sem tenant_id (não composta)',
      `create table app.leak4 (id uuid primary key, tenant_id uuid not null references app.tenants(id), m uuid references app.memberships(id)); create index on app.leak4 (tenant_id); create index on app.leak4 (m); alter table app.leak4 enable row level security; alter table app.leak4 force row level security; create policy p on app.leak4 using (tenant_id = app.tenant_id())`,
      'ARQ-CI-001',
      'app.leak4',
    ],
    [
      'FK com ON DELETE implícito (NO ACTION)',
      `create table app.leak6 (id uuid primary key, tenant_id uuid not null, p uuid not null, foreign key (tenant_id, p) references app.memberships (tenant_id, id)); create index on app.leak6 (tenant_id, p); alter table app.leak6 enable row level security; alter table app.leak6 force row level security; create policy p on app.leak6 using (tenant_id = app.tenant_id())`,
      'DAT-FK-001',
      'app.leak6',
    ],
    [
      'ON DELETE CASCADE sobre app.tenants',
      `create table app.leak7 (id uuid primary key, tenant_id uuid not null references app.tenants(id) on delete cascade); create index on app.leak7 (tenant_id); alter table app.leak7 enable row level security; alter table app.leak7 force row level security; create policy p on app.leak7 using (tenant_id = app.tenant_id())`,
      'DAT-FK-001',
      'app.leak7',
    ],
    [
      'FK sem índice de abertura',
      `create table app.leak5 (id uuid primary key, tenant_id uuid not null, m uuid, foreign key (tenant_id, m) references app.memberships (tenant_id, id)); alter table app.leak5 enable row level security; alter table app.leak5 force row level security; create policy p on app.leak5 using (tenant_id = app.tenant_id())`,
      'TST-DAT-007',
      'app.leak5',
    ],
    [
      'SECURITY DEFINER fora da lista',
      `create function app.leak_fn() returns int language sql security definer set search_path = pg_temp as 'select 1'`,
      'ARQ-CI-008',
      'app.leak_fn',
    ],
    [
      'SECURITY DEFINER sem search_path',
      `create function ops.claim_outbox(p text) returns int language sql security definer as 'select 1'`,
      'ARQ-CI-008',
      'ops.claim_outbox(p text)',
    ],
    [
      'EXECUTE para PUBLIC',
      `create function app.leak_pub() returns int language sql as 'select 1'; grant execute on function app.leak_pub() to public`,
      'SEC-CI-005',
      'app.leak_pub',
    ],
    ['papel de runtime com BYPASSRLS', `alter role app_backend bypassrls`, 'ARQ-CI-003', 'app_backend'],
    ['novo papel com superusuário', `create role leak_su nologin superuser`, 'ARQ-CI-003', 'leak_su'],
    ['view sem security_invoker', `create view app.leak_v as select * from app.memberships`, 'ARQ-CI-009', 'app.leak_v'],
    ['authenticated lendo tabela de negócio', `grant select on app.tenants to authenticated`, 'SEC-CI-002', 'app.tenants'],
    ['anon com USAGE no schema', `grant usage on schema app to anon`, 'SEC-CI-002', 'app'],
    ['fila sem FORCE RLS (achado 4)', `alter table ops.outbox_events no force row level security`, 'SEC-CI-001', 'ops.outbox_events'],
    ['privilégio direto de runtime na fila (achado 4)', `grant select on ops.dead_letters to app_worker`, 'SEC-CI-001', 'ops.dead_letters'],
    ['política de runtime na fila (achado 4)', `create policy leak on ops.processed_events to app_backend using (true)`, 'SEC-CI-001', 'ops.processed_events'],
    [
      'SECURITY DEFINER de allowlist com dono superusuário (achado 13)',
      `alter function ops.emit_event(text, uuid, text, jsonb, smallint) owner to postgres`,
      'ARQ-CI-008',
      'ops.emit_event',
    ],
    ['ai_worker herdando app_worker (RI-1; achado 13)', `create role ai_worker nologin; grant app_worker to ai_worker`, 'RI-1', 'ai_worker'],
    ['papel de runtime sem statement_timeout (achado 3)', `alter role app_backend reset statement_timeout`, 'ENV-TMO-001', 'app_backend'],
    [
      'gatilho de usuário em app sem ENABLE ALWAYS (S5/M2: session_replication_role o desligaria)',
      `create function app.leak_trg() returns trigger language plpgsql as 'begin return new; end'; create trigger leak_trg before insert on app.memberships for each row execute function app.leak_trg()`,
      'ENV-TRG-001',
      'app.memberships',
    ],
    ['partição acessível direto (contorna RLS do pai)', `grant select on audit.events_default to app_backend`, 'SEC-CI-001', 'events_default'],
  ];
  for (const [nome, ddl, rule, obj] of cases) {
    it(`falha: ${nome}`, async () => {
      const vs = await mutated(ddl);
      if (nome.includes('sem search_path'))
        assert.ok(
          vs.some((v) => v.detail.includes('search_path')),
          'esperava violação de search_path',
        );
      assert.ok(has(vs, rule, obj), `esperava ${rule} em ${obj}; veio: ${JSON.stringify(vs)}`);
    });
  }
  it('catálogo volta a verde após cada mutação (rollback efetivo)', async () => {
    assert.deepEqual(await catalogViolations(db.admin), []);
  });
});
