import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { CLOCK, Clock } from '../../shared/clock';
import { RequestContext } from '../../shared/request-context';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { PORTAL_LINKS, PortalLinkPort } from '../portal/portal-session.port';
import { CONSENT_PORT, ConsentPort } from './consent.port';
import { BlockReason, DispatchResult, MessagingPort } from './messaging.port';

// Janela de silêncio e teto diário: colunas de app.tenants (0015); TTL/usos do link do portal seguem como constantes.
const LINK_TTL_DAYS = 7;
const LINK_MAX_USES = 5;

@Injectable()
export class MessagingService implements MessagingPort {
  constructor(
    @Inject(CONSENT_PORT) private readonly consent: ConsentPort,
    @Inject(PORTAL_LINKS) private readonly links: PortalLinkPort,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async queueRequestMessage(
    tx: Tx,
    ctx: RequestContext,
    m: { caseId: string; requestId: string; contactId: string; purpose: 'document_request' | 'document_reminder' },
  ): Promise<DispatchResult> {
    const now = this.clock.now();
    const reason = await this.gate(tx, ctx, m.contactId, m.purpose, now);
    const messageId = randomUUID();
    if (reason.blocked) {
      await tx.query(
        `insert into app.outbound_messages (id, tenant_id, case_id, document_request_id, contact_id, channel, purpose, status, blocked_reason, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,'blocked',$8,$9)`,
        [messageId, ctx.tenantId, m.caseId, m.requestId, m.contactId, reason.channel, m.purpose, reason.blocked, ctx.membershipId],
      );
      await this.jobs.publish(tx, 'outbound_message', messageId, 'message.blocked', { messageId, reason: reason.blocked });
      return { blocked: reason.blocked, messageId };
    }
    // O envio ao cliente implica acesso do contato ao caso (revogável): concede se ainda não houver.
    await tx.query(
      `insert into app.case_client_access (tenant_id, case_id, contact_id, granted_by)
       select $1,$2,$3,$4 where not exists (select 1 from app.case_client_access where tenant_id = $1 and case_id = $2 and contact_id = $3 and revoked_at is null)`,
      [ctx.tenantId, m.caseId, m.contactId, ctx.membershipId],
    );
    const linkId = randomUUID();
    await tx.query(
      `insert into app.portal_links (id, tenant_id, contact_id, token_hash, purpose, document_request_id, expires_at, max_uses, created_by)
       values ($1,$2,$3,$4,'document_request',$5, now() + ($6 || ' days')::interval, $7, $8)`,
      [linkId, ctx.tenantId, m.contactId, this.links.linkHash(linkId), m.requestId, String(LINK_TTL_DAYS), LINK_MAX_USES, ctx.membershipId],
    );
    await tx.query(
      `insert into app.outbound_messages (id, tenant_id, case_id, document_request_id, contact_id, channel, purpose, status, link_id, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,'queued',$8,$9)`,
      [messageId, ctx.tenantId, m.caseId, m.requestId, m.contactId, reason.channel, m.purpose, linkId, ctx.membershipId],
    );
    await this.jobs.publish(tx, 'outbound_message', messageId, 'message.queued', { messageId, caseId: m.caseId, channel: reason.channel });
    return { blocked: null, messageId, linkId };
  }

  private async gate(
    tx: Tx,
    ctx: RequestContext,
    contactId: string,
    purpose: string,
    now: Date,
  ): Promise<{ blocked: BlockReason | null; channel: 'whatsapp' | 'email' }> {
    const d = await this.consent.evaluate({ tenantId: ctx.tenantId, contactId, purpose });
    if (!d.allowed) return { blocked: d.reason, channel: 'whatsapp' };
    // PEND-V-80: janela de silêncio e teto diário vêm de colunas do tenant (msg_quiet_start/end, msg_max_per_contact_day), não de constantes.
    const t = (
      await tx.query<{ quiet: boolean; sent: number; max: number }>(
        `with c as (select msg_quiet_start as qs, msg_quiet_end as qe, msg_max_per_contact_day as mx,
                           ($2::timestamptz at time zone timezone)::time as lt from app.tenants where id = $1)
         select case when qs < qe then (lt >= qs and lt < qe) when qs > qe then (lt >= qs or lt < qe) else false end as quiet, mx::int as max,
                (select count(*)::int from app.outbound_messages where tenant_id = $1 and contact_id = $3 and status <> 'blocked'
                    and created_at > $2::timestamptz - interval '24 hours') as sent
           from c`,
        [ctx.tenantId, now.toISOString(), contactId],
      )
    ).rows[0]!;
    if (t.quiet) return { blocked: 'quiet_hours', channel: d.channel };
    if (t.sent >= t.max) return { blocked: 'frequency_cap', channel: d.channel };
    return { blocked: null, channel: d.channel };
  }
}
