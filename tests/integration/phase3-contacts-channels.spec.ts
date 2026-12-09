// Fase 3 / PEND-V-80: contatos do cliente (EP-CLI-007..009) com canal CIFRADO (contact_channels), corpo cifrado da mensagem (sem token do link) e dedupe por
// messageId no canal. HTTP + Postgres REAL; canal/consentimento = doubles; dados sintéticos. Refs: REQ-DAT (PII cifrada), RI-7 (IDOR 404).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { etag, Harness, J, startHarness } from '../support/http-harness';
import { LOGINS, T } from '../support/pg';
import { Database } from '../../src/shared/database';
import { CLOCK } from '../../src/shared/clock';
import { RecordingChannel } from '../../src/modules/messaging/channel.double';
import { CHANNEL_PORT } from '../../src/modules/messaging/channel.port';
import { DenyByDefaultConsent } from '../../src/modules/messaging/consent.double';
import { CONSENT_PORT } from '../../src/modules/messaging/consent.port';
import { MessageDispatchHandler } from '../../src/modules/messaging/message-dispatch.handler';
import { ExtractionHandler } from '../../src/modules/extraction/extraction.handler';
import { DOCUMENT_VAULT, DocumentVault } from '../../src/modules/clients/document-vault.port';
import { OperationsService } from '../../src/modules/operations/operations.service';
import { buildConsumer } from '../../src/worker.module';

let h: Harness;
let clientId = '';
const PHONE = '+5598999990001';
const MAIL = 'contato.sintetico@exemplo.invalid';
type Contact = {
  id: string;
  clientId: string;
  name: string;
  isPrimary: boolean;
  isActive: boolean;
  email: string | null;
  phoneE164: string | null;
  rowVersion: number;
};

before(async () => {
  h = await startHarness();
  (h.app.get(CLOCK, { strict: false }) as { now: () => Date }).now = () => new Date('2026-06-10T15:00:00Z');
  clientId = (await J<{ id: string }>(await h.post('/v1/clients', h.tokens.owner, { kind: 'company', name: 'Cliente Contatos Sintético' }))).id;
});
after(async () => h.close());

let c: Contact;
describe('EP-CLI-007..009: contatos com canal cifrado', () => {
  test('criar: 201 + Location; telefone e e-mail cifrados no banco (nunca em claro, nem em idempotency_keys/auditoria); API devolve o valor', async () => {
    const key = 'idem-contact-000001';
    const body = { name: 'Contato Um', roleLabel: 'financeiro', isPrimary: true, phoneE164: PHONE, email: MAIL.toUpperCase() };
    const r = await h.post(`/v1/clients/${clientId}/contacts`, h.tokens.lawyer, body, { 'idempotency-key': key });
    assert.equal(r.status, 201);
    c = await J<Contact>(r);
    assert.equal(r.headers.get('location'), `/v1/clients/${clientId}/contacts/${c.id}`);
    assert.deepEqual([c.phoneE164, c.email, c.isPrimary, c.isActive], [PHONE, MAIL, true, true], 'e-mail normalizado em minúsculas');
    assert.equal(
      (await h.post(`/v1/clients/${clientId}/contacts`, h.tokens.lawyer, body, { 'idempotency-key': key })).headers.get('idempotency-replayed'),
      'true',
    );
    const dump = JSON.stringify(
      (await h.db.admin.query(`select * from app.contact_channels where contact_id = $1`, [c.id])).rows.map((x) => ({
        ...x,
        address_ciphertext: x.address_ciphertext.toString('hex'),
        address_hmac: x.address_hmac.toString('hex'),
      })),
    );
    const everything =
      dump +
      JSON.stringify((await h.db.admin.query(`select * from ops.idempotency_keys`)).rows) +
      JSON.stringify((await h.db.admin.query(`select changed_fields, metadata from audit.events where entity_type = 'contact_channels'`)).rows);
    assert.ok(!everything.includes(PHONE) && !everything.toLowerCase().includes(MAIL), 'PII em claro no banco');
    const vault = h.app.get<DocumentVault>(DOCUMENT_VAULT, { strict: false });
    const ch = (await h.db.admin.query(`select address_ciphertext from app.contact_channels where contact_id = $1 and channel = 'whatsapp'`, [c.id])).rows[0];
    assert.equal(vault.open(T.A, 'contact_channels.address_ciphertext', ch.address_ciphertext), PHONE);
    assert.throws(() => vault.open(T.B, 'contact_channels.address_ciphertext', ch.address_ciphertext), 'cifra presa ao tenant (AAD)');
    assert.throws(() => vault.open(T.A, 'outbound_messages.body_ciphertext', ch.address_ciphertext), 'cifra presa à coluna (AAD)');
  });
  test('validação, IDOR 404 e permissão', async () => {
    assert.equal((await h.post(`/v1/clients/${clientId}/contacts`, h.tokens.lawyer, { name: 'X', phoneE164: '98999990001' })).status, 422);
    assert.equal((await h.post(`/v1/clients/${clientId}/contacts`, h.tokens.lawyer, { name: 'X', email: 'sem-arroba' })).status, 422);
    assert.equal((await h.post(`/v1/clients/${clientId}/contacts`, h.tokens.ownerB, { name: 'X' })).status, 404);
    assert.equal((await h.get(`/v1/clients/${clientId}/contacts`, h.tokens.ownerB)).status, 404);
    assert.equal((await h.send('PATCH', `/v1/clients/${clientId}/contacts/${c.id}`, h.tokens.ownerB, { name: 'Y' }, etag(c.rowVersion))).status, 404);
  });
  test('listar; PATCH com If-Match troca o telefone (canal antigo desativado, endereço imutável), 428/412', async () => {
    const l = await J<{ data: Contact[] }>(await h.get(`/v1/clients/${clientId}/contacts`, h.tokens.paralegal));
    assert.equal(l.data.length, 1);
    assert.equal(l.data[0]!.phoneE164, PHONE);
    assert.equal((await h.send('PATCH', `/v1/clients/${clientId}/contacts/${c.id}`, h.tokens.lawyer, { name: 'Y' })).status, 428);
    assert.equal((await h.send('PATCH', `/v1/clients/${clientId}/contacts/${c.id}`, h.tokens.lawyer, { name: 'Y' }, etag(99))).status, 412);
    const NEW = '+5598999990002';
    const r = await h.send('PATCH', `/v1/clients/${clientId}/contacts/${c.id}`, h.tokens.lawyer, { phoneE164: NEW, roleLabel: null }, etag(c.rowVersion));
    assert.equal(r.status, 200);
    const u = await J<Contact>(r);
    assert.deepEqual([u.phoneE164, u.email], [NEW, MAIL]);
    const n = (
      await h.db.admin.query(
        `select count(*) filter (where is_active)::int a, count(*)::int t from app.contact_channels where contact_id = $1 and channel = 'whatsapp'`,
        [c.id],
      )
    ).rows[0];
    assert.deepEqual([n.a, n.t], [1, 2]);
    const clr = await J<Contact>(await h.send('PATCH', `/v1/clients/${clientId}/contacts/${c.id}`, h.tokens.lawyer, { email: null }, etag(u.rowVersion)));
    assert.equal(clr.email, null);
    c = clr;
  });
});

describe('Worker: abre o canal, guarda o corpo cifrado sem token, dedupe por messageId', () => {
  test('envio usa o endereço do canal; corpo cifrado (hash do texto sem token); reentrega do mesmo messageId não duplica', async () => {
    const caseId = (await J<{ id: string }>(await h.post('/v1/cases', h.tokens.owner, { clientId, title: 'Caso Canal Sintético' }))).id;
    const consent = h.app.get(CONSENT_PORT, { strict: false }) as DenyByDefaultConsent;
    const channel = h.app.get(CHANNEL_PORT, { strict: false }) as RecordingChannel;
    consent.allow(T.A, c.id);
    const rq = await J<{ id: string; rowVersion: number }>(
      await h.post(`/v1/cases/${caseId}/document-requests`, h.tokens.owner, {
        contactId: c.id,
        title: 'Documentos',
        items: [{ docType: 'rg', name: 'Documento de identidade' }],
      }),
    );
    const s = await h.post(`/v1/document-requests/${rq.id}/send`, h.tokens.owner, undefined, etag(rq.rowVersion));
    assert.equal(s.status, 200, await s.clone().text());
    const res = await buildConsumer(
      new Database(h.db.pool(LOGINS.worker)),
      'w-v80',
      h.app.get(ExtractionHandler, { strict: false }),
      h.app.get(MessageDispatchHandler, { strict: false }),
      new OperationsService(new Database(h.db.pool(LOGINS.worker))),
    ).runOnce(100);
    assert.ok(
      res.done >= 1,
      JSON.stringify(res) +
        JSON.stringify((await h.db.admin.query(`select event_type, status, last_error from ops.outbox_events where status <> 'published' limit 10`)).rows),
    );
    assert.equal(channel.sent.length, 1);
    const env = channel.sent[0]!;
    assert.equal(env.address, '+5598999990002', 'endereço aberto pelo worker a partir do canal cifrado');
    const m = (
      await h.db.admin.query(`select id, body_sha256, body_ciphertext from app.outbound_messages where document_request_id = $1 and status = 'sent'`, [rq.id])
    ).rows[0];
    assert.ok(m.body_ciphertext && m.body_sha256);
    const vault = h.app.get<DocumentVault>(DOCUMENT_VAULT, { strict: false });
    const body = vault.open(T.A, 'outbound_messages.body_ciphertext', m.body_ciphertext);
    assert.ok(body.startsWith('Você tem documentos a enviar'));
    assert.ok(!body.includes(env.text.split('#t=')[1]!), 'token do link NÃO fica em repouso');
    assert.equal(m.body_sha256.toString('hex'), createHash('sha256').update(body).digest('hex'));
    assert.ok(!Buffer.from(m.body_ciphertext).toString('utf8').includes('Você tem'), 'corpo não está em claro');
    await assert.rejects(
      h.db.admin.query(`update app.outbound_messages set body_sha256 = $2 where id = $1`, [m.id, Buffer.alloc(32, 1)]),
      /uma única vez/,
      'corpo gravado uma vez',
    );
    const before = channel.sent.length;
    const again = await channel.send(env);
    assert.equal(again.ok, true);
    assert.deepEqual([channel.sent.length, channel.deduped], [before, 1], 'dedupe por messageId');
  });
  test('worker só LÊ o canal: sem INSERT/UPDATE em contact_channels', async () => {
    const w = await h.db.connect(LOGINS.worker);
    await w.query('begin');
    await w.query(`select set_config('app.tenant_id',$1,true), set_config('app.actor_kind','system',true), set_config('app.actor_type','system',true)`, [T.A]);
    await w.query('select count(*) from app.contact_channels');
    await w.query('savepoint a');
    await assert.rejects(w.query(`update app.contact_channels set is_active = false`), /permission denied/);
    await w.query('rollback to savepoint a');
    await assert.rejects(w.query(`delete from app.contact_channels`), /permission denied/);
    await w.query('rollback');
    await w.end();
  });
});
