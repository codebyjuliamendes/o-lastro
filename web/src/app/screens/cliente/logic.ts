import type { AppState } from '../../domain/types';
import { demoHash } from '../../domain/rules';

/**
 * Assinaturas eletrônicas SIMULADAS (REQ-SIG-001..008, DEC-INT-011/012). Nenhum provedor, nenhuma validade jurídica.
 * Funções puras `(slice, input) => Result`. RI-1: IA nunca assina, envia, lembra nem cancela. A trilha global (RI-5) é gravada pela tela via auditVia().
 */

export const DEMO_LABEL = 'Demonstração, sem validade jurídica';

export type DocKind = 'contrato_honorarios' | 'procuracao' | 'declaracao_hipossuficiencia' | 'termo_ia_dados';

export const DOC_KINDS: { kind: DocKind; title: string; text: string }[] = [
  { kind: 'contrato_honorarios', title: 'Contrato de honorários', text: 'Modelo de contrato de honorários (texto de demonstração, versão v1-demo).' },
  { kind: 'procuracao', title: 'Procuração', text: 'Modelo de procuração (texto de demonstração, versão v1-demo).' },
  { kind: 'declaracao_hipossuficiencia', title: 'Declaração de hipossuficiência', text: 'Modelo de declaração (texto de demonstração, versão v1-demo).' },
  { kind: 'termo_ia_dados', title: 'Termo de ciência sobre IA e dados', text: 'Modelo de termo de ciência e consentimento (texto de demonstração, versão v1-demo).' },
];

export type SignerState = 'waiting' | 'sent' | 'viewed' | 'signed' | 'refused' | 'expired';
export type PackageState = 'draft' | 'sent' | 'viewed' | 'partial' | 'signed' | 'refused' | 'expired' | 'canceled';

export interface PackageDoc {
  id: string;
  kind: DocKind;
  title: string;
  /** Hash de DEMONSTRAÇÃO (não criptográfico) do conteúdo enviado. O backend usa SHA-256 (ADR-010). */
  hash: string;
}

export interface SignerEvidence {
  at: string;
  method: 'aceite_simulado';
  textVersion: string;
  /** Hash do pacote no instante da assinatura. */
  packageHash: string;
}

export interface Signer {
  id: string;
  name: string;
  /** E-mail mascarado para exibição. */
  emailMasked: string;
  role: 'client' | 'lawyer';
  /** Mesma ordem = em paralelo. Menor ordem assina antes. */
  order: number;
  state: SignerState;
  viewedAt?: string;
  signedAt?: string;
  refusedAt?: string;
  refusedReason?: string;
  evidence?: SignerEvidence;
  remindersSent: number;
  lastReminderAt?: string;
}

export interface SigEvent {
  at: string;
  byId: string;
  action: 'created' | 'sent' | 'viewed' | 'signed' | 'refused' | 'reminded' | 'canceled' | 'expired';
  signerId?: string;
  text: string;
}

export interface SigPackage {
  id: string;
  caseId: string;
  title: string;
  docs: PackageDoc[];
  signers: Signer[];
  state: PackageState;
  createdAt: string;
  createdById: string;
  sentAt?: string;
  expiresAt: string;
  canceledReason?: string;
  /** Hash do conjunto, calculado quando todos assinaram. */
  evidenceHash?: string;
  completedAt?: string;
  events: SigEvent[];
}

export interface ClienteSlice {
  packages: SigPackage[];
  seq: number;
}

export type Err = 'forbidden' | 'ai_actor' | 'invalid' | 'not_found' | 'conflict' | 'expired' | 'order';
export type Res<T = void> = { ok: true; value: T } | { ok: false; code: Err; message: string };
const ok = <T,>(value: T): Res<T> => ({ ok: true, value });
const fail = <T = void,>(code: Err, message: string): Res<T> => ({ ok: false, code, message });
export interface Out<T = void> {
  slice: ClienteSlice;
  result: Res<T>;
}
const same = <T,>(slice: ClienteSlice, result: Res<T>): Out<T> => ({ slice, result });

export const MAX_REMINDERS = 3;
export const MIN_REMINDER_GAP_MS = 24 * 3600 * 1000;

/** IA e sistema nunca agem (RI-1). Só pessoa. */
const isActor = (byId: string): boolean => byId !== 'ai' && byId !== 'system' && byId.trim() !== '';

export const emptySlice = (): ClienteSlice => ({ packages: [], seq: 0 });

export function getPackage(slice: ClienteSlice, id: string): SigPackage | undefined {
  return slice.packages.find((p) => p.id === id);
}

export function maskEmail(email: string): string {
  const [u = '', d = ''] = email.split('@');
  return `${u.slice(0, 1)}***@${d}`;
}

export function docHash(kind: DocKind, caseId: string, clientName: string): string {
  const d = DOC_KINDS.find((k) => k.kind === kind);
  return demoHash(`${kind}|${caseId}|${clientName}|${d?.text ?? ''}`);
}

export function packageHash(p: Pick<SigPackage, 'id' | 'docs'>): string {
  return demoHash(`${p.id}|${p.docs.map((d) => d.hash).join(',')}`);
}

/** Estado do pacote a partir dos signatários, do prazo e do cancelamento. Fonte única do rótulo. */
export function derivePackageState(p: SigPackage, now: string): PackageState {
  if (p.state === 'canceled') return 'canceled';
  if (p.state === 'draft') return 'draft';
  if (p.signers.length > 0 && p.signers.every((s) => s.state === 'signed')) return 'signed';
  if (p.signers.some((s) => s.state === 'refused')) return 'refused';
  if (p.state === 'expired' || now > p.expiresAt) return 'expired';
  const signed = p.signers.filter((s) => s.state === 'signed').length;
  if (signed > 0) return 'partial';
  if (p.signers.some((s) => s.state === 'viewed')) return 'viewed';
  return 'sent';
}

export const PACKAGE_LABEL: Record<PackageState, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  viewed: 'Visualizado',
  partial: 'Assinado em parte',
  signed: 'Assinado',
  refused: 'Recusado',
  expired: 'Expirado',
  canceled: 'Cancelado',
};

export const SIGNER_LABEL: Record<SignerState, string> = {
  waiting: 'Aguardando a vez',
  sent: 'Enviado',
  viewed: 'Visualizado',
  signed: 'Assinado',
  refused: 'Recusado',
  expired: 'Expirado',
};

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';
export const PACKAGE_TONE: Record<PackageState, Tone> = { draft: 'neutral', sent: 'info', viewed: 'info', partial: 'warning', signed: 'success', refused: 'danger', expired: 'danger', canceled: 'neutral' };
export const SIGNER_TONE: Record<SignerState, Tone> = { waiting: 'neutral', sent: 'info', viewed: 'info', signed: 'success', refused: 'danger', expired: 'danger' };

export interface CreateInput {
  caseId: string;
  title: string;
  kinds: DocKind[];
  clientName: string;
  clientEmail: string;
  lawyer?: { id: string; name: string; email: string };
  expiresInDays: number;
  byId: string;
  at: string;
}

/** Valida sem criar; devolve erros por campo (para o formulário mostrar no campo certo). */
export function validateCreate(i: Pick<CreateInput, 'caseId' | 'title' | 'kinds' | 'expiresInDays'>): Partial<Record<'caseId' | 'title' | 'kinds' | 'expiresInDays', string>> {
  const e: Partial<Record<'caseId' | 'title' | 'kinds' | 'expiresInDays', string>> = {};
  if (!i.caseId) e.caseId = 'Escolha o caso do cliente.';
  if (i.title.trim().length < 3) e.title = 'Dê um nome ao pacote, por exemplo "Documentos de abertura".';
  if (i.kinds.length === 0) e.kinds = 'Marque pelo menos um documento.';
  if (![7, 15, 30].includes(i.expiresInDays)) e.expiresInDays = 'Escolha 7, 15 ou 30 dias.';
  return e;
}

export function createPackage(slice: ClienteSlice, i: CreateInput): Out<SigPackage> {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa da equipe pode criar um pedido de assinatura.'));
  if (Object.keys(validateCreate(i)).length > 0) return same(slice, fail('invalid', 'Revise os campos do pacote.'));
  const seq = slice.seq + 1;
  const id = `sig_${seq}`;
  const docs: PackageDoc[] = i.kinds.map((kind, n) => ({ id: `${id}_d${n + 1}`, kind, title: DOC_KINDS.find((k) => k.kind === kind)?.title ?? kind, hash: docHash(kind, i.caseId, i.clientName) }));
  const signers: Signer[] = [{ id: `${id}_s1`, name: i.clientName, emailMasked: maskEmail(i.clientEmail), role: 'client', order: 1, state: 'waiting', remindersSent: 0 }];
  if (i.lawyer) signers.push({ id: `${id}_s2`, name: i.lawyer.name, emailMasked: maskEmail(i.lawyer.email), role: 'lawyer', order: 2, state: 'waiting', remindersSent: 0 });
  const expiresAt = new Date(new Date(i.at).getTime() + i.expiresInDays * 86400000).toISOString();
  const pkg: SigPackage = {
    id,
    caseId: i.caseId,
    title: i.title.trim(),
    docs,
    signers,
    state: 'draft',
    createdAt: i.at,
    createdById: i.byId,
    expiresAt,
    events: [{ at: i.at, byId: i.byId, action: 'created', text: 'Pacote criado como rascunho.' }],
  };
  return { slice: { packages: [...slice.packages, pkg], seq }, result: ok(pkg) };
}

function update(slice: ClienteSlice, p: SigPackage): ClienteSlice {
  return { ...slice, packages: slice.packages.map((x) => (x.id === p.id ? p : x)) };
}

/** Quem pode assinar agora: nenhum signatário de ordem menor está pendente. */
export function signerTurn(p: SigPackage, signerId: string): boolean {
  const s = p.signers.find((x) => x.id === signerId);
  if (!s) return false;
  return p.signers.every((o) => o.order >= s.order || o.state === 'signed');
}

function openTurn(p: SigPackage, at: string): SigPackage {
  const lowest = Math.min(...p.signers.filter((s) => s.state === 'waiting').map((s) => s.order));
  const pendingBefore = p.signers.some((s) => s.state !== 'waiting' && s.state !== 'signed');
  if (!Number.isFinite(lowest) || pendingBefore) return p;
  void at;
  return { ...p, signers: p.signers.map((s) => (s.state === 'waiting' && s.order === lowest ? { ...s, state: 'sent' as const } : s)) };
}

export function sendPackage(slice: ClienteSlice, i: { packageId: string; byId: string; at: string }): Out {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa da equipe pode enviar um pedido de assinatura.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  if (p.state !== 'draft') return same(slice, fail('conflict', 'Este pacote já foi enviado.'));
  const sent: SigPackage = openTurn({ ...p, state: 'sent', sentAt: i.at, events: [...p.events, { at: i.at, byId: i.byId, action: 'sent', text: 'Pedido enviado (simulado, nada saiu da plataforma).' }] }, i.at);
  return same(update(slice, sent), ok(undefined));
}

/** Marca como expirado o que passou do prazo sem concluir. Idempotente. */
export function expirePackages(slice: ClienteSlice, now: string): ClienteSlice {
  let changed = false;
  const packages = slice.packages.map((p) => {
    if (p.state !== 'sent' || now <= p.expiresAt) return p;
    if (p.signers.every((s) => s.state === 'signed') || p.signers.some((s) => s.state === 'refused')) return p;
    changed = true;
    return {
      ...p,
      state: 'expired' as const,
      signers: p.signers.map((s) => (s.state === 'signed' || s.state === 'refused' ? s : { ...s, state: 'expired' as const })),
      events: [...p.events, { at: now, byId: 'system', action: 'expired' as const, text: 'Prazo encerrado sem todas as assinaturas.' }],
    };
  });
  return changed ? { ...slice, packages } : slice;
}

function liveCheck(p: SigPackage, signerId: string, at: string): Res<Signer> {
  const s = p.signers.find((x) => x.id === signerId);
  if (!s) return fail('not_found', 'Signatário não encontrado.');
  if (p.state === 'canceled') return fail('conflict', 'O pedido foi cancelado.');
  if (p.state === 'draft') return fail('conflict', 'O pedido ainda não foi enviado.');
  if (p.state === 'expired' || at > p.expiresAt) return fail('expired', 'O prazo deste pedido terminou. Crie um novo pacote.');
  if (s.state === 'signed' || s.state === 'refused') return fail('conflict', 'Esta pessoa já respondeu ao pedido.');
  if (!signerTurn(p, signerId)) return fail('order', 'Ainda não é a vez desta pessoa. Aguarde a assinatura anterior.');
  return ok(s);
}

export function markViewed(slice: ClienteSlice, i: { packageId: string; signerId: string; byId: string; at: string }): Out {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa pode registrar este passo.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  const c = liveCheck(p, i.signerId, i.at);
  if (!c.ok) return same(slice, c);
  if (c.value.state === 'viewed') return same(slice, ok(undefined));
  const next = { ...p, signers: p.signers.map((s) => (s.id === i.signerId ? { ...s, state: 'viewed' as const, viewedAt: i.at } : s)), events: [...p.events, { at: i.at, byId: i.byId, action: 'viewed' as const, signerId: i.signerId, text: `${c.value.name} abriu os documentos (simulado).` }] };
  return same(update(slice, next), ok(undefined));
}

export function signAs(slice: ClienteSlice, i: { packageId: string; signerId: string; byId: string; at: string }): Out<SigPackage> {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'IA não assina. Só uma pessoa pode registrar uma assinatura.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  const c = liveCheck(p, i.signerId, i.at);
  if (!c.ok) return same(slice, c);
  if (c.value.state !== 'viewed') return same(slice, fail('conflict', 'Antes de assinar, a pessoa precisa abrir e ler os documentos.'));
  const evidence: SignerEvidence = { at: i.at, method: 'aceite_simulado', textVersion: 'v1-demo', packageHash: packageHash(p) };
  let next: SigPackage = {
    ...p,
    signers: p.signers.map((s) => (s.id === i.signerId ? { ...s, state: 'signed' as const, signedAt: i.at, evidence } : s)),
    events: [...p.events, { at: i.at, byId: i.byId, action: 'signed', signerId: i.signerId, text: `${c.value.name} assinou (simulado).` }],
  };
  if (next.signers.every((s) => s.state === 'signed')) {
    next = { ...next, completedAt: i.at, evidenceHash: demoHash(`${packageHash(next)}|${next.signers.map((s) => `${s.id}@${s.signedAt}`).join(',')}`) };
  } else {
    next = openTurn(next, i.at);
  }
  return same(update(slice, next), ok(next));
}

export function refuseAs(slice: ClienteSlice, i: { packageId: string; signerId: string; byId: string; at: string; reason: string }): Out {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa pode registrar uma recusa.'));
  if (i.reason.trim().length < 3) return same(slice, fail('invalid', 'Conte em poucas palavras o motivo da recusa.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  const c = liveCheck(p, i.signerId, i.at);
  if (!c.ok) return same(slice, c);
  const next = {
    ...p,
    signers: p.signers.map((s) => (s.id === i.signerId ? { ...s, state: 'refused' as const, refusedAt: i.at, refusedReason: i.reason.trim() } : s)),
    events: [...p.events, { at: i.at, byId: i.byId, action: 'refused' as const, signerId: i.signerId, text: `${c.value.name} recusou: ${i.reason.trim()}` }],
  };
  return same(update(slice, next), ok(undefined));
}

/** Lembrete: só a quem já recebeu e ainda não respondeu; no máximo 3, com 24 h de intervalo. */
export function remind(slice: ClienteSlice, i: { packageId: string; signerId: string; byId: string; at: string }): Out {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa da equipe pode enviar um lembrete.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  const c = liveCheck(p, i.signerId, i.at);
  if (!c.ok) return same(slice, c);
  const s = c.value;
  if (s.state !== 'sent' && s.state !== 'viewed') return same(slice, fail('conflict', 'Esta pessoa ainda não recebeu o pedido.'));
  if (s.remindersSent >= MAX_REMINDERS) return same(slice, fail('conflict', `O limite de ${MAX_REMINDERS} lembretes já foi usado. Fale com o cliente por outro canal.`));
  if (s.lastReminderAt && new Date(i.at).getTime() - new Date(s.lastReminderAt).getTime() < MIN_REMINDER_GAP_MS) return same(slice, fail('conflict', 'Já houve um lembrete nas últimas 24 horas. Tente amanhã.'));
  const next = {
    ...p,
    signers: p.signers.map((x) => (x.id === s.id ? { ...x, remindersSent: x.remindersSent + 1, lastReminderAt: i.at } : x)),
    events: [...p.events, { at: i.at, byId: i.byId, action: 'reminded' as const, signerId: s.id, text: `Lembrete ${s.remindersSent + 1} de ${MAX_REMINDERS} para ${s.name} (simulado).` }],
  };
  return same(update(slice, next), ok(undefined));
}

export function cancelPackage(slice: ClienteSlice, i: { packageId: string; byId: string; at: string; reason: string }): Out {
  if (!isActor(i.byId)) return same(slice, fail('ai_actor', 'Só uma pessoa da equipe pode cancelar um pedido.'));
  if (i.reason.trim().length < 3) return same(slice, fail('invalid', 'Conte em poucas palavras por que o pedido foi cancelado.'));
  const p = getPackage(slice, i.packageId);
  if (!p) return same(slice, fail('not_found', 'Pacote não encontrado.'));
  if (p.state === 'canceled') return same(slice, fail('conflict', 'Este pedido já foi cancelado.'));
  if (p.signers.length > 0 && p.signers.every((s) => s.state === 'signed')) return same(slice, fail('conflict', 'Todos já assinaram. Um pedido concluído não pode ser cancelado.'));
  const next: SigPackage = { ...p, state: 'canceled', canceledReason: i.reason.trim(), events: [...p.events, { at: i.at, byId: i.byId, action: 'canceled', text: `Pedido cancelado: ${i.reason.trim()}` }] };
  return same(update(slice, next), ok(undefined));
}

/** Confere a evidência: hashes dos documentos e do conjunto batem com o que foi gravado. */
export function verifyEvidence(p: SigPackage): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const ph = packageHash(p);
  for (const s of p.signers) if (s.evidence && s.evidence.packageHash !== ph) problems.push(`A assinatura de ${s.name} foi feita sobre outro conteúdo.`);
  if (p.evidenceHash) {
    const expect = demoHash(`${ph}|${p.signers.map((s) => `${s.id}@${s.signedAt}`).join(',')}`);
    if (expect !== p.evidenceHash) problems.push('O resumo final não confere com as assinaturas.');
  }
  return { ok: problems.length === 0, problems };
}

/** Texto do que cada estado significa e do próximo passo, para a equipe. */
export function nextStepForTeam(p: SigPackage, now: string): string {
  switch (derivePackageState(p, now)) {
    case 'draft':
      return 'Confira os documentos e envie o pedido.';
    case 'sent':
      return 'Aguarde a primeira pessoa abrir os documentos. Se demorar, envie um lembrete.';
    case 'viewed':
      return 'Os documentos foram abertos. Falta a assinatura.';
    case 'partial':
      return 'Falta a assinatura de quem ainda não assinou.';
    case 'signed':
      return 'Tudo assinado. Guarde o comprovante no caso.';
    case 'refused':
      return 'Alguém recusou. Fale com o cliente e crie um novo pacote se for o caso.';
    case 'expired':
      return 'O prazo terminou. Crie um novo pacote.';
    case 'canceled':
      return 'Pedido cancelado. Nada a fazer.';
  }
}

// ---------- visão do cliente (linguagem simples) ----------

export interface ClientView {
  caseTitle: string;
  clientName: string;
  cpfMasked: string;
  stageText: string;
  steps: { name: string; status: 'done' | 'current' | 'next' }[];
  /** O que falta, em frases curtas para quem não é da área. */
  missing: string[];
  signatures: { title: string; text: string; tone: Tone }[];
  next: string[];
  timeline: { at: string; text: string }[];
  responsibleName: string;
}

const STAGE_TEXT: Record<string, string> = {
  intake: 'Recebemos o seu caso. Estamos começando.',
  awaiting_documents: 'Estamos esperando alguns documentos seus.',
  document_analysis: 'Estamos lendo os seus documentos.',
  legal_analysis: 'O advogado está estudando o seu caso.',
  drafting: 'Estamos preparando os papéis do seu caso.',
  professional_review: 'O advogado está conferindo tudo com cuidado.',
  ready_to_file: 'Tudo pronto. O advogado vai dar o próximo passo.',
  closed: 'O seu caso foi encerrado.',
};

const REQ_ITEM_TEXT: Record<string, string> = {
  pending: 'Enviar',
  rejected: 'Enviar de novo',
};

/** Monta o que o cliente veria. Nada interno: sem IA, sem prazo candidato, sem notas, sem confiança. */
export function buildClientView(app: AppState, slice: ClienteSlice, caseId: string, now: string): ClientView | undefined {
  const kase = app.cases.find((c) => c.id === caseId);
  if (!kase) return undefined;
  const client = app.clients.find((c) => c.id === kase.clientId);
  const tpl = app.templates.find((t) => t.id === kase.templateId);
  const resp = app.members.find((m) => m.id === kase.responsibleId);
  const steps = (tpl?.steps ?? []).map((s, n) => ({ name: s.name, status: (kase.stage === 'closed' || n < kase.stepIndex ? 'done' : n === kase.stepIndex ? 'current' : 'next') as 'done' | 'current' | 'next' }));

  const missing: string[] = [];
  for (const r of app.requests.filter((x) => x.caseId === caseId && x.status !== 'canceled' && x.status !== 'draft')) {
    for (const it of r.items) {
      if (it.isRequired && (it.status === 'pending' || it.status === 'rejected')) {
        missing.push(`${REQ_ITEM_TEXT[it.status]}: ${it.name}${it.status === 'rejected' && it.rejectionReason ? `. Motivo: ${it.rejectionReason}` : ''}`);
      }
    }
  }
  const pkgs = slice.packages.filter((p) => p.caseId === caseId && p.state !== 'draft');
  const signatures: ClientView['signatures'] = [];
  for (const p of pkgs) {
    const st = derivePackageState(p, now);
    const cs = p.signers.find((s) => s.role === 'client');
    const docNames = p.docs.map((d) => d.title).join(', ');
    if (st === 'canceled') continue;
    if (st === 'signed') signatures.push({ title: p.title, text: `Tudo assinado. Documentos: ${docNames}.`, tone: 'success' });
    else if (st === 'refused') signatures.push({ title: p.title, text: 'O pedido foi recusado. A equipe vai entrar em contato.', tone: 'danger' });
    else if (st === 'expired') signatures.push({ title: p.title, text: 'O prazo para assinar terminou. A equipe vai enviar um novo pedido.', tone: 'danger' });
    else if (cs?.state === 'signed') signatures.push({ title: p.title, text: 'Você já assinou. Estamos esperando a assinatura do escritório.', tone: 'info' });
    else {
      signatures.push({ title: p.title, text: `Falta a sua assinatura em: ${docNames}. Assine até ${new Date(p.expiresAt).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}.`, tone: 'warning' });
      missing.push(`Assinar: ${p.title}`);
    }
  }

  const next: string[] = [];
  if (missing.length > 0) next.push('Faça o que está na lista "O que falta". Assim o seu caso segue sem atraso.');
  const cur = steps.find((s) => s.status === 'current');
  if (cur) next.push(`Estamos na etapa "${cur.name}". Quando terminar, avisamos você.`);
  if (missing.length === 0 && kase.stage !== 'closed') next.push('Você não precisa fazer nada agora. Se tiver dúvida, fale com a equipe.');
  for (const d of app.deadlines.filter((x) => x.caseId === caseId && x.status === 'confirmed' && x.kind === 'procedural')) {
    next.push(`Data marcada: ${d.title.replace(/\s*\(confirmad[ao] por [^)]*\)/i, '')}, em ${new Date(d.dueDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}.`);
  }

  const timeline: ClientView['timeline'] = [{ at: kase.createdAt, text: 'Seu caso foi aberto.' }];
  for (const r of app.requests.filter((x) => x.caseId === caseId && x.sentAt)) timeline.push({ at: r.sentAt!, text: 'Pedimos os seus documentos.' });
  for (const d of app.documents.filter((x) => x.caseId === caseId)) timeline.push({ at: d.receivedAt, text: `Recebemos o documento "${d.name}".` });
  for (const p of pkgs) {
    for (const e of p.events) {
      if (e.action === 'sent') timeline.push({ at: e.at, text: `Enviamos para assinar: ${p.title}.` });
      if (e.action === 'signed') timeline.push({ at: e.at, text: `${e.signerId && p.signers.find((s) => s.id === e.signerId)?.role === 'client' ? 'Você assinou' : 'O escritório assinou'}: ${p.title}.` });
    }
  }
  timeline.sort((a, b) => (a.at < b.at ? 1 : -1));

  return {
    caseTitle: kase.title,
    clientName: client?.name ?? 'Cliente',
    cpfMasked: client?.cpfMasked ?? '***.***.***-**',
    stageText: STAGE_TEXT[kase.stage] ?? 'Seu caso está em andamento.',
    steps,
    missing,
    signatures,
    next,
    timeline,
    responsibleName: resp?.name ?? 'Equipe',
  };
}
