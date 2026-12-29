import { DSR_DAYS, type RequestType, type RequestStatus, type DsrRequest, type RetentionRule, type LegalBasis, type Treatment, type ConsentPurpose, type Consent, type PrivState } from './tipos';
import { addDays } from './prazos';

// ---------- seed sintética ----------

export function buildPrivSeed(): PrivState {
  const base = { enabled: true, locked: false, suggested: true } as const;
  const retention: RetentionRule[] = [
    { id: 'ret_docs', label: 'Documentos de caso', months: 60, minMonths: 12, action: 'revisar', note: 'Sugestão a validar. Prazo de guarda advocatícia: VERIFICAR.', ...base },
    { id: 'ret_minutas', label: 'Minutas e versões', months: 60, minMonths: 12, action: 'revisar', note: 'Versões aprovadas ficam com o caso.', ...base },
    { id: 'ret_ocr', label: 'Texto OCR e extrações', months: 24, minMonths: 1, action: 'eliminar', note: 'Derivado do documento; elimina junto com ele (SEC-RET-004).', ...base },
    { id: 'ret_cadastro', label: 'Dados cadastrais de clientes', months: 60, minMonths: 12, action: 'anonimizar', note: 'Sugestão a validar.', ...base },
    { id: 'ret_msgs', label: 'Mensagens e opt-ins (WhatsApp)', months: 24, minMonths: 6, action: 'eliminar', note: 'REQ-WA-023: exportação e eliminação sob guarda aplicável.', ...base },
    { id: 'ret_acesso', label: 'Registros de acesso à aplicação', months: 6, minMonths: 6, action: 'eliminar', note: 'Guarda conforme obrigação aplicável a provedores de aplicação: VERIFICAR artigo e prazo (SEC-RET-003).', ...base },
    { id: 'ret_auditoria', label: 'Trilha de auditoria', months: null, minMonths: 0, action: 'preservar', enabled: true, locked: true, suggested: false, note: 'Acompanha a retenção do caso; imutável e não eliminada por pedido de titular (RI-5, SEC-RET-002). Mostra "anonimizado" e mantém o hash.' },
  ];
  const t = (id: string, name: string, purpose: string, basis: LegalBasis, categories: string, subjects: string, sharing: string, retentionId: string, role: 'controlador' | 'operador'): Treatment => ({ id, name, purpose, basis, categories, subjects, sharing, retentionId, role, reviewed: false });
  const ropa: Treatment[] = [
    t('rp_1', 'Gestão do caso', 'Prestação do serviço jurídico ao cliente do escritório', 'exercicio_regular_direitos', 'Identificação, documentos do caso, dados processuais', 'Clientes do escritório', 'Provedor de nuvem (subprocessador)', 'ret_docs', 'operador'),
    t('rp_2', 'Extração por IA com revisão humana', 'Propor dados citados de documentos para conferência por pessoa', 'execucao_contrato', 'Texto de documentos do caso', 'Clientes e terceiros em documentos', 'Provedor de IA com controles configurados (sem dados reais nesta fase)', 'ret_ocr', 'operador'),
    t('rp_3', 'Contato por WhatsApp', 'Solicitar documentos e avisar andamentos sem conteúdo do caso', 'consentimento', 'Telefone, mensagens, opt-in', 'Clientes do escritório', 'Provedor da API de mensagens', 'ret_msgs', 'operador'),
    t('rp_4', 'Contas e acessos de usuários do escritório', 'Autenticar a equipe e proteger a plataforma', 'legitimo_interesse', 'Nome, e-mail, registros de acesso', 'Equipe do escritório', 'Provedor de identidade', 'ret_acesso', 'controlador'),
    t('rp_5', 'Trilha de auditoria', 'Registrar quem fez o quê, de forma encadeada', 'obrigacao_legal', 'Ator, ação, objeto, hash (sem conteúdo)', 'Equipe do escritório', 'Sem compartilhamento', 'ret_auditoria', 'controlador'),
  ];
  const consent = (n: number, titularId: string, name: string, cpf: string, purpose: ConsentPurpose, at: string): Consent => ({ id: `cs_${n}`, titularId, titularName: name, cpfMasked: cpf, anonymized: false, purpose, grantedAt: at });
  const consents: Consent[] = [
    consent(1, 't_a', 'Titular Exemplo A', '***.111.222-**', 'whatsapp', '2026-10-05T12:00:00.000Z'),
    consent(2, 't_a', 'Titular Exemplo A', '***.111.222-**', 'tratamento_dados', '2026-10-05T12:00:00.000Z'),
    consent(3, 't_b', 'Titular Exemplo B', '***.333.444-**', 'whatsapp', '2026-11-02T12:00:00.000Z'),
    consent(4, 't_b', 'Titular Exemplo B', '***.333.444-**', 'ciencia_ia', '2026-11-02T12:00:00.000Z'),
  ];
  const req = (n: number, type: RequestType, titularId: string, name: string, cpf: string, receivedAt: string, status: RequestStatus, responsibleId: string | null, identityVerified: boolean): DsrRequest => ({
    id: `dsr_s${n}`,
    protocol: `DSR-2026-S${String(n).padStart(3, '0')}`,
    type,
    status,
    titularId,
    titularName: name,
    cpfMasked: cpf,
    anonymized: false,
    channel: 'portal',
    receivedAt,
    dueAt: addDays(receivedAt, DSR_DAYS),
    responsibleId,
    identityVerified,
    trail: [{ at: receivedAt, byId: 'm_adm', action: 'recebido', note: 'Pedido registrado pelo canal Portal.' }],
  });
  const requests: DsrRequest[] = [
    req(1, 'acesso', 't_a', 'Titular Exemplo A', '***.111.222-**', '2026-11-20T12:00:00.000Z', 'em_analise', 'm_adv1', true),
    req(2, 'eliminacao', 't_c', 'Titular Exemplo C', '***.555.666-**', '2026-12-08T12:00:00.000Z', 'recebido', null, false),
    req(3, 'revogacao', 't_b', 'Titular Exemplo B', '***.333.444-**', '2026-12-12T12:00:00.000Z', 'recebido', null, false),
  ];
  return { seq: 10, requests, retention, legalHold: { active: false, reason: '' }, ropa, consents, incidents: [] };
}
