import { Tx } from '../../shared/database';
import { RequestContext } from '../../shared/request-context';

// Porta do módulo de notificações no app (T1-026). Criação SEMPRE pelo backend, dentro da transação de negócio e por pessoa autenticada da equipe
// (RLS notifications_insert: staff). O worker NÃO tem INSERT em app.notifications (RI-1; PEND-V-69). Alerta de prazo processual segue bloqueado (PEND-B10).
export interface NewNotification {
  recipientMembershipId: string;
  kind: string; // ^[a-z_.]{3,64}$
  severity?: 'info' | 'warning' | 'critical';
  title: string;
  body?: string | null;
  caseId?: string | null;
  linkPath?: string | null;
}
export interface NotificationsPort {
  notify(tx: Tx, ctx: RequestContext, n: NewNotification): Promise<void>;
}
export const NOTIFICATIONS_PORT = Symbol('NOTIFICATIONS_PORT');
