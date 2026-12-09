// CONTROLE NEGATIVO da suíte de isolamento (SEC-CI-012, QLT-ISO-022, ADR-025 "validação: introduzir defeito proposital").
// Para cada mutação (enfraquecer RLS num banco efêmero) a MESMA matriz do CI precisa FALHAR. Se passar, a suíte é decorativa.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACTORS, crossTenantProblems, loadTables } from '../support/matrix';
import { createTestDb, seedFixtures, sealFixtures } from '../support/pg';

const MUTATIONS: Array<[string, string, RegExp]> = [
  [
    'SELECT de memberships com using(true)',
    `drop policy memberships_select on app.memberships; create policy memberships_select on app.memberships for select using (true)`,
    /SELECT app\.memberships/,
  ],
  ['RLS desabilitada em tenant_role_permissions', `alter table app.tenant_role_permissions disable row level security`, /app\.tenant_role_permissions/],
  [
    'UPDATE de idempotency_keys sem trava (SELECT e UPDATE permissivos; nota: com só WITH CHECK(true) o Postgres ainda barra pela política de SELECT)',
    `drop policy idem_select on ops.idempotency_keys; create policy idem_select on ops.idempotency_keys for select using (true);
     drop policy idem_update on ops.idempotency_keys; create policy idem_update on ops.idempotency_keys for update using (true) with check (true)`,
    /MOVE A->B ops\.idempotency_keys/,
  ],
  [
    'política de tenants comparando coluna errada (not null em vez de contexto)',
    `drop policy tenants_select on app.tenants; create policy tenants_select on app.tenants for select using (id is not null)`,
    /SELECT app\.tenants/,
  ],
  [
    'leitura de audit.events sem filtro de tenant',
    `drop policy events_select on audit.events; create policy events_select on audit.events for select using (true)`,
    /SELECT audit\.events/,
  ],
  ['idempotency_keys sem RLS', `alter table ops.idempotency_keys disable row level security`, /ops\.idempotency_keys/],
];

describe('controle negativo: a matriz do CI FALHA com RLS enfraquecida (SEC-CI-012)', () => {
  for (const [nome, ddl, esperado] of MUTATIONS) {
    it(`detecta: ${nome}`, async () => {
      const db = await createTestDb();
      try {
        await seedFixtures(db.admin);
        await sealFixtures(db.admin);
        const tables = await loadTables(db);
        // linha de base verde
        assert.deepEqual(await crossTenantProblems(db, tables, ACTORS[0]!), [], 'linha de base deveria estar verde');
        await db.admin.query(ddl);
        const all: string[] = [];
        for (const a of ACTORS) all.push(...(await crossTenantProblems(db, tables, a)));
        assert.ok(
          all.some((p) => esperado.test(p)),
          `mutação NÃO detectada pela matriz (${nome}); problemas: ${JSON.stringify(all)}`,
        );
      } finally {
        await db.dispose();
      }
    });
  }
});
