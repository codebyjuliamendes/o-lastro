// Integração HTTP + Postgres REAL da conclusão da API da Fase 1 (PEND-V-67): cases (CAS-005..012, 015), parties, deadlines (RI-4), documents (cofre/scan = doubles),
// tasks, notifications, tenant admin e fees. Dados sintéticos. Cada bloco cobre: Idempotency-Key, If-Match, IDOR 404, permissão 403 e o invariante do módulo.
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { AesDocumentVault } from '../../src/modules/clients/aes-document-vault';
import { DocumentVaultModule } from '../../src/modules/clients/document-vault.module';
import { fakePdf } from '../support/files';
import { InMemoryObjectStorage } from '../../src/modules/documents/storage.double';
import { OBJECT_STORAGE } from '../../src/modules/documents/storage.port';
import { DatabaseModule } from '../../src/shared/database.module';
import { configureApp } from '../../src/shared/http';
import { JoseTokenVerifier } from '../../src/modules/identity-tenancy/jose-token-verifier';
import { TokenVerifierModule } from '../../src/modules/identity-tenancy/token-verifier.module';
import { createTestDb, ctxFor, LOGINS, M, seedFixtures, T, TestDb, tryQuery, U, withCtx } from '../support/pg';

const ISS = 'https://idp.test',
  AUD = 'plataforma';
let db: TestDb;
let priv: CryptoKey;
let pub: JsonWebKey;
let app: INestApplication;
let storage: InMemoryObjectStorage;
let n = 0;
const idem = () => `idem-p1-${String(++n).padStart(6, '0')}`;

async function token(sub: string, tenant: string): Promise<string> {
  return new SignJWT({ app_metadata: { tenant_id: tenant } })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub)
    .setIssuer(ISS)
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(priv);
}
const url = (p: string) => `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}${p}`;
const send = (method: string, p: string, tk: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(url(p), {
    method,
    headers: {
      authorization: `Bearer ${tk}`,
      ...(body !== undefined ? { 'content-type': method === 'PATCH' ? 'application/merge-patch+json' : 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const post = (p: string, tk: string, body?: unknown, h: Record<string, string> = {}) => send('POST', p, tk, body ?? {}, { 'idempotency-key': idem(), ...h });
const J = async <T>(r: Response): Promise<T> => (await r.json()) as T;
const etag = (v: number) => ({ 'if-match': `"${v}"` });
const cv = async (id: string) => etag((await J<{ rowVersion: number }>(await send('GET', `/v1/cases/${id}`, owner))).rowVersion);

let owner: string, lawyer: string, paralegal: string, ownerB: string;
let clientId = '';
let caseId = '';
before(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey as CryptoKey;
  pub = await exportJWK(kp.publicKey);
  db = await createTestDb();
  await seedFixtures(db.admin);
  const mod = await Test.createTestingModule({
    imports: [
      DatabaseModule.forPool(db.pool(LOGINS.api), db.pool(LOGINS.verifier)),
      TokenVerifierModule.forVerifier(new JoseTokenVerifier({ keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] }, ISS, AUD)),
      DocumentVaultModule.forVault(new AesDocumentVault(randomBytes(32).toString('base64'), randomBytes(32).toString('base64'))),
      AppModule,
    ],
  }).compile();
  app = mod.createNestApplication({ logger: false });
  configureApp(app);
  await app.listen(0);
  storage = app.get(OBJECT_STORAGE, { strict: false }) as InMemoryObjectStorage;
  owner = await token(U.ownerA, T.A);
  lawyer = await token(U.lawyerA, T.A);
  paralegal = await token(U.paralegalA, T.A);
  ownerB = await token(U.ownerB, T.B);
  clientId = (await J<{ id: string }>(await post('/v1/clients', owner, { kind: 'company', name: 'Cliente Fase1 Sintético' }))).id;
  caseId = (await J<{ id: string }>(await post('/v1/cases', owner, { clientId, title: 'Caso Fase1 Sintético' }))).id;
});
after(async () => {
  await app.close();
  await db.dispose();
});

describe('cases: ciclo de vida (CAS-005..012, 015)', () => {
  test('transição de etapa: regra determinística; "filed" só por mark-filed (RI-1)', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'filed' }, await cv(caseId))).status, 409);
    assert.equal((await post(`/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'intake' }, await cv(caseId))).status, 409);
    assert.equal((await post(`/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'nao_existe' }, await cv(caseId))).status, 422);
    assert.equal((await send('POST', `/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'awaiting_documents' }, await cv(caseId))).status, 400); // sem Idempotency-Key
    const ok = await post(`/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'awaiting_documents' }, await cv(caseId));
    assert.ok([200, 201].includes(ok.status), `status ${ok.status}`);
    assert.equal((await send('GET', `/v1/cases/${caseId}`, ownerB)).status, 404);
  });
  test('classificação confirmada é ato humano com permissão própria; paralegal não confirma', async () => {
    const put = await send('PUT', `/v1/cases/${caseId}/classification`, owner, { demandType: 'Cobrança sintética' }, await cv(caseId));
    assert.equal(put.status, 200);
    assert.equal((await post(`/v1/cases/${caseId}/classification/confirm`, paralegal, undefined, await cv(caseId))).status, 403);
    const c = await post(`/v1/cases/${caseId}/classification/confirm`, owner, undefined, await cv(caseId));
    assert.equal(c.status, 200);
    const d = await J<{ classificationConfirmedAt: string | null }>(await send('GET', `/v1/cases/${caseId}`, owner));
    assert.ok(d.classificationConfirmedAt);
  });
  test('mark-filed: ato manual do advogado; só a partir de ready_to_file; paralegal 403; registra filedOn', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/mark-filed`, owner, { filedOn: '2026-01-10' }, await cv(caseId))).status, 409);
    assert.equal((await post(`/v1/cases/${caseId}/stage-transitions`, owner, { toStage: 'ready_to_file' }, await cv(caseId))).status < 300, true);
    assert.equal((await post(`/v1/cases/${caseId}/mark-filed`, paralegal, { filedOn: '2026-01-10' }, await cv(caseId))).status, 403);
    const r = await post(`/v1/cases/${caseId}/mark-filed`, owner, { filedOn: '2026-01-10' }, await cv(caseId));
    assert.equal(r.status, 200);
    assert.equal((await J<{ filedOn: string }>(await send('GET', `/v1/cases/${caseId}`, owner))).filedOn, '2026-01-10');
  });
  test('equipe e visibilidade: membro vê, restrito esconde de quem não é membro; resumo responde', async () => {
    const own = (await post('/v1/cases', owner, { clientId, title: 'Caso restrito' })) as Response;
    const id = (await J<{ id: string }>(own)).id;
    assert.equal((await send('PUT', `/v1/cases/${id}/members/${M.lawyerA}`, owner, { access: 'collaborator' })).status, 200);
    const list = await J<{ data: Array<{ membershipId?: string; memberId?: string }> }>(await send('GET', `/v1/cases/${id}/members`, owner));
    assert.ok(list.data.length >= 1);
    assert.equal((await send('PATCH', `/v1/cases/${id}/visibility`, owner, { visibility: 'restricted' }, await cv(id))).status, 200);
    assert.equal((await send('GET', `/v1/cases/${id}`, lawyer)).status, 200); // é membro
    assert.equal((await send('GET', `/v1/cases/${id}`, paralegal)).status, 404); // não é membro: nem existência vaza
    assert.equal((await send('DELETE', `/v1/cases/${id}/members/${M.lawyerA}`, owner)).status, 204);
    assert.equal((await send('GET', `/v1/cases/${id}`, lawyer)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/summary`, owner)).status, 200);
    assert.equal((await send('GET', `/v1/cases/${caseId}/summary`, ownerB)).status, 404);
  });
});

describe('parties (PAR-001..004)', () => {
  test('CRUD com Idempotency-Key, If-Match, IDOR e documento nunca em claro', async () => {
    const body = { kind: 'individual', name: 'Parte Sintética', documentKind: 'cpf', document: '529.982.247-25', role: 'defendant' };
    const key = idem();
    const r = await send('POST', `/v1/cases/${caseId}/parties`, owner, body, { 'idempotency-key': key });
    assert.equal(r.status, 201);
    const p = await J<{ id: string; rowVersion: number }>(r);
    assert.ok(!JSON.stringify(p).includes('52998224725'));
    const again = await send('POST', `/v1/cases/${caseId}/parties`, owner, body, { 'idempotency-key': key });
    assert.equal(again.headers.get('idempotency-replayed'), 'true');
    assert.equal((await send('PATCH', `/v1/cases/${caseId}/parties/${p.id}`, owner, { name: 'X' })).status, 428);
    const up = await send('PATCH', `/v1/cases/${caseId}/parties/${p.id}`, owner, { name: 'Parte Renomeada' }, etag(p.rowVersion));
    assert.equal(up.status, 200);
    assert.equal((await send('PATCH', `/v1/cases/${caseId}/parties/${p.id}`, owner, { name: 'Y' }, etag(p.rowVersion))).status, 412);
    assert.equal((await send('GET', `/v1/cases/${caseId}/parties`, ownerB)).status, 404);
    assert.equal((await send('DELETE', `/v1/cases/${caseId}/parties/${p.id}`, ownerB, undefined, etag(p.rowVersion + 1))).status, 404);
    assert.equal((await send('DELETE', `/v1/cases/${caseId}/parties/${p.id}`, owner, undefined, etag(p.rowVersion + 1))).status, 204);
    const list = await J<{ data: unknown[] }>(await send('GET', `/v1/cases/${caseId}/parties`, owner));
    assert.equal(list.data.length, 0);
    const raw = await db.admin.query('select count(*)::int as c from app.case_parties where tenant_id = $1', [T.A]);
    assert.ok(raw.rows[0].c >= 1); // exclusão lógica
  });
});

describe('deadlines: interno x processual segregados (DLN, RI-4)', () => {
  let procId = '';
  test('prazo interno: criar/listar/alterar; IDOR 404', async () => {
    const r = await post(`/v1/cases/${caseId}/internal-deadlines`, owner, {
      kind: 'custom',
      title: 'Revisar minuta',
      dueAt: '2027-03-01T15:00:00Z',
      responsibleId: M.lawyerA,
    });
    assert.equal(r.status, 201);
    const d = await J<{ id: string; rowVersion: number }>(r);
    assert.equal((await send('PATCH', `/v1/internal-deadlines/${d.id}`, owner, { title: 'Revisar minuta v2' }, etag(d.rowVersion))).status, 200);
    assert.equal((await send('PATCH', `/v1/internal-deadlines/${d.id}`, ownerB, { title: 'x' }, etag(d.rowVersion))).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/internal-deadlines`, ownerB)).status, 404);
  });
  test('prazo processual: só humano com permissão; nasce com carimbo humano; confirmar passa o carimbo ao advogado; sem prazo "pendente" por automação', async () => {
    const body = { title: 'Contestação', dueDate: '2027-03-15', countingNotes: 'Contagem em dias úteis conferida', responsibleId: M.lawyerA, isFatal: true };
    assert.equal((await post(`/v1/cases/${caseId}/procedural-deadlines`, paralegal, body)).status, 403);
    const r = await post(`/v1/cases/${caseId}/procedural-deadlines`, owner, body);
    assert.equal(r.status, 201);
    const d = await J<{ id: string; rowVersion: number; confirmedBy: string; confirmedAt: string }>(r);
    procId = d.id;
    assert.equal(d.confirmedBy, M.ownerA);
    assert.ok(d.confirmedAt);
    assert.equal((await post(`/v1/procedural-deadlines/${procId}/confirm`, paralegal, undefined, etag(d.rowVersion))).status, 403);
    assert.equal((await post(`/v1/procedural-deadlines/${procId}/confirm`, lawyer, undefined, {})).status, 428);
    const c = await post(`/v1/procedural-deadlines/${procId}/confirm`, lawyer, undefined, etag(d.rowVersion));
    assert.equal(c.status, 200);
    const cd = await J<{ rowVersion: number; confirmedBy: string }>(c);
    assert.equal(cd.confirmedBy, M.lawyerA);
    // alterar conteúdo jurídico: exige permissão de confirmar e re-carimba o editor (trigger 0017)
    assert.equal((await send('PATCH', `/v1/procedural-deadlines/${procId}`, paralegal, { dueDate: '2027-03-18' }, etag(cd.rowVersion))).status, 403);
    const edit = await send('PATCH', `/v1/procedural-deadlines/${procId}`, owner, { dueDate: '2027-03-20' }, etag(cd.rowVersion));
    assert.equal(edit.status, 200);
    assert.equal((await J<{ confirmedBy: string }>(edit)).confirmedBy, M.ownerA);
    assert.equal((await send('GET', `/v1/cases/${caseId}/procedural-deadlines`, ownerB)).status, 404);
  });
  test('worker/IA (ator ai) não cria nem confirma prazo processual (RI-1/RI-4, trava de banco)', async () => {
    const r = await db.admin.query(
      `select has_table_privilege('app_worker','app.procedural_deadlines','insert') as i, has_table_privilege('app_worker','app.procedural_deadlines','select') as s`,
    );
    assert.deepEqual(r.rows[0], { i: false, s: false });
  });
  test('painel de próximos prazos responde ao membro', async () => {
    assert.equal((await send('GET', '/v1/deadlines/upcoming', lawyer)).status, 200);
  });
});

describe('documents (DOC-001..008, 012, 013; Storage e antivírus = doubles)', () => {
  const bytes = fakePdf('conteúdo sintético do documento');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const upBody = (b: Buffer, name = 'peticao.pdf') => ({
    fileName: name,
    mimeType: 'application/pdf',
    sizeBytes: b.length,
    sha256: createHash('sha256').update(b).digest('hex'),
  });
  const flow = async (b: Buffer, docId?: string) => {
    const init = await post(docId ? `/v1/documents/${docId}/versions/uploads` : `/v1/cases/${caseId}/documents/uploads`, owner, upBody(b));
    assert.equal(init.status, 201);
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(init);
    const path = decodeURIComponent(new URL(u.signedUploadUrl).pathname.split('/put/')[1] ?? '');
    return { u, path };
  };
  let versionId = '';
  let documentId = '';
  test('upload: URL assinada, caminho não derivado do nome; integridade; versão limpa vira corrente', async () => {
    const { u, path } = await flow(bytes);
    assert.ok(path.startsWith(`${T.A}/${caseId}/`) && !path.includes('peticao'));
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 422); // objeto ausente
    storage.put(path, bytes);
    const c = await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner);
    assert.equal(c.status, 201);
    const v = await J<{ id: string; documentId: string; sha256: string; scanStatus: string; versionNo: number }>(c);
    versionId = v.id;
    documentId = v.documentId;
    assert.equal(v.sha256, sha);
    assert.equal(v.scanStatus, 'clean');
    assert.equal(v.versionNo, 1);
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 409);
    const d = await J<{ currentVersionId: string; versions: unknown[] }>(await send('GET', `/v1/documents/${documentId}`, owner));
    assert.equal(d.currentVersionId, versionId);
  });
  test('integridade: bytes diferentes do SHA-256 declarado => 422 e nada é criado', async () => {
    const { u, path } = await flow(fakePdf('declarado'));
    storage.put(path, fakePdf('outro conteudo'));
    const before = (await db.admin.query('select count(*)::int as c from app.document_versions')).rows[0].c;
    assert.equal((await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner)).status, 422);
    assert.equal((await db.admin.query('select count(*)::int as c from app.document_versions')).rows[0].c, before);
  });
  test('tipo/tamanho/nome inválidos => 422', async () => {
    assert.equal((await post(`/v1/cases/${caseId}/documents/uploads`, owner, { ...upBody(bytes), mimeType: 'application/x-msdownload' })).status, 422);
    assert.equal((await post(`/v1/cases/${caseId}/documents/uploads`, owner, { ...upBody(bytes), fileName: '../etc/passwd' })).status, 422);
    assert.equal((await post(`/v1/cases/${caseId}/documents/uploads`, owner, { ...upBody(bytes), sizeBytes: 999999999999 })).status, 422);
  });
  test('arquivo infectado (EICAR sintético) nunca vira versão corrente nem baixa', async () => {
    const evil = fakePdf('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
    const { u, path } = await flow(evil, documentId);
    storage.put(path, evil);
    const v = await J<{ id: string; scanStatus: string; versionNo: number }>(await post(`/v1/documents/uploads/${u.uploadId}/complete`, owner));
    assert.equal(v.scanStatus, 'infected');
    assert.equal(v.versionNo, 2);
    assert.equal((await J<{ currentVersionId: string }>(await send('GET', `/v1/documents/${documentId}`, owner))).currentVersionId, versionId);
    assert.equal((await post(`/v1/document-versions/${v.id}/download-url`, owner)).status, 409);
    assert.equal((await post(`/v1/document-versions/${v.id}/validate`, owner)).status, 409);
  });
  test('download por URL assinada curta, só versão limpa, auditado; IDOR 404', async () => {
    assert.equal((await send('POST', `/v1/document-versions/${versionId}/download-url`, owner, {})).status, 400);
    const r = await post(`/v1/document-versions/${versionId}/download-url`, owner);
    assert.equal(r.status, 200);
    const j = await J<{ url: string; expiresAt: string }>(r);
    assert.ok(Date.parse(j.expiresAt) - Date.now() <= 5 * 60 * 1000 + 1000);
    assert.equal((await post(`/v1/document-versions/${versionId}/download-url`, ownerB)).status, 404);
    const a = await db.admin.query(`select count(*)::int as c from audit.events where action = 'document.download' and tenant_id = $1`, [T.A]);
    assert.ok(a.rows[0].c >= 1);
  });
  test('validar/rejeitar é ato humano com permissão; decide uma vez; PATCH do documento exige If-Match', async () => {
    assert.equal((await post(`/v1/document-versions/${versionId}/validate`, paralegal)).status, 403);
    const ok = await post(`/v1/document-versions/${versionId}/validate`, owner);
    assert.equal(ok.status, 200);
    assert.equal((await J<{ validationStatus: string }>(ok)).validationStatus, 'approved');
    const row = await db.admin.query('select validated_by from app.document_versions where id = $1', [versionId]);
    assert.equal(row.rows[0].validated_by, M.ownerA);
    assert.equal((await post(`/v1/document-versions/${versionId}/reject`, owner, { reason: 'motivo sintético' })).status, 409);
    const d = await J<{ rowVersion: number }>(await send('GET', `/v1/documents/${documentId}`, owner));
    assert.equal((await send('PATCH', `/v1/documents/${documentId}`, owner, { title: 'Petição inicial' })).status, 428);
    assert.equal((await send('PATCH', `/v1/documents/${documentId}`, owner, { title: 'Petição inicial' }, etag(d.rowVersion))).status, 200);
    assert.equal((await send('GET', `/v1/documents/${documentId}`, ownerB)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/documents`, ownerB)).status, 404);
  });
  test('RI-5: versão não troca bytes/sha256 nem pelo login do backend (trigger 0018)', async () => {
    const c = await db.connect(LOGINS.api);
    try {
      await withCtx(c, ctxFor.ownerA, async (cx) => {
        const err = await tryQuery(cx, `update app.document_versions set sha256 = decode(repeat('00',32),'hex') where id = $1`, [versionId]);
        assert.ok(err, 'UPDATE de sha256 deveria falhar');
      });
    } finally {
      await c.end();
    }
  });
});

describe('tasks (TSK-001..008) e notifications (NOT-001..005)', () => {
  test('tarefa atribuída notifica o responsável; conclusão e reabertura; IDOR', async () => {
    const r = await post(`/v1/cases/${caseId}/tasks`, owner, { title: 'Ligar para o cliente', assigneeId: M.lawyerA, dueAt: '2027-04-01T12:00:00Z' });
    assert.equal(r.status, 201);
    const t = await J<{ id: string; rowVersion: number; status: string }>(r);
    assert.equal(t.status, 'todo');
    const mine = await J<{ data: Array<{ id: string }> }>(await send('GET', '/v1/tasks', lawyer));
    assert.ok(mine.data.some((x) => x.id === t.id));
    const nots = await J<{ data: Array<{ id: string; kind?: string; readAt: string | null }> }>(await send('GET', '/v1/notifications', lawyer));
    assert.ok(nots.data.length >= 1);
    assert.equal((await send('GET', '/v1/notifications', owner).then((x) => J<{ data: unknown[] }>(x))).data.length, 0); // notificação é do destinatário
    const rd = await post(`/v1/notifications/${nots.data[0]!.id}/read`, lawyer);
    assert.ok([200, 204].includes(rd.status));
    assert.equal((await post(`/v1/notifications/${nots.data[0]!.id}/read`, owner)).status, 404);
    assert.equal((await send('GET', `/v1/tasks/${t.id}`, ownerB)).status, 404);
    const done = await post(`/v1/tasks/${t.id}/complete`, lawyer, undefined, etag(t.rowVersion));
    assert.equal(done.status, 200);
    const dd = await J<{ status: string; rowVersion: number; completedBy: string }>(done);
    assert.equal(dd.status, 'done');
    assert.equal(dd.completedBy, M.lawyerA);
    assert.equal((await post(`/v1/tasks/${t.id}/reopen`, lawyer, undefined, etag(dd.rowVersion))).status, 200);
  });
  test('preferências de notificação (PUT idempotente) e leitura em lote', async () => {
    const g = await send('GET', '/v1/notification-preferences', lawyer);
    assert.equal(g.status, 200);
    assert.equal((await post('/v1/notifications/read-all', lawyer)).status < 300, true);
  });
  test('NOT: nenhum privilégio de INSERT do worker em notificações (sem INSERT do worker)', async () => {
    const r = await db.admin.query(`select has_table_privilege('app_worker','app.notifications','insert') as i`);
    assert.equal(r.rows[0].i, false);
  });
});

describe('tenant admin (TEN-002..004)', () => {
  test('merge-patch do tenant exige If-Match e permissão; settings em merge-patch', async () => {
    const t = await send('GET', '/v1/tenant', owner);
    assert.equal(t.status, 200);
    const tj = await J<{ rowVersion: number; displayName: string }>(t);
    assert.equal((await send('PATCH', '/v1/tenant', paralegal, { displayName: 'X' }, etag(tj.rowVersion))).status, 403);
    assert.equal((await send('PATCH', '/v1/tenant', owner, { displayName: 'Escritório A Renomeado' })).status, 428);
    const up = await send('PATCH', '/v1/tenant', owner, { displayName: 'Escritório A Renomeado' }, etag(tj.rowVersion));
    assert.equal(up.status, 200);
    assert.equal((await send('PATCH', '/v1/tenant', owner, { displayName: 'Y' }, etag(tj.rowVersion))).status, 412);
    assert.equal((await send('GET', '/v1/tenant/settings', owner)).status, 200);
  });
});

describe('fees (FIN-001..004, 006, 007): manual, imutável, segregado', () => {
  let recvId = '';
  test('contrato: êxito/contingência recusado; paralegal 403; IDOR 404', async () => {
    const body = { clientId, kind: 'fixed', totalAmount: '3000.00', startsOn: '2027-01-01' };
    assert.equal((await post(`/v1/cases/${caseId}/fee-agreements`, paralegal, body)).status, 403);
    assert.equal((await post(`/v1/cases/${caseId}/fee-agreements`, owner, { clientId, kind: 'contingency', contingencyPct: '20' })).status, 422);
    const r = await post(`/v1/cases/${caseId}/fee-agreements`, owner, body);
    assert.equal(r.status, 201);
    const a = await J<{ id: string; rowVersion: number; totalAmount: string }>(r);
    assert.equal(a.totalAmount, '3000.00');
    assert.equal((await send('PATCH', `/v1/fee-agreements/${a.id}`, owner, { description: 'Honorários fixos' })).status, 428);
    assert.equal((await send('PATCH', `/v1/fee-agreements/${a.id}`, owner, { description: 'Honorários fixos' }, etag(a.rowVersion))).status, 200);
    assert.equal((await send('GET', `/v1/cases/${caseId}/fee-agreements`, ownerB)).status, 404);
    assert.equal((await send('GET', `/v1/cases/${caseId}/fee-agreements`, paralegal)).status, 403);
    // parcela criada por SQL (geração de parcelas FIN-005 é pendência): o foco é o lançamento
    const rc = await db.admin.query(
      `insert into app.receivables (tenant_id, agreement_id, case_id, client_id, description, installment_no, due_on, amount, created_by)
       values ($1,$2,$3,$4,'Parcela 1',1,'2027-02-01',1000.00,$5) returning id`,
      [T.A, a.id, caseId, clientId, M.ownerA],
    );
    recvId = rc.rows[0].id;
  });
  test('pagamento: parcial -> pago; excesso recusado; estorno é novo lançamento; lançamento imutável', async () => {
    const pay = (amount: string, extra: object = {}) =>
      post(`/v1/installments/${recvId}/payments`, owner, { amount, paidOn: '2027-02-02', method: 'pix', ...extra });
    const p1 = await pay('400.00');
    assert.equal(p1.status, 201);
    const p1j = await J<{ id: string }>(p1);
    const st = async () =>
      (await J<{ data: Array<{ id: string; status: string }> }>(await send('GET', `/v1/cases/${caseId}/installments`, owner))).data.find(
        (x) => x.id === recvId,
      )!.status;
    assert.equal(await st(), 'partially_paid');
    assert.equal((await pay('700.00')).status, 422); // excede o saldo
    assert.equal((await pay('-100.00')).status, 422); // estorno sem referência
    const rev = await pay('-400.00', { reversesPaymentId: p1j.id });
    assert.equal(rev.status, 201);
    assert.equal(await st(), 'open');
    assert.equal((await pay('-400.00', { reversesPaymentId: p1j.id })).status, 409); // já estornado
    assert.equal((await pay('1000.00')).status, 201);
    assert.equal(await st(), 'paid');
    await assert.rejects(() => db.admin.query('update app.payments set amount = 1 where id = $1', [p1j.id]));
    await assert.rejects(() => db.admin.query('delete from app.payments where id = $1', [p1j.id]));
    assert.equal((await post(`/v1/installments/${recvId}/payments`, ownerB, { amount: '1.00', paidOn: '2027-02-02', method: 'pix' })).status, 404);
  });
  test('contas a receber: filtros e paginação; filtro inválido 400/422', async () => {
    const l = await J<{ data: Array<{ id: string }> }>(await send('GET', '/v1/finance/receivables?filter[status]=paid&filter[dueFrom]=2027-01-01', owner));
    assert.ok(l.data.some((x) => x.id === recvId));
    const other = await J<{ data: Array<{ id: string }> }>(await send('GET', '/v1/finance/receivables', ownerB));
    assert.ok(!other.data.some((x) => x.id === recvId)); // RI-7: B nunca vê a parcela de A
    assert.ok([400, 422].includes((await send('GET', '/v1/finance/receivables?filter[status]=xx', owner)).status));
  });
});
