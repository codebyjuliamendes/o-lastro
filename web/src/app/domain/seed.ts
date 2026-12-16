import type { AppState, DocPage, WorkflowTemplate } from './types';
import {
  addInternalDeadline,
  approveDraft,
  confirmFact,
  correctFact,
  createCase,
  exportDraft,
  generateDraft,
  receiveDocument,
  runExtraction,
  sendRequest,
  submitForReview,
  validateDocument,
  type Outcome,
} from './rules';

/**
 * Seed 100% SINTÉTICA (CLAUDE.md §9.2): nomes, CPFs e textos inventados, cada documento marcado "SINTÉTICO".
 * O estado inicial é construído pelas próprias regras (createCase, receiveDocument, approveDraft...), então a trilha
 * de auditoria nasce encadeada e válida e as regras RI são exercitadas já no arranque.
 */

const T = (day: number, h = 9) => `2026-12-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;

const prevIdade: WorkflowTemplate = {
  id: 'tpl_prev_idade',
  specialtyId: 'sp_prev',
  name: 'Aposentadoria por idade',
  description: 'Requerimento administrativo de aposentadoria por idade ao INSS.',
  steps: [
    { id: 'st1', name: 'Coleta de documentos', requiresApproval: false },
    { id: 'st2', name: 'Conferência dos dados', requiresApproval: false },
    { id: 'st3', name: 'Análise do tempo de contribuição', requiresApproval: false },
    { id: 'st4', name: 'Dossiê e aprovação do advogado', requiresApproval: true },
  ],
  checklist: [
    { id: 'ck1', docType: 'id_document', name: 'Documento de identidade', isRequired: true, instructions: 'Frente e verso, sem cortes.', expectedFields: ['Nome', 'CPF', 'Data de nascimento'] },
    { id: 'ck2', docType: 'cnis', name: 'Extrato CNIS', isRequired: true, instructions: 'Baixe no aplicativo Meu INSS.', expectedFields: ['NIT', 'Tempo de contribuição'] },
    { id: 'ck3', docType: 'proof_of_address', name: 'Comprovante de endereço', isRequired: true, instructions: 'Conta dos últimos 90 dias.', expectedFields: ['Endereço'] },
    { id: 'ck4', docType: 'work_card', name: 'Carteira de trabalho (opcional)', isRequired: false, instructions: 'Páginas com vínculos.', expectedFields: ['Último empregador'] },
  ],
  dossierSections: ['Identificação do segurado', 'Vínculos e contribuições', 'Endereço'],
};

const trabRec: WorkflowTemplate = {
  id: 'tpl_trab_rec',
  specialtyId: 'sp_trab',
  name: 'Reclamação trabalhista',
  description: 'Verbas rescisórias e direitos decorrentes do contrato de trabalho.',
  steps: [
    { id: 'st1', name: 'Coleta de documentos', requiresApproval: false },
    { id: 'st2', name: 'Conferência dos dados', requiresApproval: false },
    { id: 'st3', name: 'Cálculo preliminar de verbas', requiresApproval: false },
    { id: 'st4', name: 'Dossiê e aprovação do advogado', requiresApproval: true },
  ],
  checklist: [
    { id: 'ck1', docType: 'id_document', name: 'Documento de identidade', isRequired: true, instructions: 'Frente e verso.', expectedFields: ['Nome', 'CPF'] },
    { id: 'ck2', docType: 'work_card', name: 'Carteira de trabalho', isRequired: true, instructions: 'Página do contrato e anotações.', expectedFields: ['Empregador', 'Data de admissão', 'Data de demissão'] },
    { id: 'ck3', docType: 'termination_notice', name: 'Termo de rescisão (TRCT)', isRequired: true, instructions: 'Todas as páginas.', expectedFields: ['Motivo da rescisão', 'Valor líquido'] },
  ],
  dossierSections: ['Partes', 'Contrato de trabalho', 'Rescisão'],
};

const famDiv: WorkflowTemplate = {
  id: 'tpl_fam_div',
  specialtyId: 'sp_fam',
  name: 'Divórcio consensual',
  description: 'Modelo não habilitado para este escritório (exemplo de tipo definido pela plataforma).',
  steps: [{ id: 'st1', name: 'Coleta de documentos', requiresApproval: false }],
  checklist: [{ id: 'ck1', docType: 'id_document', name: 'Documento de identidade dos cônjuges', isRequired: true, instructions: '', expectedFields: ['Nome', 'CPF'] }],
  dossierSections: ['Partes'],
};

const page = (n: number, lines: string[]): DocPage => ({ number: n, lines });

export const SAMPLE_PAGES = {
  idMaria: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Registro Geral (exemplo)', 'Nome: Maria das Dores Exemplo', 'CPF: 000.000.001-00', 'Data de nascimento: 12/03/1961'])],
  cnisMaria: [
    page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Extrato previdenciário (exemplo)', 'NIT: 100.00000.00-0']),
    page(2, ['Vínculos (exemplo)', 'Tempo de contribuição: 15 anos 4 meses']),
  ],
  addrMaria: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Conta de energia (exemplo)', 'Endereço: Rua das Flores, 100, Bairro Exemplo, São Luís/MA'])],
  idJoao: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Nome: João Pedro Exemplo', 'CPF: 000.000.002-00', 'Data de nascimento: 04/07/1959'])],
  idCarlos: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Nome: Carlos Eduardo Exemplo', 'CPF: 000.000.003-00'])],
  ctpsCarlos: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Empregador: Comércio Exemplo Ltda', 'Data de admissão: 02/02/2021', 'Data de demissão: 15/09/2026'])],
  trctCarlos: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Motivo da rescisão: dispensa sem justa causa', 'Valor líquido: R$ 4.210,00'])],
  idAna: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Nome: Ana Beatriz Exemplo', 'CPF: 000.000.004-00'])],
  ctpsAna: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Empregador: Serviços Exemplo S.A.', 'Data de admissão: 10/01/2019', 'Data de demissão: 30/06/2026'])],
  trctAna: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Motivo da rescisão: pedido de demissão', 'Valor líquido: R$ 2.980,50'])],
  /** Texto oculto simulado: o documento é marcado e NÃO vai à IA. */
  trctHidden: [page(1, ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', 'Motivo da rescisão: acordo', 'Valor líquido: R$ 1,00'])],
};

export function baseState(): AppState {
  return {
    currentUserId: 'm_adv1',
    tenant: {
      name: 'Escritório Exemplo & Associados (sintético)',
      enabledTemplateIds: ['tpl_prev_idade', 'tpl_trab_rec'],
      reminderWindow: { start: '08:00', end: '18:00' },
      clientChannels: { email: true, phone: true, whatsapp: false },
      aiPolicy: { aiEnabled: true, clientNoticeRequired: true },
    },
    members: [
      { id: 'm_adm', name: 'Marina Exemplo', email: 'marina@exemplo.test', role: 'adm', canApprove: false, canValidateDocs: true, active: true },
      { id: 'm_adv1', name: 'Dr. Rafael Exemplo', email: 'rafael@exemplo.test', role: 'adv', canApprove: true, canValidateDocs: true, active: true },
      { id: 'm_adv2', name: 'Dra. Helena Exemplo', email: 'helena@exemplo.test', role: 'adv', canApprove: true, canValidateDocs: true, active: true },
      { id: 'm_apo', name: 'Bruno Exemplo', email: 'bruno@exemplo.test', role: 'apo', canApprove: false, canValidateDocs: false, active: true },
      { id: 'm_ops', name: 'Operador da plataforma', email: 'ops@plataforma.test', role: 'ops', canApprove: false, canValidateDocs: false, active: true },
    ],
    clients: [
      { id: 'cl1', name: 'Maria das Dores Exemplo', cpfMasked: '***.***.001-**', email: 'maria@cliente.test', phone: '(98) 90000-0001' },
      { id: 'cl2', name: 'João Pedro Exemplo', cpfMasked: '***.***.002-**', email: 'joao@cliente.test', phone: '(98) 90000-0002' },
      { id: 'cl3', name: 'Carlos Eduardo Exemplo', cpfMasked: '***.***.003-**', email: 'carlos@cliente.test', phone: '(98) 90000-0003' },
      { id: 'cl4', name: 'Ana Beatriz Exemplo', cpfMasked: '***.***.004-**', email: 'ana@cliente.test', phone: '(98) 90000-0004' },
    ],
    specialties: [
      { id: 'sp_prev', name: 'Previdenciário' },
      { id: 'sp_trab', name: 'Trabalhista' },
      { id: 'sp_fam', name: 'Família' },
    ],
    templates: [prevIdade, trabRec, famDiv],
    cases: [],
    requests: [],
    documents: [],
    facts: [],
    drafts: [],
    exports: [],
    deadlines: [],
    audit: [],
    notices: [],
    emergencyRequests: [],
    seq: 0,
  };
}

/** Executa um passo e falha alto se uma regra recusar: a seed não pode ficar inconsistente em silêncio. */
function run<T>(label: string, o: Outcome<T>): { state: AppState; value: T } {
  if (!o.result.ok) throw new Error(`seed: ${label}: ${o.result.message}`);
  return { state: o.state, value: o.result.value };
}

export function buildSeed(): AppState {
  let s = baseState();
  const adv1 = 'm_adv1';
  const adv2 = 'm_adv2';

  const upload = (caseId: string, reqIndex: number, itemIndex: number, name: string, pages: DocPage[], at: string, hidden = false) => {
    const req = s.requests.filter((r) => r.caseId === caseId)[reqIndex];
    const item = req?.items[itemIndex];
    if (!item) throw new Error(`seed: item ${itemIndex} ausente`);
    const r = run('receive', receiveDocument(s, { caseId, requestItemId: item.id, name, pages, at, flaggedHiddenText: hidden }));
    s = r.state;
    if (!hidden) s = run('extract', runExtraction(s, { documentId: r.value.id, at })).state;
    return r.value;
  };

  // Caso 1: Maria. Previdenciário, dossiê em revisão.
  const c1 = run('case1', createCase(s, { title: 'Aposentadoria por idade: Maria das Dores', clientId: 'cl1', templateId: 'tpl_prev_idade', responsibleId: adv1, at: T(1), byId: adv1 }));
  s = c1.state;
  s = run('send1', sendRequest(s, { requestId: s.requests.find((r) => r.caseId === c1.value.id)!.id, byId: adv1, at: T(1, 10) })).state;
  const d1 = upload(c1.value.id, 0, 0, 'RG-maria.pdf', SAMPLE_PAGES.idMaria, T(2));
  const d2 = upload(c1.value.id, 0, 1, 'CNIS-maria.pdf', SAMPLE_PAGES.cnisMaria, T(2, 11));
  const d3 = upload(c1.value.id, 0, 2, 'conta-energia-maria.pdf', SAMPLE_PAGES.addrMaria, T(3));
  for (const d of [d1, d2, d3]) s = run('validate', validateDocument(s, { documentId: d.id, decision: 'approved', byId: adv1, at: T(3, 15) })).state;
  for (const f of s.facts.filter((x) => x.caseId === c1.value.id)) {
    s = f.field === 'Tempo de contribuição' ? run('correct', correctFact(s, { factId: f.id, value: '15 anos 4 meses e 12 dias', byId: adv1, at: T(4) })).state : run('confirm', confirmFact(s, { factId: f.id, byId: adv1, at: T(4) })).state;
  }
  const dr1 = run('draft1', generateDraft(s, { caseId: c1.value.id, byId: 'ai', at: T(4, 14) }));
  s = run('submit1', submitForReview(dr1.state, { draftId: dr1.value.id, byId: adv1, at: T(5) })).state;
  s = run('dl1', addInternalDeadline(s, { caseId: c1.value.id, title: 'Protocolar requerimento no INSS', dueDate: '2026-12-20', byId: adv1, at: T(5) })).state;
  s = { ...s, cases: s.cases.map((c) => (c.id === c1.value.id ? { ...c, stage: 'professional_review' as const, stepIndex: 3, idleDays: 1 } : c)) };

  // Caso 2: João. Aguardando documentos (um reenvio pedido).
  const c2 = run('case2', createCase(s, { title: 'Aposentadoria por idade: João Pedro', clientId: 'cl2', templateId: 'tpl_prev_idade', responsibleId: adv2, at: T(6), byId: adv2 }));
  s = c2.state;
  s = run('send2', sendRequest(s, { requestId: s.requests.find((r) => r.caseId === c2.value.id)!.id, byId: adv2, at: T(6, 10) })).state;
  const j1 = upload(c2.value.id, 0, 0, 'RG-joao.pdf', SAMPLE_PAGES.idJoao, T(7));
  s = run('reject2', validateDocument(s, { documentId: j1.id, decision: 'rejected', reason: 'Foto cortada no verso. Envie o documento inteiro.', byId: adv2, at: T(8) })).state;
  s = { ...s, cases: s.cases.map((c) => (c.id === c2.value.id ? { ...c, idleDays: 6 } : c)) };

  // Caso 3: Carlos. Trabalhista, triagem pendente, documento com texto oculto.
  const c3 = run('case3', createCase(s, { title: 'Reclamação trabalhista: Carlos Eduardo', clientId: 'cl3', templateId: 'tpl_trab_rec', responsibleId: adv1, at: T(8), byId: adv1 }));
  s = c3.state;
  s = run('send3', sendRequest(s, { requestId: s.requests.find((r) => r.caseId === c3.value.id)!.id, byId: adv1, at: T(8, 10) })).state;
  upload(c3.value.id, 0, 0, 'RG-carlos.pdf', SAMPLE_PAGES.idCarlos, T(9));
  upload(c3.value.id, 0, 1, 'CTPS-carlos.pdf', SAMPLE_PAGES.ctpsCarlos, T(9, 11));
  upload(c3.value.id, 0, 2, 'TRCT-carlos.pdf', SAMPLE_PAGES.trctHidden, T(10), true);
  s = { ...s, cases: s.cases.map((c) => (c.id === c3.value.id ? { ...c, stage: 'document_analysis' as const, stepIndex: 1, idleDays: 3 } : c)) };
  const idr = s.seq + 1;
  s = {
    ...s,
    seq: idr,
    deadlines: [...s.deadlines, { id: `dl_${idr}`, caseId: c3.value.id, kind: 'procedural', status: 'candidate', title: 'Manifestação sobre defesa (candidato, a confirmar)', dueDate: '2026-12-22', source: 'Andamento sintético recebido por fonte automática' }],
  };

  // Caso 4: Ana. Trabalhista, dossiê aprovado e exportado.
  const c4 = run('case4', createCase(s, { title: 'Reclamação trabalhista: Ana Beatriz', clientId: 'cl4', templateId: 'tpl_trab_rec', responsibleId: adv2, at: T(1), byId: adv2 }));
  s = c4.state;
  s = run('send4', sendRequest(s, { requestId: s.requests.find((r) => r.caseId === c4.value.id)!.id, byId: adv2, at: T(1, 10) })).state;
  const a1 = upload(c4.value.id, 0, 0, 'RG-ana.pdf', SAMPLE_PAGES.idAna, T(2));
  const a2 = upload(c4.value.id, 0, 1, 'CTPS-ana.pdf', SAMPLE_PAGES.ctpsAna, T(2, 11));
  const a3 = upload(c4.value.id, 0, 2, 'TRCT-ana.pdf', SAMPLE_PAGES.trctAna, T(3));
  for (const d of [a1, a2, a3]) s = run('validate4', validateDocument(s, { documentId: d.id, decision: 'approved', byId: adv2, at: T(3, 15) })).state;
  for (const f of s.facts.filter((x) => x.caseId === c4.value.id)) s = run('confirm4', confirmFact(s, { factId: f.id, byId: adv2, at: T(4) })).state;
  const dr4 = run('draft4', generateDraft(s, { caseId: c4.value.id, byId: 'ai', at: T(4, 14) }));
  s = run('submit4', submitForReview(dr4.state, { draftId: dr4.value.id, byId: adv2, at: T(5) })).state;
  s = run('approve4', approveDraft(s, { draftId: dr4.value.id, byId: adv2, at: T(5, 16) })).state;
  s = run('export4', exportDraft(s, { caseId: c4.value.id, format: 'pdf', byId: adv2, at: T(6) })).state;
  s = { ...s, cases: s.cases.map((c) => (c.id === c4.value.id ? { ...c, stage: 'ready_to_file' as const, stepIndex: 3, idleDays: 8 } : c)) };
  const idc = s.seq + 1;
  s = {
    ...s,
    seq: idc,
    deadlines: [...s.deadlines, { id: `dl_${idc}`, caseId: c4.value.id, kind: 'procedural', status: 'confirmed', title: 'Audiência inicial (confirmada por advogado)', dueDate: '2027-01-14', source: 'Confirmado por Dra. Helena Exemplo' }],
  };

  return { ...s, currentUserId: adv1 };
}
