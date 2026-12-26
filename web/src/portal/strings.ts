/**
 * Textos do portal do cliente (PT-BR). FONTE ÚNICA: trocar aqui, nunca nos componentes (REQ-POR-029).
 * Tudo que é frase de corpo é PROVISÓRIO até a fundadora fechar os MSG-* (PEND-V-100): `prov()` anexa a marca
 * "(texto provisório · VERIFICAR MSG)". Para remover a marca em todo o portal, esvazie PROVISIONAL_SUFFIX.
 * Sem "zero retenção" e sem "aprovado pela OAB" (CLAUDE.md §2).
 */
export const PROVISIONAL_SUFFIX = ' (texto provisório · VERIFICAR MSG)';
const prov = (s: string): string => `${s}${PROVISIONAL_SUFFIX}`;

export const STR = {
  // Entrada (MSG-001/002)
  entryTitle: 'Escritório (nome indisponível)',
  entryBody: prov('Você recebeu este link para enviar documentos com segurança. Toque em Continuar para começar.'),
  entryContinue: 'Continuar',
  entryLinkInvalid: prov('Este link não vale mais. Peça um novo link ao escritório e enviaremos para você.'),
  entryNoToken: prov('Não encontramos o link de acesso. Abra novamente o link que o escritório enviou.'),

  // Acompanhamento (Figma 31:162/212/258)
  caseCurrentStage: 'Etapa atual',
  caseStepOf: (n: number, total: number) => prov(`Etapa ${n} de ${total}`),
  casePendingTitle: (n: number) => (n === 1 ? '1 pedido de documentos' : `${n} pedidos de documentos`),
  casePendingBody: prov('O escritório precisa de arquivos seus para continuar.'),
  casePendingCta: 'Enviar documentos',
  caseNoPending: prov('Você não tem pedidos pendentes. Avisamos quando houver novidade.'),
  caseStagesLabel: 'Etapas do processo',
  caseStageCurrentSr: 'etapa atual',
  caseStageDoneSr: 'etapa concluída',
  caseStageFutureSr: 'etapa futura',
  caseLoading: 'Carregando seu processo',
  caseWhatNow: 'O que acontece agora',
  caseStageHelp: {
    intake: prov('O escritório recebeu seu caso e está organizando as informações.'),
    awaiting_documents: prov('O escritório espera documentos seus para seguir.'),
    document_analysis: prov('O escritório está conferindo os documentos enviados.'),
    legal_analysis: prov('O advogado está estudando o seu caso.'),
    drafting: prov('O escritório está preparando os documentos do caso.'),
    professional_review: prov('O advogado está revisando o que foi preparado.'),
    ready_to_file: prov('Os documentos estão prontos para serem apresentados.'),
    filed: prov('O pedido foi apresentado. Agora é aguardar o andamento.'),
    monitoring: prov('O escritório acompanha o andamento e avisa você das novidades.'),
    closed: prov('Este caso foi encerrado.'),
  } as Record<string, string>,
  caseShowAllSteps: 'Ver todas as etapas',

  // Upload (Figma 25:58/66/74)
  uploadTitle: 'Envie seus documentos',
  uploadIntro: prov('O escritório pediu os arquivos abaixo. Seus dados são protegidos.'),
  uploadDropTitle: 'Toque para escolher arquivos',
  uploadDropHint: 'PDF, JPG ou PNG · até 20 MB cada',
  uploadCamera: 'Tirar foto do documento',
  uploadCameraHint: prov('Use boa luz e enquadre o documento inteiro.'),
  uploadItemsLegend: 'Escolha o documento que vai enviar',
  uploadItemRequired: 'obrigatório',
  uploadItemOptional: 'opcional',
  uploadItemStatus: { pending: 'Falta enviar', received: 'Recebido', under_review: 'Em conferência', approved: 'Aceito', rejected: 'Precisa enviar de novo', waived: 'Não é mais necessário' } as Record<string, string>,
  uploadItemDue: (d: string) => `Prazo: ${d}`,
  uploadProgressItems: (done: number, total: number) => `${done} de ${total} documentos enviados`,
  uploadNoFilesError: prov('Escolha um arquivo ou tire uma foto antes de enviar.'),
  uploadSuccessTitle: 'Arquivos enviados',
  uploadBack: 'Voltar ao acompanhamento',
  uploadFileSize: (s: string) => s,
  uploadItemLabel: 'Para qual item são os arquivos?',
  uploadSend: 'Enviar arquivos',
  uploadRemove: 'Remover',
  uploadRetry: 'Tentar novamente',
  uploadSending: (pct: number) => `Enviando… ${pct}%`,
  uploadPreparing: 'Preparando…',
  uploadFinalizing: 'Finalizando…',
  uploadDone: 'Enviado',
  uploadQueued: 'Pronto para enviar',
  uploadProgressSummary: (done: number, total: number) => prov(`Enviando ${done} de ${total}. Não feche esta tela.`),
  uploadAllDone: (n: number) => prov(`Recebemos ${n} arquivo(s). O escritório vai conferir e avisar você.`),
  uploadFileFailed: (name: string) => `Não foi possível enviar ${name}`,
  uploadErrNetwork: prov('Verifique sua conexão e tente novamente.'),
  uploadErrServer: prov('Tivemos um problema do nosso lado. Tente novamente em instantes.'),
  uploadErrRate: prov('Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.'),
  uploadErrForbidden: prov('Você não tem acesso a este item. Se acha que deveria ter, fale com o escritório.'),
  uploadErrRejected: prov('O arquivo não foi aceito. Envie outro arquivo, sem senha.'),
  uploadErrSession: prov('Sua sessão terminou. Peça um novo link ao escritório. Seus arquivos escolhidos continuam nesta tela.'),
  uploadLocalType: (name: string) => prov(`O arquivo ${name} não é PDF, JPG ou PNG. Escolha outro formato.`),
  uploadLocalSize: (name: string, max: string) => prov(`O arquivo ${name} é maior que o permitido (${max}). Envie por páginas separadas ou escolha uma foto de menor tamanho.`),
  uploadLocalEmpty: (name: string) => prov(`O arquivo ${name} está vazio. Escolha outro arquivo.`),
  uploadEmpty: prov('Não há nada para enviar agora. Quando o escritório precisar de algo, avisaremos por aqui.'),
  uploadLoading: 'Carregando seus pedidos',
  itemRejectedReason: (r: string) => `Motivo: ${r}`,

  // Erros de página (REQ-EST-003: o que houve, o que fazer, código de suporte)
  errOpenCaseTitle: 'Não foi possível abrir seu processo',
  errOpenUploadTitle: 'Não foi possível abrir seus pedidos',
  errServer: prov('Tente novamente em instantes. Se continuar, peça um novo link ao escritório.'),
  errNetwork: prov('Verifique sua conexão e tente novamente.'),
  errSession: prov('Sua sessão terminou por segurança. Peça um novo link ao escritório.'),
  errNotFound: prov('Não encontramos este item. Se acha que deveria ver, fale com o escritório.'),
  errForbidden: prov('Você não tem acesso a este item. Se acha que deveria ter, fale com o escritório.'),
  errRate: prov('Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.'),
  errRateWait: (s: number) => prov(`Muitas tentativas em pouco tempo. Aguarde ${s} segundos e tente de novo.`),
  errRetry: 'Tentar novamente',
  supportCode: 'Código de suporte',
  supportCopy: 'Copiar código',
  supportCopied: 'Código copiado',
} as const;

export const MAX_FILE_BYTES_LABEL = '20 MB';
