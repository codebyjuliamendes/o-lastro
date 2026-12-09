// Porta de canal de saída (WhatsApp/e-mail). Provedores reais NÃO existem (ADR-017/PEND-F-*): só o double. Chamada SÓ de worker, fora da transação de negócio.
export interface OutboundEnvelope {
  messageId: string;
  channel: 'whatsapp' | 'email';
  tenantId: string;
  contactId: string;
  purpose: string;
  /** texto sem dado sensível; o link do portal vai no fragmento da URL (nunca em query) */
  text: string;
  /** endereço do canal já aberto pelo worker (cofre); ausente se o contato não tem canal cadastrado. Nunca logar. */
  address?: string;
}
export type ChannelResult = { ok: true; providerMessageId: string } | { ok: false; errorClass: string; retryable: boolean };
export interface ChannelPort {
  /** DEVE ser idempotente por `messageId`: reenvio do mesmo id (crash entre envio e commit) não pode entregar duas vezes. */
  send(m: OutboundEnvelope): Promise<ChannelResult>;
}
export const CHANNEL_PORT = Symbol('CHANNEL_PORT');
