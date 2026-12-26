import { type PrivState } from './tipos';
import { requestDeadline, incidentDeadline } from './prazos';
import { isOpen } from './pedidos';

// ---------- resumo ----------

export function summarize(s: PrivState, nowIso: string) {
  const open = s.requests.filter(isOpen);
  return {
    openRequests: open.length,
    overdueRequests: open.filter((r) => requestDeadline(r, nowIso).state === 'vencido').length,
    unassigned: open.filter((r) => !r.responsibleId).length,
    openIncidents: s.incidents.filter((x) => x.status !== 'encerrado').length,
    lateIncidents: s.incidents.filter((x) => incidentDeadline(x, nowIso).late).length,
    activeConsents: s.consents.filter((c) => !c.revokedAt).length,
  };
}
