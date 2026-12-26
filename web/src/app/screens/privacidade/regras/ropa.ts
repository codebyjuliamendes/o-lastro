import { ok } from '../../../domain/rules';
import { type LegalBasis, type Treatment, type PrivState, type Actor, type PrivOutcome } from './tipos';
import { hasCpf, FREE_TEXT_ERR } from './prazos';
import { bad, guard } from './guarda';

// ---------- RoPA ----------

export interface TreatmentInput {
  name: string;
  purpose: string;
  basis: LegalBasis;
  categories: string;
  subjects: string;
  sharing: string;
  retentionId: string;
  role: 'controlador' | 'operador';
  actor: Actor;
  at: string;
}

export function addTreatment(s: PrivState, i: TreatmentInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  if (!i.name.trim() || !i.purpose.trim() || !i.categories.trim() || !i.subjects.trim()) return bad(s, 'invalid', 'Preencha nome, finalidade, categorias de dados e titulares.');
  if (!s.retention.some((r) => r.id === i.retentionId)) return bad(s, 'invalid', 'Escolha uma classe de retenção existente.');
  if ([i.name, i.purpose, i.categories, i.subjects, i.sharing].some(hasCpf)) return bad(s, 'invalid', FREE_TEXT_ERR);
  const seq = s.seq + 1;
  const t: Treatment = { id: `rp_${seq}`, name: i.name.trim(), purpose: i.purpose.trim(), basis: i.basis, categories: i.categories.trim(), subjects: i.subjects.trim(), sharing: i.sharing.trim() || 'Sem compartilhamento informado', retentionId: i.retentionId, role: i.role, reviewed: false };
  return { state: { ...s, seq, ropa: [...s.ropa, t] }, result: ok({ id: t.id }), audit: { action: 'privacidade.ropa_adicionado', objectType: 'registro_tratamento', objectId: t.id, summary: `Tratamento "${t.name}" adicionado ao registro (rascunho).` } };
}

export function markTreatmentReviewed(s: PrivState, i: { id: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const t = s.ropa.find((x) => x.id === i.id);
  if (!t) return bad(s, 'not_found', 'Tratamento não encontrado.');
  return { state: { ...s, ropa: s.ropa.map((x) => (x.id === i.id ? { ...x, reviewed: true } : x)) }, result: ok(undefined), audit: { action: 'privacidade.ropa_revisado', objectType: 'registro_tratamento', objectId: t.id, summary: `Tratamento "${t.name}" marcado como revisado pelo escritório (não é parecer jurídico).` } };
}
