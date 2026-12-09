import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Tx } from '../../shared/database';
import { DOCUMENT_VAULT, DocumentVault } from '../clients/document-vault.port';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { PORTAL_LINKS, PortalLinkPort } from '../portal/portal-session.port';
import { CHANNEL_PORT, ChannelPort } from './channel.port';
import { CONSENT_PORT, ConsentPort } from './consent.port';

const PORTAL_BASE = process.env['PORTAL_BASE_URL'] ?? 'https://portal.invalid';

/**
 * Worker (ator system; RI-1: não decide nada): envia a mensagem enfileirada pela PORTA de canal (double hoje). O token do link é recalculado aqui
 * (nada secreto no outbox) e vai no FRAGMENTO da URL (não vai a logs de servidor/Referer). Idempotente: mensagem já processada não reenvia.
 * Risco conhecido: a chamada ao provedor ocorre dentro da transação do consumer (padrão do JobConsumer); crash entre envio e commit pode reenviar
 * (o provedor deve deduplicar por messageId: exigência para o adaptador real).
 */
@Injectable()
export class MessageDispatchHandler {
  constructor(
    @Inject(CHANNEL_PORT) private readonly channel: ChannelPort,
    @Inject(PORTAL_LINKS) private readonly links: PortalLinkPort,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(DOCUMENT_VAULT) private readonly vault: DocumentVault,
    @Inject(CONSENT_PORT) private readonly consent: ConsentPort,
  ) {}
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const id = String(ev.payload['messageId'] ?? '');
    const m = (
      await tx.query<{ status: string; channel: 'whatsapp' | 'email'; purpose: string; contact_id: string; link_id: string | null }>(
        'select status, channel, purpose, contact_id, link_id from app.outbound_messages where tenant_id = $1 and id = $2 for update',
        [ev.tenantId, id],
      )
    ).rows[0];
    if (!m) throw new PermanentJobError('message_not_found');
    if (m.status !== 'queued') return;
    const text = m.link_id
      ? `Você tem documentos a enviar. Acesse: ${PORTAL_BASE}/#t=${this.links.linkToken(m.link_id)}`
      : 'Você tem uma atualização no portal.';
    // Corpo guardado UMA vez, cifrado e SEM o token do link (o token é recalculável e não fica em repouso); hash do texto sem token (PEND-V-80 item 8).
    const stored = m.link_id ? `Você tem documentos a enviar. Acesse: ${PORTAL_BASE}/#t=[token do link]` : text;
    const bodyHash = createHash('sha256').update(stored).digest();
    const bodyEnc = this.vault.sealText(ev.tenantId, 'outbound_messages.body_ciphertext', stored);
    // S7: o consentimento vale NO MOMENTO DO ENVIO (opt-out entre enfileirar e enviar); sem canal ativo = failed:no_address. Nada vai ao provedor nesses casos.
    const verdict = await this.consent.evaluate({ tenantId: ev.tenantId, contactId: m.contact_id, purpose: m.purpose });
    const refuse = async (code: string): Promise<void> => {
      await tx.query(
        `update app.outbound_messages set status = 'failed', error_code = $3, attempts = attempts + 1, body_sha256 = $4, body_ciphertext = $5 where tenant_id = $1 and id = $2`,
        [ev.tenantId, id, code, bodyHash, bodyEnc],
      );
      await this.jobs.publish(tx, 'outbound_message', id, 'message.failed', { messageId: id, errorClass: code, retryable: false });
    };
    if (!verdict.allowed) return refuse(verdict.reason);
    if (verdict.channel !== m.channel) return refuse('no_channel');
    const ch = (
      await tx.query<{ address_ciphertext: Buffer }>(
        'select address_ciphertext from app.contact_channels where tenant_id = $1 and contact_id = $2 and channel = $3 and is_active order by is_primary desc, created_at desc limit 1',
        [ev.tenantId, m.contact_id, m.channel],
      )
    ).rows[0];
    if (!ch) return refuse('no_address');
    const address = this.vault.open(ev.tenantId, 'contact_channels.address_ciphertext', ch.address_ciphertext);
    const r = await this.channel.send({ messageId: id, channel: m.channel, tenantId: ev.tenantId, contactId: m.contact_id, purpose: m.purpose, text, address });
    if (r.ok) {
      await tx.query(
        `update app.outbound_messages set status = 'sent', sent_at = now(), provider_message_id = $3, attempts = attempts + 1, body_sha256 = $4, body_ciphertext = $5
          where tenant_id = $1 and id = $2`,
        [ev.tenantId, id, r.providerMessageId, bodyHash, bodyEnc],
      );
      await this.jobs.publish(tx, 'outbound_message', id, 'message.sent', { messageId: id });
      return;
    }
    if (r.retryable) throw new Error(`channel_${r.errorClass}`); // volta pela fila com backoff; esgotando, vai à DLQ
    await tx.query(
      `update app.outbound_messages set status = 'failed', error_code = $3, attempts = attempts + 1, body_sha256 = $4, body_ciphertext = $5 where tenant_id = $1 and id = $2`,
      [ev.tenantId, id, r.errorClass.slice(0, 64), bodyHash, bodyEnc],
    );
    await this.jobs.publish(tx, 'outbound_message', id, 'message.failed', { messageId: id, errorClass: r.errorClass, retryable: false });
  }
}
