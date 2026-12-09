import { ChannelPort, ChannelResult, OutboundEnvelope } from './channel.port';

/** Double determinístico: guarda o que "enviou" (para o teste ler o token do link) e pode falhar sob comando. */
export class RecordingChannel implements ChannelPort {
  static readonly isDouble = true; // descoberta de provider TRANSIENT/REQUEST (runtime-ports)
  readonly isDouble = true;
  readonly sent: OutboundEnvelope[] = [];
  /** messageId -> providerMessageId: o double dedupa como o adaptador real DEVE fazer */
  private readonly delivered = new Map<string, string>();
  deduped = 0;
  failNext: { errorClass: string; retryable: boolean } | null = null;
  send(m: OutboundEnvelope): Promise<ChannelResult> {
    if (this.failNext) {
      const f = this.failNext;
      this.failNext = null;
      return Promise.resolve({ ok: false, ...f });
    }
    const prev = this.delivered.get(m.messageId);
    if (prev) {
      this.deduped++;
      return Promise.resolve({ ok: true, providerMessageId: prev });
    }
    this.sent.push(m);
    this.delivered.set(m.messageId, `dbl-${this.sent.length}`);
    return Promise.resolve({ ok: true, providerMessageId: `dbl-${this.sent.length}` });
  }
}
