import { Module } from '@nestjs/common';
import { systemClock, CLOCK } from '../../shared/clock';
import { RecordingChannel } from './channel.double';
import { CHANNEL_PORT, ChannelPort, ChannelResult, OutboundEnvelope } from './channel.port';
import { DenyByDefaultConsent } from './consent.double';
import { CONSENT_PORT } from './consent.port';
import { MessageDispatchHandler } from './message-dispatch.handler';
import { MESSAGING } from './messaging.port';
import { MessagingService } from './messaging.service';

/** Canal de produção ainda inexistente (provedor indefinido): falha FECHADO, sem guardar mensagem em memória (S6). */
class UnconfiguredChannel implements ChannelPort {
  send(m: OutboundEnvelope): Promise<ChannelResult> {
    void m;
    return Promise.resolve({ ok: false, errorClass: 'channel_not_configured', retryable: false });
  }
}
import { isProductionLike } from '../../shared/production-guard';
/** S6: o double com `sent[]` só existe fora de produção. */
export function channelFor(nodeEnv: string | undefined): ChannelPort {
  return isProductionLike(nodeEnv) ? new UnconfiguredChannel() : new RecordingChannel();
}

// Consentimento e canal: DOUBLES (base legal PEND-V-68; provedores PEND-F-*). Sem eles reais, o portão bloqueia tudo por padrão (no_consent).
@Module({
  providers: [
    MessagingService,
    { provide: MESSAGING, useExisting: MessagingService },
    MessageDispatchHandler,
    { provide: CONSENT_PORT, useClass: DenyByDefaultConsent },
    { provide: CHANNEL_PORT, useFactory: () => channelFor(process.env['NODE_ENV']) },
    { provide: CLOCK, useValue: systemClock },
  ],
  exports: [MESSAGING, MessageDispatchHandler, CONSENT_PORT, CHANNEL_PORT, CLOCK],
})
export class MessagingModule {}
