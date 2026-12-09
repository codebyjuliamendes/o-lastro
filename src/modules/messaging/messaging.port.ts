import { Tx } from '../../shared/database';
import { RequestContext } from '../../shared/request-context';

export type BlockReason = 'no_consent' | 'opted_out' | 'quiet_hours' | 'frequency_cap' | 'no_channel';
export type DispatchResult = { blocked: BlockReason; messageId: string } | { blocked: null; messageId: string; linkId: string };

/**
 * Portão de mensageria (ERR-029; REQ-MSG-*): consentimento (porta, double nega por padrão), janela de silêncio e teto de frequência.
 * Chamado DENTRO da transação do chamador: grava mensagem (queued ou blocked) e o evento correspondente (outbox); o envio real é do worker.
 */
export interface MessagingPort {
  queueRequestMessage(
    tx: Tx,
    ctx: RequestContext,
    m: { caseId: string; requestId: string; contactId: string; purpose: 'document_request' | 'document_reminder' },
  ): Promise<DispatchResult>;
}
export const MESSAGING = Symbol('MESSAGING');
