import { ok } from '../../../domain/rules';
import { type PrivState, type Actor, type PrivOutcome } from './tipos';
import { PURPOSE_LABEL } from './rotulos';
import { bad, guard, HANDLERS } from './guarda';

// ---------- consentimentos ----------

export function revokeConsent(s: PrivState, i: { id: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, HANDLERS);
  if (g) return bad(s, g.code, g.message);
  const c = s.consents.find((x) => x.id === i.id);
  if (!c) return bad(s, 'not_found', 'Consentimento não encontrado.');
  if (c.revokedAt) return bad(s, 'conflict', 'Consentimento já revogado.');
  return { state: { ...s, consents: s.consents.map((x) => (x.id === i.id ? { ...x, revokedAt: i.at } : x)) }, result: ok(undefined), audit: { action: 'privacidade.consentimento_revogado', objectType: 'consentimento', objectId: c.id, summary: `Consentimento (${PURPOSE_LABEL[c.purpose]}) revogado.` } };
}
