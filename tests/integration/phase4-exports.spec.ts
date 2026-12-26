// T4-011 (US-15-04, REQ-GOV-003/004; RI-1, RI-3, RI-5, RI-7): exportação .docx SÓ da ÚLTIMA versão aprovada, idêntica a ela (hash conferido),
// negada se não aprovada ou editada após a aprovação; ator ai/worker sem acesso; trilha de auditoria; isolamento por tenant.
// EP-APR-005/006/007. HTTP + Postgres REAL, Storage = double (ADR-015). Dados sintéticos.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Harness, J, startHarness } from '../support/http-harness';
import { ctxFor, LOGINS, T, withCtx } from '../support/pg';
import { readZip } from '../../src/modules/templates/zip';
import { makeDocx } from '../support/docx';

let h: Harness;
let caseId = '';
type Ver = { id: string; contentHash: string; versionNo: number };
type Exp = {
  id: string;
  caseId: string;
  draftVersionId: string;
  approvalId: string;
  format: string;
  artifactHash: string;
  exportedBy: string;
  exportedAt: string;
};
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

before(async () => {
  h = await startHarness();
  const clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Exportação Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Exportação Sintético' }))).id;
});
after(async () => h.close());

const blocks = (t: string) => ({ blocks: [{ type: 'text', id: 'b1', text: t }] });
async function newVersion(draftId: string, parent: string | null, text: string): Promise<Ver> {
  const v = await J<Ver>(await h.post(`/v1/drafts/${draftId}/versions`, h.tokens.lawyer, { parentVersionId: parent, content: blocks(text) }));
  return v;
}
async function approve(v: Ver): Promise<void> {
  assert.equal((await h.submit(v.id, h.tokens.lawyer)).status, 200);
  const cur = await J<Ver>(await h.get(`/v1/draft-versions/${v.id}`, h.tokens.lawyer));
  assert.equal((await h.post(`/v1/draft-versions/${v.id}/approve`, h.tokens.owner, { contentHash: cur.contentHash })).status, 201);
}
async function approvedDraft(title: string, body?: Record<string, unknown>): Promise<{ draftId: string; v: Ver }> {
  const d = await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title, ...body }));
  const v = await newVersion(d.id, null, `Texto aprovado sintético de ${title}.`);
  await approve(v);
  return { draftId: d.id, v: await J<Ver>(await h.get(`/v1/draft-versions/${v.id}`, h.tokens.lawyer)) };
}
const exportDocx = (draftId: string, tk = h.tokens.lawyer, hdr: Record<string, string> = {}) =>
  h.post(`/v1/drafts/${draftId}/exports`, tk, { format: 'docx' }, hdr);

describe('T4-011 exportação .docx da última versão aprovada', () => {
  test('exporta a versão aprovada: 201, Location, arquivo no Storage com o hash informado e referência à versão (REQ-GOV-003)', async () => {
    const { draftId, v } = await approvedDraft('Minuta exportável');
    const r = await exportDocx(draftId);
    assert.equal(r.status, 201);
    const e = await J<Exp>(r);
    assert.equal(r.headers.get('location'), `/v1/exports/${e.id}`);
    assert.equal(e.draftVersionId, v.id);
    assert.equal(e.caseId, caseId);
    assert.equal(e.format, 'docx');
    const row = (await h.db.admin.query(`select storage_path, encode(content_sha256,'hex') as c from app.exports where id = $1`, [e.id])).rows[0]!;
    assert.equal(row.c, v.contentHash, 'conteúdo exportado = hash do snapshot selado aprovado');
    const bytes = h.storage.bytes(row.storage_path as string)!;
    assert.equal(sha(bytes), e.artifactHash);
    const doc = readZip(bytes).get('word/document.xml')!.toString('utf8');
    assert.ok(doc.includes('Texto aprovado sintético de Minuta exportável.'));
    assert.ok(doc.includes(v.contentHash));
  });

  test('idempotente: repetir a exportação da mesma aprovação devolve o MESMO artefato (mesmo hash, sem duplicar arquivo); replay da chave idem', async () => {
    const { draftId } = await approvedDraft('Minuta repetida');
    const a = await J<Exp>(await exportDocx(draftId));
    const b = await J<Exp>(await exportDocx(draftId));
    assert.equal(a.id, b.id);
    assert.equal(a.artifactHash, b.artifactHash);
    const k = { 'idempotency-key': 'idem-export-replay-0001' };
    const r1 = await exportDocx(draftId, h.tokens.lawyer, k);
    const r2 = await exportDocx(draftId, h.tokens.lawyer, k);
    assert.equal(r2.headers.get('idempotency-replayed'), 'true');
    assert.equal((await J<Exp>(r1)).id, (await J<Exp>(r2)).id);
    assert.equal((await h.db.admin.query(`select count(*)::int as n from app.exports where draft_version_id = $1`, [a.draftVersionId])).rows[0]!.n, 1);
  });

  test('recusa: minuta sem versão aprovada (rascunho e em revisão) = 409', async () => {
    const d = await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Não aprovada' }));
    const v = await newVersion(d.id, null, 'Rascunho sintético.');
    assert.equal((await exportDocx(d.id)).status, 409);
    assert.equal((await h.submit(v.id, h.tokens.lawyer)).status, 200);
    assert.equal((await exportDocx(d.id)).status, 409);
  });

  test('recusa: versão editada após a aprovação (nova versão sobre a aprovada) = 409; volta a exportar só depois de aprovar a nova (só a ÚLTIMA aprovada)', async () => {
    const { draftId, v } = await approvedDraft('Editada depois');
    const old = await J<Exp>(await exportDocx(draftId));
    const v2 = await newVersion(draftId, v.id, 'Texto alterado depois da aprovação.');
    const r = await exportDocx(draftId);
    assert.equal(r.status, 409);
    await approve(v2);
    const e = await J<Exp>(await exportDocx(draftId));
    assert.equal(e.draftVersionId, v2.id, 'exporta a ÚLTIMA aprovada');
    assert.equal((await h.post(`/v1/exports/${old.id}/download-url`, h.tokens.lawyer)).status, 409, 'artefato da aprovação superada não é mais entregue');
  });

  test('recusa: formato pdf ainda não suportado (422) e corpo inválido (422)', async () => {
    const { draftId } = await approvedDraft('Formato');
    assert.equal((await h.post(`/v1/drafts/${draftId}/exports`, h.tokens.lawyer, { format: 'pdf' })).status, 422);
    assert.equal((await h.post(`/v1/drafts/${draftId}/exports`, h.tokens.lawyer, { format: 'odt' })).status, 422);
  });

  test('URL de download (EP-APR-007): confere o hash do objeto antes de emitir; objeto adulterado = 409; emissão auditada', async () => {
    const { draftId } = await approvedDraft('Download');
    const e = await J<Exp>(await exportDocx(draftId));
    const r = await h.post(`/v1/exports/${e.id}/download-url`, h.tokens.lawyer);
    assert.equal(r.status, 200);
    const u = await J<{ url: string; expiresAt: string }>(r);
    assert.ok(u.url.startsWith('https://storage.double.invalid/get/'));
    const audit = await h.db.admin.query(`select action from audit.events where entity_id = $1 order by id`, [e.id]);
    assert.deepEqual(
      audit.rows.map((x) => x.action),
      ['exports.insert', 'export.download'],
      'criação (captura) e emissão de URL na trilha',
    );
    const path = (await h.db.admin.query(`select storage_path from app.exports where id = $1`, [e.id])).rows[0]!.storage_path as string;
    h.storage.put(path, Buffer.from('bytes trocados'));
    const bad = await h.post(`/v1/exports/${e.id}/download-url`, h.tokens.lawyer);
    assert.equal(bad.status, 409, 'hash do objeto diverge do registrado: não entrega');
  });

  test('listagem (EP-APR-006) e permissões: paralegal lista mas não exporta nem baixa (403); outro tenant = 404 em tudo', async () => {
    const { draftId } = await approvedDraft('Permissões');
    const e = await J<Exp>(await exportDocx(draftId));
    const list = await J<{ data: Exp[] }>(await h.get(`/v1/drafts/${draftId}/exports`, h.tokens.paralegal));
    assert.deepEqual(
      list.data.map((x) => x.id),
      [e.id],
    );
    assert.equal((await exportDocx(draftId, h.tokens.paralegal)).status, 403);
    assert.equal((await h.post(`/v1/exports/${e.id}/download-url`, h.tokens.paralegal)).status, 403);
    assert.equal((await h.get(`/v1/drafts/${draftId}/exports`, h.tokens.ownerB)).status, 404);
    assert.equal((await exportDocx(draftId, h.tokens.ownerB)).status, 404);
    assert.equal((await h.post(`/v1/exports/${e.id}/download-url`, h.tokens.ownerB)).status, 404);
  });

  test('modelo do escritório: a peça usa estilos/cabeçalho/rodapé do modelo homologado vinculado', async () => {
    const fam = await J<{ id: string }>(await h.post('/v1/templates', h.tokens.owner, { name: 'Modelo exportação sintético', docKind: 'petição' }));
    const docx = makeDocx({ paragraphs: ['Petição sintética {{valor:money}}'], header: true, footer: true });
    const tv = await J<{ id: string }>(
      await h.post(`/v1/templates/${fam.id}/versions`, h.tokens.owner, { contentBase64: docx.toString('base64'), sha256: sha(docx) }),
    );
    assert.equal((await h.post(`/v1/template-versions/${tv.id}/homologate`, h.tokens.owner)).status, 200);
    const d = await J<{ id: string }>(await h.post(`/v1/cases/${caseId}/drafts`, h.tokens.lawyer, { title: 'Com modelo', templateVersionId: tv.id }));
    const v1 = (await J<{ data: Ver[] }>(await h.get(`/v1/drafts/${d.id}/versions`, h.tokens.lawyer))).data.at(-1)!;
    const v = await newVersion(d.id, v1.id, 'Petição sintética R$ 10,00');
    await approve(v);
    const e = await J<Exp>(await exportDocx(d.id));
    const path = (await h.db.admin.query(`select storage_path from app.exports where id = $1`, [e.id])).rows[0]!.storage_path as string;
    const files = readZip(h.storage.bytes(path)!);
    assert.ok(files.get('word/header1.xml')?.toString('utf8').includes('Cabeçalho sintético'));
    assert.ok(files.get('word/footer1.xml'));
    assert.equal((await h.db.admin.query(`select template_version_id from app.exports where id = $1`, [e.id])).rows[0]!.template_version_id, tv.id);
  });

  test('RI-1/RI-5 no banco: worker/IA não lê nem grava exportação; exportação é imutável; staff sem export.create não insere', async () => {
    const { draftId } = await approvedDraft('Banco');
    const e = await J<Exp>(await exportDocx(draftId));
    const w = await h.db.connect(LOGINS.worker);
    await withCtx(w, ctxFor.workerA, async (c) => {
      await assert.rejects(c.query(`select 1 from app.exports`), /permission denied/);
    });
    await withCtx(w, ctxFor.workerA, async (c) => {
      await assert.rejects(
        c.query(`insert into app.exports (tenant_id, case_id, draft_id, draft_version_id, approval_id, format) values ($1,$2,$3,$4,$5,'docx')`, [
          T.A,
          caseId,
          draftId,
          e.draftVersionId,
          e.approvalId,
        ]),
        /permission denied/,
      );
    });
    await w.end();
    await assert.rejects(h.db.admin.query(`update app.exports set format = 'pdf' where id = $1`, [e.id]));
    await assert.rejects(h.db.admin.query(`delete from app.exports where id = $1`, [e.id]));
    const api = await h.db.connect(LOGINS.api);
    await withCtx(api, ctxFor.paralegalA, async (c) => {
      await assert.rejects(
        c.query(`insert into app.exports (tenant_id, case_id, draft_id, draft_version_id, approval_id, format) values ($1,$2,$3,$4,$5,'docx')`, [
          T.A,
          caseId,
          draftId,
          e.draftVersionId,
          e.approvalId,
        ]),
      );
    });
    // RI-3 no banco (sem passar pela API): owner com export.create não registra exportação de versão superada por edição posterior
    const v2 = await newVersion(draftId, e.draftVersionId, 'Edição posterior sintética.');
    assert.ok(v2.id);
    const ins = `insert into app.exports (tenant_id, case_id, draft_id, draft_version_id, approval_id, format, content_sha256, artifact_sha256, size_bytes, storage_path, renderer, exported_by)
                 values ($1,$2,$3,$4,$5,'pdf',$6,$6,10,$7,'docx-writer@1',$8)`;
    await withCtx(api, ctxFor.ownerA, async (c) => {
      await assert.rejects(
        c.query(ins, [T.A, caseId, draftId, e.draftVersionId, e.approvalId, Buffer.alloc(32, 1), `${T.A}/${caseId}/exports/x.pdf`, ctxFor.ownerA.membership]),
        /ÚLTIMA versão aprovada/,
      );
    });
    await api.end();
  });
});
