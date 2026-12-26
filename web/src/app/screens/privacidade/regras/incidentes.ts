import { ok } from '../../../domain/rules';
import { type Severity, type IncidentStatus, type Incident, type PrivState, type Actor, type PrivOutcome } from './tipos';
import { SEVERITY_LABEL, INCIDENT_LABEL } from './rotulos';
import { addDays, addBusinessDays, hasCpf, FREE_TEXT_ERR } from './prazos';
import { bad, guard, nextProtocol } from './guarda';

// ---------- incidentes (rascunho) ----------

export interface IncidentInput {
  title: string;
  description: string;
  severity: Severity;
  detectedAt: string;
  actor: Actor;
  at: string;
}

export function draftIncident(s: PrivState, i: IncidentInput): PrivOutcome<{ id: string }> {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  if (i.title.trim().length < 5 || i.description.trim().length < 10) return bad(s, 'invalid', 'Informe título e descrição do que aconteceu (sem dados pessoais).');
  if (hasCpf(i.title) || hasCpf(i.description)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (Number.isNaN(new Date(i.detectedAt).getTime())) return bad(s, 'invalid', 'Informe quando o incidente foi percebido.');
  if (i.detectedAt > i.at) return bad(s, 'invalid', 'A data de ciência não pode estar no futuro.');
  const { seq, protocol } = nextProtocol(s, 'INC', i.at);
  const inc: Incident = {
    id: `inc_${seq}`,
    protocol,
    title: i.title.trim(),
    description: i.description.trim(),
    severity: i.severity,
    detectedAt: i.detectedAt,
    nature: '',
    dataCategories: '',
    affectedEstimate: null,
    measures: '',
    risks: '',
    status: 'rascunho',
    anpdDueAt: addBusinessDays(i.detectedAt, 3),
    tenantNoticeDueAt: addDays(i.detectedAt, 1),
    trail: [{ at: i.at, byId: i.actor.id, action: 'rascunho', note: 'Rascunho de relatório criado.' }],
  };
  return { state: { ...s, seq, incidents: [inc, ...s.incidents] }, result: ok({ id: inc.id }), audit: { action: 'privacidade.incidente_rascunho', objectType: 'incidente', objectId: protocol, summary: `Rascunho de incidente ${protocol} (gravidade ${SEVERITY_LABEL[i.severity]}).`, ref: { kind: 'incident', id: inc.id } } };
}

export interface IncidentPatch {
  id: string;
  nature?: string;
  dataCategories?: string;
  affectedEstimate?: number | null;
  measures?: string;
  risks?: string;
  actor: Actor;
  at: string;
}

export function updateIncident(s: PrivState, i: IncidentPatch): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const inc = s.incidents.find((x) => x.id === i.id);
  if (!inc) return bad(s, 'not_found', 'Incidente não encontrado.');
  if (inc.status === 'comunicado' || inc.status === 'encerrado') return bad(s, 'conflict', 'Relatório já comunicado ou encerrado: não é editável (correção vira novo registro).');
  if ([i.nature, i.dataCategories, i.measures, i.risks].some((t) => t !== undefined && hasCpf(t))) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.affectedEstimate !== undefined && i.affectedEstimate !== null && (!Number.isInteger(i.affectedEstimate) || i.affectedEstimate < 0)) return bad(s, 'invalid', 'Quantidade de titulares afetados inválida.');
  const next: Incident = {
    ...inc,
    nature: i.nature ?? inc.nature,
    dataCategories: i.dataCategories ?? inc.dataCategories,
    affectedEstimate: i.affectedEstimate === undefined ? inc.affectedEstimate : i.affectedEstimate,
    measures: i.measures ?? inc.measures,
    risks: i.risks ?? inc.risks,
    trail: [...inc.trail, { at: i.at, byId: i.actor.id, action: 'editado', note: 'Campos do relatório atualizados.' }],
  };
  return { state: { ...s, incidents: s.incidents.map((x) => (x.id === inc.id ? next : x)) }, result: ok(undefined), audit: { action: 'privacidade.incidente_editado', objectType: 'incidente', objectId: inc.protocol, summary: `Relatório ${inc.protocol} atualizado.`, ref: { kind: 'incident', id: inc.id } } };
}

export function advanceIncident(s: PrivState, i: { id: string; to: IncidentStatus; actor: Actor; at: string; note?: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const inc = s.incidents.find((x) => x.id === i.id);
  if (!inc) return bad(s, 'not_found', 'Incidente não encontrado.');
  const allowed: Record<IncidentStatus, IncidentStatus[]> = { rascunho: ['avaliado'], avaliado: ['comunicado', 'encerrado'], comunicado: ['encerrado'], encerrado: [] };
  if (!allowed[inc.status].includes(i.to)) return bad(s, 'conflict', `Não é possível ir de "${INCIDENT_LABEL[inc.status]}" para "${INCIDENT_LABEL[i.to]}".`);
  const note = (i.note ?? '').trim();
  if (hasCpf(note)) return bad(s, 'invalid', FREE_TEXT_ERR);
  if (i.to === 'avaliado' && (!inc.nature.trim() || !inc.dataCategories.trim())) return bad(s, 'invalid', 'Para avaliar, preencha a natureza do incidente e as categorias de dados envolvidas.');
  if (i.to === 'comunicado' && (!inc.measures.trim() || !inc.risks.trim())) return bad(s, 'invalid', 'Para registrar a comunicação, preencha medidas adotadas e riscos aos titulares.');
  if (i.to === 'encerrado' && inc.status === 'avaliado' && note.length < 10) return bad(s, 'invalid', 'Encerrar sem comunicar exige justificativa registrada (ex.: avaliação de que não há risco relevante), com ao menos 10 caracteres.');
  const next: Incident = {
    ...inc,
    status: i.to,
    communicatedAt: i.to === 'comunicado' ? i.at : inc.communicatedAt,
    closedNote: i.to === 'encerrado' ? note : inc.closedNote,
    trail: [...inc.trail, { at: i.at, byId: i.actor.id, action: i.to, note: note || `Estado: ${INCIDENT_LABEL[i.to]}.` }],
  };
  return {
    state: { ...s, incidents: s.incidents.map((x) => (x.id === inc.id ? next : x)) },
    result: ok(undefined),
    audit: { action: `privacidade.incidente_${i.to}`, objectType: 'incidente', objectId: inc.protocol, summary: `Incidente ${inc.protocol}: ${INCIDENT_LABEL[i.to]}. O sistema não envia a comunicação; é registro feito por pessoa.`, ref: { kind: 'incident', id: inc.id } },
  };
}
