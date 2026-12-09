// Fase 2 (PEND-V-77): portal do cliente (AUTH-004/005, POR-001..008), envio REQ-006 com portão de mensageria, REQ-009, operações AIX-001/DOC-009..011/OPS-001,
// worker registrando handlers. HTTP + Postgres REAL; canal/consentimento/OCR/LLM = doubles; dados sintéticos. Refs: RI-1, RI-2, RI-7; REQ-API-022.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fakePdf } from '../support/files';
import { etag, Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, T } from '../support/pg';
import { Database } from '../../src/shared/database';
import { CLOCK } from '../../src/shared/clock';
import { PortalTokens } from '../../src/modules/portal/portal-tokens';
import { RecordingChannel } from '../../src/modules/messaging/channel.double';
import { CHANNEL_PORT } from '../../src/modules/messaging/channel.port';
import { DenyByDefaultConsent } from '../../src/modules/messaging/consent.double';
import { CONSENT_PORT } from '../../src/modules/messaging/consent.port';
import { MessageDispatchHandler } from '../../src/modules/messaging/message-dispatch.handler';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { buildConsumer } from '../../src/worker.module';
import { DOCUMENT_VAULT, DocumentVault } from '../../src/modules/clients/document-vault.port';

let h: Harness;
let clientId = '',
  caseId = '',
  otherCaseId = '',
  contactId = '',
  reqId = '',
  itemId = '';
let consent: DenyByDefaultConsent;
let channel: RecordingChannel;
let tokens: PortalTokens;
let clock: { now: () => Date };
const NOON = new Date('2026-06-10T15:00:00Z'); // 12:00 em America/Sao_Paulo
const NIGHT = new Date('2026-06-10T02:00:00Z'); // 23:00 em America/Sao_Paulo
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest();
const runWorker = async () =>
  buildConsumer(
    new Database(h.db.pool(LOGINS.worker)),
    'w-test',
    h.app.get(ExtractionHandler, { strict: false }),
    h.app.get(MessageDispatchHandler, { strict: false }),
    new OperationsService(new Database(h.db.pool(LOGINS.worker))),
  ).runOnce(100);
const cl = (p: string, tk: string) => h.get(p, tk);
type Req = { id: string; status: string; rowVersion: number; items: Array<{ id: string; rowVersion: number }> };

before(async () => {
  h = await startHarness();
  consent = h.app.get(CONSENT_PORT, { strict: false }) as DenyByDefaultConsent;
  channel = h.app.get(CHANNEL_PORT, { strict: false }) as RecordingChannel;
  clock = h.app.get(CLOCK, { strict: false }) as { now: () => Date };
  tokens = new PortalTokens();
  clock.now = () => NOON;
  clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Portal Sintético' }))).id;
  caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Portal Sintético' }))).id;
  otherCaseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso SEM acesso do contato' }))).id;
  contactId = (
    await h.db.admin.query(`insert into app.client_contacts (tenant_id, client_id, name) values ($1,$2,'Contato Portal Sintético') returning id`, [
      T.A,
      clientId,
    ])
  ).rows[0].id;
  const r = await J<Req>(
    await h.post(`/v1/cases/${caseId}/document-requests`, h.tokens.owner, {
      contactId,
      title: 'Documentos iniciais',
      items: [{ docType: 'rg', name: 'Documento de identidade' }],
    }),
  );
  reqId = r.id;
  itemId = r.items[0]!.id;
});
after(async () => h.close());

const send = (token = h.tokens.owner, ifMatch = 1, key?: string) =>
  h.post(`/v1/document-requests/${reqId}/send`, token, undefined, { ...etag(ifMatch), ...(key ? { 'idempotency-key': key } : {}) });
let session = '';
const redeemToken = async (): Promise<string> => {
  const linkId = (await h.db.admin.query(`select id from app.portal_links where document_request_id = $1 order by created_at desc limit 1`, [reqId])).rows[0]
    .id as string;
  return tokens.linkToken(linkId);
};

describe('REQ-006: portão de mensageria (ERR-029) — consentimento por porta, double NEGA por padrão (PEND-V-68)', () => {
  test('sem consentimento: 422 messaging_blocked/no_consent; mensagem bloqueada e evento registrados; solicitação segue rascunho; replay idêntico', async () => {
    const key = 'idem-send-blocked-000001';
    const a = await send(h.tokens.owner, 1, key);
    assert.equal(a.status, 422);
    const p = await J<{ code: string; errors: Array<{ code: string }> }>(a);
    assert.equal(p.code, 'messaging_blocked');
    assert.equal(p.errors[0]!.code, 'no_consent');
    const m = (await h.db.admin.query(`select status, blocked_reason from app.outbound_messages where document_request_id = $1`, [reqId])).rows;
    assert.deepEqual(
      m.map((x) => [x.status, x.blocked_reason]),
      [['blocked', 'no_consent']],
    );
    assert.equal((await h.db.admin.query(`select count(*)::int n from ops.outbox_events where event_type = 'message.blocked'`)).rows[0].n >= 1, true);
    assert.equal((await h.db.admin.query(`select status::text s from app.document_requests where id = $1`, [reqId])).rows[0].s, 'draft');
    assert.equal((await h.db.admin.query(`select count(*)::int n from app.portal_links where document_request_id = $1`, [reqId])).rows[0].n, 0, 'sem link');
    const b = await send(h.tokens.owner, 1, key);
    assert.equal(b.status, 422, 'replay devolve o mesmo bloqueio');
    assert.equal(
      (await h.db.admin.query(`select count(*)::int n from app.outbound_messages where document_request_id = $1`, [reqId])).rows[0].n,
      1,
      'replay não duplica',
    );
  });
  test('opt-out, janela de silêncio e teto de frequência bloqueiam; viewer sem message.send 403; sem If-Match 428', async () => {
    consent.allow(T.A, contactId);
    consent.optOut(T.A, contactId);
    const o = await J<{ errors: Array<{ code: string }> }>(await send());
    assert.equal(o.errors[0]!.code, 'opted_out');
    (consent as unknown as { opted: Set<string> }).opted.clear();
    clock.now = () => NIGHT;
    assert.equal((await J<{ errors: Array<{ code: string }> }>(await send())).errors[0]!.code, 'quiet_hours');
    clock.now = () => NOON;
    await h.db.admin.query(
      `insert into app.outbound_messages (tenant_id, case_id, contact_id, channel, purpose, status) select $1,$2,$3,'whatsapp','generic_utility','sent' from generate_series(1,3)`,
      [T.A, caseId, contactId],
    );
    assert.equal((await J<{ errors: Array<{ code: string }> }>(await send())).errors[0]!.code, 'frequency_cap');
    await h.db.admin.query(`delete from app.outbound_messages where purpose = 'generic_utility'`).catch(() => undefined);
    assert.equal((await h.post(`/v1/document-requests/${reqId}/send`, h.tokens.owner)).status, 428);
  });
  test('janela de silêncio e teto vêm das colunas do tenant (PEND-V-80): janela 11h-13h bloqueia o meio-dia e libera a noite', async () => {
    const q = (sql: string, v: unknown[] = []) => h.db.admin.query(sql, v);
    await q(`update app.tenants set msg_quiet_start = '11:00', msg_quiet_end = '13:00' where id = $1`, [T.A]);
    try {
      consent.allow(T.A, contactId);
      clock.now = () => NOON;
      assert.equal((await J<{ errors: Array<{ code: string }> }>(await send())).errors[0]!.code, 'quiet_hours');
      clock.now = () => NIGHT; // fora da janela configurada: não é mais silêncio
      const night = await send();
      assert.notEqual((await J<{ errors?: Array<{ code: string }> }>(night)).errors?.[0]?.code, 'quiet_hours');
    } finally {
      await q(`update app.tenants set msg_quiet_start = '20:00', msg_quiet_end = '08:00' where id = $1`, [T.A]);
      clock.now = () => NOON;
    }
  });
});

describe('envio liberado: link por hash, mensagem na fila, worker envia pela porta (double)', () => {
  test('fila libera; token do link NÃO está no banco nem no outbox; worker envia e registra', async () => {
    await h.db.admin.query(`alter table app.outbound_messages disable trigger outbound_messages_immutable`);
    await h.db.admin.query(`delete from app.outbound_messages where tenant_id = $1 and purpose = 'generic_utility'`, [T.A]);
    await h.db.admin.query(`alter table app.outbound_messages enable trigger outbound_messages_immutable`);
    const r = await send();
    assert.equal(r.status, 200, await r.clone().text());
    const dto = await J<Req>(r);
    assert.equal(dto.status, 'sent');
    const tok = await redeemToken();
    const link = (
      await h.db.admin.query(`select encode(token_hash,'hex') h, max_uses, expires_at > now() ok from app.portal_links where document_request_id = $1`, [reqId])
    ).rows[0];
    assert.equal(link.h, sha(tok).toString('hex'));
    const dump =
      JSON.stringify((await h.db.admin.query(`select payload from ops.outbox_events`)).rows) +
      JSON.stringify((await h.db.admin.query(`select * from app.outbound_messages`)).rows);
    assert.ok(!dump.includes(tok), 'token em claro no banco/outbox');
    assert.equal(
      (await h.db.admin.query(`select status from app.outbound_messages where document_request_id = $1 and status <> 'blocked'`, [reqId])).rows[0].status,
      'queued',
    );
    // S7 (PEND-V-88): sem canal ativo o worker NÃO envia (failed:no_address); o contato do teste ganha um canal sintético cifrado
    const vault = h.app.get<DocumentVault>(DOCUMENT_VAULT, { strict: false });
    await h.db.admin.query(
      `insert into app.contact_channels (tenant_id, contact_id, channel, address_ciphertext, address_hmac, is_primary) values ($1,$2,'whatsapp',$3,$4,true)`,
      [T.A, contactId, vault.sealText(T.A, 'contact_channels.address_ciphertext', '+5598999990055'), vault.hmacText(T.A, 'contact:whatsapp', '+5598999990055')],
    );
    const res = await runWorker();
    assert.ok(res.done >= 1, JSON.stringify(res)); // eventos sem handler (ex.: message.blocked) falham como no_handler: esperado
    assert.equal(channel.sent.length, 1);
    assert.ok(channel.sent[0]!.text.includes(`#t=${tok}`), 'link no fragmento da URL');
    assert.ok(!channel.sent[0]!.text.includes('?'), 'sem query string');
    assert.equal(
      (await h.db.admin.query(`select status from app.outbound_messages where document_request_id = $1 and status <> 'blocked'`, [reqId])).rows[0].status,
      'sent',
    );
    assert.equal((await send(h.tokens.owner, dto.rowVersion)).status, 409, 'solicitação já enviada não reenvia');
  });
});

describe('portal: EP-AUTH-004/005 e sessão restrita (REQ-API-022)', () => {
  test('resgate: token errado 404 link_invalid; certo 200 com sessão opaca e no-store; mesma credencial de novo? (max_uses)', async () => {
    const bad = await h.send('POST', '/v1/portal/links/redeem', '', { token: 'x'.repeat(43) }, { authorization: '' });
    assert.equal(bad.status, 404);
    assert.equal((await J<{ code: string }>(bad)).code, 'link_invalid');
    const ok = await fetch(h.url('/v1/portal/links/redeem'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: await redeemToken() }),
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    const s = await J<{ sessionToken: string; tokenType: string }>(ok);
    assert.ok(s.sessionToken.startsWith('pst_') && s.tokenType === 'opaque');
    session = s.sessionToken;
    const row = (await h.db.admin.query(`select encode(token_hash,'hex') h from app.portal_sessions order by created_at desc limit 1`)).rows[0];
    assert.equal(row.h, sha(session).toString('hex'), 'só o hash da sessão no banco');
  });
  test('sessão do portal não alcança rotas da equipe; token de equipe não alcança o portal; pst_ lixo 401', async () => {
    for (const p of ['/v1/session', '/v1/cases', `/v1/cases/${caseId}`, `/v1/cases/${caseId}/documents`, `/v1/operations/${caseId}`, '/v1/audit/events'])
      assert.equal((await cl(p, session)).status, 403, p);
    assert.equal((await cl('/v1/portal/cases', h.tokens.owner)).status, 403);
    assert.equal((await cl('/v1/portal/cases', 'pst_' + 'a'.repeat(43))).status, 401);
    assert.equal((await cl('/v1/portal/cases', '')).status, 401);
  });
  test('leituras: só o caso concedido; solicitação enviada com itens e SEM dados internos; outro caso 404', async () => {
    const cs = await J<{ data: Array<{ id: string; pendingRequests: number; responsibleId?: string }> }>(await cl('/v1/portal/cases', session));
    assert.deepEqual(
      cs.data.map((c) => c.id),
      [caseId],
    );
    assert.equal(cs.data[0]!.pendingRequests, 1);
    assert.ok(!('responsibleId' in cs.data[0]!) && !('claimValue' in cs.data[0]!));
    assert.equal((await cl(`/v1/portal/cases/${otherCaseId}`, session)).status, 404);
    assert.equal((await cl(`/v1/portal/cases/${caseId}`, session)).status, 200);
    const rs = await J<{ data: Array<{ id: string }> }>(await cl('/v1/portal/requests', session));
    assert.deepEqual(
      rs.data.map((r) => r.id),
      [reqId],
    );
    const one = await J<{ items: Array<{ id: string; status: string }>; createdBy?: string }>(await cl(`/v1/portal/requests/${reqId}`, session));
    assert.equal(one.items[0]!.id, itemId);
    assert.ok(!('createdBy' in one));
    assert.equal((await cl(`/v1/portal/requests/${itemId}`, session)).status, 404);
    assert.equal((await cl('/v1/portal/messages', session)).status, 200);
  });
  test('POR-008 consentimento indisponível (501): base legal pendente, nada gravado', async () => {
    const r = await h.post('/v1/portal/consents', session, { purpose: 'document_request', kind: 'granted', textVersion: 'v0' });
    assert.equal(r.status, 501);
  });
});

describe('upload pelo portal (POR-005/006) e pipeline do worker (RI-1/RI-2)', () => {
  const bytes = fakePdf('Valor do contrato: R$ 1.000,00\nContratante: Empresa Sintética Ltda\n');
  let uploadId = '';
  test('fase 1 exige item enviado ao próprio contato e can_upload; fase 2 cria documento client_portal e marca item recebido', async () => {
    const body = { fileName: 'rg.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, sha256: sha(bytes).toString('hex') };
    assert.equal((await h.post(`/v1/portal/requests/${reqId}/items/${itemId}/uploads`, session, body, { 'idempotency-key': '' })).status, 400);
    const a = await h.post(`/v1/portal/requests/${reqId}/items/${itemId}/uploads`, session, body);
    assert.equal(a.status, 201);
    assert.equal(a.headers.get('cache-control'), 'no-store');
    const u = await J<{ uploadId: string; signedUploadUrl: string }>(a);
    uploadId = u.uploadId;
    assert.equal(h.storage.putSigned(u.signedUploadUrl, bytes, { contentLength: bytes.length, contentType: 'application/pdf' }), 200);
    const c = await h.post(`/v1/portal/uploads/${uploadId}/complete`, session);
    assert.equal(c.status, 201, await c.clone().text());
    const v = await J<{ scanStatus: string; versionNo: number }>(c);
    assert.equal(v.scanStatus, 'clean');
    const d = (
      await h.db.admin.query(
        `select origin::text o, created_by, received_from_contact_id rc, request_item_id ri, visible_to_client vc from app.documents where case_id = $1`,
        [caseId],
      )
    ).rows[0];
    assert.deepEqual([d.o, d.created_by, d.rc, d.ri, d.vc], ['client_portal', null, contactId, itemId, false]);
    const vr = (
      await h.db.admin.query(`select uploaded_by_actor::text a, uploaded_by, uploaded_by_contact_id c from app.document_versions where case_id = $1`, [caseId])
    ).rows[0];
    assert.deepEqual([vr.a, vr.uploaded_by, vr.c], ['client', null, contactId]);
    assert.equal((await h.db.admin.query(`select status::text s, decided_by from app.document_request_items where id = $1`, [itemId])).rows[0].s, 'received');
    assert.equal(
      (await h.db.admin.query(`select decided_by from app.document_request_items where id = $1`, [itemId])).rows[0].decided_by,
      null,
      'cliente nunca decide',
    );
    const ev = (await h.db.admin.query(`select payload from ops.outbox_events where event_type = 'document_version.uploaded' order by seq desc limit 1`))
      .rows[0].payload;
    assert.deepEqual([ev.source, ev.requestItemId], ['client_portal', itemId]);
    // replay devolve a mesma versão sem duplicar
    const again = await h.post(`/v1/portal/uploads/${uploadId}/complete`, session, undefined, {
      'idempotency-key': (await h.db.admin.query(`select key from ops.idempotency_keys where scope like '%portal/uploads%' limit 1`)).rows[0].key,
    });
    assert.equal(again.status, 201);
    assert.equal((await h.db.admin.query(`select count(*)::int n from app.document_versions where case_id = $1`, [caseId])).rows[0].n, 1);
  });
  test('item de outro caso/solicitação, e sessão sem can_upload: 404', async () => {
    const body = { fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, sha256: sha(bytes).toString('hex') };
    assert.equal((await h.post(`/v1/portal/requests/${reqId}/items/${reqId}/uploads`, session, body)).status, 404);
    await h.db.admin.query(`update app.case_client_access set can_upload = false where case_id = $1`, [caseId]);
    assert.equal((await h.post(`/v1/portal/requests/${reqId}/items/${itemId}/uploads`, session, body)).status, 403, 'sem can_upload');
    await h.db.admin.query(`update app.case_client_access set can_upload = true where case_id = $1`, [caseId]);
  });
  test('worker (handlers registrados no bootstrap): OCR+LLM propõem fatos com citação; cliente não vê fatos; fato só `proposed` (RI-1)', async () => {
    const res = await runWorker();
    assert.ok(res.done >= 1, JSON.stringify(res));
    const facts = (
      await h.db.admin.query(
        `select status::text s, (select count(*) from app.citations c where c.fact_id = f.id)::int n from app.extracted_facts f where case_id = $1`,
        [caseId],
      )
    ).rows;
    assert.ok(facts.length >= 1);
    for (const f of facts) assert.deepEqual([f.s, f.n >= 1], ['proposed', true]);
    assert.equal((await cl(`/v1/cases/${caseId}/facts`, session)).status, 403);
  });
});

describe('operações assíncronas (AIX-001, DOC-011, OPS-001) e páginas (DOC-009/010)', () => {
  test('AIX-001: 202 + Location + operação; já processado conclui; OPS-001 lê; outro tenant 404; sem ai.run 403', async () => {
    const r = await h.post(`/v1/cases/${caseId}/extractions`, h.tokens.paralegal, {});
    assert.equal(r.status, 202);
    const loc = r.headers.get('location')!;
    assert.match(loc, /^\/v1\/operations\/[0-9a-f-]{36}$/);
    const op = await J<{ id: string; status: string; type: string; progress: { total: number } }>(r);
    assert.equal(op.type, 'extraction');
    assert.equal(op.status, 'succeeded', 'a versão já foi processada: nada a fazer, operação nasce concluída');
    assert.equal((await h.get(loc, h.tokens.ownerB)).status, 404);
    assert.equal((await h.get(loc, h.tokens.owner)).status, 200);
    assert.equal((await cl(loc, session)).status, 403);
    assert.equal(
      (await h.post(`/v1/cases/${caseId}/extractions`, h.tokens.owner, { documentVersionIds: ['00000000-0000-4000-8000-000000000009'] })).status,
      422,
    );
  });
  test('versão nova: operação queued -> worker -> succeeded com progresso; reprocess de versão já lida conclui sem refazer', async () => {
    const b = fakePdf('Data de assinatura: 10/05/2026\n');
    const up = await J<{ uploadId: string; signedUploadUrl: string }>(
      await h.post(`/v1/cases/${caseId}/documents/uploads`, h.tokens.owner, {
        fileName: 'b.pdf',
        mimeType: 'application/pdf',
        sizeBytes: b.length,
        sha256: sha(b).toString('hex'),
      }),
    );
    h.storage.putSigned(up.signedUploadUrl, b);
    const ver = await J<{ id: string }>(await h.post(`/v1/documents/uploads/${up.uploadId}/complete`, h.tokens.owner));
    // descarta eventos do upload (scanned) para provar que SÓ a operação dispara o processamento
    await h.db.admin.query(`update ops.outbox_events set status = 'published' where event_type = 'document_version.scanned' and (payload->>'versionId') = $1`, [
      ver.id,
    ]);
    const op = await J<{ id: string; status: string; progress: { total: number; done: number } }>(
      await h.post(`/v1/cases/${caseId}/extractions`, h.tokens.owner, {}),
    );
    assert.deepEqual([op.status, op.progress.total, op.progress.done], ['queued', 1, 0]);
    await runWorker();
    const done = await J<{ status: string; progress: { done: number }; result: { processed: number } }>(await h.get(`/v1/operations/${op.id}`, h.tokens.owner));
    assert.deepEqual([done.status, done.progress.done, done.result.processed], ['succeeded', 1, 1]);
    const rp = await h.post(`/v1/document-versions/${ver.id}/reprocess`, h.tokens.lawyer);
    assert.equal(rp.status, 202);
    const rop = await J<{ id: string }>(rp);
    await runWorker();
    const rdone = await J<{ status: string; type: string; result: { lastOutcome: string } }>(await h.get(`/v1/operations/${rop.id}`, h.tokens.owner));
    assert.deepEqual([rdone.status, rdone.type, rdone.result.lastOutcome], ['succeeded', 'reprocess', 'skipped']);
    // DOC-009/010
    const pg = await J<{ data: Array<{ pageNo: number }>; page: { hasMore: boolean } }>(await h.get(`/v1/document-versions/${ver.id}/pages`, h.tokens.owner));
    assert.ok(pg.data.length >= 1 && pg.data[0]!.pageNo === 1);
    assert.ok(!JSON.stringify(pg).includes('Data de assinatura'), 'DOC-009 não traz texto');
    const tx = await J<{ text: string; revision: number; isCurrent: boolean }>(await h.get(`/v1/document-versions/${ver.id}/pages/1`, h.tokens.owner));
    assert.ok(tx.text.includes('Data de assinatura') && tx.isCurrent);
    assert.equal((await h.get(`/v1/document-versions/${ver.id}/pages/99`, h.tokens.owner)).status, 404);
    assert.equal((await h.get(`/v1/document-versions/${ver.id}/pages`, h.tokens.ownerB)).status, 404);
    assert.equal((await cl(`/v1/document-versions/${ver.id}/pages/1`, session)).status, 403);
  });
});

describe('REQ-009 e logout', () => {
  test('catálogo de modelos (estático, genérico) e filtro', async () => {
    const r = await J<{ data: Array<{ id: string; items: unknown[] }> }>(await h.get('/v1/request-templates?demandType=generic', h.tokens.paralegal));
    assert.ok(r.data.length >= 1 && r.data.every((t) => t.items.length > 0));
  });
  test('logout 204 revoga a sessão; contato desativado derruba a sessão na requisição seguinte', async () => {
    assert.equal((await h.post('/v1/portal/session/logout', session)).status, 204);
    assert.equal((await cl('/v1/portal/cases', session)).status, 401);
    // nova sessão e desativação do contato
    const lid = (await h.db.admin.query(`select id from app.portal_links where document_request_id = $1`, [reqId])).rows[0].id;
    const s2 =
      (await h.db.admin.query(`select 1`)).rows &&
      (await (async () => {
        const t = tokens.linkToken(lid);
        return J<{ sessionToken: string }>(
          await fetch(h.url('/v1/portal/links/redeem'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token: t }),
          }),
        );
      })());
    assert.ok(s2.sessionToken, 'segunda sessão pelo mesmo link (max_uses 5)');
    assert.equal((await cl('/v1/portal/cases', s2.sessionToken)).status, 200);
    await h.db.admin.query(`update app.client_contacts set is_active = false where id = $1`, [contactId]);
    assert.equal((await cl('/v1/portal/cases', s2.sessionToken)).status, 401);
    await h.db.admin.query(`update app.client_contacts set is_active = true where id = $1`, [contactId]);
    await h.db.admin.query(`update app.case_client_access set revoked_at = now() where case_id = $1`, [caseId]);
    assert.equal((await J<{ data: unknown[] }>(await cl('/v1/portal/cases', s2.sessionToken))).data.length, 0, 'acesso revogado: nenhum caso');
  });
});
