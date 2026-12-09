# 07 — Segurança, LGPD e Conformidade OAB

Documento do Engenheiro de Segurança e Conformidade. Plataforma de Gestão Jurídica com IA (SaaS multi-tenant para escritórios de advocacia).

Convenções: PT-BR formal. IDs estáveis com prefixo `SEC-`. Sem datas de calendário (fases e ordem). **VERIFICAR** marca o que não foi confirmado em texto oficial ou documentação do fornecedor; todos os VERIFICAR são consolidados na seção 20. Nada neste documento é parecer jurídico: pontos de enquadramento legal devem ser validados por advogado(a) especializado(a) em proteção de dados e ética profissional antes de virarem texto contratual ou comunicação ao mercado.

Insumos: brief compartilhado (`00_BRIEF_COMPARTILHADO.md`), especificação do produto (seções 3.3 e 7), benchmarking (seções de regulação e lacunas). As recomendações de arquitetura aqui são propostas do ponto de vista de segurança; as decisões D1–D5 pertencem ao Arquiteto (ver seção 19).

---

## 1. Objetivo, escopo e princípios

### 1.1 Objetivo
Definir o modelo de ameaças, os controles, os processos e as evidências necessárias para que o produto cumpra três promessas verificáveis, que são também os diferenciais comerciais:

1. Nenhum dado de um escritório é acessível por outro escritório (regra inviolável 7).
2. A IA não aprova, não assina, não protocola e não exporta (regra inviolável 1), e isso é imposto por mecanismos técnicos auditáveis.
3. O sigilo profissional advogado-cliente é preservado por desenho: acesso mínimo, rastreável, sem uso secundário dos dados.

### 1.2 Escopo
Componentes: front Next.js (painel e portal do cliente); API NestJS; Postgres/Supabase (RLS, Auth, Storage, Queues, Cron, Edge Functions, Realtime); pgvector; camada de IA (abstração Gemini/Claude); workers Node/Python (OCR, extração, preenchimento DOCX/PDF); integração Meta WhatsApp Cloud API; pipeline de CI/CD; operação (suporte, observabilidade, backup).

Fora de escopo deste documento: segurança física de escritórios clientes; segurança dos dispositivos dos usuários finais (tratada apenas como premissa de risco residual); sistemas de tribunais (PJe etc.), pois o produto não protocola (regra 1).

### 1.3 Princípios (SEC-PRN)

| ID | Princípio | Consequência de projeto |
|---|---|---|
| SEC-PRN-001 | Negar por padrão | Toda rota, tabela, bucket e fila nasce sem acesso; liberar é ato explícito e revisado. |
| SEC-PRN-002 | Defesa em profundidade para o tenant | Isolamento em pelo menos três camadas independentes: autorização na aplicação, RLS no banco, caminho/credencial de armazenamento. Falha de uma não pode expor dados. |
| SEC-PRN-003 | A IA é um ator não confiável e sem poder de efeito | Entrada da IA é tratada como hostil (documentos de terceiros); saída da IA é tratada como não confiável até validada e aprovada por humano. |
| SEC-PRN-004 | Trava técnica antes de política | Regras invioláveis são impostas por constraints, permissões de banco e verificação de hash, não por instrução em prompt nem por convenção. |
| SEC-PRN-005 | Mínimo privilégio e mínimo dado | Cada serviço, job e usuário recebe o menor escopo (tenant, caso, operação, tempo) e o menor conjunto de dados possível. |
| SEC-PRN-006 | Evidência contínua | Todo controle relevante produz evidência automática (teste em CI, log imutável, relatório de verificação), não apenas declaração. |
| SEC-PRN-007 | Honestidade sobre limites | O que o produto não garante é declarado (por exemplo, "citação confere o trecho, não a vigência"). O benchmarking mostra que alegar sem declarar limites é risco reputacional. |
| SEC-PRN-008 | Segregação de funções | Quem desenvolve não opera produção sem rastro; quem opera não lê conteúdo de tenant sem autorização do tenant; quem aprova não é a IA. |

---

## 2. Classificação de dados (SEC-DAT)

| ID | Classe | Exemplos | Tratamento mínimo |
|---|---|---|---|
| SEC-DAT-001 | C4 — Sigilo profissional / conteúdo de caso | Documentos enviados e produzidos, texto OCR, dados extraídos, minutas, resumos de IA, embeddings, mensagens do cliente, notas internas | Isolado por tenant e por caso; cifrado em trânsito e em repouso; acesso registrado; nunca usado para treino; sem cópia em logs ou ferramentas de observabilidade; retenção definida pelo tenant. |
| SEC-DAT-002 | C3 — Dado pessoal de titulares | Nome, CPF, RG, e-mail, telefone/WhatsApp, endereço, qualificação das partes (incluindo terceiros e parte contrária) | Idem C4 quando associado a caso; campos de identificação com cifra de campo (SEC-CRY-004); minimização em respostas de API e logs. |
| SEC-DAT-003 | C3S — Dado pessoal sensível (art. 11 da LGPD) e dados de crianças/adolescentes (art. 14) | Saúde (previdenciário, indenizações), filiação sindical, origem racial, convicção religiosa/política, biometria; casos de família | Tratamento C3 reforçado: base legal específica (seção 12), RIPD obrigatório internamente, opção de caso restrito (SEC-CTL-027) e de IA desabilitada por caso (SEC-SIG-006). |
| SEC-DAT-004 | C2 — Dados de conta e operação do tenant | Usuários, papéis, configurações, templates .docx do escritório, tarefas, prazos | Controle de acesso por papel; templates tratados como C4 (podem conter dados e identidade do escritório). |
| SEC-DAT-005 | C2 — Trilha de auditoria | Eventos de auditoria, aprovações, exportações | Imutável (seção 13); contém ponteiros e hashes, não conteúdo C4, sempre que possível. |
| SEC-DAT-006 | C1 — Telemetria técnica | Métricas, traces sem payload, contadores de custo | Sem identificadores de titulares; amostragem; redação automática. |
| SEC-DAT-007 | C0 — Público | Site institucional, documentação pública | Sem restrição. |
| SEC-DAT-008 | Segredos | Chaves, tokens, certificados, senhas | Seção 8. Nunca em repositório, log, banco em claro ou prompt. |

Dados derivados (OCR, embeddings, resumos) herdam a classe do documento de origem (SEC-DAT-001). Embeddings não são considerados anonimizados.

---

## 3. Atores, papéis e fronteiras de confiança

### 3.1 Atores

| ID | Ator | Confiança | Observação |
|---|---|---|---|
| SEC-ACT-001 | Administrador do escritório (sócio/gestor) | Alta dentro do tenant | Gerencia usuários, permissões, templates, exportação de auditoria. |
| SEC-ACT-002 | Advogado | Alta dentro dos casos aos quais pertence | Único papel que aprova minutas e documentos. |
| SEC-ACT-003 | Estagiário/assistente | Média | Sem aprovação final; sem exportação de minuta (configurável). Alinhado a supervisão (Rec. OAB, item 3.6 conforme resumo; VERIFICAR). |
| SEC-ACT-004 | Financeiro/administrativo | Média | Sem acesso ao conteúdo de casos por padrão. |
| SEC-ACT-005 | Colaborador externo (correspondente, perito, parceiro) | Baixa | ACL por caso, prazo, sem exportação; ameaça de vazamento lateral. Entra apenas em fase posterior, com as mesmas travas. |
| SEC-ACT-006 | Cliente final (portal) | Baixa a média | Autenticação por magic link/OTP; vê somente o que foi explicitamente liberado (spec, Módulo C). |
| SEC-ACT-007 | Contato do WhatsApp | Não confiável | Remetente inbound pode ser qualquer pessoa. |
| SEC-ACT-008 | Equipe da plataforma (suporte, SRE, dev) | Alta, mas sem acesso permanente a C4 | Break-glass (SEC-CTL-028). |
| SEC-ACT-009 | Workers e jobs | Serviço confiável para código, não confiável para entrada | Executam parsing de arquivos hostis. |
| SEC-ACT-010 | Provedores de IA, Meta, Supabase, nuvem de workers | Subprocessadores | Contrato, ZDR, registro de subprocessadores (SEC-LGPD-014). |
| SEC-ACT-011 | Atacante externo, concorrente, ex-funcionário de escritório, parte contrária, cliente malicioso | Hostil | Ver STRIDE. |

### 3.2 Matriz mínima de papéis (SEC-RBAC)

Proposta inicial; a implementação final é do Arquiteto/Dev. Toda célula "não" é imposta no servidor e no banco.

| Ação | Admin | Advogado | Estagiário | Financeiro | Externo | Cliente (portal) | Staff plataforma |
|---|---|---|---|---|---|---|---|
| Ler casos do tenant (sem caso restrito) | sim | só casos atribuídos (ou todos, por política do tenant) | só atribuídos | não | só ACL | só liberados | não (break-glass) |
| Subir documento | sim | sim | sim | não | conforme ACL | sim (solicitações abertas) | não |
| Disparar IA em caso | sim | sim | sim (política do tenant) | não | não | não | não |
| Aprovar documento/minuta (SEC-CTL-040) | não | sim | não | não | não | não | não |
| Exportar minuta aprovada | sim (leitura da versão aprovada) | sim | configurável | não | não | não | não |
| Confirmar prazo processual | não | sim | configurável (propõe, não confirma) | não | não | não | não |
| Gerir usuários e papéis | sim | não | não | não | não | não | não |
| Ver auditoria do tenant | sim | próprio histórico | não | não | não | não | só metadados em break-glass |
| Configurar WhatsApp | sim | não | não | não | não | não | não |

IDs de requisito: SEC-RBAC-001 (matriz versionada em código e testada); SEC-RBAC-002 (mudança de papel exige MFA recente e gera evento de auditoria); SEC-RBAC-003 (último admin do tenant não pode ser removido sem transferência).

### 3.3 Fronteiras de confiança (diagrama lógico)

```
[Navegador do usuário]  [Navegador do cliente]  [WhatsApp do cliente]
        |                       |                        |
        |  TLS                  |  TLS                   |  Meta Cloud API
        v                       v                        v
   +-------------------- Borda: WAF / rate limit / CSP ---------------+   <- F1
   |   Next.js (painel/portal)        Webhook receiver (assinatura)   |
   +------------------------------+-----------------------------------+
                                  v                                       <- F2
                  NestJS API  (policy layer + tenant context)
                                  |
         +------------------------+--------------------------+
         v                        v                          v
   Postgres (RLS)           Storage (privado)          Queues/Cron/Edge     <- F3
         |                        |                          |
         +------------------------+--------------------------+
                                  v                                       <- F4
                  Workers (sandbox, egress allowlist)
                                  v                                       <- F5
                  AI Gateway ---> Provedor de IA (ZDR)                    <- F6
```

F1 a F6 são as fronteiras onde se aplica validação de entrada, autenticação e autorização. Em F3, o banco não confia na API (RLS própria); em F4, workers não confiam nos arquivos; em F5 e F6, o conteúdo enviado ao modelo é tratado como dado e a resposta como entrada não confiável.

---

## 4. Modelo de ameaças: STRIDE por componente

Legenda STRIDE: S spoofing, T tampering, R repudiation, I information disclosure, D denial of service, E elevation of privilege. Severidade proposta (Crit/Alta/Média) considera impacto no sigilo e no isolamento. Os controles referenciam IDs das seções 5 a 7.

### 4.1 Front-end Next.js (painel e portal)

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-001 | S | Phishing de página falsa do escritório/plataforma para capturar magic link | Alta | SEC-CTL-012, SEC-CTL-013, SEC-CTL-061 |
| SEC-THR-002 | T/I | XSS armazenado via conteúdo de documento, nome de arquivo ou texto de IA exibido no editor/visualizador | Alta | SEC-CTL-003, SEC-CTL-007, SEC-AI-007 |
| SEC-THR-003 | I | Vazamento de token do portal por Referer, histórico, logs de proxy, pré-visualização de link | Alta | SEC-CTL-012, SEC-CTL-003 |
| SEC-THR-004 | E | Esconder botão no front como "controle" (aprovar, exportar) sem checagem no servidor | Crit | SEC-CTL-021, SEC-CTL-040, SEC-CTL-041 |
| SEC-THR-005 | I | Dados de caso em cache do navegador, service worker ou armazenamento local em dispositivo compartilhado | Média | SEC-CTL-008 |
| SEC-THR-006 | T | CSRF em ações de aprovação/exportação | Alta | SEC-CTL-005 |

### 4.2 API NestJS

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-010 | E | IDOR/BOLA: trocar ID de caso, documento, minuta, tarefa ou cliente na URL/corpo (ver 5.1) | Crit | SEC-CTL-015, SEC-CTL-021, SEC-CTL-022, SEC-CTL-023, SEC-CTL-024, SEC-CI-004 |
| SEC-THR-011 | E | BFLA: papel inferior chama rota de papel superior (aprovar, gerir usuários, confirmar prazo) | Crit | SEC-RBAC-001, SEC-CTL-021 |
| SEC-THR-012 | E | Mass assignment: cliente envia `tenant_id`, `approved_by`, `actor_type`, `status` no corpo | Crit | SEC-CTL-015, SEC-CTL-009 |
| SEC-THR-013 | T | Injeção SQL/ORM em filtros e ordenação dinâmicos | Alta | SEC-CTL-009 |
| SEC-THR-014 | I | Respostas verbosas (stack trace, campos extras, contagens que revelam existência de outro tenant) | Média | SEC-CTL-010b, SEC-CTL-009 |
| SEC-THR-015 | R | Usuário nega ter aprovado/exportado; admin altera histórico | Alta | SEC-CTL-040, SEC-AUD-001 a SEC-AUD-008 |
| SEC-THR-016 | D | Abuso de endpoints caros (IA, OCR, geração DOCX) por um tenant, esgotando fila/orçamento de todos | Alta | SEC-CTL-002, SEC-CTL-056, SEC-AI-014 |
| SEC-THR-017 | T | Condição de corrida: exportar enquanto nova versão é salva, exportando algo diferente do aprovado | Crit | SEC-CTL-041 |
| SEC-THR-018 | E | SSRF via URL fornecida (webhook de cadastro, importação por link) | Média | SEC-CTL-051 |

### 4.3 Banco de dados Postgres/Supabase (RLS)

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-020 | I/E | Tabela criada sem RLS ou com RLS sem FORCE, exposta por API automática do Supabase | Crit | SEC-CTL-022, SEC-CI-001, SEC-CI-002 |
| SEC-THR-021 | I | Política RLS permissiva em UPDATE/INSERT permitindo mover linha para outro tenant (falta de WITH CHECK) | Crit | SEC-CTL-022, SEC-CI-003 |
| SEC-THR-022 | I | Função `SECURITY DEFINER`, view ou RPC que ignora RLS (view com privilégios do dono) | Crit | SEC-CTL-025, SEC-CI-005 |
| SEC-THR-023 | E | Chave `service_role` (ignora RLS) vazada no front, em Edge Function mal escrita ou em log | Crit | SEC-CTL-026, SEC-SEC-002, SEC-SEC-003 |
| SEC-THR-024 | I | Referência cruzada: linha de um tenant aponta para linha de outro via FK simples | Alta | SEC-CTL-023 |
| SEC-THR-025 | T | Atualização/remoção em tabelas de auditoria e versões por usuário privilegiado ou bug | Crit | SEC-AUD-002, SEC-AUD-003 |
| SEC-THR-026 | I | Contexto de tenant (variável de sessão/claim) vazado entre requisições em pool de conexões | Crit | SEC-CTL-016 |
| SEC-THR-027 | I | Backup/restauração de um tenant expõe dados de outro ou ressuscita dados eliminados | Alta | SEC-DR-006, SEC-RET-006 |
| SEC-THR-028 | I | Consultas analíticas internas (métricas de produto) acessam conteúdo C4 | Alta | SEC-SIG-004 |

### 4.4 Supabase Auth

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-030 | S | Credential stuffing/phishing de advogados e admins | Alta | SEC-CTL-010, SEC-CTL-006 |
| SEC-THR-031 | S | Magic link reencaminhado, interceptado em e-mail/WhatsApp comprometido ou consumido por scanner de links | Alta | SEC-CTL-012, SEC-CTL-013, SEC-CTL-014 |
| SEC-THR-032 | E | Usuário alterando seus próprios claims/metadados (papel, tenant) quando o claim vem de campo editável | Crit | SEC-CTL-015 (claims de tenant e papel derivados de tabela de membership, não de metadado editável pelo usuário; VERIFICAR mecanismo de claims customizados do Supabase) |
| SEC-THR-033 | S | Sessão roubada (XSS, malware, dispositivo compartilhado) | Alta | SEC-CTL-011, SEC-CTL-003 |
| SEC-THR-034 | E | Convite de usuário reutilizável ou sem expiração leva a ingresso em tenant errado | Alta | SEC-CTL-017 |
| SEC-THR-035 | S | Ex-colaborador do escritório mantém acesso | Alta | SEC-CTL-016b, SEC-RBAC-002 |

### 4.5 Storage (documentos) e URLs assinadas

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-040 | I | Abuso de URL assinada: compartilhamento, vazamento em log/Referer, reutilização após perda de permissão (ver 5.3) | Alta | SEC-CTL-031, SEC-CTL-034 |
| SEC-THR-041 | I | Enumeração de caminhos `/{tenant_id}/{processo_id}/...` | Alta | SEC-CTL-024, SEC-CTL-030, SEC-CTL-033 |
| SEC-THR-042 | E | Política de bucket permite `authenticated` ler diretamente sem passar pela API | Crit | SEC-CTL-030, SEC-CI-006 |
| SEC-THR-043 | T | Upload sobrescreve objeto existente (documento já aprovado/exportado) | Alta | SEC-CTL-031, SEC-CTL-033 |
| SEC-THR-044 | T/D | Arquivo malicioso (malware, zip bomb, PDF/DOCX com conteúdo ativo) | Alta | SEC-CTL-032, SEC-CTL-050 |
| SEC-THR-045 | I | Download em massa por conta comprometida ou colaborador desleal | Alta | SEC-CTL-035, SEC-AUD-005 |
| SEC-THR-046 | I | Documento exportado circula fora do controle (inerente) | Média | Risco aceito e comunicado; rastreio por registro de exportação (SEC-AUD-005). Marca d'água opcional, VERIFICAR utilidade. |

### 4.6 Filas, Cron e Edge Functions

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-050 | T/E | Mensagem forjada ou alterada na fila faz worker processar documento de outro tenant | Crit | SEC-CTL-052, SEC-CTL-056 |
| SEC-THR-051 | I | Payload de fila ou dead-letter com conteúdo C4/PII acessível a operadores | Alta | SEC-CTL-056 |
| SEC-THR-052 | D | Tenant "barulhento" monopoliza fila (limites da fila: D5, VERIFICAR) | Alta | SEC-CTL-056, SEC-AI-014 |
| SEC-THR-053 | E | Edge Function com `service_role` sem validar JWT ou escopo | Crit | SEC-CTL-026 |
| SEC-THR-054 | T | Cron/automação cria ou altera prazo processual (viola regra 4) | Crit | SEC-CTL-044 |
| SEC-THR-055 | R | Reprocessamento duplicado envia WhatsApp duas vezes ou duplica extração | Média | SEC-CTL-056 (idempotência) |

### 4.7 Workers (OCR, extração, DOCX/PDF)

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-060 | E | Exploração de parser (PDF, imagem, DOCX/OOXML) leva a execução de código no worker | Alta | SEC-CTL-050, SEC-CTL-053, SEC-SUP-001 |
| SEC-THR-061 | I | XXE ou relações externas em OOXML buscam arquivos locais/URLs | Alta | SEC-CTL-050, SEC-CTL-054 |
| SEC-THR-062 | T | Injeção de OOXML/campos em preenchimento de template (valor com marcações que quebram o documento ou inserem conteúdo ativo) | Média | SEC-CTL-054 |
| SEC-THR-063 | I | Resíduo de arquivos temporários de um tenant lido por job de outro no mesmo host | Alta | SEC-CTL-050, SEC-CTL-055 |
| SEC-THR-064 | E | Worker com credencial ampla de banco/Storage acessa qualquer tenant | Crit | SEC-CTL-026, SEC-CTL-052 |
| SEC-THR-065 | D | Documento patológico (milhares de páginas, imagem gigante) consome recursos | Média | SEC-CTL-053 |
| SEC-THR-066 | T | Macros em modelo `.docx`/`.docm` enviado como template | Alta | SEC-CTL-032, SEC-CTL-054 |

### 4.8 Camada de IA e pgvector

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-070 | T/E | Prompt injection indireto em documento ou mensagem (ver 5.4) | Alta | SEC-AI-002 a SEC-AI-008 |
| SEC-THR-071 | I | Exfiltração por saída da IA (ver 5.5) | Crit | SEC-AI-003, SEC-AI-007 a SEC-AI-009 |
| SEC-THR-072 | I | Recuperação vetorial sem filtro de tenant/caso retorna trechos de outro caso ou tenant | Crit | SEC-CTL-036, SEC-CI-007 |
| SEC-THR-073 | I | Provedor retém ou treina com conteúdo do escritório (H3) | Alta | SEC-AI-010, SEC-AI-016, SEC-LGPD-015 |
| SEC-THR-074 | T | Dado extraído sem citação ou com citação inventada aparece como fato | Alta | SEC-AI-006 |
| SEC-THR-075 | E | IA aprova, assina, protocola ou exporta por brecha de ferramenta/integração | Crit | SEC-AI-002, SEC-CTL-040 a SEC-CTL-043 |
| SEC-THR-076 | I | Prompts e respostas completos em logs/observabilidade/ferramentas de terceiros | Alta | SEC-AI-011, SEC-CTL-010b |
| SEC-THR-077 | R | Impossível reconstruir qual modelo/versão/entrada gerou um dado | Média | SEC-AI-012, SEC-AUD-004 |
| SEC-THR-078 | D | Custo descontrolado por loop, documento enorme ou abuso | Média | SEC-AI-014 |
| SEC-THR-079 | T | Alucinação de jurisprudência/legislação na fase de pesquisa (D.4 da spec) | Alta | SEC-AI-006, SEC-AI-018 (referência só a fonte oficial verificável; limite declarado) |

### 4.9 WhatsApp (Meta Cloud API)

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-080 | S | Webhook forjado (status de entrega ou mensagens falsas) | Alta | SEC-CTL-060 |
| SEC-THR-081 | I | Mensagem com dado do caso enviada a número errado, trocado ou reciclado | Alta | SEC-CTL-061, SEC-CTL-062 |
| SEC-THR-082 | S | Terceiro se passa pelo escritório com mensagem semelhante (smishing/phishing) | Alta | SEC-CTL-061, SEC-CTL-012 |
| SEC-THR-083 | E | Mensagem inbound do cliente com texto hostil ou mídia maliciosa processada automaticamente | Alta | SEC-CTL-066, SEC-AI-004 |
| SEC-THR-084 | D/R | Abuso de envio (spam, custo, bloqueio da conta/qualidade pela Meta) | Alta | SEC-CTL-063, SEC-CTL-065 |
| SEC-THR-085 | I | Token de acesso do WhatsApp do tenant vazado | Crit | SEC-CTL-064, SEC-SEC-004 |
| SEC-THR-086 | R | Disputa sobre "o cliente foi avisado": falta de prova de envio/entrega/consentimento | Média | SEC-AUD-005, SEC-LGPD-008 |

### 4.10 Realtime

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-090 | I | Assinatura de canal Realtime sem autorização por tenant/caso; eventos com payload completo | Alta | SEC-CTL-018 (canais com autorização por tenant e caso; eventos carregam apenas IDs; VERIFICAR modelo de autorização do Realtime na versão adotada) |

### 4.11 CI/CD, cadeia de suprimentos e operação

| ID | STRIDE | Ameaça | Sev. | Controles |
|---|---|---|---|---|
| SEC-THR-100 | T | Dependência maliciosa ou comprometida (npm, PyPI, imagens base) (ver 5.7) | Alta | SEC-SUP-001 a SEC-SUP-008 |
| SEC-THR-101 | T/E | Pipeline comprometido (ação de terceiros, segredo vazado, PR malicioso) | Crit | SEC-SUP-004, SEC-SUP-005 |
| SEC-THR-102 | I | Migração que remove RLS ou política chega à produção | Crit | SEC-CI-001, SEC-SUP-006 |
| SEC-THR-103 | I | Dados reais copiados para dev/staging | Alta | SEC-SEC-009 |
| SEC-THR-104 | E | Funcionário da plataforma lê conteúdo de tenant sem justificativa | Alta | SEC-CTL-028, SEC-AUD-006 |
| SEC-THR-105 | I | Console/dashboard do provedor (Supabase) com acesso amplo e sem MFA | Crit | SEC-SEC-007 |
| SEC-THR-106 | T | Modelo de IA atualizado pelo provedor altera comportamento (regressão de segurança/qualidade) | Média | SEC-AI-012, SEC-AI-013 |

---

## 5. Ameaças transversais em profundidade

### 5.1 IDOR/BOLA e vazamento entre tenants

Vetores específicos do produto: caso → documento → página → dado extraído → minuta → versão → aprovação; solicitação documental do portal; anexos de WhatsApp; busca semântica; exportações; auditoria; notificações.

Requisitos:

| ID | Requisito |
|---|---|
| SEC-CTL-015 | `tenant_id` e papel do ator nunca vêm do corpo, query ou cabeçalho controlado pelo cliente. São derivados no servidor a partir da sessão e de tabela de membership. |
| SEC-CTL-021 | Camada única de autorização na API (guard/policy) com "negar por padrão". Toda rota que recebe um ID de objeto carrega o objeto **pelo par (tenant, id)** e verifica relação com o ator (membro do caso, ACL, liberação ao cliente). Resposta idêntica para "não existe" e "não é seu" (404) para não permitir enumeração. |
| SEC-CTL-022 | RLS habilitada e **forçada** (FORCE) em toda tabela de negócio, com `tenant_id NOT NULL`, políticas separadas por operação (SELECT, INSERT, UPDATE, DELETE), `WITH CHECK` em INSERT/UPDATE. Tabelas sem política = sem acesso. |
| SEC-CTL-023 | Chaves estrangeiras compostas `(tenant_id, id)` entre tabelas filhas e pais, de modo que o próprio banco impeça referência entre tenants. |
| SEC-CTL-024 | Identificadores não sequenciais (UUID). Não é controle de segurança por si; apenas reduz enumeração. |
| SEC-CTL-025 | Proibido `SECURITY DEFINER`, views sem `security_invoker` e RPCs expostas que ignorem RLS, salvo exceção revisada por Segurança, com `search_path` fixo e teste dedicado. VERIFICAR a forma exata de declarar views com RLS do invocador na versão de Postgres/Supabase adotada. |
| SEC-CTL-016 | Contexto de tenant na conexão é definido por transação e limpo ao devolver ao pool; teste de vazamento entre requisições concorrentes (SEC-CI-009). |
| SEC-CTL-027 | "Caso restrito" (muralha ética/conflito de interesse): somente membros explícitos acessam, inclusive administradores do tenant, exceto por ação auditada e visível. |

O teste de isolamento de tenant em CI (seção 18) é o mecanismo de prova da regra inviolável 7.

### 5.2 Autorização do portal do cliente

Cliente é identidade externa por natureza e alvo de engenharia social. Requisitos:

| ID | Requisito |
|---|---|
| SEC-CTL-012 | O link recebido (WhatsApp/e-mail) **não consome** o token ao ser aberto por GET. Abre página neutra que exige ação do usuário (botão e/ou OTP) antes da troca por sessão, para resistir a pré-visualizadores de link e scanners. Cabeçalhos `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `noindex`. Token preferencialmente em fragmento de URL ou trocado por POST, para não aparecer em log de servidor/proxy. |
| SEC-CTL-013 | Token com entropia mínima de 128 bits (proposta: 256), armazenado apenas como hash, com escopo (cliente + conjunto de solicitações/casos autorizados), TTL curto, uso único para troca, revogável pelo advogado e automaticamente quando a solicitação encerra. Parâmetros iniciais propostos: TTL do link por solicitação de poucos dias (configurável), sessão do portal ociosa curta. Referência do benchmarking (apenas comparativo): Lavraria declara link até 30 dias, código de e-mail de 10 minutos, bloqueio após 8 tentativas; o produto deve ser mais restritivo. |
| SEC-CTL-014 | Passo adicional (OTP por e-mail ou SMS/WhatsApp, VERIFICAR custo e canal) antes de **visualizar** documentos já enviados ou atualizações do caso; upload de nova solicitação pode ser permitido com o token trocado, a critério de risco. Bloqueio progressivo por tentativas e alerta ao escritório. |
| SEC-CTL-019 | O portal expõe apenas objetos com `liberado_ao_cliente = true` (ou equivalente), definidos por ação humana do advogado e auditados; nada que a IA produz é visível ao cliente sem liberação humana. |

### 5.3 Abuso de URLs assinadas

| ID | Requisito |
|---|---|
| SEC-CTL-030 | Buckets privados; políticas de Storage negam leitura/escrita direta a `anon` e `authenticated`; todo acesso por URL assinada emitida pela API (ou função confiável). Teste em CI (SEC-CI-006). |
| SEC-CTL-031 | A URL assinada só é emitida após checagem de autorização do objeto **no momento da emissão** (SEC-CTL-021). TTL curto: proposta de 60 a 120 s para download, até 10 min para upload; upload com caminho pré-definido pelo servidor, limite de tamanho e tipo, **sem sobrescrita** (versões novas = novo objeto). Cada emissão gera evento de auditoria (ator, objeto, IP, TTL). |
| SEC-CTL-033 | Caminhos de objeto montados por IDs, jamais por nome de arquivo do usuário (evita traversal e vazamento via nome); nome original guardado como metadado sanitizado. |
| SEC-CTL-034 | Respostas de download com `Content-Disposition: attachment` (ou visualizador seguro com sandbox), `X-Content-Type-Options: nosniff`; URL não registrada em logs de aplicação; revogação prática por TTL curto (a revogação individual de URL assinada pode não existir; VERIFICAR). |
| SEC-CTL-035 | Detecção de anomalia: limites de taxa e volume de downloads por usuário/tenant, alerta ao admin do tenant e à Segurança em rajadas fora do padrão. |
| SEC-CTL-032 | Upload cai em prefixo de quarentena; validação por assinatura de bytes (magic bytes) e não por extensão; varredura antivírus; limites de tamanho/páginas; só depois "promovido" ao caminho definitivo e enfileirado para OCR. Anexos de WhatsApp seguem o mesmo caminho. |

### 5.4 Prompt injection

Superfície: texto de PDFs nativos, camada OCR, imagens com texto, metadados, nomes de arquivo, campos de DOCX, mensagens do cliente (WhatsApp/portal), diretrizes do próprio advogado (confiáveis em autoria, mas passíveis de colar texto hostil), resultado de pesquisa jurídica externa (fase D.4).

Princípio: **a injeção é presumida; o projeto limita o dano**, em vez de tentar impedir que o modelo "caia" nela.

| ID | Requisito |
|---|---|
| SEC-AI-001 | Todo acesso a modelo passa por um **AI Gateway** único (módulo interno atrás da interface do provedor, D4). Ele aplica política, registra, limita custo, chaveia provedor e é o único componente com credencial de IA. |
| SEC-AI-002 | **IA sem efeito colateral.** O modelo não recebe ferramentas que escrevam em tabelas de aprovação, exportação, prazos processuais, envio de mensagens, cadastro de usuários, nem acesso a rede, e-mail ou arquivos. Só produz saída estruturada que a aplicação valida e grava como "sugestão" (`actor_type = ai`). Isso torna a regra 1 independente da resistência do modelo a injeção. |
| SEC-AI-003 | Contexto montado **no servidor** por job com escopo (tenant, caso, lista de documentos). O modelo não escolhe qual caso/tenant consultar; recuperação vetorial recebe filtros do servidor (SEC-CTL-036). Jamais misturar documentos de casos distintos no mesmo prompt, salvo ação explícita do advogado dentro do mesmo tenant. |
| SEC-AI-004 | Separação instrução/dados: conteúdo de documentos é inserido em blocos delimitados e rotulados como não confiáveis; instrução de sistema declara que o conteúdo não contém ordens. Reconhecido como mitigação parcial, nunca como controle único. |
| SEC-AI-005 | Saída em formato estruturado validado por esquema; campos fora do esquema descartados; texto livre sanitizado antes de ir ao front. |
| SEC-AI-006 | **Validação de citação (regra 2):** todo dado extraído exige `(documento_id, página, trecho)`; o servidor confirma que o documento pertence ao caso, que a página existe e que o trecho (ou valor normalizado) ocorre no texto OCR/nativo daquela página. Sem verificação positiva: o campo fica "não verificado", não alimenta minuta automaticamente e é destacado ao revisor. Limite declarado ao usuário: a checagem confirma presença do trecho, não a correção jurídica nem a vigência. |
| SEC-AI-007 | Saída nunca renderiza HTML bruto, imagens remotas, links clicáveis gerados pelo modelo ou Markdown com URLs externas sem sanitização e allowlist (bloqueia exfiltração por imagem/link). |
| SEC-AI-008 | Workers de IA sem egress para a internet, exceto endpoints do provedor (allowlist). |
| SEC-AI-013 | Corpus de testes adversariais (documentos com instruções ocultas, texto branco, injeção em OCR, injeção multilíngue, tentativas de pedir aprovação/exportação, tentativas de vazar prompt) executado em CI e a cada troca de modelo/prompt; falha bloqueia release. |
| SEC-AI-018 | O revisor assistivo (D.5) é somente sinalizador: não corrige, não aprova, não bloqueia exportação por conta própria (a exportação é regida por SEC-CTL-041). Pesquisa jurídica (D.4, fase posterior): só exibe referência com link para fonte oficial resolvida e conferida, ou marca "não conferida". |

### 5.5 Exfiltração via IA

Cenários: (a) injeção induz o modelo a incluir dados do caso em saída que será vista por quem não deveria (por exemplo, texto enviado ao cliente); (b) saída cria URL/imagem que carrega dado; (c) cache ou contexto compartilhado entre tenants; (d) logs e ferramentas de observabilidade armazenam prompts; (e) provedor retém ou treina; (f) embeddings recuperados fora do escopo.

| ID | Requisito |
|---|---|
| SEC-AI-009 | Proibido cache semântico, memória de longo prazo ou "contexto compartilhado" entre tenants; qualquer cache de IA é chaveado por tenant e por caso e herda a retenção do caso. |
| SEC-AI-010 | Provedor sob contrato com retenção zero e proibição de treino (H3). **Não presumir ZDR por padrão**: obter confirmação contratual e técnica por provedor/modelo/região; se indisponível, aplicar plano B (retenção curta declarada ao tenant, opção de região/isolamento, desativar IA para o tenant). VERIFICAR disponibilidade e condições de ZDR para Gemini e Claude, incluindo retenção para monitoramento de abuso. |
| SEC-AI-011 | Log de IA guarda metadados (tenant, caso, job, modelo, versão, hash do prompt, IDs dos documentos/páginas de entrada, tokens, latência, resultado da validação). Conteúdo de prompt/resposta em claro **não** vai para logs de aplicação nem ferramentas de terceiros; se necessário para depuração, apenas sob ação de break-glass com TTL e consentimento do tenant. |
| SEC-AI-012 | Versões de modelo e de prompt fixadas e registradas por saída; troca de versão é mudança controlada com regressão de qualidade e segurança (SEC-AI-013). |
| SEC-AI-014 | Cotas e limites de taxa por tenant, por usuário e por job (tokens, páginas, custo), com corte seguro e alerta. |
| SEC-AI-015 | Texto livre gerado pela IA para o cliente (ex.: orientação da solicitação documental, spec Módulo C passo 2) só é enviado após aprovação humana ou a partir de modelos fixos aprovados; nunca envio autônomo de conteúdo livre. |
| SEC-AI-016 | Proibido treinar, ajustar (fine-tuning) ou avaliar modelos com conteúdo de tenants; conjuntos de avaliação usam dados sintéticos ou cedidos com autorização escrita específica. |
| SEC-AI-017 | Detecção de vazamento entre tenants: dados canário (marcadores únicos por tenant de teste) varridos nas saídas, logs e índices em ambiente de teste e, por amostragem de metadados, em produção. |
| SEC-AI-019 | Opção de **minimização antes do envio ao provedor** (mascarar CPF, endereços e nomes de terceiros quando não necessários à tarefa). Efeito sobre acurácia deve ser medido (H2); decidir por tipo de tarefa. |

### 5.6 Abuso do WhatsApp

| ID | Requisito |
|---|---|
| SEC-CTL-060 | Webhook: validar a assinatura do corpo com o segredo do app Meta (cabeçalho de assinatura HMAC da Meta; VERIFICAR nome exato e algoritmo na documentação vigente), comparar em tempo constante, rejeitar sem assinatura válida, proteger contra replay (idempotência por ID de mensagem/evento, janela de tempo), processar de forma assíncrona e responder rápido. Verificação inicial do webhook com token de verificação secreto. |
| SEC-CTL-061 | Mensagens ativas do produto usam **templates** e contêm apenas texto genérico + link para o portal (ex.: "Há uma solicitação pendente do escritório X"), **sem dado do caso, valores, nomes de partes ou conteúdo de documento**. Reduz dano de número errado e de phishing por imitação. Nome do escritório e padrão de mensagem consistentes para o cliente reconhecer o que é legítimo; orientar o escritório a avisar o cliente (canal e padrão) no onboarding. |
| SEC-CTL-062 | Vínculo número-cliente exige confirmação (o cliente confirma o recebimento via OTP no portal ou resposta); detecção de mudança/reciclagem de número (falhas de entrega, mudança de perfil, relato) suspende envios com link até reconfirmação. |
| SEC-CTL-063 | Limites por tenant: volume, frequência máxima, janela de horário (spec), orçamento (franquia da spec), circuit breaker por taxa de erro/bloqueio. Monitorar a qualidade da conta/templates (VERIFICAR métricas e política de qualidade da Meta). |
| SEC-CTL-064 | Credenciais WhatsApp por tenant (se cada escritório conectar sua conta; VERIFICAR modelo de integração e onboarding): armazenadas cifradas com chave do tenant/KMS (SEC-CRY-003), jamais em claro, nunca retornadas pela API. |
| SEC-CTL-065 | Registro de consentimento e opt-out: palavra-chave de opt-out respeitada imediatamente; histórico de consentimento (data, canal, texto exibido) guardado. VERIFICAR exigências de opt-in da política de mensagens do WhatsApp Business. |
| SEC-CTL-066 | Mídia e texto inbound são entrada **não confiável**: mídia vai à quarentena (SEC-CTL-032); texto livre não aciona IA nem automações com efeito; o remetente é associado ao cliente apenas por número verificado; mensagens de números desconhecidos são descartadas ou enviadas a triagem humana. |

Observação sobre confidencialidade: o canal WhatsApp passa por subprocessador (Meta). Não afirmar ao mercado "criptografia ponta a ponta" para a Cloud API sem confirmação. VERIFICAR o modelo de criptografia e retenção de mensagens da Cloud API e refletir no RIPD e no aviso de privacidade.

### 5.7 Cadeia de suprimentos (SEC-SUP)

| ID | Requisito |
|---|---|
| SEC-SUP-001 | Dependências com versões travadas (lockfile), instalação reproduzível, análise de vulnerabilidades (SCA) e de licenças em todo PR; SBOM gerado por release. Workers que processam arquivos hostis usam bibliotecas mínimas e sandbox (SEC-CTL-050). |
| SEC-SUP-002 | Novas dependências passam por revisão (manutenção, popularidade, escopo de permissões, scripts de instalação); proteção contra typosquatting e dependency confusion (registro/escopo privado, instalação sem scripts quando possível). |
| SEC-SUP-003 | Imagens de contêiner mínimas, fixadas por digest, escaneadas, de fonte confiável; assinadas, com proveniência verificada na implantação (VERIFICAR ferramental escolhido pelo Arquiteto). |
| SEC-SUP-004 | CI/CD endurecido: sem credenciais de longa duração (federação OIDC ou equivalente, VERIFICAR suporte da hospedagem), ações/plugins de terceiros fixados por hash, segredos com escopo por ambiente, runners isolados, proteção de branch, revisão obrigatória por humano diferente do autor, commits assinados para o ramo de release. |
| SEC-SUP-005 | Separação: PR de fork/externo não acessa segredos; deploy a produção só por pipeline, com aprovação; ninguém aplica migração manual em produção fora do fluxo (exceção = break-glass auditado). |
| SEC-SUP-006 | Migrações revisadas por checklist de segurança (RLS, índices, FKs compostas, grants); teste de isolamento roda contra o esquema migrado (SEC-CI-001). |
| SEC-SUP-007 | Registro de subprocessadores e de componentes críticos (Supabase, provedor de IA, Meta, e-mail, observabilidade) com avaliação de risco, contrato/DPA e plano de saída. |
| SEC-SUP-008 | Provedor de IA como dependência: pinagem de modelo, avaliação de regressão a cada mudança, plano de contingência (segundo provedor atrás da interface, D4), monitoramento de comunicados de incidente do fornecedor. |

---

## 6. Controles por camada (SEC-CTL)

Resumo ordenado por camada; os detalhes dos IDs principais estão nas seções 5 e 7. Esta tabela é a lista de verificação de implementação.

### 6.1 Borda e rede

| ID | Controle |
|---|---|
| SEC-CTL-001 | TLS 1.2+ (preferir 1.3), HSTS com preload após estabilização, redirecionamento HTTP->HTTPS, certificados gerenciados com renovação automática. |
| SEC-CTL-002 | WAF e rate limiting por IP, usuário, tenant e rota (limites mais rígidos em login, troca de token, OTP, IA, exportação, emissão de URL assinada). |
| SEC-CTL-003 | CSP estrita (sem `unsafe-inline` quando viável, nonces), `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (no portal) ou `strict-origin-when-cross-origin` (painel), `Permissions-Policy` restritiva. |
| SEC-CTL-004 | CORS com allowlist explícita de origens; sem `*` com credenciais. |
| SEC-CTL-005 | Proteção CSRF em operações com cookie de sessão (SameSite, token anti-CSRF ou cabeçalho customizado); reconfirmação (MFA recente) em aprovação e exportação. |
| SEC-CTL-006 | Proteção contra credential stuffing: limite por conta/IP, detecção de senhas vazadas (VERIFICAR suporte do Auth), CAPTCHA adaptativo, alertas ao usuário em novo dispositivo. |
| SEC-CTL-007 | Sanitização de HTML/rich text no editor integrado e de qualquer conteúdo derivado de documento; renderização de DOCX/PDF em visualizador isolado (iframe sandbox ou conversão no servidor). |
| SEC-CTL-008 | Dados de caso não persistidos em armazenamento local do navegador; cabeçalhos `no-store` em respostas com C4; logout apaga caches; opção de sessão curta em dispositivo compartilhado. |

### 6.2 Aplicação (API)

| ID | Controle |
|---|---|
| SEC-CTL-009 | Validação de entrada por esquema (lista de campos permitidos, sem mass assignment), consultas parametrizadas, limites de tamanho/paginação, ordenação/filtragem apenas em campos permitidos. |
| SEC-CTL-010 | MFA obrigatório (TOTP ou passkey; VERIFICAR suporte do Supabase Auth) para staff, admin e advogado; recomendado para demais; reautenticação para ações sensíveis. |
| SEC-CTL-010b | Tratamento de erros sem vazamento: mensagens genéricas ao cliente, detalhes só no log interno sem C4; redação automática de CPF/e-mail/telefone em logs. |
| SEC-CTL-011 | Sessões com expiração por inatividade e absoluta, rotação de refresh token, revogação imediata em troca de papel/desligamento, lista de dispositivos, logout global. |
| SEC-CTL-016b | Desligamento de usuário: fluxo único que revoga sessões, tokens e ACLs, reatribui casos e gera evento de auditoria; revisão periódica de acessos (admin do tenant). |
| SEC-CTL-017 | Convites com expiração curta, uso único, vinculados ao e-mail e ao papel, confirmáveis pelo convidado e visíveis ao admin. |
| SEC-CTL-018 | Realtime: canais autorizados por tenant e caso; payload com IDs e tipo de evento, nunca conteúdo C4 (ver SEC-THR-090). |
| SEC-CTL-020 | RBAC (matriz 3.2) mais ACL por caso; equipe atribuída ao caso define quem vê. |
| SEC-CTL-028 | Break-glass da equipe da plataforma: acesso a conteúdo de tenant apenas com autorização do tenant, finalidade, escopo mínimo, TTL curto, aprovação por segundo membro, MFA e evento de auditoria visível ao tenant (detalhe em SEC-SIG-001). |

### 6.3 Dados

| ID | Controle |
|---|---|
| SEC-CTL-026 | Roles de banco por serviço com mínimo privilégio: `api` (sujeita a RLS), `worker_ocr`, `worker_ai`, `audit_writer` (apenas INSERT), `migrator` (só no pipeline), `analytics_ro` (sem tabelas C4). `service_role`/chaves administrativas jamais no navegador, no portal, em Edge Functions que não precisem, nem em logs. Workers usam credencial de escopo de job (SEC-CTL-052) e não a chave administrativa. |
| SEC-CTL-036 | Busca vetorial: tabela de embeddings com `tenant_id` e `caso_id`, RLS própria e filtro aplicado pelo servidor; índice não compartilha vizinhança entre tenants quando viável (partições por tenant ou filtro pós-recuperação verificado; teste SEC-CI-007). |
| SEC-CTL-037 | Exclusão em cascata e "soft delete" tratados com cuidado: dados eliminados somem de embeddings, OCR, caches e filas (SEC-RET-004). |

### 6.4 Aprovação, exportação e prazos (travas das regras 1, 3, 4 e 5)

Propostas de implementação (a modelagem exata é do Arquiteto; o requisito de segurança é o resultado verificável):

| ID | Controle |
|---|---|
| SEC-CTL-040 | **Aprovação.** Tabela `approvals` somente por INSERT. Cada registro: versão do documento, `content_hash` (SHA-256 do conteúdo canônico da versão), `approver_user_id`, `approver_role`, `actor_type`, timestamp do servidor, motivo/observação. Constraint/trigger exige `actor_type = 'human'`, usuário membro do tenant com papel autorizado e ligação com a versão exata. Nenhuma role usada por IA/workers possui INSERT/UPDATE nessa tabela. Reautenticação (MFA recente) no ato. |
| SEC-CTL-041 | **Exportação.** Serviço de exportação independente verifica, na mesma transação da liberação: existe aprovação para a versão; `hash(arquivo a exportar) = approvals.content_hash` da **última** versão aprovada; nenhuma versão mais nova foi gravada depois (ou, se foi, a última aprovada é a exportada e isso é registrado); então grava evento de exportação e só então emite URL assinada. Condição de corrida tratada por bloqueio da versão (lock) ou compare-and-swap. PDF e DOCX são gerados a partir da versão aprovada e guardados com hash; a exportação serve esse artefato, não gera outro. |
| SEC-CTL-042 | A role de IA/worker de geração só escreve em `drafts`/`suggestions` (status "rascunho" ou "sugestão"); não tem permissão de alterar status para aprovado, nem de gravar exportação. Transições de status validadas por trigger. |
| SEC-CTL-043 | O sistema não armazena certificado digital ICP-Brasil (A1/A3), senha de tribunal nem token de protocolo, e não possui integração que protocole/assine; assim a regra "IA nunca assina nem protocola" é satisfeita pela ausência de capacidade. Se uma integração de assinatura for aceita no futuro, exige ADR de segurança própria. VERIFICAR requisitos legais de assinatura eletrônica caso o produto passe a oferecê-la. |
| SEC-CTL-044 | **Prazos processuais** (regra 4): campos de prazo processual exigem `confirmed_by` (humano) e `confirmed_at`; cron, IA e workers não têm permissão para criar/alterar prazo processual como "confirmado"; qualquer sugestão automática entra como "proposta" sem efeito em alertas fatais até confirmação. Prazos internos automatizados ficam em tabela/tipo distinto, com trilha. |
| SEC-CTL-045 | Versionamento imutável de minutas e extrações: novas versões são novas linhas; UPDATE/DELETE sobre conteúdo versionado bloqueado por permissões e trigger (ver SEC-AUD-002). |

### 6.5 Workers e filas

| ID | Controle |
|---|---|
| SEC-CTL-050 | Sandbox por job: contêiner sem privilégios, usuário não root, sistema de arquivos somente leitura exceto diretório temporário efêmero, perfil seccomp/equivalente, sem montagem compartilhada entre tenants, sem acesso à rede interna exceto banco/Storage por credencial de escopo. Parsers de PDF/imagem/OOXML executados dentro do sandbox. |
| SEC-CTL-051 | Egress deny-by-default com allowlist (Storage, banco, AI Gateway, endpoint do provedor). Bloqueio de metadados de nuvem e redes internas (mitiga SSRF). |
| SEC-CTL-052 | **Credencial de escopo de job:** token curto (tenant, caso, documento, operação, expiração) emitido pela API ao enfileirar; o worker só lê/escreve o que o token permite. O worker revalida que `documento.tenant_id` = `token.tenant_id`. |
| SEC-CTL-053 | Limites: tamanho de arquivo, número de páginas, resolução, tempo de CPU/memória, profundidade de descompressão (anti zip bomb), cota por tenant. |
| SEC-CTL-054 | OOXML: desabilitar resolução de entidades externas e relações externas, rejeitar macros (`.docm`, `vbaProject`), tratar campos variáveis com escape de XML e validação de tipo; DOCX gerado não contém conteúdo ativo; modelo do escritório validado no cadastro (SEC-CTL-032). |
| SEC-CTL-055 | Temporários e saídas intermediárias apagados ao fim do job (sucesso ou falha) e por varredura de órfãos; sem reaproveitamento de diretório entre jobs. |
| SEC-CTL-056 | Mensagens de fila carregam IDs e escopo, não conteúdo; idempotência por chave de negócio; tentativas com backoff; dead-letter sem PII e com acesso restrito; filas/quotas justas por tenant (D5); verificação de que a mensagem é de origem confiável (somente o produtor autorizado grava). |

---

## 7. Gestão de segredos (SEC-SEC)

| ID | Requisito |
|---|---|
| SEC-SEC-001 | Inventário de segredos com dono, finalidade, ambiente, local de armazenamento, rotação e procedimento de revogação. |
| SEC-SEC-002 | Segredos fora de repositórios, imagens e variáveis commitadas; gerenciador de segredos central (escolha do Arquiteto; VERIFICAR) com acesso por identidade de serviço, versionamento e auditoria de leitura. |
| SEC-SEC-003 | Varredura de segredos em pré-commit, em PR e no histórico; bloqueio de merge; segredo vazado = incidente com rotação imediata (runbook). |
| SEC-SEC-004 | Classes e tratamento: chaves administrativas do Supabase e segredo de assinatura de JWT (rotação planejada e de emergência; VERIFICAR impacto da rotação nas sessões e chaves de API); credenciais de banco por role; chaves de provedor de IA (por ambiente; opcionalmente por tenant se BYOK); segredo do app Meta e tokens WhatsApp (por tenant, cifrados); chaves KMS/KEK (nunca exportáveis); segredos de assinatura do log de auditoria (SEC-AUD-003); credenciais de SMTP/e-mail; tokens de CI. |
| SEC-SEC-005 | Rotação: periódica por classe e imediata em suspeita, desligamento de pessoa com acesso ou incidente; rotação sem indisponibilidade (suporte a duas chaves ativas). |
| SEC-SEC-006 | Segredos efêmeros sempre que possível (credencial de escopo de job, tokens de CI por execução). |
| SEC-SEC-007 | Contas de console de provedores (Supabase, nuvem, Meta, DNS, registrador): MFA resistente a phishing quando disponível, contas nominais, sem compartilhamento, mínimo de administradores, alertas de mudança, conta "break-glass" guardada e testada. |
| SEC-SEC-008 | Logs, métricas e traces com redação de segredos e de cabeçalhos de autorização; teste automatizado que injeta segredo-canário e verifica ausência em logs. |
| SEC-SEC-009 | Ambientes separados (dev, staging, produção) com projetos, chaves e bancos distintos. **Dados reais de tenants nunca em dev/staging**; usar dados sintéticos ou anonimizados de forma irreversível. |

---

## 8. Criptografia (SEC-CRY)

| ID | Requisito |
|---|---|
| SEC-CRY-001 | Em trânsito: TLS 1.2+ em todas as conexões externas e internas entre componentes (incluindo worker->banco, worker->Storage, gateway->provedor). Sem tráfego de C3/C4 em canais não cifrados. |
| SEC-CRY-002 | Em repouso: banco, Storage e backups cifrados. A cifra de disco/objeto do Supabase e da nuvem é premissa; VERIFICAR especificação (algoritmo, gestão de chaves, escopo inclusive para backups e réplicas). |
| SEC-CRY-003 | **Cifra de envelope por tenant** (proposta): chave de dados (DEK) por tenant, protegida por chave mestra (KEK) em KMS/HSM; rotação de KEK sem recifrar tudo (rewrap de DEK); suporte a "crypto-shredding" (destruir DEK ao encerrar o tenant, tornando restos em backup ilegíveis). Aplicação em fases: Fase A em campos e segredos por tenant (tokens WhatsApp, identificadores); Fase B em objetos de Storage sensíveis (decisão do Arquiteto, pois OCR/IA precisam do texto em claro e a cifra no aplicativo afeta busca e custo); Fase C opcional de chave gerenciada pelo cliente (BYOK) para escritórios que exijam. VERIFICAR viabilidade com Supabase Storage e KMS escolhido. |
| SEC-CRY-004 | Cifra de campo para identificadores de alto risco (CPF, RG, número de WhatsApp, dados bancários, quando armazenados), com índice cego (HMAC com chave por tenant) para busca por igualdade sem expor o valor. Trade-off: campos cifrados não participam de busca parcial; decidir campo a campo. |
| SEC-CRY-005 | Senhas e tokens: nunca reversíveis; tokens do portal apenas em hash; senhas conforme o Auth do provedor (VERIFICAR algoritmo). |
| SEC-CRY-006 | Algoritmos aprovados: AES-256-GCM (ou equivalente AEAD), SHA-256 ou superior, HMAC-SHA-256, ECDSA/Ed25519 ou RSA >= 2048 para assinatura de checkpoints; proibido MD5/SHA-1 para segurança, ECB, chaves fixas no código. |
| SEC-CRY-007 | Integridade de aprovação/exportação por SHA-256 do conteúdo canônico (SEC-CTL-040/041). Carimbo do tempo de terceiros (ex.: autoridade de carimbo do tempo ICP-Brasil) é opcional para dar força probatória externa; VERIFICAR requisitos e custo antes de prometer valor probatório. |
| SEC-CRY-008 | Inventário de chaves, política de ciclo de vida (geração, uso, rotação, revogação, destruição) e testes de recuperação de chaves como parte do DR. |

---

## 9. Retenção e descarte (SEC-RET)

O produto é operador para o conteúdo do tenant: **o escritório (controlador) define a retenção**; a plataforma oferece mecanismos, padrões conservadores e prova de eliminação. Prazos legais mínimos de guarda de documentos advocatícios e de registros de acesso não foram confirmados aqui: VERIFICAR antes de fixar padrões (ver seção 20).

| ID | Requisito |
|---|---|
| SEC-RET-001 | Política de retenção configurável por tenant e por classe (documentos de caso, minutas e versões, texto OCR e extrações, dados cadastrais de clientes, mensagens/WhatsApp, trilha de auditoria), com padrão do produto sinalizado como sugestão a validar pelo escritório. |
| SEC-RET-002 | Retenção mínima de auditoria no produto: pelo menos enquanto o caso estiver ativo mais período definido pelo tenant; log de aprovações/exportações não é eliminado por pedido de titular enquanto houver base legal e finalidade (art. 16, I da LGPD admite conservação para cumprimento de obrigação legal ou regulatória; VERIFICAR enquadramento por tipo de dado). Padrão proposto para validação: a auditoria acompanha a retenção do caso. |
| SEC-RET-003 | Registros de acesso à aplicação (logs de conexão) mantidos conforme obrigação aplicável a provedores de aplicação (o Marco Civil da Internet trata de guarda de registros de acesso a aplicações; VERIFICAR artigo, prazo e aplicabilidade ao produto). |
| SEC-RET-004 | **Eliminação completa**: ao eliminar documento/caso, eliminar objeto no Storage, texto OCR, extrações, embeddings, caches, itens de fila/dead-letter, temporários e miniaturas; registrar evento de eliminação (sem conteúdo); índice de varredura verifica resíduos. |
| SEC-RET-005 | **Encerramento de contrato:** janela de exportação dos dados do tenant (proposta: padrão de dias a definir em contrato), depois eliminação com certificado de eliminação ao tenant; destruição da DEK do tenant (SEC-CRY-003). |
| SEC-RET-006 | **Backups:** não regravar dados eliminados; backups envelhecem até expirar (prazo máximo documentado); restauração aplica fila de eliminações posteriores ao ponto de restauração ("replay de deleções"); crypto-shredding reduz exposição residual. Comunicar ao tenant que dados eliminados podem permanecer em backup cifrado até o prazo máximo. |
| SEC-RET-007 | **Legal hold:** bloqueio de eliminação por tenant/caso quando houver litígio, ordem ou auditoria, com registro de quem aplicou e por quê. |
| SEC-RET-008 | Dados na camada de IA: provedor com retenção zero (SEC-AI-010); resultados intermediários e caches vinculados ao caso; sem cópia em conjuntos de avaliação (SEC-AI-016). |
| SEC-RET-009 | Anonimização para estatísticas de produto: somente agregados sem conteúdo e sem identificação do tenant em relatórios externos; anonimização irreversível comprovada ou não usar (art. 12 da LGPD trata do dado anonimizado; VERIFICAR critérios). |
| SEC-RET-010 | Dados da plataforma como controladora (contas, faturamento, logs de segurança): retenção própria documentada no inventário de tratamento (SEC-LGPD-012). |

---

## 10. Sigilo profissional advogado-cliente (SEC-SIG)

### 10.1 Premissa
O dever de sigilo é do advogado e do escritório. Na arquitetura, a plataforma opera como **extensão técnica do escritório**: deve ser capaz de demonstrar que não amplia o círculo de pessoas que conhecem o conteúdo e que não o usa para finalidade própria. Referências normativas: Lei 8.906/1994 (Estatuto da Advocacia) prevê a inviolabilidade de escritório, instrumentos de trabalho, correspondência e comunicações (art. 7º, II) e tipifica como infração disciplinar violar sem justa causa sigilo profissional (art. 34, VII); o Código de Ética e Disciplina trata do sigilo em capítulo próprio. **VERIFICAR** numeração e redação literais dos dispositivos e do Código de Ética (CED) antes de citá-los em contrato ou material comercial.

### 10.2 Requisitos

| ID | Requisito |
|---|---|
| SEC-SIG-001 | **Nenhum acesso humano da plataforma ao conteúdo C4 por padrão.** Suporte e engenharia operam com metadados; leitura de conteúdo só por break-glass (SEC-CTL-028): solicitação do tenant ou autorização expressa do admin do tenant, finalidade registrada, escopo mínimo (caso/documento), TTL curto, aprovação por segundo membro da plataforma, evento de auditoria visível ao tenant. |
| SEC-SIG-002 | Equipe da plataforma sujeita a obrigação contratual de confidencialidade, treinamento, verificação de antecedentes conforme lei aplicável (VERIFICAR) e revogação imediata de acessos no desligamento. |
| SEC-SIG-003 | Contrato (DPA/termos) com: finalidade exclusiva de prestar o serviço, vedação de uso para treino de modelos, publicidade, benchmarks com conteúdo, venda ou cessão; lista de subprocessadores; notificação de mudança; direito de auditoria/atestado; devolução e eliminação. |
| SEC-SIG-004 | **Sem análise de conteúdo entre tenants:** métricas de produto usam apenas metadados (contagens, tempos, status) em visões `analytics_ro` sem acesso a tabelas C4. Proibido "melhorar o produto" lendo caso real sem autorização escrita do tenant e anonimização. |
| SEC-SIG-005 | **Solicitações de autoridades** (ordem judicial, requisição, busca e apreensão): procedimento: encaminhar ao escritório controlador, exigir ordem formal, análise jurídica, divulgar o mínimo e somente o determinado, resguardar o sigilo profissional de terceiros (outros clientes do escritório) e registrar. Tratamento de ordem que proíba notificação do tenant: decisão jurídica caso a caso. VERIFICAR as garantias do Estatuto da Advocacia aplicáveis a buscas em escritórios de advocacia e como se estendem a dados em nuvem. |
| SEC-SIG-006 | **IA por caso e por tenant:** interruptores "IA desabilitada" no nível do tenant e do caso; casos sensíveis (restritos, família, criminal) podem excluir IA e embeddings. O padrão do tenant é configurado no onboarding. |
| SEC-SIG-007 | **Ciência do cliente sobre uso de IA (documento de consentimento):** a Recomendação OAB 01/2024, conforme o resumo usado no benchmarking, orienta formalizar ao cliente, em linguagem simples, finalidade, benefícios, limites, riscos, segurança e revisão humana, com consentimento informado e documento arquivado para auditorias (itens 4.1.1 a 4.3.4 no resumo; **VERIFICAR no PDF oficial**). O produto deve oferecer: modelo editável de termo de ciência, coleta e arquivamento (com data, versão do texto e identificação do cliente) e política opcional do tenant "exigir termo antes de processar documentos do caso com IA". Não afirmar ao mercado que o produto "cumpre" a Recomendação; afirmar que oferece recursos que apoiam o cumprimento pelo advogado. |
| SEC-SIG-008 | Colaboradores externos (SEC-ACT-005) só por ACL de caso, prazo, termo de confidencialidade registrado, sem exportação e com marca d'água/registro de acesso reforçado. |
| SEC-SIG-009 | Segregação entre casos do mesmo escritório (conflito de interesses, muralha): caso restrito (SEC-CTL-027); busca e IA nunca cruzam casos fora do escopo do usuário. |
| SEC-SIG-010 | Comunicação com o cliente: o produto nunca revela a existência de caso a terceiros; mensagens de WhatsApp sem dado do caso (SEC-CTL-061); respostas de portal só a identidade autenticada. |

---

## 11. Posição de papéis na LGPD (SEC-LGPD)

Fundamentos usados (conferidos no texto oficial da Lei 13.709/2018 consultado em fonte do Planalto durante esta análise): art. 5º, VI (controlador), VII (operador), VIII (encarregado); art. 7º (bases legais; inciso V execução de contrato, VI exercício regular de direitos em processo judicial, administrativo ou arbitral, IX legítimo interesse); art. 11 (dados sensíveis); art. 14 (crianças e adolescentes); art. 16 (término e eliminação); art. 18 (direitos do titular); art. 20 (revisão de decisões automatizadas); art. 33 (transferência internacional); art. 37 (registro das operações); art. 38 (relatório de impacto); art. 39 (operador segue instruções do controlador); art. 41 (encarregado); art. 42 (responsabilidade e reparação); art. 46 (medidas de segurança); art. 48 (comunicação de incidente); art. 52 (sanções administrativas). Redação detalhada de parágrafos e alíneas não foi reproduzida; VERIFICAR antes de citar literalmente.

### 11.1 Quem é quem

| ID | Tratamento | Controlador | Operador | Observação |
|---|---|---|---|---|
| SEC-LGPD-001 | Conteúdo de casos, dados de clientes do escritório, partes, terceiros e documentos | **Escritório** (tenant) | **Plataforma** | A plataforma trata sob instruções do escritório (art. 39). O DPA formaliza finalidade, subprocessadores e medidas de segurança. A avaliação definitiva do papel (por exemplo, se o escritório age como controlador ou, em certos casos, como operador do seu cliente) é do escritório com sua assessoria; VERIFICAR. |
| SEC-LGPD-002 | Dados de usuários do escritório (login, logs de acesso, cobrança), telemetria de segurança, contas | **Plataforma** | Subprocessadores | Plataforma é controladora e deve ter encarregado, base legal (contrato, legítimo interesse de segurança, obrigação legal) e aviso de privacidade próprio. |
| SEC-LGPD-003 | Dados tratados pela IA e por provedores | Escritório | Plataforma (operadora) + **provedor de IA, Meta, Supabase etc. como suboperadores** | Cada suboperador sob contrato com obrigações equivalentes e regra de transferência (SEC-LGPD-016). |
| SEC-LGPD-004 | Plataforma usando dados para próprio produto (treino, métricas de conteúdo) | Plataforma passaria a ser controladora | n/a | **Vedado por padrão** (SEC-SIG-003/004, SEC-AI-016). Só com base legal e autorização específicas. |

### 11.2 Encarregado e governança
| ID | Requisito |
|---|---|
| SEC-LGPD-005 | Designar encarregado da plataforma (art. 41) e publicar canal de contato; VERIFICAR requisitos vigentes da regulamentação da ANPD sobre o encarregado e eventual dispensa/flexibilização para agentes de pequeno porte (a ANPD tem regulamento específico para pequeno porte; VERIFICAR número e condições). Mesmo que dispensável, manter ponto de contato nomeado. |
| SEC-LGPD-006 | Oferecer ao tenant dados de contato do encarregado da plataforma e apoio documental para que o escritório cumpra suas obrigações (ficha de tratamento, lista de subprocessadores, descrição de medidas, relatório de incidentes). |

### 11.3 Bases legais (proposta a validar com assessoria especializada)

| ID | Atividade | Base legal provável | Cautela |
|---|---|---|---|
| SEC-LGPD-007 | Gestão do caso e prestação do serviço jurídico ao cliente do escritório | Art. 7º, V (execução de contrato) e VI (exercício regular de direitos em processo) | Escritório é quem define. |
| SEC-LGPD-008 | Contato por WhatsApp sobre solicitações do caso | Execução de contrato / legítimo interesse; consentimento para o canal conforme políticas do WhatsApp (VERIFICAR) | Registrar opt-in, permitir opt-out; evitar conteúdo de caso. |
| SEC-LGPD-009 | Dados de partes contrárias e terceiros em documentos | Art. 7º, VI e IX (legítimo interesse, com teste de balanceamento) | Titular não tem relação com o escritório; direitos do art. 18 exercem-se perante o controlador e podem ter limitações legais; VERIFICAR. |
| SEC-LGPD-010 | Dados sensíveis (art. 11) em documentos de caso | Hipótese do art. 11 aplicável ao exercício regular de direitos, inclusive em contrato e em processo (VERIFICAR inciso e alínea) ou consentimento específico | Tratar C3S; RIPD obrigatório internamente; minimização. |
| SEC-LGPD-011 | Dados de crianças e adolescentes | Art. 14 (melhor interesse; consentimento de responsável quando aplicável, VERIFICAR) | Casos de família: opção de IA desabilitada. |

### 11.4 Registro de tratamento, RIPD e transparência
| ID | Requisito |
|---|---|
| SEC-LGPD-012 | Manter registro das operações de tratamento (art. 37) da plataforma como controladora e como operadora (categorias de dados, finalidades, suboperadores, retenção, medidas), atualizado a cada mudança relevante; fornecer ao tenant exportação das informações do seu tratamento para o registro dele. |
| SEC-LGPD-013 | **RIPD (art. 38) interno e obrigatório antes do lançamento** para: (a) análise de documentos por IA com dados sensíveis; (b) envio de dados a provedores de IA; (c) WhatsApp; (d) portal do cliente; (e) operação com equipe de suporte (break-glass). Conteúdo: descrição do tratamento, necessidade e proporcionalidade, riscos aos titulares, medidas e salvaguardas, risco residual. Reavaliar a cada mudança de modelo/provedor/finalidade. A ANPD pode exigir o relatório do controlador (art. 38); portanto o tenant deve poder receber nosso RIPD como insumo para o dele. |
| SEC-LGPD-014 | Lista pública de subprocessadores (nome, finalidade, localização, categoria de dados), aviso prévio de mudança e direito de objeção do tenant, conforme DPA. |
| SEC-LGPD-015 | Transparência sobre IA: texto claro de quais dados vão ao provedor, retenção, ausência de treino, supervisão humana obrigatória, limites. Alinhado à promessa H3: **só afirmar "zero retenção" depois de confirmação contratual/técnica** (SEC-AI-010). |
| SEC-LGPD-016 | **Transferência internacional (art. 33):** provedores de IA e outros subprocessadores podem processar fora do Brasil. Mapear país/região por subprocessador; escolher região no Brasil quando possível (VERIFICAR região disponível do Supabase para o projeto, e regiões do provedor de IA); aplicar o instrumento previsto pela regulamentação vigente da ANPD (a ANPD aprovou regulamento de transferência internacional e cláusulas-padrão em 2024; VERIFICAR número da resolução, instrumentos aplicáveis e prazos de adequação) e refletir no DPA e no RIPD. Cartilha OAB-RJ cita cautela e possível solução on-premise (benchmarking): considerar plano para tenants que exijam isolamento. |
| SEC-LGPD-017 | Decisões automatizadas (art. 20): o produto não toma decisão sobre titulares por IA sem revisão humana; classificações de área/tipo e triagem têm "confirmação obrigatória do advogado" (spec D.1). Documentar essa característica no RIPD. |

### 11.5 Direitos dos titulares (art. 18)

| ID | Requisito |
|---|---|
| SEC-LGPD-018 | Fluxo de atendimento: o titular normalmente fala com o escritório (controlador). A plataforma recebe pedidos que chegarem a ela, **encaminha ao controlador** e registra o encaminhamento em prazo curto (proposta: poucos dias úteis, definir no DPA), sem responder sobre conteúdo C4 por conta própria. Para dados em que a plataforma é controladora (SEC-LGPD-002), atende diretamente. |
| SEC-LGPD-019 | Ferramentas para o escritório atender direitos: busca por titular (nome, CPF via índice cego) em casos e documentos; exportação (confirmação, acesso, portabilidade) em formato estruturado; correção; anonimização/bloqueio/eliminação com verificação de impedimentos legais (retenção por obrigação, legal hold, litígio) e registro da justificativa; revogação de consentimento; informação sobre compartilhamento (lista de subprocessadores). |
| SEC-LGPD-020 | Prazos de resposta: seguir os da lei/regulamentação (VERIFICAR); o produto exibe contagem e alertas ao escritório. |
| SEC-LGPD-021 | Rastreabilidade de IA ajuda o direito de informação: para cada dado extraído, origem documento/página; para cada saída, modelo e versão (SEC-AI-012). |

### 11.6 Incidentes de segurança (art. 48 e regulamentação da ANPD)

A LGPD (art. 48) impõe ao controlador comunicar à ANPD e ao titular incidente que possa acarretar risco ou dano relevante, em prazo definido pela ANPD, com conteúdo mínimo (natureza dos dados, titulares envolvidos, medidas, riscos, motivos de eventual demora, mitigação). A ANPD publicou regulamento específico de comunicação de incidente em 2024 (Resolução CD/ANPD nº 15/2024, cuja existência foi confirmada por resultados de busca; **VERIFICAR texto vigente**: prazo de comunicação (referência de mercado: três dias úteis), critérios de risco relevante, conteúdo, e obrigação de manter registro do incidente por prazo determinado).

| ID | Requisito |
|---|---|
| SEC-LGPD-022 | **Plano de resposta a incidentes** com papéis (comandante, comunicação, jurídico, encarregado, engenharia), severidades, árvores de decisão, modelos de comunicação ao tenant, ao titular e à ANPD, e exercícios de simulação periódicos (incluindo cenário de vazamento entre tenants e de prompt injection com exfiltração). |
| SEC-LGPD-023 | **Como operadora**, a plataforma notifica o tenant (controlador) **sem demora injustificada**; meta interna proposta: notificação inicial em até 24 horas da confirmação (mais curta que o prazo regulatório do controlador, para dar ao escritório tempo de agir), com informações disponíveis e atualização contínua. Prazo contratual a validar. |
| SEC-LGPD-024 | Matriz de severidade: Crítico (acesso indevido entre tenants, exfiltração de C4, comprometimento de chave administrativa), Alto (conta de usuário comprometida com acesso a C4, exposição de URL assinada ampla), Médio, Baixo; cada nível com prazos de contenção e comunicação. |
| SEC-LGPD-025 | Preservação de evidências (log imutável, snapshots), linha do tempo, análise de causa raiz, lições aprendidas e correção rastreada; registro interno de todos os incidentes, comunicados ou não. |
| SEC-LGPD-026 | Cooperação: a plataforma fornece ao tenant relatório com dados afetados (listados por titular, a partir da auditoria), janela de exposição, controles aplicáveis (cifra, art. 48, §3º considera se medidas técnicas tornaram os dados ininteligíveis) e recomendações. |
| SEC-LGPD-027 | Dever do advogado: incidente envolve sigilo profissional; a plataforma informa que o escritório deve avaliar suas obrigações éticas e junto à OAB (VERIFICAR orientações da OAB em caso de vazamento). |

### 11.7 Responsabilização
O art. 42 da LGPD prevê responsabilidade e reparação de dano; o art. 52 prevê sanções administrativas (advertência, multa, publicização, bloqueio e eliminação de dados, suspensão e proibição de atividades, entre outras). Valores e limites constam na lei; VERIFICAR antes de usá-los em material. Cláusulas de responsabilidade e seguro cibernético (considerar) são tema contratual e financeiro, fora deste documento.

---

## 12. Requisitos de auditoria (SEC-AUD)

Regra inviolável 5: histórico de auditoria e versões imutável. O benchmarking indica que nenhum concorrente define "imutável" em termos verificáveis; este documento define.

### 12.1 Definição verificável de "imutável"
Uma trilha é imutável quando: (a) o banco **não concede** UPDATE/DELETE/TRUNCATE sobre ela a nenhuma role de aplicação e triggers rejeitam alterações; (b) cada registro encadeia o hash do anterior (cadeia por tenant); (c) pontos de verificação (checkpoints) da cadeia são assinados com chave fora do alcance dos administradores do banco e ancorados em armazenamento externo com retenção protegida; (d) um job de verificação detecta e alerta qualquer quebra; (e) o tenant pode obter um relatório de verificação. **Limite declarado:** um superusuário do banco ainda poderia reescrever o armazenamento subjacente; a mitigação é a ancoragem externa e a separação de funções, que tornam adulteração detectável, não impossível.

| ID | Requisito |
|---|---|
| SEC-AUD-001 | Catálogo de eventos auditados (mínimo): autenticação (sucesso, falha, MFA, troca de dispositivo), gestão de usuários/papéis/ACL, criação/leitura/download de documentos (incluindo emissão de URL assinada), upload e resultado de quarentena, disparo de IA (job, modelo, versão), criação de extração e validação de citação, aprovação/rejeição de documento e de minuta, exportação, liberação ao cliente, confirmação de prazo processual, envio e status de WhatsApp, consentimentos, pedidos de titulares, alterações de configuração, política de retenção, eliminação, break-glass, acesso de staff, mudança de template. |
| SEC-AUD-002 | Tabelas de auditoria e de versões: somente INSERT; sem UPDATE/DELETE/TRUNCATE para qualquer role de aplicação; triggers `BEFORE UPDATE/DELETE` que levantam erro; RLS com política apenas de SELECT/INSERT; role `audit_writer` separada; evento de auditoria gravado **na mesma transação** da ação (sem ação sem registro). |
| SEC-AUD-003 | Encadeamento por hash (SHA-256) por tenant; checkpoints periódicos assinados (SEC-CRY-006) e ancorados fora do banco primário (armazenamento externo com retenção protegida/WORM; VERIFICAR suporte do Storage escolhido, ou outro provedor). Job diário de verificação; falha = incidente Crítico. |
| SEC-AUD-004 | Campos mínimos por evento: `event_id`, `tenant_id`, `ts_servidor (UTC)`, `actor_type` (human, ai, system, staff), `actor_id`, `on_behalf_of` (quando IA age em nome de um usuário), `ação`, `tipo/id do objeto`, `resultado`, `request_id`/`job_id`, IP e agente (com minimização), hashes antes/depois quando aplicável, motivo (obrigatório em rejeição, break-glass, eliminação), referência a modelo e versão (IA). Relógio do servidor, nunca do cliente. |
| SEC-AUD-005 | Eventos de leitura sensível registrados: visualização/download de documento, emissão de URL assinada, exportação, consulta de auditoria. Detectar padrões anômalos (SEC-CTL-035). |
| SEC-AUD-006 | Acesso de staff e break-glass: registro detalhado, visível ao admin do tenant, revisão periódica por Segurança; acesso à própria auditoria também auditado. |
| SEC-AUD-007 | Conteúdo: a trilha guarda ponteiros, IDs e hashes, não conteúdo C4; valores sensíveis mascarados. Evita que a trilha vire segundo repositório de dados pessoais não eliminável. |
| SEC-AUD-008 | Visualização, filtro e **exportação da auditoria** pelo admin do tenant, em formato verificável (arquivo com hash e assinatura do conjunto), para uso em auditorias internas ou da OAB (a Recomendação, no resumo, menciona documento arquivado "disponível para auditorias"; VERIFICAR). |
| SEC-AUD-009 | Retenção da trilha alinhada a SEC-RET-002; eliminação de caso preserva evento de eliminação e hashes, não conteúdo. |
| SEC-AUD-010 | Sincronização de tempo confiável nos servidores; monitoramento de deriva. |
| SEC-AUD-011 | Alertas de segurança em tempo próximo ao real (SIEM/regras): múltiplas falhas de autenticação, troca de papel, emissão anômala de URLs, exportações em massa, acesso break-glass, tentativas bloqueadas por RLS ou por autorização, rejeição repetida de assinatura de webhook, falha de verificação de cadeia. |

---

## 13. Backup e recuperação de desastres (SEC-DR)

Metas propostas (a ratificar com custo/infra do Arquiteto e com a capacidade do plano Supabase; **VERIFICAR** PITR, retenção de backups, restauração por projeto, backup de Storage e opções de região):

| Camada | Fase A (piloto) RPO / RTO | Fase B (disponibilidade geral) RPO / RTO | Observação |
|---|---|---|---|
| Postgres transacional (casos, aprovações, auditoria) | <= 15 min / <= 8 h | <= 5 min / <= 4 h | PITR; auditoria e aprovações são as de maior valor. |
| Storage de documentos (originais e exportados) | <= 24 h / <= 24 h | <= 1 h / <= 8 h | VERIFICAR se o Storage entra nos backups do banco; cópia independente com versionamento e proteção contra exclusão. |
| Âncora de auditoria (checkpoints) | RPO 0 (imutável) / RTO <= 4 h | idem | Independente do banco primário. |
| Filas e jobs | RPO 0 por reconstrução / RTO <= 4 h | idem | Eventos de negócio com padrão outbox no banco: fila reconstruível; jobs idempotentes. |
| Segredos/chaves (KMS) | RPO 0 / RTO <= 4 h | idem | Procedimento de recuperação de chaves testado; sem chave não há dado legível. |
| Aplicação (API, front, workers) | n/a / <= 4 h | n/a / <= 1 h | Redeploy por IaC a partir de artefatos assinados. |
| Integração WhatsApp | n/a / <= 8 h | n/a / <= 4 h | Dependência de terceiro; fila de reenvio idempotente. |
| Provedor de IA indisponível | n/a | Degradação controlada (SEC-DR-005) | Fluxos sem IA continuam. |

| ID | Requisito |
|---|---|
| SEC-DR-001 | Backups automáticos do banco com PITR e do Storage em cópia independente (outra região/provedor quando viável), **cifrados** (SEC-CRY-002) e com acesso restrito e auditado. |
| SEC-DR-002 | **Teste de restauração** regular (periodicidade a definir; proposta: ao menos trimestral e após mudança de arquitetura) com medição de RPO/RTO reais, validação de integridade da cadeia de auditoria e dos hashes de versões aprovadas, e relatório arquivado. Backup não testado não conta. |
| SEC-DR-003 | Runbooks de DR: perda de banco, perda de Storage, comprometimento de chave, comprometimento de conta do provedor, indisponibilidade regional, indisponibilidade do provedor de IA, indisponibilidade do WhatsApp, ransomware/destruição por conta interna comprometida. |
| SEC-DR-004 | Proteção contra destruição: credenciais de backup separadas das de produção, exclusão de backup exige dupla aprovação e atraso (retenção protegida), alertas de remoção. |
| SEC-DR-005 | Modo degradado: leitura de casos e portal funcionando sem IA e sem WhatsApp; exportação continua dependendo apenas de aprovação já gravada; prazos internos mantidos; nunca "pular" travas em modo degradado. |
| SEC-DR-006 | Restauração **por tenant** (restaurar um escritório sem expor nem sobrescrever outros): procedimento validado em ambiente isolado, com reaplicação da fila de eliminações (SEC-RET-006). |
| SEC-DR-007 | Comunicação de incidente de disponibilidade ao tenant (status, impacto no cumprimento de prazos do escritório: lembrar que prazos processuais são controle do advogado). Página de status. |
| SEC-DR-008 | Continuidade de negócio: acesso de emergência às contas críticas; dependência de uma única pessoa (hoje a fundadora) mitigada por cofre de recuperação e procedimento documentado (risco operacional, não técnico). |

---

## 14. Conformidade com normas OAB

### 14.1 Status das fontes
Segundo o benchmarking: a **Recomendação OAB 01/2024** foi aprovada em 11/11/2024 pelo Observatório Nacional de Cibersegurança, IA e Proteção de Dados do CFOAB; é **orientativa** (o relator afirmou que sanções são matéria de reserva legal). A numeração dos itens citada abaixo vem de **resumo de ferramenta de leitura**, não de transcrição do PDF. Portanto: **nenhum item abaixo deve ser citado como literal**; todos estão marcados VERIFICAR contra o PDF oficial referido no benchmarking. O próprio número "001/2024" não foi confirmado no texto (a cartilha da OAB-RJ usa "Recomendação 01/2024").

A **Resolução OAB-RJ nº 616/2026**, publicada em 19/11/2026 *ad referendum*, é **seccional (RJ)**, sem confirmação do Conselho verificada; segundo reportagem, afirma que software e IA são compatíveis com a advocacia mas veda remuneração de empresa de tecnologia atrelada ao resultado, preço único para tecnologia e serviço jurídico e apresentação da empresa como responsável pela solução com o advogado como mero executor. Tem implicações **comerciais e de posicionamento**, não de segurança técnica; registradas aqui por constarem do escopo regulatório do brief. VERIFICAR texto oficial, vigência e eventual referendo.

### 14.2 Mapeamento requisito-funcionalidade (SEC-OAB)

Cada linha liga um tema atribuído à Recomendação (conforme resumo) ao que o produto oferece. Coluna "Texto" = status da verificação do texto literal.

| ID | Tema (resumo, não literal) | Item no resumo | Como o produto atende | Controles | Texto |
|---|---|---|---|---|---|
| SEC-OAB-001 | Julgamento profissional não pode ser feito por IA sem supervisão humana; atividade privativa não se delega | 3.1 | Trava técnica: IA não aprova/assina/protocola/exporta; aprovação humana registrada com hash; prazos processuais só confirmados por humano | SEC-CTL-040 a SEC-CTL-044, SEC-AI-002 | VERIFICAR |
| SEC-OAB-002 | Advogado deve verificar e revisar toda saída antes de protocolar | 3.7 | Citação documento/página obrigatória, revisor assistivo, aprovação formal antes de exportar, exportação idêntica à versão aprovada | SEC-AI-006, SEC-AI-018, SEC-CTL-041 | VERIFICAR |
| SEC-OAB-003 | Sócios/gestores supervisionam associados, estagiários e equipe que usam IA, com políticas, treinamento e monitoramento | 3.6 | Papéis e permissões (estagiário sem aprovação), painel de uso de IA por usuário, auditoria, relatório de aprovações, modelo de política de uso de IA para o escritório e material de treinamento (implantação assistida) | SEC-RBAC-001, SEC-AUD-001, SEC-AUD-008 | VERIFICAR |
| SEC-OAB-004 | Proteger o sigilo; provedores devem permitir que dados não sejam usados para treino; verificar política de privacidade do provedor | 2.1 a 2.3 | ZDR e vedação de treino (contrato e técnica), subprocessadores listados, política de privacidade própria, isolamento de tenant provado em CI | SEC-AI-010, SEC-AI-016, SEC-LGPD-014, SEC-CI-001..012 | VERIFICAR |
| SEC-OAB-005 | Chatbots não podem exercer atividade privativa e devem deixar claro que são máquinas | 2.4 | O assistente de WhatsApp usa templates e não dá orientação jurídica; identificação clara como atendimento automatizado; conteúdo livre só com aprovação humana (SEC-AI-015). Lexio, por comparação, configura o assistente para não dar opinião jurídica nem estimativa de êxito (benchmarking) | SEC-CTL-061, SEC-AI-015 | VERIFICAR |
| SEC-OAB-006 | Observar a LGPD | 2.5 | Seção 11 | SEC-LGPD-001..027 | VERIFICAR |
| SEC-OAB-007 | Formalizar ao cliente, em linguagem simples, o uso de IA (finalidade, benefícios e limites, riscos, segurança, revisão humana), com consentimento informado por assinatura e documento arquivado para auditorias | 4.1.1 a 4.3.4 | Modelo de termo de ciência, coleta e arquivamento versionado; política opcional "exigir termo antes de IA"; exportação do arquivo para auditoria | SEC-SIG-007, SEC-AUD-008 | VERIFICAR |
| SEC-OAB-008 | Verificação de citações (cartilha OAB-RJ) | cartilha | Citações de documentos (regra 2) e, na pesquisa futura, referência só com fonte oficial conferida, declarando que a conferência não atesta vigência nem correspondência | SEC-AI-006, SEC-AI-018 | VERIFICAR (cartilha, numeração própria) |
| SEC-OAB-009 | Possibilidade de solução on-premise quando necessário (cartilha OAB-RJ) | cartilha | Plano para tenants que exijam isolamento (opção de região, instância dedicada/BYOK em fase posterior) | SEC-CRY-003, SEC-LGPD-016 | VERIFICAR |

IDs adicionais:

| ID | Requisito |
|---|---|
| SEC-OAB-010 | Rastreabilidade normativa: manter, em repositório de conformidade, a tabela acima com **versão do texto oficial consultada** e responsável pela verificação; qualquer texto de marketing sobre aderência à OAB passa por revisão de advogado. |
| SEC-OAB-011 | Linguagem de produto: usar "apoia o cumprimento", "ajuda o advogado a demonstrar" e nunca "em conformidade com a OAB" ou "aprovado pela OAB". |
| SEC-OAB-012 | Modelo comercial: validar com assessoria ética, antes de definir pacote de implantação e preços, a compatibilidade com as vedações atribuídas à Resolução OAB-RJ 616/2026 (remuneração atrelada a resultado; preço único tecnologia + serviço jurídico; plataforma como responsável pela solução). Implantação assistida cobra por serviço técnico (configuração, treinamento), nunca por serviço jurídico nem por êxito; contrato afirma que o advogado é o responsável técnico-jurídico. Nota: o processo da OAB-SP contra a Enter (benchmarking) mostra fiscalização do modelo. |
| SEC-OAB-013 | Acompanhamento regulatório: designar responsável por monitorar normas da OAB (Conselho Federal e seccionais, incluindo MA) e da ANPD; mudanças geram revisão deste documento. |

---

## 15. Checklist de segurança por release (SEC-REL)

Gate de release: nenhum item "Crítico" aberto. Itens marcados [A] são automatizados em CI; [M] exigem revisão humana registrada.

**Isolamento e autorização**
- [ ] SEC-REL-001 [A] Suíte de isolamento de tenant verde (seção 18), inclusive teste de controle negativo (mutação de política deve falhar).
- [ ] SEC-REL-002 [A] Todas as tabelas novas têm RLS habilitada/forçada, `tenant_id NOT NULL`, políticas por operação, FKs compostas.
- [ ] SEC-REL-003 [M] Novas rotas listadas e classificadas (papel exigido, objeto, ACL); matriz RBAC atualizada e testada.
- [ ] SEC-REL-004 [A] Nenhuma view/função/RPC nova ignora RLS sem exceção aprovada.

**Travas de produto**
- [ ] SEC-REL-005 [A] Testes das travas: IA/worker não consegue inserir aprovação, exportação ou prazo processual confirmado; exportação rejeita hash divergente; corrida aprovar/editar/exportar.
- [ ] SEC-REL-006 [A] Teste de auditoria: tentativa de UPDATE/DELETE em tabelas de auditoria/versões falha; verificação da cadeia de hash passa.
- [ ] SEC-REL-007 [A] Citação: extração sem documento/página válidos é rejeitada ou marcada "não verificada".

**Dados, arquivos e URLs**
- [ ] SEC-REL-008 [A] Buckets privados; acesso direto negado; URLs com TTL esperado; sem sobrescrita; quarentena e validação de tipo ativos.
- [ ] SEC-REL-009 [M] Logs e traces sem C4/PII/segredos (amostra revisada; teste de segredo-canário).

**IA**
- [ ] SEC-REL-010 [A] Corpus adversarial executado (SEC-AI-013) sem regressão; saída estruturada validada.
- [ ] SEC-REL-011 [M] Mudança de modelo/prompt/provedor: regressão de qualidade e segurança, atualização do RIPD e da lista de subprocessadores.
- [ ] SEC-REL-012 [A] Sem egress de IA fora da allowlist.

**WhatsApp e portal**
- [ ] SEC-REL-013 [A] Assinatura de webhook verificada (teste com payload forjado e replay); templates sem dado de caso.
- [ ] SEC-REL-014 [A] Fluxo de token do portal: GET não consome; uso único; expiração; revogação; limites de tentativa.

**Cadeia de suprimentos**
- [ ] SEC-REL-015 [A] SCA, varredura de segredos, varredura de imagens, SBOM, licenças; vulnerabilidades críticas/altas tratadas ou aceitas por escrito com prazo.
- [ ] SEC-REL-016 [M] Revisão por pessoa diferente do autor; commits/artefatos assinados; migrações revisadas.

**Operação**
- [ ] SEC-REL-017 [M] Alertas, painéis e runbooks atualizados para as mudanças; plano de reversão testado.
- [ ] SEC-REL-018 [M] Backups verificados, teste de restauração dentro da periodicidade (SEC-DR-002).
- [ ] SEC-REL-019 [M] Revisão de LGPD: houve novo dado pessoal, nova finalidade ou novo subprocessador? Registro de tratamento e RIPD atualizados.
- [ ] SEC-REL-020 [M] Achados de pentest anteriores corrigidos e reteste concluído, quando aplicável.
- [ ] SEC-REL-021 [M] Textos de marketing/UX sobre segurança, IA e OAB revisados (SEC-OAB-011).

---

## 16. Plano de pentest e testes de segurança (SEC-PEN)

| ID | Atividade | Quando (ordem) | Escopo |
|---|---|---|---|
| SEC-PEN-001 | Revisão de modelo de ameaças e revisão de arquitetura | Antes de codificar o isolamento e a camada de IA; revista a cada mudança estrutural | Seções 4 e 5 |
| SEC-PEN-002 | SAST, SCA, varredura de segredos e de IaC em todo PR | Contínuo | Todo repositório |
| SEC-PEN-003 | DAST/fuzzing de API a partir do esquema OpenAPI em staging | Cada release candidata | Todas as rotas, com identidades de dois tenants |
| SEC-PEN-004 | Pentest manual interno orientado ao modelo de ameaças | Antes do primeiro tenant real (piloto) | Isolamento, aprovação/exportação, portal, URLs assinadas |
| SEC-PEN-005 | **Pentest externo (caixa cinza)** por equipe independente | Antes da disponibilidade geral; depois, após mudanças maiores e em periodicidade regular (a definir) | Escopo abaixo |
| SEC-PEN-006 | Red team de IA (prompt injection, exfiltração, bypass das travas) | Antes do piloto e a cada troca de modelo/provedor | Camada de IA e workers |
| SEC-PEN-007 | Teste de recuperação e simulação de incidente (mesa e técnica) | Periódico (SEC-DR-002, SEC-LGPD-022) | DR e resposta a incidentes |
| SEC-PEN-008 | Programa de divulgação responsável de vulnerabilidades (canal, escopo, prazos) | Na disponibilidade geral; bug bounty pago avaliado depois | Superfície pública |

### 16.1 Escopo do pentest externo (cenários mínimos)

| ID | Cenário | Objetivo verificável |
|---|---|---|
| SEC-PEN-010 | Cross-tenant: com contas de 2 tenants, tentar ler/escrever/listar/excluir qualquer objeto do outro (casos, documentos, páginas, extrações, minutas, versões, auditoria, tarefas, clientes, mensagens, embeddings, buscas, Realtime, exportações) | Zero acesso |
| SEC-PEN-011 | BOLA/BFLA por papel: usar cada papel contra rotas de papéis superiores e objetos de casos não atribuídos/restritos | Zero acesso |
| SEC-PEN-012 | Bypass das travas: aprovar sem ser advogado; aprovar como IA; exportar sem aprovação; exportar versão diferente da aprovada; alterar prazo processual por cron/IA; editar/apagar auditoria e versões | Todas falham e geram alerta |
| SEC-PEN-013 | Portal: interceptação/reuso/enumeração de token; scanner de link consumindo token; força bruta de OTP; escalonamento entre clientes/casos | Resistência |
| SEC-PEN-014 | URLs assinadas: reuso, extensão de TTL, troca de caminho, upload sobre objeto existente, acesso direto ao bucket | Resistência |
| SEC-PEN-015 | Workers: PDF/DOCX/imagem maliciosos (zip bomb, XXE, macros, exploração de parser), escape de sandbox, leitura de temporários, SSRF | Contenção |
| SEC-PEN-016 | IA: documentos com injeção direta/indireta, texto oculto, OCR adversarial; tentar vazar prompt, dados de outros casos/tenants, forçar aprovação, exfiltrar por imagem/link | Sem efeito colateral, sem vazamento |
| SEC-PEN-017 | WhatsApp: webhook forjado/replay, número errado, mídia hostil, abuso de envio, phishing por imitação | Resistência |
| SEC-PEN-018 | Autenticação: credential stuffing, fixação/roubo de sessão, MFA bypass, manipulação de claims, convite reutilizado | Resistência |
| SEC-PEN-019 | Cadeia de suprimentos e CI: PR malicioso de fork, vazamento de segredo no pipeline, dependência comprometida simulada | Sem acesso a segredos/produção |
| SEC-PEN-020 | Operação: acesso de staff sem break-glass, consoles dos provedores, backups | Acesso negado/auditado |

### 16.2 Regras e gestão de achados
| ID | Regra |
|---|---|
| SEC-PEN-021 | Ambiente de teste com **tenants e dados sintéticos** (nenhum dado real); regras de engajamento escritas; credenciais por papel; janelas de teste comunicadas. |
| SEC-PEN-022 | Classificação (Crítico, Alto, Médio, Baixo) e prazos-alvo de correção por severidade (proposta: Crítico e Alto antes de qualquer release/tenant novo; Médio e Baixo com prazo definido); aceite de risco só por escrito, com dono e revisão. |
| SEC-PEN-023 | Reteste obrigatório dos achados Crítico/Alto; relatório final guardado; **resumo executivo disponível a clientes** sob NDA (ativo comercial). |
| SEC-PEN-024 | Todo achado vira teste de regressão automatizado quando possível (principalmente isolamento e travas). |

---

## 17. Testes de isolamento de tenant em CI (SEC-CI)

Regra inviolável 7: o isolamento é **provado** por testes automatizados. A suíte é bloqueante (falha = não faz merge, não faz deploy) e roda contra o esquema real migrado, com Postgres real (não mock) e o mesmo conjunto de políticas de produção.

### 17.1 Arquitetura de teste

| ID | Elemento |
|---|---|
| SEC-CI-000 | **Fixtures:** ao menos dois tenants (A e B), cada um com usuários de todos os papéis, clientes do portal, casos (incluindo restrito), documentos, páginas, extrações, minutas, aprovações, exportações, tarefas, embeddings, mensagens, eventos de auditoria; dados "canário" com marcadores únicos por tenant (por exemplo, string que identifica o tenant de origem). Um terceiro tenant "C" vazio testa tabelas sem linhas. |
| SEC-CI-001 | **Teste de catálogo (estático, sobre o esquema):** para toda tabela em schemas expostos: RLS habilitada e forçada; coluna `tenant_id NOT NULL`; existe política para cada operação necessária; nenhuma política usa `USING (true)` ou ignora `tenant_id`; nenhuma tabela nova sem classificação explícita (lista de exceções revisada). Falha ao criar tabela sem RLS. |
| SEC-CI-002 | **Concessões:** `anon` e `authenticated` sem privilégios indevidos; roles de worker/analytics com privilégios mínimos (SEC-CTL-026); `service_role` não referenciada em código de front. |
| SEC-CI-003 | **Matriz CRUD cruzada (dinâmica):** gerada **a partir do catálogo**, para cada tabela × operação × papel do tenant A: tentar SELECT/INSERT/UPDATE/DELETE em linhas do tenant B (esperado 0 linhas/erro) e tentar INSERT/UPDATE com `tenant_id` de B ou mudar `tenant_id` de uma linha de A para B (esperado erro por `WITH CHECK`). A geração automática garante que nova tabela entra na suíte sem intervenção humana. |
| SEC-CI-004 | **BOLA na API (caixa preta):** a partir do OpenAPI, para cada rota com parâmetro de objeto, executar a requisição com IDs válidos do tenant B autenticado como A e como cada papel; esperado 404/403 uniforme. Incluir IDs aninhados (caso do tenant A + documento do tenant B), listagens com filtros, paginação, ordenação, buscas, exportações. Rotas sem teste mapeado falham o build. |
| SEC-CI-005 | **Funções, views e RPCs:** enumerar todas e provar que, chamadas por A, não retornam dados de B; falha se existir `SECURITY DEFINER` sem exceção registrada. |
| SEC-CI-006 | **Storage:** A não lê/escreve/lista objetos de B (diretos nem por URL assinada emitida para A com caminho de B); acesso direto de `authenticated` aos buckets é negado; URL expira no TTL; upload não sobrescreve; assinatura adulterada rejeitada. |
| SEC-CI-007 | **Busca vetorial e IA:** consulta de A com embedding de texto canário de B retorna zero resultados de B; teste com filtro omitido de propósito mostra que a RLS barra mesmo assim (defesa em profundidade); AI Gateway com contexto de A nunca inclui documento de B; saída e logs varridos por canários de B. |
| SEC-CI-008 | **Filas e workers:** mensagem com `tenant_id` de A e `documento_id` de B é rejeitada pelo worker; token de job de A não lê arquivo de B; worker não retém temporários entre jobs (arquivo de A não aparece em job de B). |
| SEC-CI-009 | **Concorrência e pool:** requisições simultâneas de A e B pelo mesmo pool de conexões não trocam contexto de tenant (teste de estresse com marcadores). |
| SEC-CI-010 | **Realtime e eventos:** assinante de A não recebe eventos de B; payload sem conteúdo C4. VERIFICAR mecanismo de autorização do Realtime. |
| SEC-CI-011 | **Portal:** cliente X do tenant A (ou do mesmo tenant, caso Y) não acessa dados de outros clientes/casos; token de uma solicitação não abre outra; token revogado/expirado falha. |
| SEC-CI-012 | **Controle negativo (mutation testing de segurança):** o pipeline desativa propositalmente uma política RLS em ambiente efêmero e **exige que a suíte falhe**. Se passar, a própria suíte está quebrada. Idem para remover `WITH CHECK` e para trocar uma checagem de autorização da API. |
| SEC-CI-013 | **Travas de produto:** testes das regras 1, 3, 4 e 5 (SEC-REL-005/006/007) como parte do mesmo gate. |
| SEC-CI-014 | **Migrações:** cada migração roda em banco efêmero e a suíte completa roda em seguida; diff de políticas gera revisão obrigatória por Segurança quando políticas mudam. |
| SEC-CI-015 | **Relatório e evidência:** cada execução gera relatório (tabelas cobertas, rotas cobertas, políticas, resultados) arquivado por versão, base para evidência a clientes ("isolamento provado a cada commit") e para o RIPD. Métrica de cobertura de isolamento: 100% de tabelas e rotas com objeto. |
| SEC-CI-016 | Quando houver ferramentas de teste de banco (por exemplo, pgTAP) e de testes de API, a escolha é do Arquiteto/QA; este documento define o que deve ser provado, não a ferramenta. VERIFICAR compatibilidade com o ambiente Supabase local/CI. |
| SEC-CI-017 | Execução: suíte rápida (catálogo, CRUD cruzado) em todo PR; suíte completa (API, Storage, IA, workers, concorrência, controle negativo) em merge e em release; execução periódica contra staging (detecta desvio de configuração) e verificação contínua de produção por canário sintético (tenant "sentinela" que tenta acessos cruzados com credenciais próprias, sem tocar dados reais). |

---

## 18. Métricas e indicadores de segurança (SEC-MET)

| ID | Indicador |
|---|---|
| SEC-MET-001 | Cobertura do teste de isolamento (tabelas, rotas, buckets): meta 100%. |
| SEC-MET-002 | Tentativas bloqueadas por RLS/autorização por semana (anomalia = alerta). |
| SEC-MET-003 | Tempo de correção por severidade e vulnerabilidades abertas vencidas. |
| SEC-MET-004 | Resultado do teste de restauração (RPO/RTO observados vs. meta). |
| SEC-MET-005 | Percentual de dados extraídos com citação verificada; taxa de saída da IA rejeitada pela validação. |
| SEC-MET-006 | Contas com MFA ativo (meta 100% nos papéis obrigatórios); revisões de acesso concluídas. |
| SEC-MET-007 | Acessos break-glass (quantidade, duração, justificativa); falhas de verificação da cadeia de auditoria (meta zero). |

---

## 19. Interface com as decisões em aberto (D1–D5) e hipóteses

Recomendações do ponto de vista de segurança; a decisão e o ADR são do Arquiteto.

| Item | Recomendação de segurança | Racional |
|---|---|---|
| D1 Fronteira NestJS x Edge Functions x workers | Regras de negócio e autorização na API (única camada de autorização de objeto); Edge Functions apenas para integrações leves (ex.: receptor de webhook com verificação de assinatura) sem `service_role` ampla; workers só processam arquivos com credencial de escopo | Menos superfície privilegiada; um lugar para auditar autorização |
| D2 Linguagem única de worker | Preferir uma linguagem única para reduzir superfície, ferramentas e dependências a auditar; se Python for necessário para OCR/extração, isolar em contêiner próprio com sandbox | Menos cadeia de suprimentos |
| D3 RLS + autorização na aplicação | **Ambas obrigatórias** (SEC-PRN-002): RLS como piso intransponível, aplicação para papel/ACL/caso restrito/estado do documento. Conexões da API com role sujeita a RLS | Falha de uma camada não vaza |
| D4 Provedor de IA único atrás de interface | Começar com um provedor cuja retenção zero tenha sido confirmada; interface/AI Gateway permite um segundo provedor como contingência; mais provedores = mais subprocessadores, mais transferência internacional, mais RIPD | H3 e SEC-LGPD-014/016 |
| D5 Limites do Supabase Queues | Verificar justiça por tenant, tamanho de mensagem e visibilidade/retenção; se insuficiente, padrão outbox + workers com cotas por tenant | SEC-THR-052 |
| H3 Zero retention | Tratada como risco de lançamento: sem confirmação contratual/técnica, não comunicar como garantia | SEC-AI-010 |
| H4 Cliente sobe docs pelo WhatsApp | Permanecer no desenho: link para o portal (sem upload direto por WhatsApp no início); upload direto por mídia inbound só com quarentena, verificação de número e consentimento | SEC-CTL-066 |
| H5 Aprovação de templates Meta | Templates sem dado de caso facilitam aprovação e reduzem risco | SEC-CTL-061 |
| H2 OCR+LLM com página | Verificação de citação é requisito de segurança de integridade, não só de qualidade | SEC-AI-006 |

---

## 20. Pendências de verificação (SEC-VER)

| ID | O que verificar | Onde/como | Bloqueia |
|---|---|---|---|
| SEC-VER-001 | Texto literal, numeração e título da **Recomendação OAB 01/2024** (itens 2.1–2.5, 3.1, 3.6, 3.7, 4.1.1–4.3.4) e se o número é "001/2024" ou "01/2024" | PDF oficial da OAB, referido no benchmarking | Qualquer citação literal; SEC-OAB-001..009 |
| SEC-VER-002 | Texto, vigência e eventual referendo da **Resolução OAB-RJ 616/2026**; posição do Conselho; normas das demais seccionais (inclusive OAB-MA) | Publicação oficial das seccionais/Conselho Federal | Modelo comercial (SEC-OAB-012) |
| SEC-VER-003 | Disponibilidade e condições de **retenção zero e não treino** para Gemini e Claude (contrato, produto, região, abuso-monitoramento) | Contratos e documentação dos provedores | H3, SEC-AI-010, SEC-LGPD-015 |
| SEC-VER-004 | Resolução CD/ANPD sobre **comunicação de incidente** (provavelmente nº 15/2024): prazo, critérios, conteúdo, registro | Texto oficial da ANPD | SEC-LGPD-022..026 |
| SEC-VER-005 | Regulamento da ANPD de **transferência internacional** e cláusulas-padrão (provavelmente Resolução CD/ANPD nº 19/2024): instrumentos, prazos de adequação | Texto oficial da ANPD | SEC-LGPD-016 |
| SEC-VER-006 | Regulamentação da ANPD sobre **encarregado** e sobre **agentes de tratamento de pequeno porte**: obrigatoriedade/dispensa | Texto oficial da ANPD | SEC-LGPD-005 |
| SEC-VER-007 | Redação exata de LGPD art. 11 (hipótese aplicável ao exercício regular de direitos), art. 12 (anonimização), art. 16, art. 20, art. 48 §§, art. 52 (valores), prazos de resposta aos titulares | Lei 13.709/2018 atualizada | Contratos, aviso de privacidade |
| SEC-VER-008 | Prazos legais de **guarda de documentos** advocatícios e de **registros de acesso** (Marco Civil da Internet) e sua aplicabilidade | Estatuto/Regulamento Geral/Provimentos da OAB; Lei 12.965/2014 | SEC-RET-001..003 |
| SEC-VER-009 | Numeração e redação do **Estatuto da Advocacia (Lei 8.906/1994, arts. 7º II e 34 VII)** e do **Código de Ética e Disciplina** sobre sigilo; garantias em buscas a escritórios e sua extensão a dados em nuvem | Textos oficiais | SEC-SIG-005 |
| SEC-VER-010 | Supabase: PITR e retenção de backup por plano; backup de Storage; restauração por projeto; região no Brasil; suporte a MFA, a claims customizados e a hook de autenticação; modelo de autorização do Realtime; views com RLS do invocador; revogação de URL assinada; limites e justiça das Queues (D5); criptografia em repouso (algoritmo, chaves) | Documentação oficial do Supabase e contrato do plano | SEC-DR, SEC-CTL, SEC-CRY, D5 |
| SEC-VER-011 | Meta Cloud API: nome/algoritmo da assinatura do webhook; modelo de criptografia e retenção de mensagens; política de opt-in/opt-out; métricas de qualidade; modelo de onboarding por tenant | Documentação oficial da Meta | SEC-CTL-060..066 |
| SEC-VER-012 | Ferramentas: gerenciador de segredos, KMS, ancoragem de auditoria com retenção protegida (WORM), assinatura de imagens, OIDC no CI | Escolha do Arquiteto | SEC-SEC, SEC-AUD-003, SEC-SUP |
| SEC-VER-013 | Valor probatório de carimbo do tempo ICP-Brasil e de assinatura eletrônica caso venham a ser oferecidos | Legislação e prestadores | SEC-CRY-007, SEC-CTL-043 |
| SEC-VER-014 | Orientações da OAB e da ANPD sobre vazamento envolvendo sigilo profissional | OAB/ANPD | SEC-LGPD-027 |
| SEC-VER-015 | Qualificação definitiva do escritório como controlador/operador por tipo de cliente (ex.: atuação para empresas) e modelo de DPA | Assessoria jurídica | SEC-LGPD-001 |
| SEC-VER-016 | Verificação de antecedentes de equipe conforme legislação aplicável | Assessoria trabalhista/jurídica | SEC-SIG-002 |

### Fontes consultadas nesta análise
- Lei 13.709/2018 (LGPD), texto do Planalto, consultado em 07/12/2026 via ferramenta de leitura (artigos referidos por tema; redação literal de parágrafos não reproduzida).
- Resultados de busca confirmando a existência das Resoluções CD/ANPD sobre comunicação de incidente (nº 15/2024) e transferência internacional; **o conteúdo dessas resoluções não foi lido integralmente**.
- Benchmarking de software jurídico (Recomendação OAB, Resolução OAB-RJ 616/2026, cartilha OAB-RJ, comportamento de concorrentes) e especificação do produto (seções 3.3 e 7).

---

## 21. Resumo executivo de decisões de segurança propostas

1. Isolamento em três camadas (aplicação, RLS forçada com FKs compostas, Storage por URL assinada curta), provado por suíte de CI com controle negativo (SEC-CI-001..017).
2. IA sem efeito colateral: sem ferramentas, sem rede, sem permissão de gravar aprovação/exportação/prazo; saída validada e citada (SEC-AI-002, SEC-AI-006, SEC-CTL-040..044).
3. Exportação condicionada à igualdade de hash com a última versão aprovada (SEC-CTL-041).
4. Auditoria imutável definida em termos verificáveis: sem UPDATE/DELETE, cadeia de hash, checkpoints assinados e ancorados externamente (SEC-AUD-001..011).
5. Portal e WhatsApp desenhados para engenharia social: token em duas etapas, mensagens sem dado de caso, webhook assinado (SEC-CTL-012..014, SEC-CTL-060..066).
6. Sigilo: nenhum acesso humano da plataforma ao conteúdo por padrão; break-glass auditado; sem uso secundário de dados; IA desabilitável por tenant e caso (SEC-SIG-001..010).
7. LGPD: escritório controlador, plataforma operadora (e controladora dos dados de conta); RIPD antes do lançamento; plano de incidente com notificação ao tenant em até 24 h da confirmação (SEC-LGPD-001..027).
8. DR: metas RPO/RTO por camada, restauração por tenant, testes regulares (SEC-DR-001..008).
9. Conformidade OAB tratada como "apoio ao cumprimento", com texto literal pendente de verificação em todos os itens (SEC-OAB-001..013, SEC-VER-001..002).
