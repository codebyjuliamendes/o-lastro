import { ok } from '../../../domain/rules';
import { type RetentionAction, type RetentionRule, type PrivState, type Actor, type PrivOutcome } from './tipos';
import { ACTION_LABEL } from './rotulos';
import { hasCpf, FREE_TEXT_ERR } from './prazos';
import { bad, guard } from './guarda';

// ---------- retenção ----------

export interface RetentionPatch {
  id: string;
  months?: number;
  action?: RetentionAction;
  enabled?: boolean;
  actor: Actor;
  at: string;
}

export function updateRetention(s: PrivState, i: RetentionPatch): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const rule = s.retention.find((x) => x.id === i.id);
  if (!rule) return bad(s, 'not_found', 'Classe de dado não encontrada.');
  if (rule.locked) return bad(s, 'forbidden', 'A trilha de auditoria não é editável aqui: ela acompanha a retenção do caso e não é eliminada por pedido de titular (RI-5).');
  if (i.months !== undefined) {
    if (!Number.isInteger(i.months) || i.months < 1 || i.months > 600) return bad(s, 'invalid', 'Período inválido: use meses inteiros de 1 a 600.');
    if (i.months < rule.minMonths) return bad(s, 'invalid', `Período abaixo do mínimo sugerido (${rule.minMonths} meses) para esta classe. Valide com assessoria jurídica (P-LGPD).`);
  }
  if (i.action === 'preservar') return bad(s, 'invalid', 'Ação "preservar" é reservada à trilha de auditoria.');
  const patched: RetentionRule = {
    ...rule,
    months: i.months ?? rule.months,
    action: i.action ?? rule.action,
    enabled: i.enabled ?? rule.enabled,
    suggested: false,
    validatedById: i.actor.id,
    validatedAt: i.at,
  };
  return {
    state: { ...s, retention: s.retention.map((x) => (x.id === rule.id ? patched : x)) },
    result: ok(undefined),
    audit: { action: 'privacidade.retencao_alterada', objectType: 'politica_retencao', objectId: rule.id, summary: `Retenção de "${rule.label}": ${patched.months} meses, ${ACTION_LABEL[patched.action]}, ${patched.enabled ? 'ativa' : 'inativa'}.` },
  };
}

export function setLegalHold(s: PrivState, i: { active: boolean; reason: string; actor: Actor; at: string }): PrivOutcome {
  const g = guard(i.actor, ['adm']);
  if (g) return bad(s, g.code, g.message);
  const reason = i.reason.trim();
  if (i.active && reason.length < 10) return bad(s, 'invalid', 'Informe o motivo do bloqueio (ao menos 10 caracteres), sem dados pessoais.');
  if (hasCpf(reason)) return bad(s, 'invalid', FREE_TEXT_ERR);
  return {
    state: { ...s, legalHold: { active: i.active, reason: i.active ? reason : '', byId: i.actor.id, at: i.at } },
    result: ok(undefined),
    audit: { action: i.active ? 'privacidade.legal_hold_ativado' : 'privacidade.legal_hold_removido', objectType: 'politica_retencao', objectId: 'legal_hold', summary: i.active ? 'Bloqueio legal de eliminação ativado.' : 'Bloqueio legal de eliminação removido.' },
  };
}
