# 09 — Integrações, Portal do Cliente e Especificação de UX

Plataforma de Gestão Jurídica com IA — documento do Engenheiro de Integrações / Líder de UX e Produto Digital.
Estado de referência das verificações externas: 07/12/2026. Sem datas de calendário de entrega: a ordem de construção usa fases (F0 a F4, seção 9.2).

---

## 0. Escopo, convenções e legenda de evidência

### 0.1 Escopo

Este documento cobre três blocos, todos sem corte de escopo (muda a ordem, não o que entra):

- **(A) Integrações** — WhatsApp Cloud API, e-mail, assinatura eletrônica, calendário, tribunais e consultas processuais, pagamentos e billing (seções 2 a 9).
- **(B) Portal do cliente** — jornadas, estados, mobile-first, acessibilidade (seção 10).
- **(C) Especificação de UX para o front futuro** — mapa de telas por papel, fluxos críticos em Mermaid, princípios, tokens, componentes, estados, textos-modelo, "visão de fonte" e critérios de acessibilidade (seções 11 a 17).

As seções 18 a 22 trazem rastreabilidade com as regras invioláveis, riscos, experimentos para hipóteses (H4, H5, H6, H7) e a lista de pendências de verificação.

### 0.2 Convenção de IDs

| Prefixo | Uso |
|---|---|
| `DEC-INT-nnn` | Decisão **proposta** neste documento (o Arquiteto formaliza como ADR, se aceitar) |
| `REQ-INT-nnn` | Requisito transversal de integrações |
| `REQ-WA-nnn`, `TPL-WA-nnn` | WhatsApp: requisitos e catálogo de templates |
| `REQ-ACS-nnn` | Identidade e acesso do cliente (magic link, passo-up) |
| `REQ-EML-nnn`, `REQ-SIG-nnn`, `REQ-CAL-nnn`, `REQ-TRB-nnn`, `REQ-PAG-nnn` | E-mail, assinatura, calendário, tribunais, pagamentos/billing |
| `JRN-POR-nnn`, `REQ-POR-nnn`, `EST-SOL-nnn`, `EST-DOC-nnn`, `EST-MIN-nnn` | Portal: jornadas, requisitos, estados de solicitação, documento e minuta |
| `REQ-UX-nnn`, `REQ-FLX-nnn` | Princípios gerais de UX e requisitos dos fluxos críticos |
| `PAP-xxx` | Papéis usados no mapa de telas (seção 11.2) |
| `TLA-ADM-nnn`, `TLA-ADV-nnn`, `TLA-CLI-nnn`, `TLA-OPS-nnn` | Telas por papel |
| `FLX-nnn` | Fluxos críticos (Mermaid) |
| `TKN-nnn`, `CMP-nnn` | Tokens de design e componentes |
| `REQ-EST-nnn` | Estados vazio, erro e carregando |
| `MSG-nnn` | Textos de interface-modelo |
| `REQ-FNT-nnn` | Visão de fonte |
| `REQ-ACC-nnn` | Acessibilidade |
| `RSK-INT-nnn` | Riscos |
| `EXP-nnn` | Experimentos de validação de hipóteses |
| `VER-nnn` | Pendência de verificação (seção 22) |
| `DEP-INT-nnn` | Dependência ou pedido a outro documento (seção 21) |

IDs são estáveis: se um requisito for removido, o ID é aposentado, não reutilizado.

### 0.3 Legenda de evidência

| Marca | Significado |
|---|---|
| **[V-oficial]** | Lido nesta sessão em página oficial (Meta, planalto.gov.br, CNJ). A ferramenta de leitura devolve resumo, não texto integral, e não expõe a data de vigência da página; reconferir antes de contratar ou citar literalmente. |
| **[T]** | Fonte de terceiro (blog de fornecedor, imprensa). Não usar como base normativa. |
| **[BENCH]** | Vem do relatório de benchmarking do projeto (evidência majoritariamente de marketing de fornecedor). |
| **VERIFICAR** | Não confirmado. Está listado na seção 22 com ID `VER-nnn`. Nada marcado assim deve ser tratado como fato. |

Valores numéricos marcados **valor-proposta** são parâmetros de projeto sugeridos por este documento (por exemplo, validade de um link). Não são limites de nenhum fornecedor e devem ser validados com segurança, jurídico e testes de usabilidade.

### 0.4 Premissas herdadas do brief

Regras invioláveis (RI-1 a RI-7 do brief, numeradas aqui apenas para referência cruzada interna):

1. **RI-1** — IA nunca aprova, assina ou protocola, por trava técnica.
2. **RI-2** — Todo dado extraído cita documento e página.
3. **RI-3** — Exportação só após aprovação formal e idêntica à última versão aprovada.
4. **RI-4** — Prazos internos automatizados; prazos processuais sempre manuais ou confirmados por humano.
5. **RI-5** — Auditoria e versões imutáveis.
6. **RI-6** — Índice de Preparação Processual por caso.
7. **RI-7** — Isolamento por tenant provado por testes automatizados em CI.

Stack: Next.js + TypeScript, Tailwind + shadcn/ui, NestJS, Supabase (Postgres + RLS, Auth, Storage com URL assinada, Queues, Cron, Edge Functions, Realtime), pgvector, workers Node/Python, Meta WhatsApp Cloud API.

---

## 1. Princípios e decisões transversais de integração

| ID | Decisão / requisito | Justificativa |
|---|---|---|
| DEC-INT-001 | Toda integração externa fica atrás de uma **interface de porta** própria (ex.: `CanalMensagem`, `ProvedorAssinatura`, `ProvedorCobranca`, `FonteProcessual`, `Calendario`). Nenhum módulo de domínio importa SDK de fornecedor diretamente. | Evita lock-in, permite trocar fornecedor e simular em teste. Mesma lógica da abstração de provedor de IA (D4). |
| DEC-INT-002 | **Nenhuma credencial de integração tem capacidade de aprovar, assinar em nome do advogado, protocolar ou exportar.** As identidades técnicas de integração (webhook handlers, workers, service accounts) não possuem permissão de escrita nas tabelas de aprovação nem acesso ao endpoint de exportação; a verificação é por teste automatizado. | Implementa RI-1 e RI-3 na camada de integração: um callback de webhook, um clique do cliente ou uma resposta de WhatsApp nunca altera estado de aprovação do advogado. |
| DEC-INT-003 | Entrada de integração é **evento bruto imutável** primeiro (caixa de entrada idempotente), processamento depois. | Webhooks reentregam; auditoria exige o original; RI-5. |
| DEC-INT-004 | Dados que chegam por integração entram sempre com **origem rotulada** (`canal`, `provedor`, `id_externo`, `hash`), nunca como dado "validado". | Base da rastreabilidade (RI-2) e da trilha de auditoria. |
| DEC-INT-005 | Mensagens ao cliente têm **conteúdo mínimo de sigilo**: sem número de processo, sem natureza da causa, sem nome de documento no corpo; o detalhe vive atrás do link autenticado. | Mensagens aparecem em tela bloqueada e em aparelhos compartilhados; sigilo profissional e LGPD. |
| DEC-INT-006 | Cada canal tem **fallback definido e testado** (seção 2.8); falha de entrega vira tarefa humana visível, nunca silêncio. | Spec 4.2 e 4.3: lembretes automáticos só valem se a falha for tratada. |
| DEC-INT-007 | Comunicação com cliente gerada por IA **nunca é enviada sem liberação humana** (texto de orientação, "tradução" de andamento). O que vai por WhatsApp são **templates pré-aprovados**, nunca texto livre gerado por modelo. | RI-1 por analogia; evita rejeição de template por conteúdo variável longo (VERIFICAR) e resposta de IA aberta no canal (seção 2.9). |
| DEC-INT-008 | **Um número de WhatsApp e um portfólio de negócios por escritório** (tenant) como padrão; número compartilhado da plataforma só para demonstração. | O limite de mensagens iniciadas pela empresa é definido por portfólio e compartilhado entre todos os números dele [V-oficial, seção 2.1]; um escritório com má qualidade não pode degradar os demais. Além disso, a política exige que o opt-in nomeie a empresa. |
| DEC-INT-009 | Integrações com tribunais **não entram no caminho crítico** de nenhuma função de preparação ou governança; prazos processuais seguem RI-4 qualquer que seja a fonte. | Viabilidade e termos incertos (seção 7). |
| DEC-INT-010 | Segredos de integração (tokens, segredos de app, chaves de API de provedores) ficam em cofre de segredos com rotação e **escopo por tenant** quando o provedor permitir; nunca em tabela de aplicação em claro. | Segurança; mecanismo exato é do Arquiteto (VERIFICAR com D1/D3). |

| ID | Requisito transversal | Critério de aceite |
|---|---|---|
| REQ-INT-001 | Toda chamada de saída tem timeout, retry com backoff e limite de tentativas, e registra resultado. | Teste de falha injetada: fila não trava; falha final gera alerta e tarefa humana. |
| REQ-INT-002 | Todo webhook de entrada valida autenticidade do remetente (assinatura ou segredo, conforme o provedor) **antes** de gravar. Evento inválido vai para quarentena, não para a fila de negócio. | Teste: payload adulterado é rejeitado e registrado. |
| REQ-INT-003 | Todo webhook de entrada é **idempotente** por identificador do evento externo. | Teste: mesmo evento entregue N vezes produz um único efeito. |
| REQ-INT-004 | Toda mensagem ou evento de entrada é associada a um tenant por uma chave de roteamento verificável (ex.: identificador do número de WhatsApp). Chave desconhecida vai para quarentena. | Teste de isolamento em CI: evento com chave de tenant A nunca cria dado em tenant B (RI-7). |
| REQ-INT-005 | Estado de cada integração por tenant (conectada, degradada, desconectada, credencial expirada) é visível ao administrador (TLA-ADM-013) e ao operador (TLA-OPS-003). | Tela existe e reflete falha simulada. |
| REQ-INT-006 | Payloads brutos têm política de retenção e minimização (contêm dado pessoal). | Política definida e job de expurgo testado. VERIFICAR prazo com jurídico. |
| REQ-INT-007 | Consumo medido por tenant e por categoria (páginas de OCR, mensagens por categoria, assinaturas, consultas) para franquia e cobrança (seção 8). | Contadores reconciliam com amostra manual. |
| REQ-INT-008 | Modo de simulação (sandbox) para cada porta, usado em CI e na homologação do onboarding. | Suíte de CI roda sem rede externa. |

---

## 2. WhatsApp Cloud API

### 2.1 Regras da plataforma verificadas nesta sessão

| Tema | O que foi lido | Fonte | Marca |
|---|---|---|---|
| Janela de atendimento (customer service window, CSW) | Abre quando o usuário envia mensagem à empresa e dura 24 horas. Dentro dela, mensagens não-template são gratuitas, templates de utilidade são gratuitos e templates de marketing continuam cobrados. Após o fechamento, só template. | [Meta: pricing](https://developers.facebook.com/docs/whatsapp/pricing) | V-oficial |
| Categorias de template | Três: marketing, utilidade, autenticação. "Serviço" não é categoria de template; são as mensagens livres dentro de CSW aberta. | idem | V-oficial |
| Modelo de preço | Cobrança por mensagem desde 01/07/2025, substituindo cobrança por conversa (descrita como obsoleta). | idem | V-oficial |
| Preço em BRL e cobrança local | A página indica BRL e faturamento local no Brasil como esperados para o segundo semestre de 2026, data pendente. Se já ocorreu: não confirmado. | idem | V-oficial (data pendente) → VER-003 |
| Janela de entrada gratuita | Resposta em até 24h a mensagem vinda de anúncio Click-to-WhatsApp ou botão de Página abre janela de 72 h com qualquer tipo de mensagem gratuito. Irrelevante ao produto (não usamos anúncios). | idem | V-oficial |
| Utilidade vs. marketing | Utilidade deve ser não promocional e específica ou solicitada pelo usuário (conta, serviço, transação) ou essencial. Conteúdo misto ou vago (ex.: apenas "{{1}}") vira marketing. | [Meta: categorização](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization) | V-oficial |
| Recategorização automática | Utilidade que deveria ser marketing é reclassificada para marketing (normalmente com 1 dia de aviso; instantânea para quem já foi avisado desde 16/04/2025), mantendo status aprovado; revisão pode ser pedida em até 60 dias; uso repetido indevido pode levar a restrição de 7 dias em utilidade. | idem | V-oficial |
| Autenticação | Só autenticação envia senha de uso único; exige template da biblioteca, botão de OTP e **sem URL, mídia ou emoji**. | idem | V-oficial |
| Exemplo próximo a pedido de documento | Há exemplo de "conta/perfil: para concluir, envie {{foto}}" como alerta de conta (utilidade). Lembrete de documentos não é tratado diretamente; a classificação como utilidade é provável, não garantida. | idem | V-oficial (inferência) → VER-004 |
| Opt-in | Exige número e permissão do usuário para receber mensagens daquela empresa; o opt-in deve dizer claramente que é para receber comunicações e **nomear a empresa**; pode ser coletado por SMS, site, URA ou presencial/papel; empresa responde pelo cumprimento da lei aplicável; deve haver instrução clara de opt-out, respeitada. | [Meta: opt-in](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in) | V-oficial |
| Limite de mensagens iniciadas pela empresa | Unidade: números de usuários únicos contactáveis fora de CSW em janela móvel de 24 h; definido **por portfólio de negócios**, compartilhado por todos os números; portfólios novos começam em 250, sobem para 2.000 por verificação do negócio ou por 2.000 mensagens entregues a números únicos em 30 dias com templates de alta qualidade, depois 10.000, 100.000 e ilimitado por escalonamento automático (exige alta qualidade e uso de metade do limite em 7 dias). | [Meta: limites](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits) | V-oficial |
| Mídia: upload e download | Upload devolve `id`; arquivos enviados são mantidos 30 dias; IDs devolvidos pela API expiram em 30 dias e **IDs recebidos em webhook expiram em 7 dias**; a URL de download vale **5 minutos** e exige token Bearer; 404 exige nova consulta do ID. | [Meta: mídia](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/media) | V-oficial |
| Mídia: tamanhos | Documento (pdf, doc/docx, xls/xlsx, ppt/pptx, txt): 100 MB. Imagem JPEG/PNG: 5 MB. Áudio e vídeo: 16 MB. Mídia **recebida** de até 100 MB; maior que isso gera erro de webhook 131052. | idem | V-oficial |
| Webhook: verificação | GET com `hub.mode`, `hub.challenge`, `hub.verify_token`; responder 200 com o challenge se o token conferir. | [Meta: webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint) | V-oficial |
| Webhook: assinatura | Cabeçalho `X-Hub-Signature-256: sha256=<hash>`: HMAC-SHA256 do corpo bruto com o segredo do app. | idem | V-oficial |
| Webhook: reentrega | Falha é reentregue imediatamente e depois com frequência decrescente por 7 dias; deduplicar; lotes de até 1.000 atualizações, sem garantia de lote; mTLS é suportado. Prazo de resposta não está declarado na página. | idem | V-oficial |
| Política contra chatbots de IA de uso geral | Fonte de terceiro (blog de fornecedor, datas inconsistentes) relata regra vigente para novos usuários desde 15/10/2025 e para os demais desde 15/01/2026: proibido provedor de IA cujo produto central é o assistente aberto; permitido bot ancilar a serviço legítimo (confirmar pedido, triagem, lembrete). | [respond.io](https://respond.io/blog/whatsapp-chatbot-policy-2026) | **T** → VER-005 |

Não lido (acesso bloqueado pela ferramenta): página principal da Política de Mensagens Comerciais do WhatsApp e termos da Solução de Negócios. A existência de restrição específica a serviços jurídicos ou a coleta de documentos de identidade **não foi verificada** (VER-006).

### 2.2 Modelo de conexão: um número e um portfólio por escritório

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-001 | O onboarding (TLA-ADM-016) conecta ao escritório um número próprio de WhatsApp Business, em conta e portfólio dele, em fluxo guiado de cadastro integrado. O mecanismo exato (cadastro incorporado do programa de parceiros) e o papel de "provedor de tecnologia" ou parceiro são **VERIFICAR** (VER-007). | Escritório conectado ao fim do onboarding sem ticket manual, ou com checklist explícito do que falta. |
| REQ-WA-002 | O estado da conexão exibe: número, nome de exibição (aprovado ou pendente), classificação de qualidade, limite atual de mensagens iniciadas e status de verificação do negócio. Campos lidos por API quando houver; o nome exato dos campos é VERIFICAR (VER-008). | Tela TLA-ADM-013 mostra os cinco itens ou "indisponível" com motivo. |
| REQ-WA-003 | Se o limite inicial (250 contatos únicos fora de janela em 24 h, **por portfólio**) for atingido, o motor **enfileira** o excedente com prioridade e avisa o administrador, em vez de falhar ou migrar para outro número. | Teste de carga simulada: nenhum envio é perdido; fila drena quando a janela móvel libera. |
| REQ-WA-004 | O guia de onboarding orienta a verificação do negócio como caminho de crescimento do limite, sem prometer prazo de aprovação. | Texto revisado (MSG-040). |
| REQ-WA-005 | Credenciais (token de acesso do número, segredo do app) são guardadas conforme DEC-INT-010 e rotacionadas; expiração detectada vira alerta de integração. | Teste: token revogado gera estado "credencial expirada" e fallback ativo. |
| REQ-WA-006 | Troca de número ou desconexão pelo escritório preserva o histórico de mensagens e suspende envios sem apagar opt-ins. | Teste de ponta a ponta. |

### 2.3 Catálogo de templates (todos em pt_BR; texto-modelo na seção 15)

Princípios: categoria **utilidade** sempre que possível; zero conteúdo promocional; corpo curto; sem dado sensível (DEC-INT-005); instrução de opt-out no rodapé; botão de URL para o portal (suporte a sufixo dinâmico no botão é VERIFICAR, VER-009); variáveis curtas e determinísticas (nome, escritório, data), nunca texto gerado por IA (DEC-INT-007).

| ID | Nome interno | Categoria pretendida | Gatilho (spec 4.2) | Observação |
|---|---|---|---|---|
| TPL-WA-001 | `solicitacao_documentos` | Utilidade | Solicitação criada | Abre o fluxo; botão para o portal. |
| TPL-WA-002 | `lembrete_documento_pendente` | Utilidade | Cron diário: prazo interno próximo | Exemplo da spec 4.3. Frequência máxima por solicitação (REQ-WA-012). |
| TPL-WA-003 | `reenvio_solicitado` | Utilidade | Advogado pede nova versão | Sem detalhar o motivo no corpo; motivo fica no portal. |
| TPL-WA-004 | `atualizacao_liberada` | Utilidade | Advogado libera atualização ao cliente | Corpo genérico: "há uma atualização". |
| TPL-WA-005 | `assinatura_pendente` | Utilidade | Pedido de assinatura enviado ao provedor | Link do provedor ou do portal (VER-010). |
| TPL-WA-006 | `codigo_verificacao` | Autenticação | Passo-up de acesso (REQ-ACS-004) | Sem URL, mídia ou emoji (regra verificada). Custo por mensagem: VER-003. |
| TPL-WA-007 | `confirmacao_opt_in` | Utilidade | Opt-in registrado | Confirma o consentimento e ensina a parar. |
| TPL-WA-008 | `retomar_conversa` | Utilidade (**risco de virar marketing**) | Cliente não respondeu e precisa abrir janela | Só usar se necessário; classificação incerta (VER-004). |
| TPL-WA-009 | `lembrete_cobranca_honorarios` | Utilidade (VERIFICAR) | Fase posterior (seção 8.3) | Dependente de revisão jurídica e de módulo de honorários. |

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-007 | Catálogo de templates é **versionado** na plataforma; cada versão tem estado por escritório: rascunho, enviado para revisão, aprovado, rejeitado, pausado, recategorizado (nomes de estados da Meta: VER-011). | TLA-ADM-014 lista estado por template e por tenant. |
| REQ-WA-008 | O motor **só envia** template em estado aprovado e na categoria prevista; template recategorizado para marketing gera alerta e bloqueio configurável (custo e opt-in diferentes). | Teste: recategorização simulada bloqueia envio e avisa. |
| REQ-WA-009 | O escritório personaliza apenas variáveis permitidas (nome do escritório, assinatura) e não edita o texto aprovado; alteração de texto cria nova versão e nova submissão. | Tentativa de editar texto aprovado não é possível na UI. |
| REQ-WA-010 | O catálogo é submetido **cedo** a uma conta de teste para medir aprovação e categoria (EXP-002). Resultados alimentam a redação final. | Relatório de aprovação por template antes do piloto. |
| REQ-WA-011 | Nenhum template de **marketing** é oferecido nas fases F0 a F3. Eventual uso posterior exige opt-in por categoria, revisão das regras de publicidade da advocacia da OAB (VERIFICAR, VER-012) e custo explícito na franquia. | Item ausente do catálogo; exige ADR para incluir. |
| REQ-WA-012 | Frequência máxima de lembretes por solicitação e por cliente, e janela de horário permitido (spec 4.3: controle de janela de horário, frequência máxima), configuráveis pelo escritório dentro de limites da plataforma. Padrão: valor-proposta de no máximo um lembrete por dia útil e nenhum fora do horário comercial local. | Teste: cron respeita horário e teto; relatório de supressões. |

### 2.4 Janela de atendimento: máquina de estados do canal

Para cada par (cliente, número do escritório) o sistema mantém `janela_aberta_ate` (último mensagem **recebida** do cliente + 24 h) e calcula o modo permitido de saída. A janela é independente do contexto de solicitação.

| Estado do canal | Condição | Envio permitido | Observação de custo |
|---|---|---|---|
| Sem opt-in | Nenhum consentimento válido registrado | **Nada** (nem template) | Bloqueio duro (REQ-WA-013). |
| Opt-in, janela fechada | Consentimento válido e última mensagem do cliente há mais de 24 h (ou nunca) | Somente templates aprovados | Utilidade é cobrada fora da janela (preço por mensagem: VER-003). |
| Opt-in, janela aberta | Cliente escreveu há menos de 24 h | Mensagens livres (texto, mídia, botões interativos) e templates | Mensagens livres e templates de utilidade gratuitos na janela [V-oficial]. |
| Opt-out | Cliente pediu para parar | **Nada**, exceto confirmação do próprio opt-out | Registrar evidência (REQ-WA-014). |
| Número inválido ou sem WhatsApp | Falha de entrega permanente | Nada; aciona fallback (seção 2.8) | |

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-013 | A decisão de envio é tomada por **uma única função** de política (opt-in, janela, categoria, horário, frequência, limite do portfólio) usada por todos os gatilhos; nenhum módulo chama a API de envio diretamente. | Revisão de código e teste: busca por chamadas diretas falha em CI. |
| REQ-WA-014 | Palavras de opt-out ("PARAR", "SAIR" e equivalentes em pt-BR) em mensagem recebida registram opt-out imediato, confirmam e interrompem automações. | Teste com variações de caixa e acento. |
| REQ-WA-015 | Quando o cliente responde, o motor pode usar a janela aberta para mensagens livres **determinísticas** (confirmação de recebimento, instruções) sem custo de template; nunca texto livre gerado por modelo (DEC-INT-007). | Revisão: nenhum caminho do LLM chega ao envio de WhatsApp sem liberação humana. |
| REQ-WA-016 | O cálculo de `janela_aberta_ate` usa o carimbo de hora do evento recebido (não o de processamento) e tolera eventos fora de ordem. | Teste de eventos embaralhados. |
| REQ-WA-017 | "Lida" e "entregue" são informativos: ausência de "lida" não é falha (o usuário pode desativar confirmação de leitura; comportamento a verificar, VER-013). A regra de fallback usa "não entregue/falhou" e prazo sem resposta, nunca "não lida". | Regra de fallback testada sem depender de "lida". |

### 2.5 Opt-in, consentimento e LGPD

A política da Meta exige permissão e identificação da empresa; a lei aplicável é responsabilidade do negócio [V-oficial]. A base legal LGPD para tratar o telefone e as comunicações (consentimento, execução de contrato, legítimo interesse) é decisão **jurídica** (VER-014). O produto registra a evidência de qualquer das bases escolhidas.

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-018 | Registro de consentimento do canal: cliente, número normalizado, texto exibido (versão), nome do escritório exibido, canal de coleta (portal, papel digitalizado, presencial com atendente, formulário), data e hora, usuário que coletou, evidência anexa. Imutável; revogação é novo registro. | Consulta de auditoria exibe cadeia completa. |
| REQ-WA-019 | Texto-padrão do opt-in nomeia o escritório e diz que as mensagens são sobre o atendimento (MSG-020). | Revisão jurídica registrada. |
| REQ-WA-020 | Coleta de opt-in **no portal** (cliente marca e confirma) e **por atendente** (advogado/apoio registra consentimento obtido presencialmente ou por contrato, com anexo). Auto-declaração por atendente exige campo de evidência obrigatório. | Cadastro sem evidência não ativa o canal. |
| REQ-WA-021 | Número de telefone é normalizado em formato internacional e verificado por **desafio de posse** (código por canal já confiável) antes de receber conteúdo além do template de opt-in, para evitar mensagem a número errado. | Teste: número digitado errado não recebe link de portal. |
| REQ-WA-022 | Tratamento do nono dígito de celulares brasileiros: o identificador do remetente devolvido pela API pode diferir do número digitado em formato (VER-015). O casamento cliente/número usa forma canônica com tolerância documentada e teste. | Casos de teste com e sem o dígito. |
| REQ-WA-023 | Solicitações de titulares (acesso, correção, eliminação) sobre mensagens do canal são atendidas pelo escritório via TLA-ADM-018; a plataforma fornece exportação e eliminação das mensagens e dos opt-ins, respeitando obrigações de guarda (VER-014). | Fluxo testado de ponta a ponta. |

### 2.6 Webhooks

Arquitetura proposta (a fronteira Edge Function × NestJS × worker é a decisão D1 do Arquiteto; aqui só o contrato funcional):

1. Endpoint público recebe POST; verifica `X-Hub-Signature-256` sobre o **corpo bruto** (comparação em tempo constante).
2. Resolve o tenant pela chave de roteamento do número (REQ-INT-004). O segredo do app é **global ao aplicativo da plataforma**: a assinatura prova que veio da Meta, não de qual tenant; o isolamento depende do mapeamento.
3. Grava o evento bruto na caixa de entrada (idempotente por identificador do evento) e responde 200 rapidamente.
4. Fila processa: mensagem recebida, status de entrega, mídia, alertas de conta, atualização de categoria de template, atualização de capacidade/limite (os nomes exatos dos campos e eventos são VERIFICAR, VER-016).

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-024 | Verificação do desafio de inscrição (GET) implementada e testada; token de verificação por ambiente, rotacionável. | Teste de handshake. |
| REQ-WA-025 | Assinatura validada em todos os POSTs; falha retorna erro e grava em quarentena com motivo. | Teste com assinatura inválida e corpo alterado. |
| REQ-WA-026 | Resposta 200 em tempo curto, independente do processamento (a documentação lida não declara prazo; o tempo alvo é **valor-proposta**: bem abaixo de alguns segundos, medido em teste de carga). | Métrica p95 do endpoint monitorada. |
| REQ-WA-027 | Deduplicação por identificador de mensagem/status, com tolerância a reentrega por até 7 dias e a eventos fora de ordem (ex.: "entregue" antes de "enviada"). | Teste de reentrega e reordenação. |
| REQ-WA-028 | Cada lote é tratado como coleção independente, sem supor que um POST traga um único evento. | Teste com lote de múltiplos eventos. |
| REQ-WA-029 | Evento de número desconhecido, de tenant suspenso ou de cliente sem opt-in é preservado em quarentena e **não** responde automaticamente ao remetente. | Teste de roteamento. |
| REQ-WA-030 | mTLS de webhook avaliado como endurecimento opcional (suportado pela Meta [V-oficial]); decisão com o Arquiteto. | Decisão registrada (DEC pendente). |
| REQ-WA-031 | Painel operacional (TLA-OPS-003) mostra backlog de caixa de entrada, taxa de rejeição de assinatura e atraso de processamento. | Painel com alerta configurado. |

### 2.7 Upload de documentos pelo cliente via WhatsApp (hipótese H4)

O portal é o canal primário de upload (spec, módulo C). O upload **por conversa** é canal secundário, ativado por escritório, e é a hipótese H4 a validar (EXP-001). O cliente já tem o WhatsApp aberto; a fricção do link é a razão de testar.

Fatos verificados que moldam o desenho: mídia recebida de até 100 MB; ID de mídia em webhook expira em 7 dias; URL de download dura 5 minutos e exige token; a plataforma, não a Meta, deve ser a guarda do arquivo [V-oficial].

Limitações conhecidas por desenho (algumas **VERIFICAR**): fotos enviadas como "imagem" costumam ser recomprimidas pelo aplicativo, reduzindo a legibilidade para OCR; enviar como "documento" preserva o arquivo (VER-017); não há garantia de ordem entre várias fotos de um mesmo documento; um telefone não equivale a identidade autenticada.

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-032 | Upload por WhatsApp é **opcional por escritório e por tipo documental** (classes configuráveis; documentos mais sensíveis podem ser restritos ao portal). Padrão: desativado até o escritório aceitar o aviso de sigilo (MSG-045). | Configuração em TLA-ADM-013; teste de bloqueio por tipo. |
| REQ-WA-033 | A mídia recebida é baixada **imediatamente** (bem antes do vencimento de 7 dias do ID, e dentro dos 5 minutos da URL), armazenada em `/{tenant_id}/{processo_id}/` (padrão da spec 7.2), com hash, tipo MIME detectado por conteúdo (não pelo declarado) e varredura de malware antes de qualquer OCR. | Teste: arquivo com extensão falsa é rejeitado; reentrega não duplica. |
| REQ-WA-034 | Se o download falhar (404, token expirado), o worker renova a URL pelo ID e tenta de novo; esgotadas as tentativas, cria tarefa humana "mídia não recuperada" e pede reenvio ao cliente com mensagem determinística. | Falha injetada gera tarefa e mensagem. |
| REQ-WA-035 | A **vinculação a processo** usa contexto explícito: (a) resposta direta a uma mensagem de solicitação (se o payload trouxer o contexto da mensagem respondida, VER-018); (b) escolha do cliente em lista interativa de solicitações abertas (limites de botões/listas: VER-019); (c) caso contrário, o arquivo vai para a **Caixa de não classificados** (TLA-ADV-012), nunca associado por adivinhação. | Teste: cliente com duas solicitações abertas sem contexto cai em não classificados. |
| REQ-WA-036 | A **identidade** é a do número com opt-in verificado (REQ-WA-021). Documento enviado por número não cadastrado no cliente vai para não classificados com alerta de risco. | Teste de número desconhecido. |
| REQ-WA-037 | Várias imagens enviadas em sequência são **agrupadas** por contexto e janela de tempo (valor-proposta) e oferecidas ao cliente para confirmar "estas são as páginas do documento X, nesta ordem"; a ordem confirmada define a paginação do PDF montado, usada nas citações (RI-2). | Teste: ordem confirmada preservada; reordenação posterior cria nova versão do documento. |
| REQ-WA-038 | Imagens recebidas passam por remoção de metadados de localização antes de armazenar a cópia de trabalho; o original é preservado conforme política de retenção (VER-014). | Teste de EXIF com GPS. |
| REQ-WA-039 | Feedback imediato ao cliente é **determinístico**: "recebemos N arquivo(s)"; se verificação técnica sugerir ilegibilidade, a mensagem **sugere** reenvio como documento, sem rejeitar (rejeição é ato do advogado). | Texto MSG-024; teste de que nenhuma rejeição parte do sistema. |
| REQ-WA-040 | Áudio, vídeo, figurinha, localização e contato recebidos são arquivados como "outro conteúdo", não processados por OCR, e sinalizados à equipe; resposta automática orienta o envio de documento. | Teste por tipo de mídia. |
| REQ-WA-041 | Erro de mídia acima do limite (erro de webhook documentado para arquivos maiores que 100 MB) gera orientação ao cliente para usar o portal. | Teste com evento 131052 simulado. |
| REQ-WA-042 | O limite de tamanho do produto é **menor** que o da Meta e definido por plano (valor-proposta: o necessário para PDF de várias páginas em boa resolução), para proteger a franquia de OCR (spec 6.3: páginas por mês). | Configuração por plano; aviso de franquia. |
| REQ-WA-043 | O aviso de sigilo do canal (MSG-045) deixa claro que documentos pessoais trafegam pela plataforma de mensagens e recomenda o portal para documentos sensíveis. O texto é revisado por jurídico (OAB: sigilo e confidencialidade; VER-006, VER-014). | Revisão registrada. |

### 2.8 Fallbacks de entrega e de acesso

Ordem padrão (configurável por escritório, dentro de limites):

1. Template de WhatsApp com botão de acesso ao portal.
2. Se o status final for falha (número sem WhatsApp, bloqueio, limite atingido) **ou** não houver interação em X horas (valor-proposta: conforme urgência da solicitação), enviar **e-mail** com link de acesso (seção 4).
3. Se não houver e-mail válido ou ocorrer rejeição permanente (bounce), criar **tarefa de contato manual** para o apoio (telefone, presencial).
4. Em qualquer ponto, o cliente pode pedir **novo link** (limitado por taxa) e o escritório pode registrar **upload assistido** (cliente entrega o arquivo em mãos ou por outro meio e a equipe o anexa com origem "recebido por atendente").

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-044 | Fallback para e-mail aciona por falha de entrega permanente ou por ausência de interação após prazo, nunca por ausência de "lida". | Teste de matriz de falhas. |
| REQ-WA-045 | Para cada solicitação, a linha do tempo mostra todos os envios, canal, estado e fallback acionado (TLA-ADV-003, aba Comunicação). | Tela reflete envios simulados. |
| REQ-WA-046 | Cliente sem WhatsApp, sem e-mail ou sem smartphone tem caminho completo por **upload assistido** (REQ-POR-014) sem bloquear o fluxo da spec. | Jornada JRN-POR-010 executável. |
| REQ-WA-047 | Reenvio de link é limitado por taxa e exige verificação de posse do canal; cada reenvio é auditado. | Teste de abuso. |

### 2.9 Riscos de aprovação e operação com a Meta (hipótese H5)

| ID | Risco | Probabilidade / impacto (qualitativo) | Mitigação |
|---|---|---|---|
| RSK-INT-001 | Template de lembrete documental reclassificado como marketing (custo maior, regras diferentes, possível bloqueio) [V-oficial: mecanismo existe] | Média / alto | Redação específica ao serviço do cliente, sem apelo promocional, sem texto genérico; monitorar categoria; EXP-002 antes do piloto. |
| RSK-INT-002 | Rejeição de template por conteúdo variável longo ou ambíguo | Média / médio | Variáveis curtas; nada gerado por IA; submissão antecipada. Regras exatas de variáveis: VER-020. |
| RSK-INT-003 | Classificação do negócio ou conteúdo (serviços jurídicos, documentos pessoais) tratada como sensível por política não lida | Desconhecida / alto | Ler a Política de Mensagens Comerciais e os termos da Solução de Negócios antes do piloto (VER-006); consultar parceiro oficial. |
| RSK-INT-004 | Política contra assistentes de IA de uso geral aplicada ao fluxo (fonte de terceiro) | Baixa / alto | O produto **não** oferece assistente aberto no WhatsApp: fluxos determinísticos, ancilares ao serviço jurídico (DEC-INT-007). Confirmar texto dos termos (VER-005). |
| RSK-INT-005 | Qualidade baixa do número (bloqueios e denúncias por excesso de lembretes) reduz capacidade de envio [V-oficial: qualidade condiciona escalonamento] | Média / alto | Teto de frequência (REQ-WA-012), opt-out visível, parar lembretes após resposta ou conclusão, monitoramento de qualidade. |
| RSK-INT-006 | Limite inicial de 250 contatos únicos fora da janela por portfólio insuficiente para escritório grande | Baixa para Solo, média para planos maiores / médio | Verificação do negócio no onboarding; enfileiramento (REQ-WA-003). |
| RSK-INT-007 | Mudança de preço (BRL, faturamento local, valores por categoria) afetar a franquia de disparos do plano | Média / médio | Franquia expressa em mensagens por categoria, ajustável; VER-003. |
| RSK-INT-008 | Dependência de plataforma única (suspensão do número) | Baixa / alto | Fallback por e-mail e portal sempre disponível; nada crítico depende só do WhatsApp (DEC-INT-006). |
| RSK-INT-009 | Prazo de aprovação de templates e do nome de exibição atrasa o go-live de 14 a 21 dias (spec 6.1: homologação do WhatsApp nos dias 1 a 10) | Média / médio | Submeter templates e iniciar verificação no primeiro dia do roteiro; roteiro opera com e-mail enquanto aprova. Tempo típico de aprovação: **não verificado** (VER-021). |
| RSK-INT-010 | Mensagem enviada a número errado ou reatribuído a outra pessoa vaza o fato de o cliente ter relação com o escritório | Média / alto | Desafio de posse (REQ-WA-021); conteúdo mínimo (DEC-INT-005); link sem dado pessoal na URL. |

---

## 3. Identidade e acesso do cliente (magic link e passo-up)

A spec prevê Supabase Auth com **magic links temporários** para clientes e link seguro no WhatsApp. Os links gerados pelo Supabase Auth para e-mail e a emissão de link próprio entregue por WhatsApp são mecanismos distintos; se o fluxo de WhatsApp reaproveita o Auth ou usa token de portal próprio é decisão do Arquiteto (D3; VER-022). Os requisitos abaixo são funcionais e independem dessa escolha.

Referência de mercado [BENCH]: a Lavraria declara link com validade de até 30 dias, código por e-mail de 10 minutos ou PIN, bloqueio após 8 tentativas e envios que aguardam aceite do escritório. Usado aqui só como ponto de comparação, não como padrão.

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-ACS-001 | O link de acesso é **escopado**: identifica cliente e solicitação, não contém dado pessoal legível, é de uso controlado e revogável pelo escritório a qualquer momento. | Revogação invalida o link imediatamente; teste. |
| REQ-ACS-002 | Dois níveis de acesso. **Nível 1** (posse do link): ver o título da solicitação e enviar arquivos. **Nível 2** (passo-up): ver documentos já enviados, atualizações liberadas, assinar, exercer direitos. | Teste de autorização por nível. |
| REQ-ACS-003 | O resgate do link exige **ação explícita** na página ("Continuar"), não consumo por simples abertura, para tolerar pré-visualização automática por aplicativos e antivírus de e-mail. | Teste com requisição automatizada que apenas abre a URL: o link continua válido. |
| REQ-ACS-004 | Passo-up por **código de uso único** entregue por canal diferente do link original quando possível (e-mail se o link veio por WhatsApp e vice-versa; ou template de autenticação do WhatsApp, TPL-WA-006). | Teste de ambos os caminhos. |
| REQ-ACS-005 | Validade do link, validade do código, número de tentativas e bloqueio temporário são **parâmetros** por plano/política, com valores-proposta: link de nível 1 com validade vinculada ao prazo da solicitação; código de poucos minutos; bloqueio progressivo após poucas tentativas. Valores finais: segurança e testes de usabilidade (VER-023). | Parâmetros configuráveis e testados. |
| REQ-ACS-006 | Sessão do cliente expira por inatividade com **aviso e extensão** antes de expirar e preservação do rascunho de upload (WCAG 2.2.1, REQ-ACC-017). | Teste: expiração não perde seleção de arquivos. |
| REQ-ACS-007 | Sem CAPTCHA cognitivo; proteção contra abuso por limite de taxa, reputação e desafio não cognitivo (WCAG 2.2: autenticação acessível; VER-024 sobre ferramenta). | Auditoria de acessibilidade do fluxo de entrada. |
| REQ-ACS-008 | Link "Não fui eu / não é meu" na primeira página: notifica o escritório e invalida o link. | Teste de ponta a ponta. |
| REQ-ACS-009 | O portal nunca exibe dado de outro cliente nem de processo sem autorização explícita; autorização é **por processo e por documento**, concedida pelo advogado (spec módulo C). Teste automatizado de isolamento cobre o papel Cliente (RI-7). | Suíte de CI com tentativa de acesso cruzado. |
| REQ-ACS-010 | Todo resgate, passo-up, falha e revogação é gravado na auditoria com canal, IP e agente de usuário (VERIFICAR retenção de IP, VER-014). | Registros presentes. |
| REQ-ACS-011 | Dispositivo compartilhado: nenhuma credencial persistente por padrão no portal; opção explícita "lembrar neste aparelho" desativada por padrão. | Teste de sessão encerrada ao fechar. |

---

## 4. E-mail

Papel: (a) canal de **fallback** do WhatsApp; (b) canal de convites e acesso da equipe; (c) notificações de sistema; (d) canal alternativo completo para clientes sem WhatsApp. Provedores transacionais de mercado (por exemplo Amazon SES, Postmark, Resend, SendGrid) são **candidatos não avaliados**; nenhum recurso, limite ou preço deles foi verificado (VER-025). A interface é `CanalEmail` (DEC-INT-001).

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-EML-001 | E-mails transacionais saem de domínio da plataforma com autenticação de remetente configurada (SPF, DKIM e DMARC) e nome de exibição do escritório; o endereço de resposta aponta para o escritório. | Verificação de cabeçalhos em ambiente de homologação. |
| REQ-EML-002 | Opção, por escritório e em fase posterior, de enviar por **domínio próprio** (instruções de DNS guiadas em TLA-ADM-013). | Assistente valida registros DNS e mostra pendências. |
| REQ-EML-003 | E-mail ao cliente **nunca anexa documento do caso**; contém link para o portal (DEC-INT-005). O assunto e o corpo não trazem número de processo nem natureza da causa. | Teste automatizado sobre os modelos. |
| REQ-EML-004 | Eventos de entrega, rejeição permanente (bounce) e denúncia de spam alimentam uma lista de supressão por tenant e disparam o fallback seguinte (REQ-WA-044). | Teste com bounce simulado. |
| REQ-EML-005 | Rastreamento de abertura por pixel **desativado por padrão** (privacidade, baixa confiabilidade); rastreamento de clique só no link de acesso, com finalidade de segurança. | Configuração padrão verificada. |
| REQ-EML-006 | Modelos de e-mail são versionados, em pt-BR, com versão em texto simples, e passam pelos critérios de acessibilidade (REQ-ACC-020). | Checklist de acessibilidade de e-mail. |
| REQ-EML-007 | E-mails de autenticação da equipe (convite, magic link, redefinição) usam o provedor configurado da plataforma, não o remetente padrão de testes do Supabase Auth, cuja adequação a produção (limites de envio) é VERIFICAR (VER-026). | Teste de convite em homologação com SMTP próprio. |
| REQ-EML-008 | **E-mail de entrada** (cliente responde com anexo a um endereço dedicado): fase posterior. Entra em caixa de **não classificados** para triagem humana, sem vinculação automática a processo. | Item F3 (seção 9.2); teste de quarentena. |
| REQ-EML-009 | Cada e-mail enviado é registrado na linha do tempo de comunicação (TLA-ADV-003) com estado de entrega. | Registro visível. |

---

## 5. Assinatura eletrônica

### 5.1 Base legal verificada

A Lei 14.063/2020, art. 4 [V-oficial: [planalto.gov.br](https://planalto.gov.br/ccivil_03/_ato2019-2022/2020/Lei/L14063.htm)], define três tipos de assinatura eletrônica em níveis crescentes de confiança:

- **Simples** (inciso I): identifica o signatário ou associa dados a outros dados eletrônicos do signatário.
- **Avançada** (inciso II): certificados não emitidos pela ICP-Brasil ou outro meio de comprovação de autoria e integridade, **se aceito pelas partes** ou por quem o documento é oposto; vinculada de forma única ao signatário, sob seu controle com alto nível de confiança, e qualquer alteração posterior deve ser detectável.
- **Qualificada** (inciso III): certificado digital ICP-Brasil nos termos do art. 10, § 1º da MP 2.200-2/2001.

O art. 5 dessa lei trata de **interações com entes públicos** (nível mínimo definido pelo chefe de cada poder; qualificada admitida em qualquer interação eletrônica). Ele **não** fixa o nível exigido para contratos entre particulares nem para procurações juntadas em processos. A aceitação de cada nível por tribunais e para cada tipo de ato (procuração ad judicia, contrato de honorários, termos de consentimento) **não foi verificada** e é decisão jurídica (VER-027).

### 5.2 Opções e recomendação

| Opção | O que é | Nível jurídico provável | Vantagens | Riscos / lacunas |
|---|---|---|---|---|
| A. Provedor de assinatura integrado (ex.: ClickSign, ZapSign, DocuSign, citados em [BENCH] como usados por concorrentes ou como integração do Claude for Legal) | Plataforma envia o PDF ao provedor, que coleta a assinatura e devolve o documento e a trilha | Depende do provedor: simples, avançada ou qualificada | Prova pronta; experiência do cliente conhecida | **API, preços, validade da trilha: VERIFICAR** (VER-028). Dependência e custo de terceiro. |
| B. Assinatura via gov.br | Cliente assina PDF no serviço do governo e devolve | Nível a confirmar (VER-029) | Cliente já conhece; sem custo de provedor | Fluxo fora da plataforma (upload do assinado); sem API verificada. |
| C. Certificado ICP-Brasil do advogado (A1/A3 ou assinatura remota), fora da plataforma | Advogado assina com a própria credencial | Qualificada | Maior nível; necessário no peticionamento | A plataforma **não guarda** o certificado nem a chave do advogado (DEC-INT-011). |
| D. Aceite eletrônico próprio na plataforma | Sessão autenticada + código + carimbo + hash do documento + IP + agente de usuário | Provável "simples" | Zero dependência externa; adequado a consentimentos e ciências | Validade para procuração e contrato deve ser aprovada por jurídico; força probatória menor. |
| E. Upload do documento assinado por outro meio | Escritório anexa o PDF assinado | Conforme o meio | Funciona sempre | Sem automação; depende de disciplina. |

| ID | Decisão proposta | Justificativa |
|---|---|---|
| DEC-INT-011 | A plataforma **não armazena certificado digital nem chave privada do advogado** e não assina em nome dele; assinatura qualificada do advogado é sempre ato humano em credencial dele, fora do alcance de IA e de integrações. | RI-1 e risco de custódia; reduz superfície de ataque. |
| DEC-INT-012 | Sequência por fase: **F1** opções D (somente consentimentos e ciências, após validação jurídica) e E; **F3** opção A com **um** provedor atrás de `ProvedorAssinatura`, escolhido após VER-028; opções B e C permanecem como fluxos de upload. | Entrega valor cedo sem assumir API não verificada. |

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-SIG-001 | O documento enviado para assinatura é **sempre uma versão aprovada e exportada**, identificada por versão e hash; assinar versão não aprovada é bloqueado (RI-3). | Teste: tentativa com rascunho falha. |
| REQ-SIG-002 | Nenhuma ação de assinatura em nome do advogado é executável por IA, worker ou integração; o pedido de assinatura é iniciado por usuário humano com permissão, registrado na auditoria. | Teste de permissões (DEC-INT-002). |
| REQ-SIG-003 | Callbacks do provedor são autenticados conforme o mecanismo do provedor (VER-028), idempotentes, e só atualizam o **estado de assinatura** do documento; não alteram estado de aprovação. | Teste. |
| REQ-SIG-004 | O pacote de evidências devolvido pelo provedor (documento assinado, relatório de trilha) é arquivado no Storage do processo, com hash, e vinculado à versão aprovada. | Teste de arquivamento. |
| REQ-SIG-005 | Estados de assinatura exibidos em linguagem simples ao cliente e com detalhe técnico à equipe: não enviado, enviado, visualizado, assinado, recusado, expirado, cancelado. | Estados presentes em TLA-CLI-010 e TLA-ADV-003. |
| REQ-SIG-006 | O aceite próprio (opção D) registra: identificador do signatário, nível de acesso do portal (passo-up concluído), versão do texto, hash do documento, carimbo de hora, IP e agente de usuário; prova é exportável. | Registro exportado confere com o documento. |
| REQ-SIG-007 | Termo de ciência e consentimento sobre uso de IA e tratamento de dados (previsto no resumo da Recomendação OAB 01/2024, itens 4.x, **a conferir no PDF oficial**, VER-030) é um tipo de documento configurável, apresentado no primeiro acesso do cliente, com aceite registrado e arquivado e consultável em auditoria. | Fluxo JRN-POR-005 executável. O texto final é jurídico. |
| REQ-SIG-008 | A plataforma **não protocola** peça assinada em tribunal; "exportado" e "assinado" nunca implicam "protocolado" (RI-1). | Ausência de botão ou API de protocolo; teste. |

---

## 6. Calendário

Objetivo: o advogado e a equipe veem audiências e prazos na agenda que já usam, sem que a plataforma deixe de ser a fonte da verdade e sem vazar sigilo. Interfaces candidatas: Google Calendar API, Microsoft Graph (Outlook/365) e arquivo/feed iCalendar (RFC 5545). Detalhes de escopo OAuth, cotas e verificação de aplicativo de cada provedor são **VERIFICAR** (VER-031).

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-CAL-001 | Fase inicial: **feed iCalendar somente leitura**, por usuário, com URL secreta revogável; eventos: prazos internos, audiências, tarefas com data. Sem escrita no calendário externo. | Assinatura do feed em dois clientes de calendário; revogação testada. |
| REQ-CAL-002 | Fase posterior: sincronização **bidirecional opcional** com Google e Microsoft por OAuth do próprio usuário; alterações vindas do calendário externo entram como **proposta** a confirmar quando afetarem prazo ou audiência, não como edição direta. | Teste de conflito. |
| REQ-CAL-003 | **Prazos processuais** só aparecem no calendário depois de **confirmados por humano** (RI-4), com rótulo distinto (INTERNO vs. PROCESSUAL) e cor + ícone + texto. | Prazo não confirmado não é exportado. |
| REQ-CAL-004 | Privacidade configurável: por padrão, título genérico no calendário externo ("Audiência — ver plataforma") sem nome de cliente nem número de processo; o detalhe exige abrir a plataforma. | Teste do conteúdo exportado. |
| REQ-CAL-005 | Eventos têm identificador estável e versão para evitar duplicação em reimportação. | Teste de idempotência. |
| REQ-CAL-006 | Fuso horário: armazenar com fuso explícito do escritório; exibir no fuso do usuário com indicação (VER-032 sobre regras de horário de verão e feriados para lembretes). | Teste em dois fusos. |
| REQ-CAL-007 | Lembretes de **prazo interno** são automatizados (RI-4); lembretes de prazo processual existem apenas para prazos já confirmados e são avisos, nunca cálculo automático definitivo. | Teste de regra. |
| REQ-CAL-008 | Tokens OAuth são guardados conforme DEC-INT-010; revogação pelo usuário desconecta e apaga tokens. | Teste. |

---

## 7. Tribunais e consultas processuais

### 7.1 Estado da viabilidade (o que foi e o que não foi verificado)

| Fonte | O que se sabe | Marca | Implicação |
|---|---|---|---|
| **API pública do DataJud (CNJ)** — termos de uso v1.2 | Expõe **metadados processuais de processos públicos** (cl. 2.1); limite de 120 requisições por minuto sem autorização escrita do CNJ (cl. 3.13); o CNJ **não garante precisão, integridade ou atualidade** dos dados (cl. 3.6) e pode alterar ou revogar o acesso sem aviso (cl. 3.4, 3.22); uso apenas para fins "lícitos, **não comerciais** e autorizados" (cl. 3.3); veda explorar comercialmente a API ou informação derivada (cl. 3.8); restringe coleta e tratamento de dados pessoais salvo permissão da LGPD (cl. 4.2) e compartilhamento com terceiros (cl. 4.6); os termos não tratam de segredo de justiça. Fonte: [termos v1.2 (27/11/2023)](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf). | V-oficial (versão de 2023; vigência atual não confirmada) | **Não serve** como base de prazos nem de monitoramento em tempo real. A cláusula "não comercial" e a vedação de exploração comercial tornam o uso em SaaS pago **um risco jurídico a esclarecer** antes de qualquer uso (VER-033). |
| Domicílio Judicial Eletrônico, DJEN, Portal de Serviços (Jus.br) | Títulos de resultados de busca indicam que o CNJ unificou comunicações processuais e permite resposta direta da advocacia; **as páginas do CNJ não puderam ser lidas** (erro do site na leitura). Se há API oficial para terceiros: desconhecido. | T (apenas títulos) | VER-034. [BENCH]: planos do ADVBOX medem por "termos DJEN", o que sugere monitoramento por termo como prática de mercado, sem confirmar o mecanismo. |
| Sistemas dos tribunais (PJe, e-SAJ, Projudi, eproc etc.) e consulta pública do TJMA | Existência de consultas públicas por tribunal; automação por raspagem não foi avaliada. | Não verificado | Raspagem implica termos de uso, captchas, instabilidade, segredo de justiça e LGPD (VER-035). Não é base para F0 a F3. |
| Interoperabilidade nacional (padrão de intercâmbio do PJe) e acesso por certificado digital do advogado | Não verificado; acesso autenticado normalmente envolve a credencial do advogado. | Não verificado | Custódia de certificado é risco alto (DEC-INT-011). VER-036. |
| Agregadores comerciais de monitoramento (ex.: Escavador, que [BENCH] descreve como monitor de 569 sistemas de tribunais; AASP, usada por concorrente para intimações) | Existem; APIs, termos de revenda e preços **não verificados**. | BENCH / não verificado | Via mais plausível para monitoramento, por parceria; custo e licenciamento são pendência (VER-037). |
| Encaminhamento manual (advogado repassa o e-mail ou PDF de intimação à plataforma) e cadastro manual | Sem dependência externa | Projeto | Viável desde F1; suficiente para RI-4. |

Observação de mercado [BENCH]: o Astrea é criticado por não rastrear processos em segredo de justiça e há reclamações (apenas títulos, sem datas) sobre instabilidade em intimações em concorrentes. Isso indica que a integração com tribunais é **fonte recorrente de insatisfação** e que prometer monitoramento sem lastro é risco reputacional.

### 7.2 Decisões e requisitos

| ID | Decisão proposta | Justificativa |
|---|---|---|
| DEC-INT-013 | Interface `FonteProcessual` com adaptadores intercambiáveis; **F1** só com entrada manual e por encaminhamento; **F3** avalia agregador por parceria ou fonte oficial com termos adequados a uso comercial; raspagem direta não é adotada sem parecer jurídico. | Seção 7.1: termos incertos e risco jurídico. |
| DEC-INT-014 | O produto **não promete** monitoramento processual automático nem prazo calculado automaticamente nas fases F0 a F2, e comunica isso na documentação comercial. Qualquer promessa futura cita a fonte e a cobertura. | Honestidade comercial; reduz RSK-INT-011. |

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-TRB-001 | Toda comunicação ou andamento vindo de qualquer fonte (manual, e-mail, agregador, API) entra como **candidato** na Caixa de Candidatos a Prazo (TLA-ADV-011) com fonte, hash e data de captura; **nunca** cria prazo processual confirmado sozinho (RI-4). | Teste: nenhum caminho de integração grava prazo confirmado. |
| REQ-TRB-002 | O advogado confirma, ajusta ou descarta o candidato, informando termo inicial, prazo e fundamento; a confirmação grava usuário e carimbo de hora e cria os lembretes. | Auditoria registra a confirmação. |
| REQ-TRB-003 | Opcional e **desativado por padrão**: "sugestão de contagem" calculada pelo sistema, sempre rotulada "sugestão — confirme" e sujeita a REQ-TRB-002. Regras de contagem (feriados municipais, suspensões, prazo em dobro, dias úteis) exigem validação jurídica e base de calendário forense (VER-038). [BENCH] registra que a calculadora do Lexio ignora feriados municipais, suspensões e prazo em dobro, o que ilustra o risco. | Se habilitada, a sugestão nunca vira prazo sem confirmação. |
| REQ-TRB-004 | Processos em **segredo de justiça** são tratados explicitamente: o produto declara que a cobertura de monitoramento não os inclui salvo fonte comprovada e permite cadastro manual. | Texto MSG-050; flag no processo. |
| REQ-TRB-005 | Toda captura de fonte externa registra versão dos termos de uso aplicáveis e limites de taxa respeitados; limites de taxa são aplicados no cliente (ex.: abaixo de 120 por minuto no caso do DataJud, se vier a ser usado). | Teste de limitador. |
| REQ-TRB-006 | Dados pessoais obtidos de fontes públicas obedecem à finalidade e minimização (LGPD) e às cláusulas dos termos de cada fonte. | Revisão jurídica registrada (VER-033). |
| REQ-TRB-007 | A plataforma **não protocola** nem pratica ato processual por integração (RI-1); não há credencial de peticionamento no sistema (DEC-INT-011). | Inventário de segredos sem certificado de advogado. |
| REQ-TRB-008 | Falha ou indisponibilidade de fonte aparece ao usuário como "fonte indisponível desde ..." e nunca como "sem andamentos". | Teste: silêncio da fonte gera alerta, não ausência de dados. |
| REQ-TRB-009 | Enriquecimento de dados de processo (classe, assunto, órgão) a partir de fonte oficial é **sugestão** a confirmar, com citação da fonte e carimbo de captura, não dado validado. | Rótulo e estado "não conferido". |

---

## 8. Pagamentos e billing

Há duas camadas distintas, que **não podem se confundir** no produto nem nos documentos fiscais:

- **B1 — Billing da plataforma** (cobrança do escritório pela implantação e pela mensalidade com franquias, spec 6.2 e 6.3).
- **B2 — Honorários do escritório ao cliente** (recurso opcional e posterior; o escritório recebe em conta própria).

### 8.1 Cobrança da plataforma (B1)

Gateways candidatos, **nenhum avaliado**: Asaas (citado em [BENCH] como integração do ADVBOX), Stripe, Pagar.me, Iugu e equivalentes (VER-039). Meios esperados no Brasil: Pix, boleto e cartão; suporte a recorrência por Pix e a débito automático é VERIFICAR (VER-040). Emissão de nota fiscal de serviço (NFS-e) segue o município do prestador e é VERIFICAR (VER-041).

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-PAG-001 | Interface `ProvedorCobranca` com adaptador único na primeira entrega; trocar de provedor não altera o modelo de assinatura. | Troca em ambiente de teste sem mudar domínio. |
| REQ-PAG-002 | Modelo de assinatura: **taxa única de implantação** (spec 6.1) + **mensalidade** por plano + **franquias** (usuários, processos ativos, modelos DOCX, páginas de OCR/mês, mensagens de WhatsApp) + **pacotes adicionais sob demanda** (spec 6.3). Valores vêm de configuração de produto, não de código. | Planos e preços editáveis sem deploy. |
| REQ-PAG-003 | Medição por tenant de páginas de OCR e de mensagens por categoria (REQ-INT-007), com contador consultável em TLA-ADM-015 e **alertas em limiares** configuráveis (valor-proposta: avisar antes de esgotar). | Teste de reconciliação. |
| REQ-PAG-004 | Política ao exceder franquia: processamento **não é interrompido silenciosamente**; comportamento (continuar com cobrança adicional, pausar apenas novos lotes ou exigir pacote) é explícito no contrato e na tela. Padrão proposto: nunca perder documento já recebido. | Teste de excedente. |
| REQ-PAG-005 | **Inadimplência**: período de carência e estados (em dia, em atraso, restrito, suspenso) com mensagens claras; mesmo suspenso, o escritório **mantém direito de exportar seus dados** e o sigilo do cliente continua protegido; a política é jurídica (VER-042). | Teste dos estados; exportação disponível. |
| REQ-PAG-006 | Webhooks do gateway: autenticação conforme o provedor (VER-039), idempotência por evento e conciliação com a assinatura; falha de conciliação gera tarefa ao operador (TLA-OPS-005). | Teste. |
| REQ-PAG-007 | Direitos do plano (limites de usuários, processos, modelos) são **aplicados no servidor**, não só na interface. | Teste de excesso por API. |
| REQ-PAG-008 | **Limites do modelo comercial perante a OAB** (sensível): a plataforma fatura **software e serviços de implantação**; não vincula remuneração ao resultado de causa nem apresenta preço único de tecnologia + serviço jurídico; a nota e os textos comerciais refletem essa separação. Base: Resolução OAB-RJ nº 616/2026 (ad referendum, seccional; [BENCH], **verificar texto oficial e posição do Conselho**, VER-043). | Revisão jurídica dos contratos e das telas de plano (TLA-ADM-015). |
| REQ-PAG-009 | Custos de mensagens da Meta: o contrato define se são repassados, incluídos na franquia ou faturados diretamente pela Meta ao escritório (depende do modelo de conta, VER-007 e VER-003). | Decisão registrada antes do piloto. |

### 8.2 Observação sobre preços de referência

O benchmarking [BENCH] indica entrada de mercado em torno de R$ 209 a R$ 229 por mês para concorrentes, contra R$ 597 a R$ 797 por mês no plano de entrada da spec, com implantação. Esse descompasso é tratado pela hipótese H7 (disposição a pagar); o desenho de billing não pressupõe preço, só franquias e planos configuráveis.

### 8.3 Cobrança de honorários pelo escritório (B2) — fase posterior

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-PAG-010 | Se implementado, cada escritório usa **conta própria** no provedor de cobrança (a plataforma não custodia nem intermedeia o dinheiro). Arquitetura de contas, divisão de pagamentos e responsabilidades: VERIFICAR (VER-044). | Decisão e parecer antes de qualquer código. |
| REQ-PAG-011 | A cobrança ao cliente é apresentada no portal (TLA-CLI-011) com identificação clara do escritório como credor; mensagens de lembrete só por template aprovado (TPL-WA-009). | Revisão de textos. |
| REQ-PAG-012 | Regras éticas e regulatórias sobre honorários, conta e movimentação de valores de clientes: **VERIFICAR** com jurídico antes de modelar (VER-044). | Parecer registrado. |

---

## 9. Matriz de integrações, dependências e fases

### 9.1 Matriz

| Integração | Papel no fluxo da spec | Dependência crítica | Fallback | Fase |
|---|---|---|---|---|
| WhatsApp Cloud API | Notificação ativa, lembretes, upload opcional | Número e conta do escritório; templates aprovados | E-mail, portal, contato manual | F1 (envio) / F2 (upload por conversa) |
| E-mail transacional | Fallback e acesso | Domínio autenticado | Contato manual | F0 |
| Magic link / passo-up | Acesso do cliente ao portal | Decisão D3 | Link por e-mail; upload assistido | F0 |
| Assinatura eletrônica | Consentimentos, procuração, contrato | Parecer jurídico; provedor (VER-028) | Upload do assinado | F1 (D e E) / F3 (A) |
| Calendário | Agenda do advogado | OAuth dos provedores | Feed iCalendar | F1 (feed) / F3 (bidirecional) |
| Tribunais / monitoramento | Candidatos a prazo | Termos e licenças (VER-033 a VER-037) | Entrada manual e encaminhamento | F1 (manual) / F3 (fonte externa) |
| Billing da plataforma | Setup e mensalidade | Escolha de gateway (VER-039) | Cobrança manual por Pix/boleto | F0 (manual) / F2 (automático) |
| Honorários (B2) | Recebimento do escritório | Parecer jurídico (VER-044) | Fora da plataforma | F4 |

### 9.2 Fases (ordem de construção, sem datas)

| Fase | Foco do front e das integrações |
|---|---|
| F0 | Autenticação da equipe, acesso do cliente por link, e-mail, portal mínimo de upload, design system, trilha de auditoria visível |
| F1 | Solicitação documental ponta a ponta, WhatsApp de saída (templates), triagem citada com visão de fonte, validação, feed iCalendar, assinatura D/E, candidatos a prazo manuais |
| F2 | Minuta no .docx do escritório, revisor assistivo, aprovação e exportação controlada, Índice de Preparação, upload por WhatsApp, billing automático, indicadores |
| F3 | Assinatura via provedor, calendário bidirecional, fonte externa de andamentos, e-mail de entrada, pesquisa jurídica (D.4 da spec) |
| F4 | Honorários, multi-unidade, integrações customizadas (Enterprise) |

A ordem pode mudar; o conjunto não encolhe.

---

## 10. Portal do cliente

O portal (spec, módulo C) é um ambiente próprio, responsivo e **mobile-first**, sem cadastro complexo, em que o cliente vê apenas o que o advogado autorizou. Papel no produto: reduzir atendimento manual em rotinas administrativas e transformar a coleta de documentos em fluxo previsível.

### 10.1 Requisitos gerais do portal

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-POR-001 | Entrada em **no máximo dois toques** a partir do link recebido (abrir link, confirmar "Continuar") para o nível 1 (REQ-ACS-002). Sem criação de conta nem senha. | Teste de usabilidade com tarefa cronometrada (EXP-001). |
| REQ-POR-002 | O cliente vê **somente** processos, solicitações, documentos e atualizações autorizados por item. Nada é visível por padrão. | Teste de isolamento (REQ-ACS-009). |
| REQ-POR-003 | **Resultado de IA nunca é exibido ao cliente** como conclusão: classificação, campos extraídos, resumo e minutas são internos. Exceção única: sugestão técnica de legibilidade no ato do envio ("a foto pode estar difícil de ler"), rotulada como sugestão automática e não bloqueante. | Revisão de telas TLA-CLI; teste de API que nenhuma rota de cliente devolve campos extraídos. |
| REQ-POR-004 | Todo conteúdo redigido ou resumido por IA destinado ao cliente (orientação de envio, "tradução" de andamento) só aparece após liberação humana registrada (DEC-INT-007). | Teste: conteúdo não liberado não é servido ao cliente. |
| REQ-POR-005 | **Comprovante de recebimento** após cada envio (código curto, data e hora, número de arquivos), sem dado sensível, reenviável por e-mail. | Tela e mensagem testadas. |
| REQ-POR-006 | O cliente sempre vê o **próximo passo** e o **prazo interno** em linguagem simples ("Envie até [data]"), sem jargão jurídico. | Revisão de textos (seção 15) com leitura por pessoa leiga (EXP-004). |
| REQ-POR-007 | O prazo mostrado ao cliente é sempre **prazo interno do escritório**, rotulado como tal; o portal **não exibe prazo processual** como compromisso do cliente (RI-4). | Teste de rotulagem. |
| REQ-POR-008 | Estado em tempo real quando o advogado valida ou pede reenvio (Realtime), anunciado de forma não intrusiva (REQ-ACC-016). | Teste com dois clientes simulados. |
| REQ-POR-009 | O portal tem identidade visual do escritório (logotipo e nome), dentro de tokens que garantem contraste mínimo (REQ-ACC-004); cores do escritório não substituem cores semânticas. | Teste: logotipo escuro/claro; cor primária reprovada por contraste é bloqueada no onboarding. |
| REQ-POR-010 | Contato humano sempre visível ("Falar com o escritório"), com canais e horário definidos pelo escritório. | Tela TLA-CLI-013. |
| REQ-POR-011 | Cliente pode **revogar** acessos, parar notificações e solicitar seus dados (JRN-POR-009). | Fluxo testado. |
| REQ-POR-012 | Mensagens e telas evitam culpabilização ("você não enviou") e usam voz neutra e cordial. | Revisão de tom. |
| REQ-POR-013 | O portal funciona sem JavaScript pesado em primeira carga: carregamento inicial reduzido ao necessário para as telas de pendência e upload. | Orçamento de peso (seção 10.4). |
| REQ-POR-014 | **Upload assistido**: a equipe anexa arquivo recebido por outro meio (em mãos, e-mail, mensageiro) à solicitação com origem "recebido por atendente" e campo de evidência; o fluxo posterior (triagem, validação) é idêntico. | Teste: documento assistido segue a mesma esteira, rótulo de origem visível ao advogado. |
| REQ-POR-015 | O portal não oferece chat livre nem assistente de IA ao cliente. Comunicação é **estruturada** (perguntas pré-definidas, formulário de contato com a equipe, resposta de lista ou botão). | Ausência de campo de IA conversacional; revisão. Alinhado a RSK-INT-004 e à Recomendação OAB (chatbots não podem exercer atividade privativa; resumo a conferir, VER-030). |

### 10.2 Jornadas

| ID | Jornada | Gatilho | Passos principais | Falhas e saídas |
|---|---|---|---|---|
| JRN-POR-001 | **Primeiro acesso via WhatsApp** | Template TPL-WA-001 | 1. Cliente toca no botão. 2. Página inicial: nome do escritório, "Continuar". 3. Lê os termos curtos e consentimentos pendentes (JRN-POR-005). 4. Vê lista de pendências. | Link expirado: "Peça um novo link" com limite de taxa (REQ-WA-047); número errado: "Não sou eu" (REQ-ACS-008). |
| JRN-POR-002 | **Enviar documentos pelo celular** | Pendência aberta | 1. Escolhe o item. 2. Vê orientação ("o que enviar" e exemplo). 3. Câmera ou arquivo; fotografa cada página; pré-visualiza, gira, reordena, remove. 4. Confirma. 5. Recebe comprovante. | Foto escura ou cortada: sugestão não bloqueante; conexão ruim: envio retomável e rascunho preservado; arquivo muito grande: orientação para reduzir, sem perda de itens. |
| JRN-POR-003 | **Reenvio** | Advogado pede nova versão | 1. Notificação (TPL-WA-003). 2. Vê o motivo em linguagem simples escrito pelo advogado. 3. Envia nova versão (nova versão do documento, preserva a anterior). | Motivo incompreensível: botão "Falar com o escritório". |
| JRN-POR-004 | **Acompanhar** | Retorno ao portal | Passo-up. Vê status de cada documento e atualizações **liberadas**. | Sem atualização: estado vazio explicativo (MSG-031). |
| JRN-POR-005 | **Consentimentos e termos** | Primeiro acesso ou novo termo | Lista curta e separada: (a) mensagens por WhatsApp (opt-in nomeando o escritório); (b) tratamento de dados (LGPD); (c) ciência sobre uso de IA, quando exigida pelo escritório (REQ-SIG-007). Cada item é desmarcado por padrão e pode ser lido por inteiro. | Recusa de (a): segue pelo portal e e-mail; recusa de (b) ou (c) é decisão do escritório e é registrada. |
| JRN-POR-006 | **Assinar** | Pedido de assinatura | Abre o documento, lê, assina no fluxo do provedor ou aceite próprio (seção 5). Recebe cópia. | Falha no provedor: instrução para assinar por outro meio e upload (opção E). |
| JRN-POR-007 | **Acesso por e-mail** | Fallback ou preferência | Mesmo fluxo de 001 com link por e-mail. | Spam: orientar o escritório a pedir reenvio por outro canal. |
| JRN-POR-008 | **Retorno com passo-up** | Cliente volta dias depois | Link ainda válido → código por outro canal → acesso. | Sem acesso ao canal do código: contato com o escritório. |
| JRN-POR-009 | **Direitos e revogação** | Cliente decide | Ver o que o escritório tem disponível no portal, parar WhatsApp, revogar acesso, pedir cópia ou eliminação (encaminhado ao escritório, TLA-ADM-018). | Prazo e resposta são do escritório. Texto jurídico: VER-014. |
| JRN-POR-010 | **Upload assistido** | Cliente sem smartphone, sem e-mail ou sem conectividade | Escritório registra a solicitação, recebe o documento por outro meio, anexa (REQ-POR-014); cliente é informado por canal disponível. | Nenhuma exigência de conta digital do cliente. |
| JRN-POR-011 | **Cobrança de honorários** (F4) | Fatura emitida | Vê valor, vencimento, forma de pagamento; recebe comprovante. | Depende de VER-044. |

### 10.3 Estados

**Solicitação documental (EST-SOL)** — rótulos da equipe e do cliente.

| ID | Estado (equipe) | Rótulo ao cliente | Quem aciona | Observação |
|---|---|---|---|---|
| EST-SOL-001 | Rascunho | (invisível) | Advogado/apoio | Edição livre. |
| EST-SOL-002 | Enviada | "Aguardando seu envio" | Humano (clique em Enviar) | Dispara notificação conforme canal. |
| EST-SOL-003 | Em andamento | "Você enviou parte dos itens" | Sistema, a partir de envios | |
| EST-SOL-004 | Em análise | "Recebemos tudo. O escritório está conferindo" | Sistema (todos os itens com arquivo) | |
| EST-SOL-005 | Reenvio solicitado | "Precisamos de uma nova versão de algum item" | Advogado | Ao menos um documento em reenvio. |
| EST-SOL-006 | Concluída | "Tudo certo por enquanto" | Advogado (ou regra: todos aprovados, com confirmação humana) | Dispara recálculo do índice. |
| EST-SOL-007 | Vencida (prazo interno) | "O prazo combinado passou. Você ainda pode enviar" | Sistema (cron, prazo interno) | **Não bloqueia envio**; gera alerta à equipe. |
| EST-SOL-008 | Cancelada | "Solicitação encerrada pelo escritório" | Advogado | Mantém histórico. |

**Documento (EST-DOC)** — da perspectiva da equipe; o cliente vê um subconjunto.

| ID | Estado | Rótulo ao cliente | Quem aciona |
|---|---|---|---|
| EST-DOC-001 | Pendente | "A enviar" | Sistema |
| EST-DOC-002 | Recebido, em verificação técnica (antivírus, tipo, legibilidade) | "Recebido" | Sistema |
| EST-DOC-003 | Falha técnica (arquivo corrompido, protegido por senha, não permitido) | "Não conseguimos abrir este arquivo. Envie novamente" | Sistema |
| EST-DOC-004 | Triagem por IA concluída, aguardando conferência | "Em conferência pelo escritório" | Sistema (IA só sugere) |
| EST-DOC-005 | Não classificado (WhatsApp sem contexto) | (invisível ao cliente até classificar) | Sistema |
| EST-DOC-006 | Aprovado | "Aprovado" | **Advogado** (humano) |
| EST-DOC-007 | Reenvio solicitado (com justificativa) | "Precisa de nova versão" + motivo | **Advogado** |
| EST-DOC-008 | Superado (nova versão enviada) | (histórico) | Sistema |

Não existe estado "aprovado pela IA" (RI-1). O estado EST-DOC-006 só é alcançável por usuário humano autenticado com permissão.

**Minuta (EST-MIN)** — apenas equipe.

| ID | Estado | Entrada | Saída |
|---|---|---|---|
| EST-MIN-001 | Gerada pela IA (não revisada) | Motor de geração | Advogado abre; cria tarefa de revisão (spec 4.2) |
| EST-MIN-002 | Em revisão | Advogado edita; solicita ajustes pontuais | Revisor assistivo; aprovação ou rejeição |
| EST-MIN-003 | Revisor assistivo executado (achados listados) | Pedido do advogado ou automático antes da aprovação | Achados tratados, justificados ou dispensados |
| EST-MIN-004 | **Aprovada (versão vN)** | **Advogado**, com registro de usuário, data e hora (spec 3.3) | Exportação liberada |
| EST-MIN-005 | Rejeitada | Advogado | Nova geração com novos parâmetros |
| EST-MIN-006 | Exportada | Advogado, a partir da versão aprovada | (ato independente de protocolo fora da plataforma) |
| EST-MIN-007 | Superada | Qualquer nova versão após a aprovada | Nova aprovação necessária; **exportação da anterior continua possível apenas como "versão aprovada anterior", rotulada** (REQ-UX-024) |

### 10.4 Mobile-first, desempenho e upload

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-POR-016 | Projeto parte de **tela de 320 px de largura**, coluna única, ação primária fixa na base, alvo de toque mínimo de 44 px (referência WCAG 2.5.5, AAA; o mínimo de AA em 2.5.8 é 24 px). | Revisão de layout em 320 px sem rolagem horizontal (REQ-ACC-007). |
| REQ-POR-017 | Compatibilidade mínima: navegadores móveis atuais do iOS e do Android, incluindo navegador embutido do aplicativo que abrir o link (VER-046). | Matriz de dispositivos testada em aparelhos reais de baixo custo. |
| REQ-POR-018 | Captura por câmera e escolha de arquivo usam controle de arquivo nativo do navegador (atributo de captura de câmera do HTML), sem biblioteca de câmera proprietária. | Teste em iOS e Android. |
| REQ-POR-019 | Formatos aceitos: PDF, JPEG e PNG; imagens de iPhone em formato HEIC são aceitas e **convertidas no servidor** se o navegador as enviar nesse formato (VER-047). Limites de tamanho por arquivo e por envio são parâmetros por plano. | Teste de HEIC e de limite. |
| REQ-POR-020 | **Compressão no cliente** com piso de qualidade: reduz peso sem cair abaixo da resolução necessária ao OCR, calibrada em EXP-003; o original é enviado se o piso não puder ser mantido. | Experimento de legibilidade documentado. |
| REQ-POR-021 | **Envio retomável**: queda de conexão não perde o progresso; o Storage do Supabase tem protocolo de envio retomável cuja adequação e limites são VERIFICAR (VER-045). Até confirmação, implementar divisão em partes própria atrás de porta. | Teste com corte de rede no meio do envio. |
| REQ-POR-022 | Rascunho de envio (arquivos escolhidos, ordem, rótulos) é preservado local e remotamente até a confirmação. | Teste de recarga de página. |
| REQ-POR-023 | Verificações locais rápidas e **apenas consultivas**: tamanho, orientação, nitidez estimada, página muito escura. Jamais impedem o envio. | Teste. |
| REQ-POR-024 | Montagem de várias imagens em um documento mantém a **ordem confirmada pelo cliente** (REQ-WA-037); a paginação é a usada nas citações (RI-2) e é imutável após o envio. | Teste de citação após reordenação (nova versão). |
| REQ-POR-025 | Orçamento de desempenho inicial (**valor-proposta**): carregamento utilizável em rede móvel lenta; metas de LCP, INP e CLS nas faixas "boas" publicadas pelo Google (referência pública, vigência VER-048) medidas em aparelho real de baixa capacidade; peso inicial do portal definido e monitorado em CI. | Relatório de desempenho em CI. |
| REQ-POR-026 | Sem dependência de aplicativo nativo; instalação como PWA é opcional e não essencial (VER-049 sobre comportamento no iOS). | Funcional sem instalação. |

### 10.5 Linguagem

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-POR-027 | Textos do cliente em português do Brasil, frases curtas, sem latinismos e siglas sem explicação; nível de leitura-alvo acessível a quem tem ensino fundamental (**valor-proposta**), validado por teste com leitores (EXP-004). | Teste de compreensão. |
| REQ-POR-028 | Datas por extenso e com dia da semana ("terça-feira, 12 de março"); valores em R$ com formatação brasileira. | Revisão. |
| REQ-POR-029 | Todas as cadeias de texto externalizadas (preparadas para outros idiomas); nenhum texto em imagem. | Lint de i18n no CI. |

---

## 11. Especificação de UX — princípios, papéis e mapa de telas

### 11.1 Princípios de design

| ID | Princípio | Regra verificável |
|---|---|---|
| REQ-UX-001 | **Alto contraste** | Contraste de texto e de componentes igual ou superior ao exigido pela WCAG 2.2 AA em **todos** os temas (tokens da seção 13 já calculados); tema de alto contraste adicional. |
| REQ-UX-002 | **Minimalista** | Uma ação primária por tela ou por bloco; sem elementos decorativos; no portal, nada além de pendências, upload e status. |
| REQ-UX-003 | **Funcional e denso onde importa** | Telas de equipe usam leitura densa (spec 7.1: UI "otimizada para leitura densa"); densidade ajustável (confortável/compacta) sem reduzir alvo de toque abaixo de 24 px. |
| REQ-UX-004 | **Estado, responsável e próximo passo sempre visíveis** | Todo objeto (processo, solicitação, documento, minuta) mostra estado, responsável e próximo passo. |
| REQ-UX-005 | **Origem sempre visível** | Todo conteúdo ou dado gerado por IA ou OCR leva selo de origem (CMP-006) e todo dado extraído leva chip de fonte (CMP-001). |
| REQ-UX-006 | **A IA nunca aprova** | Não existe controle de aprovação acionável por IA. Rótulos usam "sugestão". Os botões de aprovação só existem para papéis humanos com permissão e exigem reautenticação leve (REQ-FLX-003). |
| REQ-UX-007 | **Ato jurídico exige confirmação com consequência** | Aprovação, rejeição, exportação, liberação ao cliente, confirmação de prazo: diálogo que descreve o que acontece e o que fica registrado. |
| REQ-UX-008 | **Cor nunca é o único sinal** | Estado = ícone + texto + cor (CMP-004). |
| REQ-UX-009 | **Prazos segregados** | Prazo INTERNO e prazo PROCESSUAL têm componentes, rótulos e ícones diferentes em toda a UI (CMP-010). Prazo processual só aparece como **confirmado** ou **candidato a confirmar**. |
| REQ-UX-010 | **Índice de Preparação com nota fixa** | Onde o índice aparece, a nota "mede etapas operacionais concluídas, não mérito nem chance de êxito" é visível ou acessível por rótulo de ajuda (MSG-060). |
| REQ-UX-011 | **Erros úteis e trabalho preservado** | Mensagem diz o que houve, o que fazer, e nenhuma edição é perdida em erro de rede ou sessão. |
| REQ-UX-012 | **Sem ação otimista em ato jurídico** | Aprovação, liberação e exportação só mostram sucesso após confirmação do servidor e exibem o recibo (versão, hash, usuário, hora). |
| REQ-UX-013 | **Teclado em primeiro lugar na equipe** | Todas as funções por teclado; atalhos de tecla única só com opção de desligar ou remapear (WCAG 2.1.4). |
| REQ-UX-014 | **Contexto persistente do processo** | Cabeçalho do workspace fixo: cliente, número do processo, responsável, estado, Índice de Preparação. |
| REQ-UX-015 | **Atualização em tempo real sem roubar foco** | Mudanças via Realtime são sinalizadas por indicador discreto e região de status; nunca movem o foco nem reordenam listas sob o cursor. |
| REQ-UX-016 | **Concorrência explícita** | Quando outro usuário edita a mesma minuta ou documento, a UI informa e impede sobrescrita silenciosa (controle de versão otimista). |
| REQ-UX-017 | **Dado pessoal sensível mascarado por padrão** em listas (ex.: CPF parcial) e completo em detalhe; revelação de campos configurados como sensíveis é registrada em auditoria (**proposta**; categorias definidas por jurídico). | Teste de mascaramento. |
| REQ-UX-018 | **Vocabulário único**: o glossário de rótulos da interface (seção 15.1) é fonte única; termos como "aprovado", "validado", "conferido" têm significado distinto e não intercambiável (seção 15.1). | Lint de texto contra glossário. |
| REQ-UX-019 | **Movimento mínimo**: transições curtas e opcionais; respeita preferência do sistema por movimento reduzido. | Teste com preferência ativada. |
| REQ-UX-020 | **Mobile-first no portal; desktop-first com adaptação a tablet na equipe**; a visão de fonte funciona em tela pequena (REQ-FNT-012). | Matriz de telas. |
| REQ-UX-021 | **Identidade do escritório** no portal e nos documentos; a plataforma permanece discreta. | Revisão visual. |
| REQ-UX-022 | **Tema claro, escuro e alto contraste**; a escolha respeita o sistema e é lembrada. | Teste dos três temas com a mesma bateria de contraste. |
| REQ-UX-023 | **Sem texto promocional** em telas de operação; nenhuma "gamificação" de produtividade que exponha indivíduos sem política do escritório (indicadores de equipe: TLA-ADM-008). | Revisão de produto. |
| REQ-UX-024 | **Versão aprovada anterior sempre rotulada**: ao existir versão mais recente não aprovada, a exportação da aprovada é oferecida com aviso explícito de qual versão é. | Teste do aviso. |

### 11.2 Papéis (para o mapa de telas)

| Papel | Descrição | Aprova minuta? | Valida documento? | Origem |
|---|---|---|---|---|
| PAP-ADM | Administrador do escritório (sócio ou gestor) | Só se também for advogado com a permissão | Configurável | spec: Ambiente Administração |
| PAP-ADV | Advogado responsável | **Sim** | **Sim** | spec: Ambiente Advogado |
| PAP-APO | Apoio (estagiário, assistente, administrativo) | **Não** | **Configurável** (padrão: não) | Proposta; a spec fala em "colaboradores" |
| PAP-CLI | Cliente (portal) | Não | Não | spec: Ambiente Cliente |
| PAP-OPS | Operador da plataforma (implantação e suporte) | Não | Não | Spec 6: implantação assistida |

Regra: papel PAP-OPS **não acessa conteúdo de clientes** por padrão; acesso emergencial é auditado e visível ao escritório (TLA-OPS-002). A diferença entre PAP-ADM e PAP-ADV e a matriz fina de permissões são do documento de segurança/arquitetura (VER-050).

### 11.3 Mapa de telas por papel

Nomenclatura: todas as telas existem nos estados da seção 14. "Sim" em F = fase de entrega (seção 9.2).

**Administração (PAP-ADM)**

| ID | Tela | Conteúdo essencial | Fase |
|---|---|---|---|
| TLA-ADM-001 | Dashboard geral | Alertas prioritários, processos aguardando documentos, minutas aguardando aprovação, tarefas atrasadas, status das carteiras | F1 |
| TLA-ADM-002 | Usuários e permissões | Cadastro, papéis, matriz de permissões, convites | F0 |
| TLA-ADM-003 | Clientes | Carteira, histórico de atendimentos, consentimentos de canal | F1 |
| TLA-ADM-004 | Processos (visão global) | Ativos, novos, encerrados; filtros por status, advogado, especialidade, cliente, preparação | F1 |
| TLA-ADM-005 | Distribuição de demandas | Atribuir e redistribuir responsáveis; processos sem responsável | F1 |
| TLA-ADM-006 | Gestão de tarefas | Pendentes, em andamento, concluídas e atrasadas por responsável | F1 |
| TLA-ADM-007 | Prazos | Duas listas segregadas: INTERNOS e PROCESSUAIS (somente confirmados e candidatos) | F1 |
| TLA-ADM-008 | Indicadores e Índice de Preparação | Volume por advogado, tempo médio entre etapas, preparação por processo; política de exibição individual definida pelo escritório | F2 |
| TLA-ADM-009 | Auditoria | Trilha imutável filtrável (usuário, objeto, ação, período), exportação | F0 |
| TLA-ADM-010 | Especialidades, fluxos e checklists | Biblioteca de fluxos por especialidade; etapas que exigem aprovação formal | F1 |
| TLA-ADM-011 | Biblioteca de modelos | Upload de .docx, variáveis, versão, homologação, vínculo a área e demanda | F2 |
| TLA-ADM-012 | Política de IA, termos e consentimentos | Textos do termo de ciência, quais documentos o cliente precisa aceitar, política de uso de IA do escritório | F1 |
| TLA-ADM-013 | Integrações | WhatsApp (estado, qualidade, limite, upload por conversa), e-mail, calendário, assinatura, fonte processual | F1 |
| TLA-ADM-014 | Templates de mensagem | Catálogo, estado por template, categoria, histórico de versões | F1 |
| TLA-ADM-015 | Plano, consumo e cobrança | Franquias, consumo, pacotes, faturas, limites | F2 |
| TLA-ADM-016 | Onboarding guiado | Identidade visual, especialidades, usuários, permissões, importação de modelos, conexão do WhatsApp, primeiro cliente e processo piloto (spec 5.1) | F0 |
| TLA-ADM-017 | Configuração do escritório | Dados cadastrais, horário comercial (janela de lembretes), canais de contato exibidos ao cliente | F0 |
| TLA-ADM-018 | Privacidade e solicitações de titulares | Fila de pedidos de acesso, correção, eliminação; retenção; exportação | F2 |

**Advogado e apoio (PAP-ADV; PAP-APO com restrições)**

| ID | Tela | Conteúdo essencial | Fase |
|---|---|---|---|
| TLA-ADV-001 | Minha carteira | Lista priorizada, estado, preparação, pendências | F1 |
| TLA-ADV-002 | Central de tarefas | Revisões, pendências e prazos internos vinculados | F1 |
| TLA-ADV-003 | **Workspace do processo** | Cabeçalho persistente (REQ-UX-014) e abas: Visão geral · Documentos · Solicitações · Análise (triagem citada) · Resumo · Minutas · Prazos · Comunicação · Histórico e auditoria | F1 |
| TLA-ADV-004 | **Visualizador de documento com visão de fonte** | Página do documento, destaque da região, painel de dados extraídos (seção 16) | F1 |
| TLA-ADV-005 | Fila de aprovações | Documentos aguardando conferência e minutas aguardando aprovação, por urgência | F1 (docs) / F2 (minutas) |
| TLA-ADV-006 | Editor jurídico e comparador de versões | Edição em formato fiel ao .docx, marcas de origem de variáveis, diferenças entre versões, solicitação de ajuste pontual à IA | F2 |
| TLA-ADV-007 | Biblioteca de modelos (consulta) | Modelos homologados disponíveis, filtrados por área e demanda | F2 |
| TLA-ADV-008 | Agenda | Audiências, prazos internos e processuais confirmados | F1 |
| TLA-ADV-009 | Comunicação | Caixa unificada de WhatsApp e e-mail por cliente, histórico de solicitações | F1 |
| TLA-ADV-010 | Nova solicitação documental (assistente) | Escolha de checklist, itens, prazo interno, prévia da mensagem e da orientação, envio | F1 |
| TLA-ADV-011 | Caixa de candidatos a prazo | Andamentos e intimações recebidos por qualquer fonte, para confirmar, ajustar ou descartar | F1 |
| TLA-ADV-012 | Caixa de não classificados | Arquivos e mensagens sem vínculo seguro a processo, para classificar | F2 |
| TLA-ADV-013 | Triagem citada (visão de dossiê de campos) | Tabela de dados extraídos por documento com fonte, confiança e estado de conferência; inconsistências entre arquivos | F1 |
| TLA-ADV-014 | Revisor assistivo (painel de achados) | Contradições, divergências com anexos, campos vazios, documentos ausentes, referências sem fonte, cada um com link para a página | F2 |
| TLA-ADV-015 | Exportações | Versões aprovadas e exportadas, hashes, quem exportou | F2 |

**Cliente (PAP-CLI)**

| ID | Tela | Conteúdo essencial | Fase |
|---|---|---|---|
| TLA-CLI-001 | Entrada | Nome do escritório, "Continuar", ajuda, "Não sou eu" | F0 |
| TLA-CLI-002 | Início (pendências) | Lista de pendências com prazo interno e próximo passo | F0 |
| TLA-CLI-003 | Detalhe da solicitação | Itens, orientação, estado de cada um | F0 |
| TLA-CLI-004 | Enviar documentos | Câmera/arquivo, pré-visualização, ordenar, remover, progresso | F0 |
| TLA-CLI-005 | Revisar e confirmar envio | Resumo e comprovante | F0 |
| TLA-CLI-006 | Meus documentos e status | Enviados, aprovados, reenvio | F1 |
| TLA-CLI-007 | Atualizações | Somente conteúdo liberado pelo advogado | F1 |
| TLA-CLI-008 | Contato com o escritório | Formulário estruturado e canais | F1 |
| TLA-CLI-009 | Termos e consentimentos | Opt-in WhatsApp, LGPD, ciência de IA | F1 |
| TLA-CLI-010 | Assinaturas | Documentos a assinar e assinados | F1 |
| TLA-CLI-011 | Cobranças | Fatura de honorários | F4 |
| TLA-CLI-012 | Privacidade e meus dados | Revogar, parar mensagens, pedir cópia ou eliminação | F2 |
| TLA-CLI-013 | Ajuda e contato | Perguntas frequentes, canais, horário | F0 |
| TLA-CLI-014 | Verificação de acesso (passo-up) | Código, reenvio, alternativa | F0 |

**Operador da plataforma (PAP-OPS)**

| ID | Tela | Conteúdo | Fase |
|---|---|---|---|
| TLA-OPS-001 | Console de tenants | Estado, plano, saúde; **sem conteúdo de clientes** | F1 |
| TLA-OPS-002 | Acesso emergencial auditado | Justificativa obrigatória, tempo limitado, notificação ao escritório, trilha | F1 |
| TLA-OPS-003 | Monitoramento de integrações e filas | Backlog de caixa de entrada, rejeição de assinatura, atrasos, falhas por tenant | F1 |
| TLA-OPS-004 | Templates da Meta por tenant | Estado de submissão e categoria | F1 |
| TLA-OPS-005 | Faturamento da plataforma | Assinaturas, inadimplência, conciliação | F2 |
| TLA-OPS-006 | Checklist de implantação e go-live | Roteiro de 14 a 21 dias (spec 6.1) com itens e responsáveis | F1 |

---

## 12. Fluxos críticos (Mermaid)

### 12.1 FLX-001 — Fluxo ponta a ponta: solicitação, upload, triagem citada, validação, minuta, aprovação, exportação

```mermaid
flowchart TD
    subgraph ADV["Advogado ou apoio"]
        A1["Cria solicitação: checklist e prazo interno"]
        A2["Revisa a prévia da orientação e envia"]
        A7["Confere dados na visão de fonte"]
        A8{"Aprovar documento?"}
        A10["Escolhe modelo homologado e parâmetros"]
        A12["Edita, compara versões, trata achados"]
        A13{"Aprovar versão vN?"}
        A15["Exporta PDF e DOCX da versão aprovada"]
        A16["Protocolo externo, ação independente fora da plataforma"]
    end
    subgraph SIS["Sistema determinístico"]
        S1["Envia template WhatsApp ou e-mail com link"]
        S5["Antivírus, tipo, legibilidade, OCR"]
        S9["Recalcula Índice de Preparação"]
        S14["Registra aprovação: usuário, data, hora, hash"]
    end
    subgraph IA["IA - apenas sugere"]
        I0["Redige rascunho da orientação ao cliente"]
        I6["Classifica e extrai dados com documento e página"]
        I11["Gera minuta no .docx e Revisor assistivo"]
    end
    subgraph CLI["Cliente"]
        C3["Abre link e confirma acesso"]
        C4["Envia fotos ou PDFs pelo celular"]
        C4b["Reenvia nova versão"]
    end

    A1 --> I0 --> A2 --> S1 --> C3 --> C4 --> S5 --> I6 --> A7 --> A8
    A8 -- "Não, pedir reenvio com justificativa" --> S1b["Notifica pedido de reenvio"] --> C4b --> S5
    A8 -- "Sim" --> S9 --> A10 --> I11 --> A12 --> A13
    A13 -- "Não, rejeitar ou ajustar" --> A12
    A13 -- "Sim" --> S14 --> A15 --> A16
    A15 -. "Edição posterior cria nova versão e invalida exportação" .-> A12
```

Pontos de trava técnica nesse fluxo: o único caminho para `S14` passa por `A13` (humano); `A15` só existe a partir de `S14` e entrega o arquivo idêntico ao hash aprovado (RI-3); nenhum nó de IA ou de sistema chega a `A8`, `A13` ou `A16` (RI-1).

| ID | Requisito de fluxo | Critério de aceite |
|---|---|---|
| REQ-FLX-001 | O assistente de solicitação mostra **prévia** exata do que o cliente receberá (mensagem e orientação) antes de enviar; enviar é clique humano. | Teste de UI. |
| REQ-FLX-002 | A conferência (A7) só permite "Aprovar documento" depois de o advogado ter aberto a visão de fonte de **cada campo marcado como obrigatório** no checklist, **ou** registrar justificativa de dispensa. (Regra configurável; objetiva reduzir aprovação por inércia.) | Teste: aprovar sem abrir fontes obrigatórias exige justificativa. |
| REQ-FLX-003 | Aprovar versão vN (A13) exige: (a) papel com permissão, (b) reautenticação leve (por exemplo, confirmação por código ou senha; mecanismo do Arquiteto), (c) leitura do resumo do que está sendo aprovado (versão, hash curto, achados pendentes do revisor), (d) clique em botão rotulado com a versão. | Teste de UI e de API (sem sessão reautenticada a API recusa). |
| REQ-FLX-004 | Achados do revisor assistivo não tratados **não impedem** a aprovação, mas ficam listados no recibo da aprovação com a decisão do advogado (tratado, dispensado com justificativa, ignorado). A revisão é assistiva (spec D.5). | Recibo contém a lista. |
| REQ-FLX-005 | Após aprovação, qualquer alteração cria nova versão em estado EST-MIN-002; exportação da versão aprovada anterior é possível com aviso (REQ-UX-024). | Teste. |
| REQ-FLX-006 | O Índice de Preparação é recalculado por evento (documento aprovado, minuta aprovada) e mostra qual etapa mudou. | Teste. |

### 12.2 FLX-002 — Sequência: notificação, acesso e upload

```mermaid
sequenceDiagram
    autonumber
    actor ADV as Advogado
    participant PLT as Plataforma
    participant WA as WhatsApp Cloud API
    actor CLI as Cliente
    participant POR as Portal
    participant WRK as Worker OCR e IA

    ADV->>PLT: Envia solicitação documental
    PLT->>PLT: Política de envio: opt-in, janela, categoria, horário, frequência
    PLT->>WA: Template solicitação_documentos com botão de acesso
    WA-->>PLT: Status: enviada, entregue ou falha
    alt Falha ou sem interação no prazo
        PLT->>CLI: E-mail com link de acesso
    end
    CLI->>POR: Abre link e toca em Continuar
    POR->>POR: Resgate do link, nível 1
    CLI->>POR: Envia arquivos
    POR->>PLT: Arquivo grava em tenant e processo
    PLT->>WRK: Fila: antivírus, OCR, legibilidade, extração com página
    WRK-->>PLT: Resultado com citações documento e página
    PLT-->>ADV: Documento aguardando conferência
    PLT-->>CLI: Status: recebido, em conferência
```

### 12.3 FLX-003 — Estados do documento

```mermaid
stateDiagram-v2
    [*] --> Pendente
    Pendente --> Recebido: cliente ou atendente envia
    Recebido --> FalhaTecnica: arquivo invalido, protegido ou malicioso
    FalhaTecnica --> Pendente: reenvio solicitado
    Recebido --> AguardandoConferencia: triagem concluida
    AguardandoConferencia --> Aprovado: advogado aprova
    AguardandoConferencia --> ReenvioSolicitado: advogado pede nova versão com justificativa
    ReenvioSolicitado --> Recebido: nova versão enviada
    Aprovado --> [*]
    note right of AguardandoConferencia
        A IA so sugere. Transições para Aprovado
        e ReenvioSolicitado exigem usuário humano.
    end note
```

### 12.4 FLX-004 — Estados da minuta

```mermaid
stateDiagram-v2
    [*] --> GeradaPelaIA
    GeradaPelaIA --> EmRevisao: advogado abre
    EmRevisao --> EmRevisao: edita ou pede ajuste pontual
    EmRevisao --> RevisorExecutado: revisor assistivo
    RevisorExecutado --> EmRevisao: trata achados
    RevisorExecutado --> Aprovada: advogado aprova versão vN
    EmRevisao --> Rejeitada: advogado rejeita
    Rejeitada --> GeradaPelaIA: nova geração
    Aprovada --> Exportada: advogado exporta
    Aprovada --> EmRevisao: nova edicao cria vN +1
    Exportada --> EmRevisao: nova edicao cria vN +1
    Aprovada --> Superada: nova versão criada
    Exportada --> Superada: nova versão criada
```

### 12.5 FLX-005 — Política de envio e fallback

```mermaid
flowchart TD
    G["Gatilho: solicitação, lembrete, reenvio, atualização"] --> P{"Opt-in valido?"}
    P -- "Não" --> E1["Canal alternativo: e-mail ou tarefa manual"]
    P -- "Sim" --> J{"Janela de 24 h aberta?"}
    J -- "Sim" --> M["Mensagem determinística ou template"]
    J -- "Não" --> T["Template aprovado da categoria prevista"]
    T --> Q{"Dentro de limite, horário e frequência?"}
    M --> Q
    Q -- "Não" --> F["Enfileira e adia"]
    Q -- "Sim" --> X["Envia"]
    X --> S{"Status final"}
    S -- "Entregue" --> W["Aguarda interação até o prazo"]
    S -- "Falha permanente" --> E2["E-mail com link"]
    W -- "Sem interação" --> E2
    E2 --> B{"E-mail entregue?"}
    B -- "Não" --> H["Tarefa de contato manual para o apoio"]
    B -- "Sim" --> Z["Registra na linha do tempo"]
```

### 12.6 FLX-006 — Candidatos a prazo (prazo processual sempre humano)

```mermaid
flowchart LR
    F1["Entrada manual"] --> C["Caixa de candidatos"]
    F2["E-mail encaminhado"] --> C
    F3["Fonte externa futura"] --> C
    C --> R{"Advogado decide"}
    R -- "Confirma com termo inicial e prazo" --> K["Prazo processual CONFIRMADO + lembretes + agenda"]
    R -- "Ajusta" --> C
    R -- "Descarta com motivo" --> D["Registrado na auditoria"]
    K --> L["Auditoria: usuário, data, hora"]
```

### 12.7 FLX-007 — Acesso do cliente em dois níveis

```mermaid
flowchart TD
    L["Link recebido"] --> O["Página inicial sem consumir o link"]
    O --> Q{"Toca em Continuar?"}
    Q -- "Sim" --> N1["Nível 1: ver título e enviar arquivos"]
    N1 --> V{"Quer ver documentos, assinar ou exercer direitos?"}
    V -- "Sim" --> OTP["Passo-up: código por outro canal"]
    OTP --> OK{"Codigo correto?"}
    OK -- "Sim" --> N2["Nível 2"]
    OK -- "Não, tentativas esgotadas" --> BL["Bloqueio temporário e aviso ao escritório"]
    Q -- "Não é meu" --> NS["Revoga link e notifica escritório"]
```

### 12.8 FLX-008 — Visão de fonte (interação)

```mermaid
flowchart LR
    CH["Chip de citação: Doc, página"] --> OP["Abre painel de fonte"]
    OP --> LD{"Página e região disponíveis?"}
    LD -- "Sim" --> HL["Mostra página com região destacada e texto original"]
    LD -- "Só a página" --> PG["Mostra página com aviso: localização aproximada"]
    LD -- "Não" --> ER["Erro: fonte indisponível, ação: reprocessar ou abrir documento"]
    HL --> AC{"Acao do advogado"}
    PG --> AC
    AC -- "Conferido" --> CF["Estado: conferido por usuário, data, hora"]
    AC -- "Corrigir valor" --> CR["Nova versão do dado, original preservado"]
    AC -- "Sinalizar erro de leitura" --> SR["Marca para reprocessamento e revisão"]
```

---

## 13. Design system: tokens-base e componentes

Base: Tailwind CSS + shadcn/ui (stack da spec). Os tokens abaixo seguem os nomes de variáveis do shadcn/ui (`--background`, `--foreground`, `--muted`, `--primary`, `--destructive`, `--border`, `--ring`, `--radius`); o formato dos valores (hex, HSL, OKLCH) deve seguir a versão do shadcn/ui adotada (VER-054). Os contrastes foram **calculados nesta sessão** com a fórmula de luminância relativa da WCAG 2.x; recalcular ao ajustar qualquer cor.

### 13.1 Tokens de cor

Requisitos de referência: texto normal 4,5:1; texto grande 3:1; componentes de interface, ícones informativos e indicadores de foco 3:1 contra o fundo adjacente (WCAG 1.4.3 e 1.4.11).

| ID | Token | Tema claro | Contraste medido | Uso |
|---|---|---|---|---|
| TKN-001 | `--background` | `#FFFFFF` | — | Fundo principal |
| TKN-002 | `--foreground` | `#0B1220` | 18,72:1 sobre `#FFFFFF` | Texto principal |
| TKN-003 | `--muted` (superfície) | `#F4F6F8` | — | Superfícies, cabeçalhos de tabela |
| TKN-004 | `--muted-foreground` | `#364152` | 10,32:1 sobre branco; 9,53:1 sobre superfície | Texto secundário (nunca abaixo disto; nada de cinza claro) |
| TKN-005 | `--text-3` | `#4B5565` | 7,54:1 sobre branco | Legendas |
| TKN-006 | `--border` (borda de controle) | `#6B7686` | 4,60:1 sobre branco; 4,25:1 sobre superfície | Borda de campos, botões secundários, cartões interativos (mínimo 3:1 cumprido) |
| TKN-007 | `--separator` | `#D5DAE1` | **abaixo de 3:1; somente decorativo** | Divisórias que não são necessárias para identificar um controle |
| TKN-008 | `--primary` | `#0A4BC4` | 7,46:1 sobre branco | Ação primária, links |
| TKN-009 | `--primary-foreground` | `#FFFFFF` | 7,46:1 sobre `--primary` | Texto em botão primário |
| TKN-010 | `--ring` (anel de foco) | `#0A4BC4` | 7,46:1 sobre branco; 6,88:1 sobre superfície | Foco visível: 2 px + deslocamento de 2 px |
| TKN-011 | `--success` / fundo | `#0B6B3A` / `#E7F5EC` | 6,61:1 sobre branco; 5,87:1 sobre o fundo | Aprovado, conferido |
| TKN-012 | `--warning` / fundo | `#7A4300` / `#FFF3DC` | 7,98:1 sobre branco; 7,26:1 sobre o fundo | Atenção, reenvio, divergência |
| TKN-013 | `--destructive` / fundo | `#B3261E` / `#FDECEA` | 6,54:1 sobre branco; 5,72:1 sobre o fundo | Erro, rejeição, ação destrutiva |
| TKN-014 | `--info` / fundo | `#0B5A7A` / `#E6F3F9` | 6,73:1 sobre o fundo | Informação neutra |
| TKN-015 | `--source-fill` / `--source-stroke` / `--source-text` | `#FFE08A` / `#7A4300` / `#1F1300` | texto 14,14:1 sobre o preenchimento; contorno 6,19:1 sobre o preenchimento e 7,98:1 sobre branco | Destaque da **região de origem** na visão de fonte; sempre contorno + preenchimento + marcador numerado (nunca só cor) |

| ID | Tema | Valores-chave e contrastes medidos |
|---|---|---|
| TKN-016 | **Alto contraste** (claro) | Texto `#000000` sobre `#FFFFFF` (21:1); primária `#0036A3` (10,21:1); borda `#3B4350` (9,98:1); erro `#8F1610` (9,17:1); sucesso `#064D29` (9,99:1). Mantém todos os estados; adiciona contorno de 2 px nos controles e remove sombras translúcidas. |
| TKN-017 | **Escuro** | Fundo `#0E141C`; texto `#F2F5F9` (16,91:1); primária `#8DB4FF` (8,90:1); borda `#8793A6` (5,95:1). Os demais tokens semânticos precisam ser recalculados (pendente no design). |
| TKN-018 | **Cores do escritório** | Aceitas apenas como acento de marca (logotipo, faixa de cabeçalho); a cor escolhida é testada no onboarding contra TKN-001 (texto sobre a cor ≥ 4,5:1 ou uso restrito a elementos decorativos). Cores de estado (sucesso, alerta, erro) **não** são personalizáveis. |

Compatibilidade com o modo de cores forçadas do sistema (Windows "alto contraste"): componentes usam cores de sistema quando ativado (REQ-ACC-026).

### 13.2 Tipografia, espaço, forma e movimento

| ID | Token | Valor-proposta | Regra |
|---|---|---|---|
| TKN-020 | Família | Fonte sem serifa de alta legibilidade, **autohospedada** ou pilha do sistema; sem CDN de terceiros (privacidade e desempenho). Escolha final de design. | Numerais tabulares em tabelas; fonte monoespaçada para hashes e identificadores. |
| TKN-021 | Escala | 12 (apenas rótulos auxiliares) · 14 (equipe, densidade compacta) · 16 (base) · 18 (**portal, corpo**) · 20 · 24 · 30 px | Portal: corpo 18 px; equipe: corpo de 14 a 16 px; nunca abaixo de 12 px; tudo em unidades relativas que escalam com o zoom do navegador. |
| TKN-022 | Entrelinha e medida | 1,5 no corpo; 1,25 em títulos; largura de leitura até 75 caracteres no portal | |
| TKN-023 | Peso | 400 e 600 (sem pesos finos) | |
| TKN-024 | Espaçamento | Base de 4 px (escala 4, 8, 12, 16, 24, 32, 48) | |
| TKN-025 | Alvo mínimo | Portal ≥ 44 × 44 px; equipe ≥ 32 px de altura de controle; **nunca** abaixo de 24 × 24 px (REQ-ACC-006) | |
| TKN-026 | Raio | 6 px (controles), 8 px (cartões) | Forma funcional, sem efeitos decorativos |
| TKN-027 | Foco | Anel de 2 px + deslocamento de 2 px, cor `--ring` | Não coberto por barras fixas (`scroll-padding`) |
| TKN-028 | Movimento | 0 ms, 120 ms e 200 ms; com preferência por movimento reduzido, 0 ms | |
| TKN-029 | Breakpoints | Projeto a partir de 320 px; 640, 768, 1024 e 1280 px | Os valores coincidem com os padrões do Tailwind, a conferir na versão adotada |
| TKN-030 | Camadas | Conteúdo, cabeçalho fixo, painel lateral, diálogo, notificação | Diálogo sempre acima do painel de fonte |
| TKN-031 | Layout da equipe | Navegação lateral recolhível de largura fixa; workspace com **painel de fonte** redimensionável à direita | Painel nunca cobre o item em foco |

Trecho ilustrativo (valores a serem validados no design final):

```css
:root {
  --background: #FFFFFF;  --foreground: #0B1220;
  --muted: #F4F6F8;       --muted-foreground: #364152;
  --border: #6B7686;      --ring: #0A4BC4;
  --primary: #0A4BC4;     --primary-foreground: #FFFFFF;
  --destructive: #B3261E;
  --success: #0B6B3A;     --warning: #7A4300;  --info: #0B5A7A;
  --source-fill: #FFE08A; --source-stroke: #7A4300; --source-text: #1F1300;
  --radius: 6px;
}
```

### 13.3 Componentes

| ID | Componente | Anatomia e regras | Estados obrigatórios |
|---|---|---|---|
| CMP-001 | **Chip de citação** | Texto "Doc. · p. N" (nome curto do documento + página), ícone, número da região quando houver; botão real (`button`), nome acessível "Abrir fonte: [dado], [documento], página N"; contagem quando há mais de uma fonte ("3 fontes") | padrão, foco, ativo/aberto, sem fonte (CMP-006 com "Sem fonte"), divergente |
| CMP-002 | **Painel de fonte** | Seção 16; lateral no desktop, folha inferior ou tela cheia no celular | carregando, pronto, localização aproximada, indisponível, versão anterior |
| CMP-003 | **Visualizador de documento** | Página única com navegação, zoom por botões e teclado, miniaturas, rotação, camada de destaque (TKN-015), equivalente textual | carregando página, erro de página, protegido por senha |
| CMP-004 | **Selo de estado** | Ícone + texto + cor (nunca só cor); mesma gramática para solicitação, documento, minuta, assinatura | todos os EST-* |
| CMP-005 | **Selo de confiança** | Rótulo textual ("Alta", "Média", "Baixa") e valor quando houver; baixa confiança exige conferência (não a impede) | — |
| CMP-006 | **Selo de origem** | "Extraído por IA (texto do PDF)", "Extraído por IA (OCR)", "Informado por [usuário]", "Recebido por atendente", "Gerado por IA — não revisado" | — |
| CMP-007 | **Tabela de campos extraídos** | Colunas: campo, valor, fonte (CMP-001), confiança, estado de conferência, ações; agrupável por documento; teclado completo | vazia, filtrada sem resultado, carregando, erro |
| CMP-008 | **Barra e checklist do Índice de Preparação** | Percentual + lista de etapas com estado; nota fixa (MSG-060) | — |
| CMP-009 | **Diálogo de aprovação** | Resumo (versão, hash curto, achados do revisor com decisão), consequência descrita, reautenticação leve, botão "Aprovar versão vN"; foco inicial no título; Esc cancela | confirmando, erro de servidor, versão desatualizada |
| CMP-010 | **Selo de prazo** | Dois estilos distintos: "INTERNO" (ícone de relógio) e "PROCESSUAL" (ícone de balança, com sufixo "confirmado" ou "candidato"); data completa por extenso | vencido, hoje, próximo, normal |
| CMP-011 | **Banner de versão** | Mostra qual versão está em tela e se difere da aprovada | — |
| CMP-012 | **Uploader móvel** | Botões "Tirar foto" e "Escolher arquivo"; lista de páginas com mover para cima/baixo e remover (sem depender de arrastar); progresso por arquivo; retomada | vazio, enviando, pausado, falha por arquivo, concluído |
| CMP-013 | **Cartão de pendência** | Título do item, prazo interno, próximo passo, botão primário único | pendente, parcial, em conferência, reenvio, concluído, vencido |
| CMP-014 | **Linha do tempo** | Eventos com ator, canal, data e hora; filtro por tipo | vazia, carregando, erro |
| CMP-015 | **Comparador de versões** | Diferenças lado a lado e em linha; navegação por alteração; identifica origem (IA, usuário) | sem diferenças |
| CMP-016 | **Tabela densa com filtros** | Cabeçalhos associados, ordenação anunciada, paginação, visão em lista no celular | vazia, filtrada, carregando, erro |
| CMP-017 | **Indicador de canal e entrega** | Ícone + texto: "WhatsApp: entregue", "E-mail: falhou", "Sem canal" | — |
| CMP-018 | **Caixa de achados do revisor** | Achado, severidade em texto, link à página de origem, decisão (tratado, dispensado com justificativa, ignorado) | sem achados |
| CMP-019 | **Região de status e notificações** | Região `aria-live` educada; notificações com tempo ajustável e persistência no histórico | — |
| CMP-020 | **Bloco de estado** (vazio, erro, carregando) | Padrão da seção 14 | — |
| CMP-021 | **Recibo** | Versão, hash, usuário, data e hora, ação; botão copiar e baixar | — |
| CMP-022 | **Aviso de IA** | Texto curto fixo perto de qualquer conteúdo gerado por IA: "Sugestão da IA. Confira antes de usar." (MSG-061) | — |
| CMP-023 | **Navegação** | Equipe: barra lateral com rótulos; cliente: cabeçalho simples + ajuda; em celular, barra inferior no máximo com três destinos | — |
| CMP-024 | **Campo de formulário** | Rótulo visível sempre acima, instrução, mensagem de erro associada, `autocomplete` apropriado | foco, erro, desabilitado com motivo |

---

## 14. Estados vazio, erro e carregando

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-EST-001 | **Vazio** sempre explica por que está vazio e oferece a próxima ação válida para o papel, sem ilustração decorativa obrigatória. | Revisão de cada tela de listas. |
| REQ-EST-002 | **Carregando**: esqueleto de conteúdo com `aria-busy`; indicador determinado para upload e processamento com etapas nomeadas ("Enviando", "Lendo o documento", "Verificando"); tempo longo mostra mensagem de que o processamento continua e que a pessoa pode sair. | Teste com rede lenta simulada. |
| REQ-EST-003 | **Erro**: o que aconteceu, o que fazer agora, e um **código de suporte** copiável; nunca somente "Erro inesperado". Preserva o que o usuário digitou ou selecionou. | Teste com falha injetada. |
| REQ-EST-004 | Erro parcial (um item falha, os demais seguem) é mostrado no item, não como erro global. | Teste de upload com um arquivo inválido. |
| REQ-EST-005 | **Sem permissão** diz o que a pessoa não pode ver e a quem pedir; nunca revela a existência de dado de outro tenant. | Teste de isolamento (RI-7). |
| REQ-EST-006 | **Sessão ou link expirado**: oferece renovar com preservação do rascunho. | Teste. |
| REQ-EST-007 | **Conflito de versão**: mostra quem alterou, quando, e oferece comparar antes de sobrescrever. | Teste com dois usuários. |
| REQ-EST-008 | **Offline ou rede instável**: banner persistente; ações de ato jurídico ficam desabilitadas com explicação; upload entra em fila (REQ-POR-021). | Teste em modo avião. |
| REQ-EST-009 | **Limite de franquia**: alerta antes (MSG-042) e comportamento definido ao esgotar (MSG-043); nada é descartado em silêncio (REQ-PAG-004). | Teste. |
| REQ-EST-010 | **Integração degradada**: banner contextual no ponto de uso ("WhatsApp indisponível; usando e-mail") e estado no painel de integrações. | Teste. |
| REQ-EST-011 | Cada tela de fluxo crítico tem as três variantes (vazio, erro, carregando) documentadas e testadas por snapshot e por teste de acessibilidade (REQ-ACC-024). | Cobertura listada em CI. |

Matriz mínima por classe de tela:

| Classe | Vazio | Carregando | Erro |
|---|---|---|---|
| Lista de processos, tarefas, aprovações | MSG-080 | Esqueleto de linhas | MSG-073 com código |
| Workspace > Documentos | MSG-081 | Esqueleto + miniaturas | MSG-073; falha por arquivo no item |
| Análise (triagem citada) | MSG-082 | Etapas: lendo, extraindo, citando | MSG-076 e reprocessar |
| Minutas | MSG-083 | Etapas: preenchendo variáveis, redigindo, revisando | MSG-073; geração falhou: tentar de novo |
| Visão de fonte | — | Página em carregamento | MSG-076 |
| Portal: pendências | MSG-007 | Esqueleto de cartões | MSG-073 em linguagem simples |
| Portal: atualizações | MSG-031 | Esqueleto | MSG-073 |
| Integrações (administração) | MSG-084 | Esqueleto | MSG-041 |

---

## 15. Textos de interface-modelo (PT-BR)

Tom: formal-cordial, direto, frases curtas, sem jargão no portal; na equipe, vocabulário técnico preciso. Todos os textos abaixo são **modelos** para revisão de conteúdo e jurídica, não texto final; pontos jurídicos estão marcados.

### 15.1 Glossário de rótulos (fonte única, REQ-UX-018)

| Termo | Significa | Quem pode executar |
|---|---|---|
| **Sugerido** | Resultado de IA ainda não conferido por pessoa | IA |
| **Verificado (técnico)** | Passou em verificações automáticas (vírus, formato, legibilidade) | Sistema |
| **Conferido** | Pessoa checou **um dado** contra a fonte | Advogado (ou apoio, se configurado) |
| **Aprovado** | Ato formal sobre **documento ou minuta** | Advogado (humano) |
| **Liberado** | Conteúdo tornado visível ao cliente | Advogado |
| **Confirmado** | **Prazo processual** aceito por pessoa | Advogado |
| **Exportado** | Arquivo da versão aprovada baixado | Advogado |
| **Protocolado** | Ato fora da plataforma; **a plataforma não usa esse estado** | — |

### 15.2 Textos do portal e dos canais

| ID | Contexto | Texto-modelo |
|---|---|---|
| MSG-001 | Entrada | Título: "Escritório [Nome do escritório]". Corpo: "Você recebeu este link para enviar documentos com segurança. Toque em Continuar para começar." Botão: "Continuar". Ajuda: "Não reconhece este pedido? Toque em Não sou eu." |
| MSG-002 | Link expirado | "Este link não vale mais. Peça um novo link e enviaremos para você." Botão: "Pedir novo link". |
| MSG-003 | "Não sou eu" | "Obrigado por avisar. Desativamos este link e avisamos o escritório. Você não precisa fazer mais nada." |
| MSG-004 | Código enviado | "Enviamos um código de [número de dígitos] números para [canal mascarado]. Digite o código abaixo. Ele vale por poucos minutos." |
| MSG-005 | Código incorreto | "Esse código não confere. Confira os números e tente de novo. Você ainda tem [n] tentativas." |
| MSG-006 | Bloqueio temporário | "Por segurança, pausamos o acesso por [tempo]. O escritório foi avisado. Se precisar de ajuda agora, fale com o escritório pelo telefone [telefone]." |
| MSG-007 | Início sem pendências | "Você não tem pendências agora. Quando o escritório precisar de algo, avisaremos por aqui." |
| MSG-008 | Cartão de pendência | "[Nome do item]. Enviar até [dia da semana, data]. Toque para enviar." |
| MSG-009 | Orientação de foto | "Coloque o documento sobre uma superfície plana, com boa luz. Fotografe uma página por vez, com as quatro bordas visíveis. Evite sombras e reflexos." |
| MSG-010 | Sugestão de legibilidade | "A foto pode estar difícil de ler (parece escura ou tremida). Você pode refazer agora ou enviar assim mesmo. O escritório vai conferir." |
| MSG-011 | Progresso | "Enviando [n] de [total]. Não feche esta tela." |
| MSG-012 | Envio interrompido | "A conexão caiu. Seus arquivos continuam salvos aqui. Vamos continuar o envio quando a internet voltar." Botão: "Tentar agora". |
| MSG-013 | Comprovante | "Recebemos [n] arquivo(s) em [data e hora]. Código do envio: [código]. O escritório vai conferir e avisar você." |
| MSG-014 | Reenvio solicitado | "O escritório pediu uma nova versão de [nome do item]. Motivo: [texto escrito pelo advogado]. Toque para enviar de novo." |
| MSG-015 | Prazo interno vencido | "O prazo combinado com o escritório ([data]) passou. Você ainda pode enviar. Se precisar de mais tempo, fale com o escritório." |
| MSG-016 | Arquivo não abre | "Não conseguimos abrir o arquivo [nome]. Ele pode estar danificado ou protegido por senha. Envie outra vez, sem senha." |
| MSG-017 | Arquivo grande | "O arquivo [nome] é maior que o permitido ([tamanho]). Envie por páginas separadas ou escolha uma foto de menor tamanho." |
| MSG-018 | Sessão prestes a expirar | "Sua sessão termina em [tempo] por segurança. Quer continuar?" Botões: "Continuar", "Sair". Seus arquivos selecionados serão mantidos. |
| MSG-019 | Item não autorizado | "Você não tem acesso a este item. Se acha que deveria ter, fale com o escritório." |
| MSG-020 | Opt-in de WhatsApp **(texto jurídico a validar)** | "Quero receber mensagens do escritório [Nome do escritório] por WhatsApp, no número [número], sobre o meu atendimento. Posso parar quando quiser respondendo PARAR." Caixa **desmarcada** por padrão. |
| MSG-021 | Consentimento LGPD **(texto jurídico)** | Resumo em linguagem simples (quem trata, para quê, por quanto tempo, com quem compartilha, como exercer direitos) com link para o texto completo. Conteúdo: **VER-014**. |
| MSG-022 | Ciência sobre uso de IA **(texto jurídico; Recomendação OAB 01/2024, a conferir, VER-030)** | "O escritório usa ferramentas de inteligência artificial para organizar e ler documentos. Todo resultado é conferido por advogado(a). A IA não toma decisões nem assina por você ou pelo escritório. Leia mais." |
| MSG-023 | Opt-out no portal | "Pronto. Você não receberá mais mensagens por WhatsApp. Você ainda pode usar este portal e receber avisos por e-mail." |
| MSG-024 | WhatsApp: recebimento | "Recebemos [n] arquivo(s). O escritório vai conferir. Se a foto ficou escura, você pode enviar de novo **como documento**." |
| MSG-025 | WhatsApp: qual solicitação | "Para qual pedido são estes arquivos?" Lista: nomes genéricos das solicitações abertas e "Outro assunto". |
| MSG-026 | WhatsApp: identificação | "Esta é uma mensagem automática do sistema do escritório [Nome]. Nossa equipe confere tudo. Para falar com uma pessoa, responda FALAR." |
| MSG-027 | WhatsApp: conteúdo não suportado | "Não conseguimos usar [áudio/vídeo/figurinha] como documento. Envie uma foto ou PDF, ou acesse o portal pelo botão." |
| MSG-028 | WhatsApp: opt-out | "Combinado. Não enviaremos mais mensagens por WhatsApp. Se mudar de ideia, fale com o escritório." |
| MSG-029 | WhatsApp: arquivo grande | "Esse arquivo é grande demais para enviar por aqui. Use o portal pelo botão abaixo." |
| MSG-030 | Assinatura pendente | "[Nome do documento] aguarda sua assinatura. Leia com atenção antes de assinar. Você receberá uma cópia." |
| MSG-031 | Atualizações vazio | "Ainda não há atualizações liberadas pelo escritório. Quando houver, aparecerão aqui." |
| MSG-032 | Termo recusado | "Registramos sua escolha. O escritório poderá entrar em contato para explicar as opções." |

### 15.3 Corpos-modelo dos templates de WhatsApp (utilidade; ver restrições em 2.3)

Placeholders `{{n}}` ilustram variáveis; o formato aceito pela Meta (numerado ou nomeado) e limites são VER-020.

| Template | Corpo | Botão / rodapé |
|---|---|---|
| TPL-WA-001 | "Olá, {{1}}. O escritório {{2}} precisa de alguns documentos para o seu atendimento. O prazo combinado para o envio é {{3}}. Toque no botão para ver a lista e enviar pelo celular, com segurança." | Botão: "Ver e enviar documentos" (URL). Rodapé: "Para parar de receber mensagens, responda PARAR." |
| TPL-WA-002 | "Olá, {{1}}. Ainda faltam documentos do pedido feito pelo escritório {{2}}. O prazo combinado termina {{3}}. Você pode enviar agora pelo botão abaixo." | Idem |
| TPL-WA-003 | "Olá, {{1}}. O escritório {{2}} pediu uma nova versão de um dos documentos enviados. Toque no botão para ver o motivo e enviar de novo." | Idem |
| TPL-WA-004 | "Olá, {{1}}. O escritório {{2}} liberou uma atualização do seu atendimento. Toque no botão para ver." | Idem |
| TPL-WA-005 | "Olá, {{1}}. Há um documento do escritório {{2}} aguardando a sua assinatura. Toque no botão para ler e assinar." | Idem |
| TPL-WA-006 | Modelo de **autenticação da biblioteca da Meta** (texto e botão de código fixos; sem URL, mídia ou emoji) | Botão de código |
| TPL-WA-007 | "Olá, {{1}}. Confirmamos que você aceitou receber mensagens do escritório {{2}} sobre o seu atendimento. Para parar de receber, responda PARAR a qualquer momento." | — |
| TPL-WA-008 | "Olá, {{1}}. O escritório {{2}} tem uma informação sobre o seu atendimento. Responda OK para continuarmos por aqui." | **Risco de recategorização**; usar só se necessário (VER-004) |
| TPL-WA-009 | "Olá, {{1}}. Há uma cobrança do escritório {{2}} com vencimento em {{3}}. Toque no botão para ver os detalhes." | Fase F4; VER-044 |

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-WA-048 | O exemplo da spec 4.3 cita o documento pelo nome ("comprovante de residência"). O **padrão do produto** omite nomes de documentos e de casos no corpo (DEC-INT-005). O escritório pode habilitar uma **variante com o nome do item** para itens que ele classifique como não sensíveis, após aviso (MSG-045 estendido); a variante é um template distinto, com submissão e categoria próprias. | Duas versões do TPL-WA-002 no catálogo; variante desligada por padrão. |

### 15.4 Textos da equipe

| ID | Contexto | Texto-modelo |
|---|---|---|
| MSG-040 | Verificação do negócio (WhatsApp) | "Para aumentar o limite de mensagens, a Meta pode pedir a verificação do seu escritório. O prazo de análise é definido pela Meta e não podemos garantir uma data." |
| MSG-041 | Integração degradada | "A integração com o WhatsApp está instável desde [hora]. Os avisos ao cliente estão sendo enviados por e-mail. Veja o estado da integração." |
| MSG-042 | Franquia próxima do limite | "Você usou [x]% das páginas de leitura (OCR) deste mês. Ao chegar ao limite, [comportamento contratual]. Nenhum documento recebido será perdido." |
| MSG-043 | Franquia esgotada | "A franquia de [recurso] deste mês acabou. [Comportamento contratual]. Veja pacotes adicionais." |
| MSG-044 | Template recategorizado | "O modelo de mensagem [nome] foi reclassificado pela Meta como marketing. Isso pode alterar custo e regras. Os envios com ele foram pausados até você revisar." |
| MSG-045 | Aviso de sigilo do upload por WhatsApp **(texto jurídico)** | "Ao ativar o envio de documentos por WhatsApp, documentos pessoais passarão pela plataforma de mensagens. Recomendamos usar o portal para documentos sensíveis. Você pode restringir por tipo de documento." |
| MSG-046 | Envio bloqueado por falta de consentimento | "Não enviamos esta mensagem porque [Nome do cliente] ainda não autorizou mensagens por WhatsApp. Registre o consentimento ou use o e-mail." |
| MSG-047 | Mídia não recuperada | "Não foi possível baixar um arquivo enviado por [Nome do cliente]. Pedimos o reenvio e criamos uma tarefa para você." |
| MSG-050 | Segredo de justiça | "Processos em segredo de justiça não são monitorados automaticamente. Cadastre os andamentos manualmente." |
| MSG-051 | Fonte de andamentos indisponível | "A fonte de andamentos está indisponível desde [hora]. Isso **não** significa que não há andamentos." |
| MSG-052 | Confirmar prazo processual | Título: "Confirmar prazo processual". Corpo: "Informe o termo inicial e o prazo. Ao confirmar, o sistema criará lembretes. A contagem é de sua responsabilidade." Botão: "Confirmar prazo". |
| MSG-053 | Recibo de prazo | "Prazo processual confirmado por [usuário] em [data e hora]. Origem: [fonte]." |
| MSG-054 | Sugestão de contagem | "Sugestão automática de contagem. Não considera todos os feriados e suspensões. Confirme antes de usar." |
| MSG-060 | Nota do Índice de Preparação | "O percentual mostra quantas etapas operacionais internas foram concluídas. Não avalia o mérito, a qualidade jurídica nem a chance de êxito." |
| MSG-061 | Selo de IA | "Sugestão da IA. Confira antes de usar." (minuta: "Gerado por IA — não revisado.") |
| MSG-062 | Dado sem fonte | "Sem fonte. Este dado não pode ser usado como fato extraído. Informe manualmente ou abra o documento." |
| MSG-063 | Dado conferido | "Conferido por [usuário] em [data e hora]." |
| MSG-064 | Conflito de versão | "[Usuário] alterou este documento às [hora]. Compare as versões antes de salvar." |
| MSG-065 | Diálogo de aprovação | Título: "Aprovar versão [vN]?" Corpo: "Você está registrando a aprovação formal desta versão. O sistema guardará seu nome, a data, a hora e a identificação da versão. Depois disso, o arquivo exportado será idêntico a esta versão. Qualquer alteração criará uma nova versão que precisará ser aprovada." Lista: achados do revisor com decisão. Botões: "Aprovar versão [vN]" e "Cancelar". |
| MSG-066 | Recibo de aprovação | "Versão [vN] aprovada por [usuário] em [data e hora]. Identificação: [hash curto]." |
| MSG-067 | Exportação bloqueada | "A exportação só é liberada após a aprovação formal. Esta versão ainda não foi aprovada." |
| MSG-068 | Versão difere da aprovada | "Você está vendo a versão [vN+1], que não foi aprovada. A última aprovada é a [vN]." Ações: "Ver versão aprovada" · "Exportar versão aprovada [vN]". |
| MSG-069 | Achados pendentes | "O revisor encontrou [n] pontos. A revisão é assistiva e não substitui seu julgamento. Trate ou justifique cada ponto antes de aprovar." |
| MSG-070 | Dispensar achado | "Informe por que este ponto não precisa de ajuste. A justificativa ficará registrada." |
| MSG-071 | Pedir reenvio | "Explique ao cliente o que precisa ser enviado de novo, em linguagem simples. Esse texto será mostrado ao cliente." Campo obrigatório. |
| MSG-072 | Liberar ao cliente | "Esta atualização ficará visível para [Nome do cliente] no portal. Revise o texto antes de liberar." |
| MSG-073 | Erro genérico | "Não foi possível concluir. [O que aconteceu]. O que fazer: [ação]. Código de suporte: [código]." |
| MSG-074 | Sem permissão (equipe) | "Seu perfil não permite esta ação. Peça a um administrador do escritório." |
| MSG-075 | Acesso emergencial (notificação ao escritório) | "Um operador da plataforma acessou [escopo] em [data e hora] por [justificativa]. O acesso foi registrado na auditoria." |
| MSG-076 | Fonte indisponível | "Não foi possível carregar a página [N] de [documento]. Tente de novo ou abra o documento inteiro." |
| MSG-077 | Localização aproximada | "Não foi possível marcar o trecho exato. A página abaixo contém a informação." |
| MSG-078 | Baixa confiança | "Leitura com baixa confiança. Confira o valor no documento." |
| MSG-079 | Fonte de versão anterior | "Esta fonte é de uma versão anterior do documento, substituída em [data]." |
| MSG-080 | Vazio: listas | "Nada por aqui ainda. [Próxima ação]." |
| MSG-081 | Vazio: documentos | "Nenhum documento neste processo. Crie uma solicitação ao cliente ou anexe um arquivo." |
| MSG-082 | Vazio: análise | "A análise aparece depois que houver documentos lidos. Envie ou solicite documentos." |
| MSG-083 | Vazio: minutas | "Nenhuma minuta. Escolha um modelo homologado para começar. A minuta usa apenas dados com fonte." |
| MSG-084 | Vazio: integrações | "Nenhuma integração conectada. Conecte o WhatsApp para enviar avisos ao cliente." |

---

## 16. Visão de fonte (clicar no dado e ver a página do documento)

Objetivo: tornar a regra RI-2 uma experiência de **dois cliques no máximo** entre qualquer dado e a evidência na página do documento. É o diferencial 2 do benchmarking: nenhum concorrente descreve, de forma verificável, citação por documento e página [BENCH]; a Lavraria alega "trecho e página de origem", sem mecanismo descrito. Declarar os **limites** do mecanismo é parte do desenho (REQ-FNT-016), pois a própria Lavraria admite que sua verificação de fonte jurídica confirma apenas a presença do trecho [BENCH].

### 16.1 Modelo de dado de citação (requisito de contrato com o backend)

| Atributo | Descrição |
|---|---|
| Identificador do dado | Campo extraído ou variável da minuta |
| Documento e **versão do documento** (hash) | Citação é fixada na versão exata lida |
| Página | Índice na paginação imutável do documento (REQ-POR-024) |
| Região | Retângulo em coordenadas normalizadas e orientação da página, **quando disponível**; ausente é um estado válido (localização aproximada) |
| Método | Texto nativo do PDF, OCR, ou informado por pessoa |
| Confiança | Valor e faixa textual |
| Versão do extrator | Identificação do componente e modelo que gerou |
| Estado de conferência | Não conferido, conferido, corrigido, rejeitado, divergente |
| Histórico | Correções e conferências, imutável (RI-5) |

### 16.2 Requisitos

| ID | Requisito | Critério de aceite |
|---|---|---|
| REQ-FNT-001 | **Todo dado extraído** exibido em qualquer tela (análise, resumo, minuta) tem chip de citação (CMP-001); sem citação, aparece "Sem fonte" e **não pode ser inserido em minuta como fato extraído**; a pessoa pode informar manualmente (origem "Informado por [usuário]"). | Teste: API recusa inserção de fato extraído sem citação; teste de UI. |
| REQ-FNT-002 | Clique, toque ou Enter/Espaço no chip abre o painel de fonte **na página citada**, com a região destacada (TKN-015), em até duas ações a partir da tela de origem. | Teste de passos. |
| REQ-FNT-003 | O painel mostra: nome do documento, "Página N de M", destaque da região, **texto lido na região**, **valor extraído lado a lado com o texto original** quando diferirem (normalização), método, confiança, estado de conferência e histórico. | Teste visual e de conteúdo. |
| REQ-FNT-004 | Ações no painel: **Conferido** (registra usuário, data e hora), **Corrigir valor** (cria nova versão do dado; o original é preservado), **Sinalizar erro de leitura** (marca para reprocessamento e revisão), **Abrir documento inteiro**, **Anterior/Próxima citação**. | Cada ação gera evento de auditoria. |
| REQ-FNT-005 | Vários documentos com o mesmo dado: o chip mostra "[n] fontes" e lista cada uma; valores **divergentes** são apresentados lado a lado com selo "Divergência" e motivo (ex.: CPF diferente entre documentos), e a divergência alimenta a triagem (spec D.2) e o revisor (D.5). | Teste com dados divergentes. |
| REQ-FNT-006 | Em **minuta**, cada variável preenchida a partir de dado extraído carrega marca de origem e chip no editor; clicar abre o mesmo painel. O arquivo exportado **não** carrega marcas por padrão (preserva a fidelidade ao modelo do escritório e a identidade com a versão aprovada, RI-3). | Teste: exportado idêntico ao hash aprovado. |
| REQ-FNT-007 | **Anexo de fontes** opcional: relatório separado, gerado a partir da versão aprovada (lista de dados, documento, página, estado de conferência), arquivo distinto do exportado, também registrado em auditoria. | Teste: gerar o anexo não altera o arquivo aprovado. |
| REQ-FNT-008 | Citação fixada na **versão do documento**. Se o cliente reenviar, as citações antigas apontam para a versão anterior com aviso (MSG-079); a re-extração cria **novos** campos e nunca reaponta silenciosamente. | Teste de reenvio. |
| REQ-FNT-009 | **Estados de falha**: sem região (localização aproximada, MSG-077), página indisponível (MSG-076 com reprocessar), documento protegido ou removido, baixa confiança (MSG-078). Nenhuma falha esconde o dado: ele permanece visível com o estado. | Teste por falha injetada. |
| REQ-FNT-010 | Abrir uma fonte **revalida a permissão** do usuário sobre o processo e o documento, usa URL assinada de curta duração (spec 7.2) e registra a **visualização** na auditoria. | Teste de autorização e de log. |
| REQ-FNT-011 | Link profundo para a fonte (`fonte=<id>`) funciona **dentro do tenant** para colegas com permissão; fora disso mostra MSG-019 sem revelar existência. | Teste de isolamento (RI-7). |
| REQ-FNT-012 | **Responsivo**: desktop com painel lateral redimensionável (TKN-031); tablet com painel sobreposto; celular com folha inferior em dois níveis (resumo e visualizador) ou tela cheia; deslizar ou botões para trocar de citação. | Teste em 320 px a 1280 px. |
| REQ-FNT-013 | **Teclado**: Tab alcança chips na ordem de leitura; Enter abre; foco vai ao título do painel; Esc fecha e **devolve o foco ao chip**; setas e botões navegam entre citações; zoom e páginas por teclado. Atalhos de tecla única apenas configuráveis (REQ-UX-013). | Teste de teclado. |
| REQ-FNT-014 | **Leitor de tela**: o painel tem papel e nome ("Fonte: [dado]"), anuncia "Página N de M, região X"; a **região destacada tem equivalente textual** (o texto lido) fora do canvas; o destaque nunca é o único meio de localizar a informação. | Teste com NVDA, VoiceOver e TalkBack. |
| REQ-FNT-015 | **Desempenho**: renderiza somente a página necessária, pré-carrega vizinhas; alvo de **valor-proposta** de exibição da página destacada em menos de 1 segundo em cache e poucos segundos sem cache, medidos no piloto (EXP-005). | Métrica de p75 no piloto. |
| REQ-FNT-016 | **Limites declarados**: texto de ajuda do painel explica o que a rastreabilidade garante (o dado veio **desta página**) e o que **não** garante (que o dado está correto, vigente ou juridicamente adequado). Sem alegações de "100% preciso". | Texto revisado (MSG-085). |
| REQ-FNT-017 | **Conferência em lote** (marcar vários campos como conferidos) é **desligada por padrão**; se ligada pelo escritório, registra estado distinto "conferido em lote" e exige que o documento tenha sido aberto na sessão. Hipótese H6 mede o uso. | Teste; métrica em EXP-005. |
| REQ-FNT-018 | **Confiança baixa** nunca bloqueia a conferência, mas destaca o campo e entra no resumo de aprovação (CMP-009) como ponto de atenção. | Teste. |
| REQ-FNT-019 | O viewer não depende de cor: destaque = preenchimento + contorno + marcador numerado; contraste conforme TKN-015. | Teste de contraste e de modo de alto contraste. |
| REQ-FNT-020 | Para **PDFs digitalizados com baixa qualidade** (ponto em que a rastreabilidade tende a falhar, [BENCH]), a plataforma marca o documento como "leitura difícil", mostra o estado nas citações e sugere ao cliente reenviar com melhor qualidade (portal, MSG-010). | Teste com conjunto de imagens degradadas (EXP-003). |

MSG-085 (ajuda da visão de fonte): "Esta marcação mostra **de qual página** do documento a informação foi lida. Ela não garante que o dado esteja correto nem atual. Confira sempre no documento."

### 16.3 Esboço de layout (desktop)

```
+-----------------------------------------------------------------------------------------+
| Processo 001 - Maria Oliveira   Resp.: Adv. A   Estado: Análise   Preparação: 75% (?)  |
+-----------------------------+-----------------------------------------------------------+
| Análise > Contrato.pdf      | Fonte: Valor do contrato              [Anterior] [Próxima]|
| Campo        Valor  Fonte   | Contrato.pdf  ·  Página 3 de 12    [-] [+] [Girar]       |
| Valor total  R$ X   [p.3]   | +-------------------------------------------------------+ |
| Parte A      ...    [p.1]   | |  (página renderizada, região destacada [1])           | |
| CPF          ...    [2 f.]  | +-------------------------------------------------------+ |
|  (!) divergência            | Texto lido na região: "R$ 12.345,67 (doze mil ...)"      |
|                             | Valor extraído: 12345.67   Método: OCR   Confiança: Média |
|                             | Estado: Não conferido                                     |
|                             | [Conferido] [Corrigir valor] [Sinalizar erro de leitura]  |
+-----------------------------+-----------------------------------------------------------+
```

---

## 17. Critérios de acessibilidade

Meta: **WCAG 2.2 nível AA** em todas as telas, em todos os temas e em todos os estados (vazio, erro, carregando). Os critérios citados são da WCAG 2.2 (numeração do W3C, conferida de memória; **recomenda-se conferir o texto oficial** ao redigir testes, VER-055). Obrigações legais de acessibilidade para site de empresa privada (Lei Brasileira de Inclusão) e eventual adoção do eMAG como referência: **VERIFICAR** (VER-051).

| ID | Critério de aceite (verificável) | Referência WCAG |
|---|---|---|
| REQ-ACC-001 | Conformidade-alvo WCAG 2.2 AA; nenhuma tela de fluxo crítico (FLX-001) é liberada com falha de nível A ou AA conhecida. | Geral |
| REQ-ACC-002 | Estrutura semântica: marcos (`header`, `nav`, `main`), hierarquia de títulos sem saltos, listas e tabelas reais com cabeçalhos associados, `lang="pt-BR"` e trechos em outro idioma marcados. | 1.3.1, 2.4.6, 3.1.1, 3.1.2 |
| REQ-ACC-003 | Tudo é operável por teclado, sem armadilha de foco, em ordem lógica; diálogos prendem o foco e o devolvem ao acionador; atalhos de tecla única podem ser desligados ou remapeados. | 2.1.1, 2.1.2, 2.1.4, 2.4.3 |
| REQ-ACC-004 | Contraste: texto 4,5:1 (3:1 para texto grande); componentes de interface, bordas de campos, ícones informativos e indicadores de estado 3:1; em **todos** os temas, inclusive com cor do escritório (TKN-018). | 1.4.3, 1.4.11 |
| REQ-ACC-005 | Foco visível e **não obscurecido** por barras fixas, painéis ou notificações; anel de foco conforme TKN-027. | 2.4.7, 2.4.11 |
| REQ-ACC-006 | Alvos de toque e clique de no mínimo 24 × 24 px CSS (AA); metas de projeto: 44 × 44 px no portal. | 2.5.8 (AA); 2.5.5 (AAA, referência) |
| REQ-ACC-007 | Reflow: conteúdo utilizável em 320 px de largura sem rolagem em duas dimensões; **exceção documentada**: visualizador de documento e tabelas largas, que têm alternativa (lista ou rolagem controlada). | 1.4.10 |
| REQ-ACC-008 | Texto pode ser ampliado a 200% sem perda de conteúdo ou função; espaçamento de texto ajustável pelo usuário sem quebra. | 1.4.4, 1.4.12 |
| REQ-ACC-009 | Informação nunca depende só de cor, forma ou posição: estados com ícone + texto; gráficos com padrões e alternativa tabular. | 1.4.1, 1.3.3 |
| REQ-ACC-010 | Formulários: rótulo **visível** em todo campo, instruções antes do campo, erros em texto associado ao campo e identificados, sugestão de correção quando possível; atributos de preenchimento automático corretos. **Atos jurídicos** (aprovar, liberar, exportar, enviar solicitação, aceitar termo) são reversíveis, verificados ou confirmados. | 3.3.1, 3.3.2, 3.3.3, 3.3.4, 1.3.5 |
| REQ-ACC-011 | **Entrada redundante**: não pedir de novo dado já informado na mesma sessão. **Autenticação acessível**: sem teste cognitivo (transcrição, quebra-cabeça, memória); o campo de código permite colar e tem o atributo de autopreenchimento de código de uso único. | 3.3.7, 3.3.8 |
| REQ-ACC-012 | **Ajuda consistente**: o acesso a "Falar com o escritório" (portal) e à ajuda (equipe) está sempre no mesmo lugar relativo. | 3.2.6 |
| REQ-ACC-013 | Todo controle tem nome acessível, papel e estado expostos; botões só com ícone têm rótulo acessível e dica; **ações críticas na equipe não usam botão só com ícone**. | 4.1.2, 2.5.3 |
| REQ-ACC-014 | Testado com leitores de tela: NVDA (Windows), VoiceOver (iOS e macOS) e TalkBack (Android), nos fluxos FLX-001, FLX-007 e visão de fonte; combinação exata de navegadores a priorizar é VERIFICAR (VER-056). | 4.1.2 |
| REQ-ACC-015 | Visualizador e visão de fonte: equivalente textual da região, controles de zoom e página operáveis por teclado, ordem de leitura previsível (REQ-FNT-013 e 014). | 1.1.1, 2.1.1 |
| REQ-ACC-016 | Mensagens de status (envio concluído, aprovação registrada, novo documento) em região `aria-live` educada; erros que impedem a continuação são anunciados de forma assertiva; **nenhuma atualização move o foco** (REQ-UX-015). | 4.1.3 |
| REQ-ACC-017 | **Tempo**: nenhuma ação do cliente depende de tempo curto; expiração de sessão avisa com antecedência, permite estender e **preserva os arquivos selecionados**; validade de códigos é informada com antecedência e há alternativa de pedir novo. | 2.2.1 |
| REQ-ACC-018 | Sem conteúdo que pisque mais de três vezes por segundo; animações e atualizações automáticas podem ser pausadas; respeita preferência por movimento reduzido. | 2.3.1, 2.2.2 |
| REQ-ACC-019 | **Arrastar nunca é o único meio**: reordenar páginas no uploader por botões "mover"; arrastar e soltar é adicional. | 2.5.7 |
| REQ-ACC-020 | E-mails: HTML semântico, versão em texto simples, contraste e tamanho de fonte conformes, links com texto descritivo; o link de acesso não é "clique aqui". | 1.3.1, 2.4.4 |
| REQ-ACC-021 | Orientação retrato e paisagem suportadas; zoom do navegador nunca bloqueado. | 1.3.4 |
| REQ-ACC-022 | Tabelas densas: cabeçalhos de coluna e de linha associados, ordenação e filtros anunciados, paginação acessível, seleção de linha por teclado, e **visão em lista** em tela pequena. | 1.3.1, 4.1.2 |
| REQ-ACC-023 | Linguagem do portal: frases curtas, passos numerados, progresso visível, confirmação antes de enviar, ajuda contextual. | 3.1.5 (AAA, referência) |
| REQ-ACC-024 | **Teste contínuo**: verificação automatizada de acessibilidade (ferramenta como axe-core, a confirmar adoção, VER-057) em CI sobre todas as telas **e** seus estados vazio, erro e carregando; falha de gravidade crítica bloqueia a integração. Além disso: auditoria manual por especialista antes de cada fase e testes com pessoas com deficiência no piloto (VER-053). | — |
| REQ-ACC-025 | Há declaração de acessibilidade e canal acessível de contato para relatar barreiras, em linguagem simples. | — |
| REQ-ACC-026 | **Cores forçadas e alto contraste do sistema**: componentes continuam utilizáveis (bordas, foco e estados visíveis) quando o modo de cores forçadas do sistema estiver ativo; testado no Windows. | 1.4.11 |
| REQ-ACC-027 | **Documentos exportados**: a plataforma preserva a estrutura do .docx do escritório; acessibilidade do PDF gerado (marcação, ordem de leitura) depende do renderizador e é VERIFICAR (VER-052). | 1.3.1 (aplicável a PDF) |
| REQ-ACC-028 | Critério de release por fase: zero falhas críticas automáticas, checklist manual concluído nos fluxos críticos, registro de exceções com plano de correção. | — |

---

## 18. Rastreabilidade com as regras invioláveis

| Regra | Como este documento a faz cumprir | IDs |
|---|---|---|
| **RI-1** IA nunca aprova, assina ou protocola | Identidades de integração sem capacidade de aprovar/assinar/exportar; ausência de estado "aprovado pela IA"; botões de aprovação só para papéis humanos com reautenticação leve; assinatura qualificada do advogado fora da plataforma; nenhum botão ou API de protocolo; comunicações redigidas por IA só com liberação humana | DEC-INT-002, DEC-INT-007, DEC-INT-011, REQ-SIG-001 a 003, REQ-SIG-008, REQ-TRB-007, REQ-POR-004, REQ-UX-006, REQ-FLX-003, EST-DOC-006, EST-MIN-004 |
| **RI-2** Todo dado extraído cita documento e página | Chip de citação em toda tela; "Sem fonte" bloqueia uso como fato; citação fixada na versão do documento; paginação imutável do documento montado; visão de fonte | REQ-FNT-001 a 020, REQ-POR-024, REQ-WA-037, CMP-001 a 003, REQ-UX-005 |
| **RI-3** Exportação só após aprovação e idêntica à última aprovada | Recibo com hash; exportação bloqueada sem aprovação; documento para assinatura é sempre versão aprovada; arquivo exportado sem marcas; anexo de fontes separado | REQ-FLX-003, REQ-FLX-005, REQ-FNT-006, REQ-FNT-007, REQ-SIG-001, MSG-065 a 068, REQ-UX-012, REQ-UX-024 |
| **RI-4** Prazos internos automatizados; processuais humanos | Dois componentes de prazo distintos; candidatos a prazo só confirmados por humano; calendário só exporta confirmados; portal não exibe prazo processual ao cliente como compromisso; lembretes de prazo interno por cron | REQ-TRB-001 a 003, REQ-CAL-003, REQ-CAL-007, REQ-POR-007, REQ-UX-009, CMP-010, FLX-006, REQ-WA-012 |
| **RI-5** Auditoria e versões imutáveis | Auditoria de acesso, resgate de link, visualização de fonte, aprovações, confirmações, opt-ins; payload bruto de integração imutável | REQ-ACS-010, REQ-FNT-010, REQ-WA-018, REQ-SIG-004, DEC-INT-003, TLA-ADM-009 |
| **RI-6** Índice de Preparação por caso | Componente com nota fixa; recálculo por evento; exibição no cabeçalho do workspace | CMP-008, REQ-UX-010, REQ-UX-014, REQ-FLX-006, MSG-060 |
| **RI-7** Isolamento por tenant provado em CI | Roteamento de webhook por chave de tenant com quarentena; testes de acesso cruzado no portal; link profundo dentro do tenant; tela sem permissão não revela existência | REQ-INT-004, REQ-WA-029, REQ-ACS-009, REQ-FNT-011, REQ-EST-005, DEC-INT-008 |

---

## 19. Riscos adicionais (complementam a seção 2.9)

| ID | Risco | Mitigação principal |
|---|---|---|
| RSK-INT-011 | Promessa comercial de monitoramento processual ou de prazo automático sem lastro de fonte e de termos (mercado já tem reclamações sobre intimações, [BENCH]) | DEC-INT-014; textos comerciais revisados; entrada manual e candidatos a prazo em F1. |
| RSK-INT-012 | **Aprovação por inércia** (advogado clica "aprovar" sem conferir) esvazia o diferencial de governança | REQ-FLX-002 (fontes obrigatórias abertas ou justificativa), recibo com achados, EXP-007; indicadores internos de tempo de conferência na auditoria (sem uso punitivo; política do escritório). |
| RSK-INT-013 | Link de acesso encaminhado ou aberto por terceiro (aparelho compartilhado, família) | Dois níveis de acesso, passo-up por canal distinto, "Não sou eu", revogação, nada sensível no nível 1. |
| RSK-INT-014 | **Foto de celular de baixa qualidade** degrada OCR e a precisão de região, enfraquecendo a citação por página | Orientação ao cliente, compressão com piso, sugestão de reenvio como documento, marcação "leitura difícil", EXP-003. |
| RSK-INT-015 | Cliente espera resposta humana imediata no WhatsApp fora do expediente | MSG-026 informa que é mensagem automática, horário e como falar com pessoa; resposta automática determinística fora do expediente. |
| RSK-INT-016 | Fadiga de notificação e aumento de bloqueios | Teto de frequência, parada ao concluir, opt-out claro. |
| RSK-INT-017 | Exclusão digital: clientes idosos ou com baixo letramento digital não conseguem usar o portal | Linguagem simples, upload assistido, contato humano visível, JRN-POR-010. |
| RSK-INT-018 | Indisponibilidade de fornecedor externo (Meta, e-mail, assinatura, gateway) | Portas com fallback; estados de integração visíveis; tarefas manuais. |
| RSK-INT-019 | Retrofit de acessibilidade tardio é caro | Tokens e componentes acessíveis desde F0; teste em CI (REQ-ACC-024). |
| RSK-INT-020 | Desalinhamento entre o texto do consentimento/opt-in e a base legal escolhida | Textos jurídicos como modelos; revisão registrada antes do piloto (VER-014). |
| RSK-INT-021 | Cobrança/implantação percebida como "tecnologia + serviço jurídico a preço único" (Resolução OAB-RJ 616/2026, ad referendum, [BENCH]) | REQ-PAG-008; VER-043. |

---

## 20. Experimentos de validação (hipóteses H4 a H7)

Os critérios numéricos abaixo são **valores-proposta** para decisão interna, não limites de mercado.

| ID | Hipótese | Método | Métrica | Critério de decisão (proposta) |
|---|---|---|---|---|
| EXP-001 | **H4**: o cliente sobe documentos via WhatsApp com mais facilidade que pelo portal | Piloto com escritório-piloto em São Luís; comparar upload por conversa x portal com os mesmos tipos de documento; observar tarefa cronometrada | Taxa de conclusão da solicitação, tempo até o envio completo, taxa de documentos legíveis, reenvios, taxa de não classificados | Se a conclusão por conversa não superar o portal ou a taxa de ilegíveis for muito maior, manter só portal como padrão. |
| EXP-002 | **H5**: templates de utilidade são aprovados como utilidade e sem atrito | Submeter TPL-WA-001 a 009 a conta de teste; registrar aprovação, categoria atribuída, rejeições e recategorizações; repetir com variações de redação | % aprovado como pretendido; tempo de aprovação; causas de rejeição | Meta: todos os templates críticos (001 a 004, 007) aprovados como utilidade antes do piloto; senão, reescrever e reavaliar custo. |
| EXP-003 | Piso de qualidade de compressão e foto de celular preservam OCR e citação | Conjunto de documentos reais anonimizados fotografados em condições variadas e comprimidos em níveis; medir leitura e precisão de região | Taxa de campos corretos, taxa de região ancorada, taxa de "leitura difícil" | Definir piso de compressão e orientações de foto; documentar limites. |
| EXP-004 | Textos do portal são compreendidos por leigos | Teste de compreensão com leitores de perfil variado, incluindo baixa escolaridade | Compreensão do próximo passo, erros de tarefa | Revisar textos que falharem. |
| EXP-005 | **H6**: o advogado confia na triagem citada e confere a fonte | Tarefa com erros plantados (nome, valor, data trocados); medir se encontram, quanto tempo levam, uso da visão de fonte e do "conferido em lote", confiança declarada | Taxa de detecção, tempo por documento, % de campos com fonte aberta, escala de confiança | Se a detecção com visão de fonte não superar leitura sem ela, revisar o desenho antes de ampliar. |
| EXP-006 | **H7**: disposição a pagar | Fora do escopo de UX; este documento fornece medições de ganho de tempo (tarefas cronometradas) que alimentam a análise comercial | Horas administrativas economizadas por escritório | Entregar dados ao documento comercial. |
| EXP-007 | O diálogo de aprovação equilibra rigor e atrito | Comparar variantes (com e sem leitura obrigatória dos achados, com e sem reautenticação) | Tempo, cancelamentos, tratamento de achados, percepção de rigor | Escolher a variante com menos aprovação por inércia sem atrito inaceitável. |
| EXP-008 | A acessibilidade real do portal e da visão de fonte | Testes com usuários de leitores de tela e de ampliação | Tarefas concluídas, barreiras | Corrigir barreiras antes da fase seguinte. |
| EXP-009 | Expectativa de resposta e horário no WhatsApp | Observação no piloto: mensagens fora do horário e tempos de resposta | Volume de mensagens livres fora do horário | Ajustar MSG-026 e horários. |

---

## 21. Dependências e pedidos a outros documentos

| ID | Destinatário | Pedido |
|---|---|---|
| DEP-INT-001 | Arquiteto (D1) | Onde roda o endpoint de webhook (Edge Function ou NestJS) e a fronteira com workers, dado o contrato de REQ-WA-024 a 031 (resposta rápida, caixa de entrada idempotente). |
| DEP-INT-002 | Arquiteto (D3) | Modelo de identidade do cliente: Supabase Auth ou token de portal próprio; como o RLS enxerga o papel Cliente (REQ-ACS-001 a 011). |
| DEP-INT-003 | Arquiteto (D5) | Limites das filas para picos de webhooks e de lotes de OCR; backoff e reentrega. |
| DEP-INT-004 | Arquiteto | Esquema de auditoria e de aprovação com permissões que impeçam IA e integrações de gravar aprovação (DEC-INT-002); definição de hash e de "versão aprovada". |
| DEP-INT-005 | Arquiteto / pipeline documental | Armazenar por citação: documento, versão (hash), página, região normalizada, método, confiança, versão do extrator; paginação imutável do documento montado (seção 16.1). |
| DEP-INT-006 | Arquiteto / H1 | Fidelidade do .docx e como o editor integrado preserva a estrutura e as marcas de origem das variáveis (CMP-015, TLA-ADV-006). |
| DEP-INT-007 | Segurança | Política de reautenticação leve para aprovação; parâmetros de link e código (VER-023); cofre de segredos (DEC-INT-010); varredura de malware. |
| DEP-INT-008 | Jurídico | Textos de opt-in, LGPD e ciência de IA; base legal; retenção; assinatura (VER-014, 027, 030, 043, 044). |
| DEP-INT-009 | Comercial | Franquias e pacotes expressos por categoria de mensagem e por páginas de OCR; contrato de excedente e de inadimplência (REQ-PAG-004, 005, 009). |
| DEP-INT-010 | QA | Casos de CI para RI-7 sobre roteamento de webhook, portal e link profundo; suíte de acessibilidade (REQ-ACC-024). |

---

## 22. Pendências de verificação

Nada abaixo deve ser tratado como fato até ser resolvido. "Fonte provável" é onde procurar, não resultado.

| ID | O que verificar | Fonte provável |
|---|---|---|
| VER-001 | Data de vigência e texto integral das páginas da Meta lidas nesta sessão (a leitura devolve resumo e não expõe data) | Documentação oficial da Meta |
| VER-002 | Consequências de qualidade baixa do número (a página de limites não descreve rebaixamento) e regras de denúncia e bloqueio | Documentação de qualidade da Meta |
| VER-003 | Preço por mensagem em BRL, faturamento local no Brasil (a página indicava como esperado para o segundo semestre de 2026, data pendente), custo de utilidade fora da janela e de autenticação | Tabela de preços da Meta |
| VER-004 | Se lembrete de documento pendente é aceito como **utilidade** (e o risco de TPL-WA-008) | Teste de submissão (EXP-002) |
| VER-005 | Texto oficial da regra sobre assistentes de IA de uso geral nos termos da Solução de Negócios (só havia fonte de terceiro) e aplicabilidade ao fluxo | Termos da Solução de Negócios do WhatsApp |
| VER-006 | Política de Mensagens Comerciais: restrições a serviços jurídicos, a coleta de documentos pessoais ou dados sensíveis e à confidencialidade (página não pôde ser lida) | Política oficial |
| VER-007 | Modelo de conexão por escritório: cadastro incorporado, exigências para provedor de tecnologia ou parceiro, titularidade da conta, faturamento | Documentação de parceiros da Meta |
| VER-008 | Campos da API para qualidade, limite, nome de exibição e verificação do negócio | Referência da API |
| VER-009 | Botão de URL com sufixo dinâmico em templates | Referência de templates |
| VER-010 | Se o template pode apontar para domínio de provedor de assinatura | Regras de templates |
| VER-011 | Nomes dos estados de template e dos eventos de mudança de categoria | Referência da API |
| VER-012 | Regras de publicidade e captação da advocacia (provimentos da OAB) para eventual mensagem de marketing | OAB (texto oficial) |
| VER-013 | Comportamento de confirmação de leitura no WhatsApp | Documentação |
| VER-014 | Base legal LGPD das comunicações e do tratamento, retenção, guarda, eliminação, retenção de IP, resposta a titulares | Jurídico e DPO |
| VER-015 | Variação do nono dígito em números brasileiros no identificador do remetente | Teste e documentação |
| VER-016 | Nomes exatos de eventos e campos do webhook (mensagem, status, alertas de conta, capacidade, categoria) | Referência de payload |
| VER-017 | Recompressão de imagens enviadas como foto e preservação ao enviar como documento | Teste em aparelhos |
| VER-018 | Contexto de resposta (mensagem respondida) no payload recebido | Referência de payload |
| VER-019 | Limites de botões de resposta e listas interativas | Referência de mensagens interativas |
| VER-020 | Regras de variáveis em templates (formato numerado ou nomeado, tamanho, posição, exemplos exigidos) | Regras de templates |
| VER-021 | Tempo típico de aprovação de templates e do nome de exibição | Teste (EXP-002) |
| VER-022 | Autenticação do cliente: Supabase Auth (magic link por e-mail) vs. token próprio para link por WhatsApp | Arquiteto (D3); documentação do Supabase |
| VER-023 | Parâmetros finais de validade, tentativas e bloqueio de link e código | Segurança e testes |
| VER-024 | Ferramenta de proteção contra abuso sem desafio cognitivo | Segurança |
| VER-025 | Provedores de e-mail transacional: recursos, limites, preços, reputação | Avaliação |
| VER-026 | Adequação do SMTP padrão do Supabase Auth a produção (limites) | Documentação do Supabase |
| VER-027 | Nível de assinatura aceito para procuração, contrato de honorários e consentimentos, incluindo aceitação por tribunais | Jurídico |
| VER-028 | Provedores de assinatura: API, autenticação de callbacks, preço, validade da trilha | Documentação dos provedores |
| VER-029 | Nível jurídico e fluxo da assinatura gov.br para este uso | gov.br e jurídico |
| VER-030 | Texto oficial da Recomendação OAB 01/2024 (itens citados vêm de resumo; número "001/2024" não confirmado no texto, [BENCH]) | PDF oficial da OAB |
| VER-031 | APIs de calendário: escopos OAuth, cotas e verificação de aplicativo | Documentação dos provedores |
| VER-032 | Regras de fuso e feriados para lembretes | Definição de produto |
| VER-033 | DataJud: vigência dos termos (leitura da v1.2 de 27/11/2023), compatibilidade com uso comercial (cl. 3.3 e 3.8) e LGPD (cl. 4.2) | CNJ e jurídico |
| VER-034 | DJEN, Domicílio Judicial Eletrônico e Portal Jus.br: existência de API para terceiros e termos (páginas do CNJ não puderam ser lidas) | CNJ |
| VER-035 | Legalidade e termos de raspagem de consultas de tribunais, incluindo o TJMA | Tribunais e jurídico |
| VER-036 | Interoperabilidade nacional do PJe e acesso por certificado do advogado | CNJ, tribunais |
| VER-037 | Agregadores de monitoramento: API, revenda, preços, cobertura (incluindo TJMA) | Fornecedores |
| VER-038 | Regras de contagem de prazos e base de feriados forenses para eventual sugestão | Jurídico |
| VER-039 | Gateways de cobrança: API, autenticação de webhook, taxas | Fornecedores |
| VER-040 | Pix recorrente ou automático e boleto no gateway escolhido | Fornecedores e Banco Central |
| VER-041 | Emissão de NFS-e no município do prestador | Prefeitura e contabilidade |
| VER-042 | Política de inadimplência: carência, restrição, suspensão e direito de exportação | Jurídico e comercial |
| VER-043 | Texto oficial e status da Resolução OAB-RJ 616/2026 (ad referendum), posição do Conselho Federal e eventual norma da OAB-MA; aplicabilidade ao modelo de implantação | OAB |
| VER-044 | Cobrança de honorários pelo escritório: arquitetura de contas, divisão de pagamento e regras da OAB sobre valores de clientes | Jurídico |
| VER-045 | Envio retomável no Supabase Storage: suporte, limites e comportamento com URLs assinadas | Documentação do Supabase |
| VER-046 | Comportamento do navegador embutido ao abrir links do WhatsApp em iOS e Android | Teste em aparelhos |
| VER-047 | Envio de fotos em formato HEIC por navegadores móveis e conversão | Teste |
| VER-048 | Faixas atuais de Core Web Vitals consideradas "boas" | Documentação do Google |
| VER-049 | Suporte e limitações de PWA no iOS | Documentação da Apple e teste |
| VER-050 | Matriz fina de permissões e distinção entre PAP-ADM e PAP-ADV, e se PAP-APO valida documentos | Segurança e produto |
| VER-051 | Obrigações legais de acessibilidade do portal e adoção do eMAG como referência | Jurídico |
| VER-052 | Acessibilidade do PDF gerado pelo renderizador (marcação e ordem de leitura) | Teste do worker |
| VER-053 | Recrutamento de pessoas com deficiência para os testes do piloto | Operação |
| VER-054 | Formato de valores de cor e versão do shadcn/ui adotada | Time de front |
| VER-055 | Conferência dos números de critérios WCAG 2.2 citados contra o texto oficial do W3C | W3C |
| VER-056 | Combinações de leitor de tela e navegador a priorizar | QA de acessibilidade |
| VER-057 | Ferramenta de teste automatizado de acessibilidade em CI | Time de QA |

---
