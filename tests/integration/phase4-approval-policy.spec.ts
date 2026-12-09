// T4-012 (quatro olhos, US-15-05) e T4-014 (rejeição com motivo e histórico, US-15-07). HTTP + Postgres REAL; dados sintéticos. Refs: RI-1, RI-5, EP-TEN-004, EP-APR-001..004.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, T, U } from '../support/pg';

let h: Harness;
let caseId = '';
type Ver = { id: string; contentHash: string };
before(async () => {
  h = await startHarness();
  const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Política Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Política Sintético' }))).id;
});
after(async () => h.close());

const inReview = async (tk: string, title: string): Promise<Ver> => {
  const d = await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, tk, { title }));
  const v = await J<Ver>(
    await h.post(`/v1/drafts/${d.id}/versions`, tk, {
      parentVersionId: null,
      content: { blocks: [{ type: 'text', id: 'b1', text: 'Texto narrativo sintético.' }] },
    }),
  );
  assert.equal((await h.submit(v.id, tk)).status, 200);
  return J<Ver>(await h.get(`/v1/draft-versions/${v.id}`, tk));
};

describe('política de aprovação e rejeição', () => {
  test('T4-012: quatro olhos ativo nega a aprovação de quem editou; outra pessoa aprova', async () => {
    const off = await inReview(h.tokens.lawyer, 'Sem política');
    assert.equal(
      (await h.post(`/v1/draft-versions/${off.id}/approve`, h.tokens.lawyer, { contentHash: off.contentHash })).status,
      201,
      'padrão: sem quatro olhos',
    );
    assert.equal(
      (
        await h.send(
          'PATCH',
          '/v1/tenant/settings',
          h.tokens.owner,
          { settings: { approvalPolicy: { fourEyes: true } } },
          { 'content-type': 'application/merge-patch+json' },
        )
      ).status,
      200,
    );
    const v = await inReview(h.tokens.lawyer, 'Com quatro olhos');
    const denied = await h.post(`/v1/draft-versions/${v.id}/approve`, h.tokens.lawyer, { contentHash: v.contentHash });
    assert.equal(denied.status, 403);
    assert.equal((await h.post(`/v1/draft-versions/${v.id}/approve`, h.tokens.owner, { contentHash: v.contentHash })).status, 201);
    assert.equal((await h.post(`/v1/draft-versions/${v.id}/approve`, h.tokens.paralegal, { contentHash: v.contentHash })).status, 403);
  });

  test('T4-014: rejeitar exige motivo; fica no histórico (APR-004), imutável', async () => {
    const v = await inReview(h.tokens.lawyer, 'Para rejeitar');
    assert.equal((await h.post(`/v1/draft-versions/${v.id}/reject`, h.tokens.owner, {})).status, 422);
    const r = await h.post(`/v1/draft-versions/${v.id}/reject`, h.tokens.owner, { reason: 'Falta fundamentação sintética' });
    assert.equal(r.status, 201);
    const hist = await J<{ data: Array<{ decision: string; reason: string; decidedBy: string }> }>(
      await h.get(`/v1/draft-versions/${v.id}/approvals`, h.tokens.lawyer),
    );
    assert.deepEqual(
      hist.data.map((a) => [a.decision, a.reason]),
      [['rejected', 'Falta fundamentação sintética']],
    );
    assert.equal((await h.get(`/v1/draft-versions/${v.id}/approvals`, h.tokens.ownerB)).status, 404);
    await assert.rejects(h.db.admin.query(`update app.approvals set reason = 'x' where draft_version_id = $1`, [v.id]));
    assert.equal((await h.post(`/v1/draft-versions/${v.id}/approve`, h.tokens.owner, { contentHash: v.contentHash })).status, 409, 'rejeitada não é aprovável');
  });

  test('B3 (security-reviewer): versão da IA/sistema (created_by nulo) não deixa o criador da minuta aprovar sozinho; vale no banco também', async () => {
    const lawyerM = (await h.db.admin.query(`select id from app.memberships where user_id = $1 and tenant_id = $2`, [U.lawyerA, T.A])).rows[0]!.id as string;
    const d = await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Minuta gerada pelo sistema' }));
    const vid = (
      await h.db.admin.query<{ id: string }>(
        `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, review_state)
         values ($1,$2,$3,1,$4::jsonb,'system',null,'sealed') returning id`,
        [T.A, d.id, caseId, JSON.stringify({ blocks: [{ type: 'text', id: 'b1', text: 'Texto do sistema.' }] })],
      )
    ).rows[0]!.id;
    assert.equal((await h.submit(vid, h.tokens.lawyer)).status, 200);
    const v = await J<Ver>(await h.get(`/v1/draft-versions/${vid}`, h.tokens.lawyer));
    const denied = await h.post(`/v1/draft-versions/${vid}/approve`, h.tokens.lawyer, { contentHash: v.contentHash });
    assert.equal(denied.status, 403, 'criador da minuta não aprova (versão sem autor humano)');
    // banco: mesmo sem passar pela API o guard de aprovação recusa
    const c = await h.db.connect(LOGINS.api);
    await c.query('begin');
    await c.query(`select app.begin_request($1,$2,'lawyer','staff','user',$3,null,gen_random_uuid(),null)`, [T.A, lawyerM, U.lawyerA]);
    await assert.rejects(
      c.query(
        `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, content_sha256) values ($1,$2,$3,'approved',$4,decode($5,'hex'))`,
        [T.A, caseId, vid, lawyerM, v.contentHash],
      ),
      /quatro olhos/,
    );
    await c.query('rollback');
    await c.end();
    assert.equal((await h.post(`/v1/draft-versions/${vid}/approve`, h.tokens.owner, { contentHash: v.contentHash })).status, 201, 'outra pessoa aprova');
  });
});
