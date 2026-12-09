# 03 — Arquitetura de Software e Registro de Decisões (ADRs)

Plataforma de Gestão Jurídica com IA — SaaS multi-tenant (backend primeiro, front depois)

Documento: `03_arquitetura_adrs.md` · Autor: Arquiteto de Software (backend/multi-tenant) · Status: **Proposto** (todas as decisões estão sujeitas aos spikes da Fase 0, seção 15)

---

## 0. Convenções, escopo e método

### 0.1 Convenções

| Item | Convenção |
|---|---|
| IDs | `ADR-nnn` decisões; `ARQ-xxx-nnn` regras/requisitos de arquitetura; `MOD-nn` módulos NestJS; `AUT-nn` automações; `Q-nn` filas; `SPK-nn` spikes da Fase 0; `RSK-nn` riscos; `PEND-nn` pendências de verificação; `DEF-nn` definições. |
| Regras invioláveis | Referidas como `RI-1` a `RI-7`, na ordem do brief compartilhado (RI-1 IA nunca aprova/assina/protocola; RI-2 dado extraído cita documento + página; RI-3 exportação só após aprovação e idêntica à última aprovada; RI-4 prazos internos automatizados, processuais manuais; RI-5 auditoria e versões imutáveis; RI-6 Índice de Preparação por caso; RI-7 isolamento por tenant provado em CI). |
| Decisões em aberto | `D1`–`D5` do brief; hipóteses `H1`–`H7`. |
| Incerteza | `VERIFICAR: <o quê>` no ponto de uso; consolidado na seção 18. Fatos sobre o Supabase foram conferidos na documentação oficial durante a redação (Queues/pgmq, limites de Edge Functions, Realtime) e ainda assim devem ser reconfirmados no plano contratado. |
| Datas | Sem datas de calendário; usa-se Fase 0, Fase 1... A ordem de construção detalhada pertence ao documento de roadmap; aqui só há dependências técnicas. |
| Números | Limiares numéricos marcados **PROPOSTA** são metas a calibrar com o PO antes de cada spike (pré-registro); não são limites conhecidos de plataforma. |

### 0.2 Escopo

Este documento cobre: visão C4 (contexto, contêineres, componentes); módulos NestJS e fronteiras; fronteiras NestJS x Edge Functions x workers; filas, outbox, idempotência, DLQ e cron; tempo real; armazenamento e URLs assinadas; multi-tenancy (RLS + autorização na aplicação); versionamento de API; ambientes; ADRs; spikes de validação. **Não cobre**: UX/telas, requisitos funcionais detalhados, precificação, texto regulatório (documentos próprios do pacote). Onde a arquitetura depende de decisão de produto, está sinalizado como `PEND`.

### 0.3 Critério "boring tech"

Uma tecnologia **nova** (fora da stack da spec) só entra se: (1) resolve um requisito que a stack da spec não resolve; (2) é amplamente adotada e tem manutenção ativa (VERIFICAR no momento da escolha); (3) tem custo de saída conhecido; (4) há alternativa mais simples descartada com motivo. O catálogo na seção 14.A lista cada item novo com essa justificativa. Princípio de desempate: **menos componentes em produção, mais SQL e TypeScript simples, estado no Postgres**.

---

## 1. Princípios e restrições de arquitetura

| ID | Princípio / restrição | Origem |
|---|---|---|
| ARQ-PRN-001 | **Postgres é a fonte da verdade e o ponto de aplicação das invariantes críticas** (isolamento, imutabilidade, trava de aprovação). Invariantes de governança não dependem só de código de aplicação. | RI-1, RI-3, RI-5, RI-7 |
| ARQ-PRN-002 | **Um único caminho de escrita de negócio**: toda mutação passa pelo NestJS. Frontend não escreve em tabelas via Data API. | RI-1, RI-5 |
| ARQ-PRN-003 | **Defesa em profundidade para isolamento**: RLS no banco + autorização na aplicação + paths de Storage por tenant + testes automatizados em CI. Nenhuma camada é a única barreira. | RI-7 |
| ARQ-PRN-004 | **Toda saída de IA é proposta, nunca ato.** O LLM não possui ferramentas com efeito colateral, não possui credenciais de usuário e escreve apenas em tabelas de proposta. | RI-1 |
| ARQ-PRN-005 | **Todo dado derivado carrega proveniência** (documento, versão, página, extrator, versão de prompt/modelo). Sem proveniência, o dado não pode ser exibido como confirmado. | RI-2 |
| ARQ-PRN-006 | **At-least-once + idempotência** em todo processamento assíncrono; nenhum efeito externo (WhatsApp, LLM pago) é emitido duas vezes por retry. | Resiliência |
| ARQ-PRN-007 | **Monólito modular implantado em poucos processos**; fronteiras de módulo impostas por lint e teste, não por rede. | Boring tech |
| ARQ-PRN-008 | **Trocabilidade por portas** onde há risco de fornecedor: fila, provedor de IA, OCR, renderização, WhatsApp. Custo de saída explícito em cada ADR. | D4, D5 |
| ARQ-PRN-009 | **Sem conteúdo de documento ou PII em logs, métricas ou traces.** Identificadores opacos apenas. | LGPD, sigilo |
| ARQ-PRN-010 | **Nenhuma capacidade de protocolo ou assinatura é implementada na plataforma.** A trava de RI-1 inclui ausência de capacidade (sem integração de peticionamento, sem custódia de certificado). | RI-1 |

---

## 2. Visão C4

### 2.1 Nível 1 — Contexto do sistema

```mermaid
flowchart TB
  adm["Administrador do escritorio<br/>gestao, equipe, modelos, indicadores"]
  adv["Advogado e colaboradores<br/>analise, minutas, aprovacao"]
  cli["Cliente final<br/>portal mobile, envio de documentos"]

  subgraph PLAT["Plataforma de Gestao Juridica com IA - SaaS multi-tenant"]
    SYS["Sistema<br/>paineis, motor de automacao, IA transversal"]
  end

  wa["Meta WhatsApp Cloud API<br/>templates aprovados e webhooks"]
  llm["Provedor de IA unico em producao<br/>atras de porta - zero data retention"]
  mail["E-mail transacional<br/>magic link, avisos"]
  trib["Tribunais, DJEN e sistemas de protocolo<br/>SEM INTEGRACAO - fora de escopo por RI-1"]

  adm -->|"HTTPS"| SYS
  adv -->|"HTTPS"| SYS
  cli -->|"HTTPS via link seguro"| SYS
  SYS -->|"envio de templates e midia"| wa
  wa -->|"webhooks de mensagem e status"| SYS
  SYS -->|"chamadas de inferencia com dados minimos"| llm
  SYS -->|"SMTP ou API"| mail
  SYS -. "nenhuma integracao de protocolo ou assinatura" .-> trib
```

Observações: (a) o advogado protocola fora da plataforma (RI-3: "o protocolo externo é ação independente"); (b) o provedor de IA é **um** em produção (ADR-004); (c) o provedor de e-mail transacional é necessário para o Supabase Auth (VERIFICAR: SMTP próprio configurável no plano; PEND-05).

### 2.2 Nível 2 — Contêineres

```mermaid
flowchart TB
  subgraph CLIENTES["Clientes"]
    WEB["Next.js - SPA e SSR<br/>paineis admin, advogado e portal do cliente<br/>sem regra de negocio"]
  end

  subgraph COMP["Computacao - conteineres de longa duracao"]
    API["NestJS API - entrypoint api<br/>REST /v1, guards, politicas, transacoes"]
    WDOM["NestJS worker-domain - entrypoint worker-domain<br/>handlers de eventos, notificacoes, readiness, cron tick"]
    WDOC["worker-docs - entrypoint worker-docs<br/>scan, OCR, extracao LLM, render DOCX e PDF<br/>isolado, egress restrito"]
  end

  subgraph SUPA["Supabase"]
    EDGE["Edge Function webhook-whatsapp<br/>apenas ingress: verifica, persiste, enfileira"]
    PG[("Postgres<br/>RLS, pgmq, pg_cron, pgvector<br/>fonte da verdade")]
    AUTH["Supabase Auth<br/>equipe e cliente"]
    STO[("Storage<br/>bucket privado por tenant")]
    RT["Realtime<br/>Broadcast privado"]
  end

  META["Meta WhatsApp Cloud API"]
  LLM["Provedor de IA"]
  MAIL["E-mail transacional"]

  WEB -->|"JWT Bearer - REST"| API
  WEB -->|"upload direto via URL assinada"| STO
  WEB -->|"assina canais privados"| RT
  WEB -->|"login e magic link"| AUTH

  API -->|"SQL transacional com contexto de tenant"| PG
  API -->|"emite URLs assinadas"| STO
  WDOM -->|"SQL - fila e dominio"| PG
  WDOC -->|"SQL - fila, resultados"| PG
  WDOC -->|"le e grava objetos"| STO
  WDOC -->|"inferencia"| LLM
  WDOM -->|"envio de templates"| META
  META -->|"webhook"| EDGE
  EDGE -->|"INSERT inbound + pgmq.send"| PG
  PG -->|"pg_cron enfileira varreduras"| PG
  PG -->|"realtime.send - invalidacao"| RT
  AUTH --> MAIL
```

| Contêiner | Tecnologia | Responsabilidade | Estado | Escala |
|---|---|---|---|---|
| `web` | Next.js + TS, Tailwind, shadcn/ui | UI; consome REST do NestJS; assina Realtime; faz upload direto em Storage com URL assinada. Sem regra de negócio. | Nenhum | Horizontal |
| `api` | NestJS (monólito modular) | Todas as mutações e leituras de negócio; autorização; emissão de URLs assinadas; enfileiramento transacional. | Sem estado local | Horizontal |
| `worker-domain` | Mesma base NestJS (standalone, sem HTTP) | Consome fila de eventos de domínio; recálculo de índice; criação de tarefas; envio WhatsApp; tick de cron. | Sem estado local | Horizontal, concorrência por fila |
| `worker-docs` | Node/TS (ADR-002) | Tarefas pesadas e não confiáveis (arquivos de cliente): varredura, OCR, extração, LLM, render DOCX/PDF. | Disco temporário efêmero | Horizontal, recursos dedicados |
| `edge:webhook-whatsapp` | Edge Function (Deno) | Ingress de webhook Meta, sem regra de negócio (ADR-001). | Nenhum | Gerenciado |
| Postgres | Supabase Postgres + `pgmq`, `pg_cron`, `pgvector` | Dados, RLS, filas, agendamento, vetores. | Durável | Vertical + réplicas de leitura (VERIFICAR plano) |

Os três entrypoints compartilham **um monorepo e uma imagem de contêiner** (comandos de inicialização diferentes). Isso mantém um só toolchain, um só pipeline de CI e contratos de tipo compartilhados (ADR-002, ADR-006).

### 2.3 Nível 3 — Componentes do NestJS

```mermaid
flowchart LR
  subgraph PLATAFORMA["Plataforma - sem regra juridica"]
    M01["MOD-01 identity-tenancy"]
    M02["MOD-02 authz"]
    M03["MOD-03 audit"]
    M04["MOD-04 jobs<br/>outbox, idempotencia, DLQ"]
    M23["MOD-23 metering"]
  end

  subgraph DOMINIO["Dominio do escritorio"]
    M05["MOD-05 clients"]
    M06["MOD-06 cases"]
    M07["MOD-07 flows"]
    M08["MOD-08 documents"]
    M09["MOD-09 requests"]
    M17["MOD-17 deadlines"]
    M18["MOD-18 tasks"]
  end

  subgraph IA["Inteligencia artificial"]
    M10["MOD-10 ai-gateway"]
    M11["MOD-11 extraction<br/>evidencia e grounding"]
    M12["MOD-12 review"]
    M24["MOD-24 research - reservado"]
  end

  subgraph PRODUCAO["Producao documental e governanca"]
    M13["MOD-13 templates"]
    M14["MOD-14 drafting"]
    M15["MOD-15 approvals"]
    M16["MOD-16 export"]
  end

  subgraph COM["Comunicacao e visoes"]
    M19["MOD-19 comms"]
    M20["MOD-20 portal"]
    M21["MOD-21 readiness"]
    M22["MOD-22 insights"]
  end

  DOMINIO --> PLATAFORMA
  IA --> PLATAFORMA
  PRODUCAO --> PLATAFORMA
  COM --> PLATAFORMA

  M11 --> M08
  M11 --> M10
  M12 --> M11
  M12 --> M14
  M14 --> M13
  M14 --> M11
  M15 --> M14
  M16 --> M15
  M09 --> M08
  M09 --> M19
  M20 --> M09
  M20 --> M08
  M21 -. "le eventos" .-> M07
  M22 -. "read models" .-> M21
```

Setas indicam dependência permitida (chamador → chamado) por **porta pública** do módulo ou por **evento**; qualquer seta ausente é proibida (seção 3.2).

---

## 3. Módulos NestJS e limites

### 3.1 Catálogo de módulos

Coluna "Proibido" resume o que o módulo **não** pode fazer, para impedir acoplamento.

| ID | Módulo | Responsabilidade | Tabelas próprias (prefixo) | Eventos emitidos | Proibido |
|---|---|---|---|---|---|
| MOD-01 | identity-tenancy | Tenants, memberships, papéis, identidade de equipe e de cliente (portal), emissão/refresh de contexto de tenant, onboarding guiado | `tenants`, `memberships`, `portal_identities`, `portal_grants` | `tenant.created`, `membership.changed` | Decidir permissão de negócio (é do MOD-02) |
| MOD-02 | authz | Matriz de permissões (RBAC + atributos: carteira, responsável, grant do cliente); guards e `PolicyService` | `role_permissions` (versionada) | — | Acessar tabelas de outros módulos |
| MOD-03 | audit | Trilha imutável append-only com encadeamento de hash (ADR-010); API de leitura | `audit_log`, `audit_chain_heads` | — | Qualquer UPDATE/DELETE; armazenar conteúdo de documento |
| MOD-04 | jobs | Publicação transacional, consumo, idempotência, retries, DLQ, reaper de leases (ADR-005, ADR-008) | `job_runs`, `dead_jobs`, `idempotency_keys`, `outbox` (se adotada) | — | Conter lógica de negócio de handlers |
| MOD-05 | clients | Cadastro de clientes e contatos, consentimentos LGPD, preferências de canal | `clients`, `client_contacts`, `consents` | `client.created`, `consent.changed` | Enviar mensagens (MOD-19) |
| MOD-06 | cases | Processos/casos, área/subárea/demanda, atribuição de responsável e carteira, workspace agregado | `cases`, `case_assignments`, `case_classifications` | `case.created`, `case.assigned`, `case.classification_suggested`, `case.classification_confirmed` | Definir checklists (MOD-07) |
| MOD-07 | flows | Biblioteca de fluxos por especialidade, etapas, checklists, etapas que exigem aprovação | `flows`, `flow_versions`, `flow_steps`, `case_flow_state` | `flow.step_completed` | Calcular índice (MOD-21) |
| MOD-08 | documents | Documentos, versões imutáveis, páginas, metadados de Storage, status de varredura/legibilidade, validação pelo advogado | `documents`, `document_versions`, `document_pages` | `document.uploaded`, `document.validated`, `document.rejected` | Executar OCR/LLM (é de MOD-11) |
| MOD-09 | requests | Solicitações documentais: checklist, prazo interno, orientação ao cliente, lembretes | `document_requests`, `request_items` | `request.created`, `request.item_received`, `request.reminder_due` | Falar com Meta (MOD-19) |
| MOD-10 | ai-gateway | Porta `LlmGateway`; adaptadores de provedor; prompts versionados; registro de chamadas sem conteúdo; custo | `llm_calls` (metadados), `prompt_versions` | — | Dar ao modelo ferramentas com efeito colateral; logar prompt/resposta em claro |
| MOD-11 | extraction | Orquestra OCR e extração; fatos com evidência; verificação de grounding; classificação; resumo/dossiê; busca vetorial por caso | `extraction_runs`, `extracted_facts`, `fact_evidence`, `doc_chunks`, `case_summaries` | `document.text_ready`, `document.triaged`, `facts.ready` | Confirmar fato (só humano); exibir fato sem evidência |
| MOD-12 | review | Revisor assistivo de minutas (contradições, campos vazios, referências sem fonte, divergências com anexos) | `review_runs`, `review_findings` | `review.completed` | Alterar minuta; bloquear/aprovar |
| MOD-13 | templates | Biblioteca de modelos .docx, versionamento, parametrização (content controls/variáveis), homologação | `templates`, `template_versions`, `template_variables` | `template.version_published` | Gerar minuta |
| MOD-14 | drafting | Minuta: modelo canônico em blocos, versões imutáveis, geração assistida, comparação | `drafts`, `draft_versions`, `draft_blocks` | `draft.generated`, `draft.version_created` | Mudar estado para aprovado (é de MOD-15) |
| MOD-15 | approvals | Aprovação/rejeição/revogação formais; **única** porta para o estado `approved` (ADR-009) | `approvals` | `draft.approved`, `draft.rejected`, `document.approval_recorded` | Ser invocado por principal não humano |
| MOD-16 | export | Snapshot aprovado, render DOCX/PDF a partir do snapshot, concessões de download | `export_artifacts`, `download_grants` | `export.ready`, `export.downloaded` | Exportar versão não aprovada ou divergente do hash |
| MOD-17 | deadlines | Prazos internos (automatizados) e processuais (manuais/confirmados), agenda | `deadlines`, `deadline_suggestions` | `deadline.internal_due`, `deadline.procedural_confirmed` | Calcular prazo processual de forma autônoma |
| MOD-18 | tasks | Tarefas, revisões, pendências, alertas de atraso/inatividade | `tasks` | `task.created`, `task.overdue` | — |
| MOD-19 | comms | Canal WhatsApp: templates Meta, janela/frequência/consentimento, outbound idempotente, inbound, notificações | `wa_accounts`, `wa_templates`, `outbound_messages`, `inbound_events`, `conversations` | `message.status_updated`, `inbound.media_received` | Decidir conteúdo de negócio (recebe do módulo dono) |
| MOD-20 | portal | BFF do cliente: pendências, upload, acompanhamento; só vê o que tem grant | (leitura via portas) | — | Acessar tabelas diretamente; expor dado sem grant |
| MOD-21 | readiness | Índice de Preparação por caso (determinístico, fórmula versionada) | `case_readiness` | `readiness.changed` | Usar IA; emitir juízo de mérito |
| MOD-22 | insights | Indicadores administrativos e filtros (read models) | views/`tenant_metrics` | — | Escrever em tabelas de domínio |
| MOD-23 | metering | Franquias (OCR/páginas, mensagens, IA), consumo, limites | `usage_events`, `usage_rollups`, `plan_entitlements` | `quota.threshold_reached` | Bloquear sem política explícita |
| MOD-24 | research | **Reservado** (D.4: pesquisa legislação/jurisprudência, fase posterior). Fora de escopo até decisão própria. | — | — | Ser implementado sem fonte oficial verificável por citação |
| MOD-25 | onboarding | Assistente de configuração, importação de biblioteca de modelos, conexão de WhatsApp | (usa MOD-01/13/19) | — | — |

### 3.2 Regras de fronteira

| ID | Regra | Imposição |
|---|---|---|
| ARQ-MOD-001 | Um módulo **só lê e escreve nas suas próprias tabelas**. Dados de outro módulo são obtidos por porta pública (`*.port.ts`) ou evento. | Lint de fronteira de módulos (ferramenta a escolher no spike de CI; VERIFICAR) + teste que varre SQL/repositórios |
| ARQ-MOD-002 | Exceção controlada: `insights` e `readiness` leem **views de contrato** (`v_*`) publicadas pelos módulos donos, com `security_invoker` ligado. | Revisão de migração; teste de catálogo |
| ARQ-MOD-003 | Comunicação entre módulos é **síncrona por porta** (mesma transação) quando exige consistência forte, e **assíncrona por evento** quando admite consistência eventual. | Convenção + revisão |
| ARQ-MOD-004 | Eventos são publicados via MOD-04 **na mesma transação** da mudança de estado (ADR-008). | Teste de integração por evento do catálogo 5.1 |
| ARQ-MOD-005 | Nenhum módulo importa `@supabase/*` para acessar dados de negócio; acesso a dados é SQL via camada de repositório com contexto de tenant (ADR-007). | Lint de importação |
| ARQ-MOD-006 | Chamadas a provedores externos (LLM, Meta, OCR externo) só existem atrás de portas em `ai-gateway`, `comms` e `extraction`. | Lint + revisão |
| ARQ-MOD-007 | `approvals` é o único módulo cujo código executa a função SQL de aprovação (ADR-009). | Teste de arquitetura (grep da chamada) + privilégios de banco |

---

## 4. Fronteiras: NestJS x Edge Functions x Workers x Postgres (D1)

### 4.1 Matriz de alocação

| Tipo de trabalho | Onde roda | Por quê |
|---|---|---|
| Requisição síncrona de usuário (CRUD, consulta, ação de aprovação, emissão de URL assinada) | `api` (NestJS) | Regra de negócio, autorização e transação num só lugar (ARQ-PRN-002) |
| Handler de evento leve (recalcular índice, criar tarefa de revisão, enviar WhatsApp, notificar) | `worker-domain` | Mesmo código de domínio do NestJS; sem timeout de requisição |
| Tarefa pesada ou com arquivo não confiável (varredura, OCR, extração, LLM, render DOCX/PDF) | `worker-docs` | Timeouts longos, binários nativos, isolamento e egress restrito |
| Ingress de webhook da Meta (verificação, persistência crua, enfileirar, responder rápido) | Edge Function `webhook-whatsapp` | Disponibilidade independente do deploy da API; handler minúsculo |
| Varreduras agendadas (prazos internos, inatividade, expiração, reaper, rollup) | `pg_cron` **apenas enfileira** por SQL; execução nos workers | Cron não executa regra de negócio nem faz I/O externo |
| Invariantes (RLS, imutabilidade, transições de estado, CHECK de prazo processual, privilégio de aprovação) | Postgres | ARQ-PRN-001 |
| Notificação de tempo real | Postgres (`realtime.send`) após commit lógico | ADR-014 |

### 4.2 O que Edge Functions **não** fazem

Por documentação oficial consultada, Edge Functions têm limites de memória (256 MB), tempo de CPU por requisição (2 s), duração de relógio (ordem de minutos) e não suportam bibliotecas que exigem multithreading nativo; isso as torna inadequadas para OCR, renderização e chamadas longas de LLM (VERIFICAR os valores no plano contratado antes de depender de qualquer um deles; PEND-10). Regras:

| ID | Regra |
|---|---|
| ARQ-EDG-001 | Edge Function **não contém regra de negócio**, não lê tabelas de domínio e não chama LLM/OCR. |
| ARQ-EDG-002 | Edge Function só: (a) valida assinatura do webhook; (b) grava o payload cru em `inbound_events` com chave única do evento do provedor; (c) chama `pgmq.send`; (d) responde 2xx. |
| ARQ-EDG-003 | Credenciais da Edge Function: papel de banco dedicado com `INSERT` em `inbound_events` e `EXECUTE` em uma função de enfileiramento; **sem** acesso a tabelas de domínio. |
| ARQ-EDG-004 | Teto de ~uma Edge Function na Fase 1. Nova Edge Function exige ADR (justificar runtime adicional). |

### 4.3 O que workers fazem e como são contidos

| ID | Regra |
|---|---|
| ARQ-WRK-001 | `worker-docs` trata **todo arquivo como hostil**: execução em contêiner com usuário não privilegiado, sistema de arquivos temporário efêmero, limites de CPU/memória/tempo, e **egress restrito** (provedor de IA, Storage, DB; nada mais). |
| ARQ-WRK-002 | Todo job começa por `withTenantContext(tenant_id)`: o papel de banco do worker está **sujeito a RLS** (não `BYPASSRLS`) e o `tenant_id` do payload é conferido contra a linha-alvo (ARQ-TEN-005). |
| ARQ-WRK-003 | Workers **não possuem** `EXECUTE` na função de aprovação nem `UPDATE` em estados protegidos (ADR-009). |
| ARQ-WRK-004 | Jobs heartbeat/renovam visibilidade em tarefas longas; todo job tem timeout total e política de retry própria (seção 5). |
| ARQ-WRK-005 | Sem Python por padrão (ADR-002). Binários de OCR/render são invocados como processos filhos ou serviços, qualquer que seja a linguagem do wrapper. |

---

## 5. Processamento assíncrono: filas, outbox, idempotência, DLQ e cron

### 5.1 Catálogo de automações (spec 4.2) → evento → fila

| ID | Evento disparador (spec) | Evento de domínio | Handler (onde) | Fila(s) | Efeito |
|---|---|---|---|---|---|
| AUT-01 | Novo cliente cadastrado | `client.created` | worker-domain | `evt_domain` | Preparar onboarding e habilitar portal (cria `portal_identity`) |
| AUT-02 | Novo processo criado | `case.created` | worker-domain → worker-docs | `evt_domain`, `doc_extract` | Classificação inicial por IA (proposta + confiança) e sugestão de checklist; confirmação obrigatória do advogado |
| AUT-03 | Documento enviado pelo cliente | `document.uploaded` | worker-docs | `doc_scan` → `doc_ocr` → `doc_extract` | Varredura, OCR/texto por página, legibilidade, classificação, extração com evidência, grounding |
| AUT-04 | Documento rejeitado pelo advogado | `document.rejected` | worker-domain | `evt_domain`, `wa_outbound` | Notificação de reenvio com instrução de correção |
| AUT-05 | Documento pendente / prazo próximo | `request.reminder_due` (gerado por cron) | worker-domain | `evt_domain`, `wa_outbound` | Lembrete (respeitando janela, frequência, consentimento) |
| AUT-06 | Documento recebido e validado | `document.validated` | worker-domain | `evt_domain` | Atualiza status; recalcula Índice de Preparação |
| AUT-07 | Minuta gerada pela IA | `draft.generated` | worker-domain | `evt_domain` | Cria tarefa de revisão para o responsável |
| AUT-08 | Minuta aprovada | `draft.approved` | worker-docs, worker-domain | `draft_render`, `evt_domain` | Snapshot e render (DOCX/PDF) a partir da versão aprovada; liberação de exportação; trilha |
| AUT-09 | Tarefa atrasada / processo inativo | `task.overdue`, `case.inactive` (cron) | worker-domain | `evt_domain` | Alerta prioritário e sinalização no painel |

### 5.2 Filas (Supabase Queues / `pgmq`) — decisão e uso (ver ADR-005)

| ID | Fila | Consumidor | Natureza | Observação |
|---|---|---|---|---|
| Q-01 | `evt_domain` | worker-domain | Eventos leves, alta frequência | Ordem não garantida em retries; handlers independentes de ordem |
| Q-02 | `doc_scan` | worker-docs | Varredura de arquivo | Curta |
| Q-03 | `doc_ocr` | worker-docs | OCR/texto por página | Longa; heartbeat |
| Q-04 | `doc_extract` | worker-docs | Classificação/extração/LLM em lote | Custo variável; sujeita a quota (MOD-23) |
| Q-05 | `draft_generate` | worker-docs | Geração de minuta (interativa: advogado aguardando) | Separada de `doc_extract` para não ser bloqueada por lote |
| Q-06 | `draft_render` | worker-docs | Render DOCX/PDF | Isolada: processo com binário de render |
| Q-07 | `wa_outbound` | worker-domain | Envio WhatsApp | Limite de taxa e janela; chave idempotente por mensagem |
| Q-08 | `wa_inbound` | worker-domain | Processamento de webhook já persistido | Edge só enfileira |

A documentação oficial descreve fila pull-based **FIFO sem níveis de prioridade**; por isso a prioridade é obtida **separando filas** (Q-04 x Q-05) e não por campo de prioridade. Fila *unlogged* **não** é usada para nada de negócio (a própria documentação avisa de possível perda). Nomes: minúsculas, `_` permitido.

### 5.3 Envelope de job

```json
{
  "job_id": "uuid",
  "job_type": "doc.ocr",
  "payload_version": 1,
  "tenant_id": "uuid",
  "dedupe_key": "doc.ocr:<document_version_id>:<engine_version>",
  "correlation_id": "uuid",
  "causation_id": "uuid",
  "actor": { "type": "system|human|ai", "user_id": null },
  "ref": { "document_version_id": "uuid" },
  "enqueued_at": "iso8601"
}
```

Regras: o payload carrega **ponteiros** (ids), nunca conteúdo de documento nem PII; `tenant_id` é obrigatório e conferido; `payload_version` permite coexistência de handlers N e N-1 (ADR-020).

### 5.4 Publicação transacional (outbox) — ADR-008

| ID | Regra |
|---|---|
| ARQ-JOB-001 | Toda mudança de estado de negócio que dispara trabalho **grava o evento/job na mesma transação** (`JobPublisher.publish(tx, ...)`). Como `pgmq` vive no mesmo Postgres, `pgmq.send` na transação do domínio cumpre o papel de outbox; se a transação falha, a mensagem some junto. |
| ARQ-JOB-002 | O acesso à fila é **somente** pela interface `JobPublisher`/`JobConsumer` (MOD-04); trocar `pgmq` por outro mecanismo exige alterar apenas o adaptador (D5). |
| ARQ-JOB-003 | Cada job concluído registra `job_runs(tenant_id, job_type, dedupe_key)` com restrição **UNIQUE**; reexecução com mesma `dedupe_key` é no-op ou retorna o resultado anterior. |
| ARQ-JOB-004 | Efeitos no banco usam `INSERT ... ON CONFLICT DO NOTHING`/`UPDATE ... WHERE state = <esperado>` (transições condicionais). |
| ARQ-JOB-005 | Passos de pipeline avançam na **mesma transação** que grava o resultado do passo (resultado + estado + próximo job). |

### 5.5 Idempotência

| Camada | Mecanismo | Escopo |
|---|---|---|
| API | Cabeçalho `Idempotency-Key` obrigatório em POSTs com efeito externo ou irreversível (finalizar upload, criar solicitação, enviar mensagem, aprovar, solicitar exportação). Tabela `idempotency_keys(tenant_id, key, request_hash, status, response, expires_at)`; mesma chave com `request_hash` diferente → 422. | MOD-04 |
| Job | `dedupe_key` determinística + `job_runs` UNIQUE (ARQ-JOB-003). | Todos |
| WhatsApp outbound | Linha `outbound_messages(idempotency_key UNIQUE, status)` criada na transação do domínio. Worker faz *claim* (`queued → sending` com lease), chama Meta, grava `provider_message_id`. Se o resultado for ambíguo (timeout após envio), estado `unknown` → **reconciliar por webhook de status; nunca reenviar às cegas**. VERIFICAR: se a Cloud API oferece chave de idempotência (PEND-04). | MOD-19 |
| LLM | Registro `llm_calls(job_id, step)` com resultado armazenado; retry reutiliza o resultado e não paga duas vezes. | MOD-10 |
| Webhook inbound | `inbound_events(provider, provider_event_id) UNIQUE`; duplicata é descartada com 2xx. | Edge/MOD-19 |
| Render/exportação | `dedupe_key = render:<approval_id>:<format>`. | MOD-16 |

### 5.6 Retentativas, backoff, DLQ

| ID | Regra |
|---|---|
| ARQ-DLQ-001 | Erros classificados: **transitório** (rede, 429/5xx do provedor, deadlock) → retry com backoff exponencial + jitter ajustando a visibilidade da mensagem; **permanente** (arquivo corrompido, schema inválido, regra de negócio violada) → falha imediata para DLQ. |
| ARQ-DLQ-002 | Limite de tentativas por tipo de job; ao excedê-lo, a mensagem é movida para `dead_jobs(tenant_id, job_type, payload, last_error_code, attempts, first_failed_at)` e arquivada na fila. A documentação lida **não** descreve DLQ nativa: implementar na aplicação (VERIFICAR contador de leituras `read_ct` e função de ajuste de visibilidade na versão de `pgmq` do projeto; PEND-01). |
| ARQ-DLQ-003 | Alerta quando `dead_jobs` > 0 por tipo crítico e quando a **idade da mensagem mais antiga** de cada fila excede limiar (PROPOSTA: calibrar no SPK-05). |
| ARQ-DLQ-004 | Replay de DLQ é ação administrativa de plataforma (runbook), preserva `dedupe_key`; não existe replay por usuário do escritório. |
| ARQ-DLQ-005 | Falha definitiva em passo de documento muda `document_processing.state` para `failed_<passo>` e **notifica o advogado** com ação manual (revisar à mão); o fluxo nunca fica silencioso. |
| ARQ-DLQ-006 | O visibility timeout deve exceder a duração máxima do job **ou** o job renova a visibilidade (heartbeat). Entrega "exatamente uma vez" vale só dentro da janela de visibilidade; fora dela a semântica é **pelo menos uma vez** (daí ARQ-PRN-006). |

### 5.7 Pipeline de documento (coreografia com estado explícito)

Estado em `document_processing(document_version_id, state, attempt, last_error)`:
`uploaded → scanned → text_ready → classified → extracted → grounded → ready_for_review` (ou `failed_*`). Cada passo é um job idempotente que grava resultado + novo estado + próximo job na mesma transação (ARQ-JOB-005). Sem motor de workflow externo (justificativa em ADR-008; gatilho de revisão lá).

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente (portal)
  participant API as NestJS api
  participant STO as Storage
  participant PG as Postgres + pgmq
  participant WD as worker-docs
  participant LLM as Provedor de IA
  participant WM as worker-domain
  participant RT as Realtime
  participant ADV as Advogado

  C->>API: POST /v1/requests/{id}/uploads (Idempotency-Key)
  API->>API: authz, quota, tipo e tamanho
  API-->>C: URL assinada de upload (curta duracao)
  C->>STO: PUT arquivo (direto)
  C->>API: POST /v1/uploads/{id}/finalize
  API->>STO: confirma objeto, le metadados
  API->>PG: TX - document_version (hash) + estado=uploaded + pgmq.send(doc_scan) + audit
  WD->>PG: read(doc_scan)
  WD->>STO: baixa objeto
  WD->>WD: varredura, validacao de tipo real
  WD->>PG: TX - estado=scanned + send(doc_ocr)
  WD->>WD: texto por pagina (PDF nativo) ou OCR
  WD->>PG: TX - document_pages + estado=text_ready + send(doc_extract)
  WD->>LLM: classificar e extrair (trechos minimos, saida estruturada)
  LLM-->>WD: fatos com pagina e trecho citado
  WD->>WD: grounding - trecho existe na pagina citada?
  WD->>PG: TX - extracted_facts (proposed, grounded|ungrounded) + estado=ready_for_review + evento
  PG->>WM: evt_domain document.triaged
  WM->>PG: tarefa de validacao + recalculo de indice
  PG->>RT: realtime.send (invalidacao, sem conteudo)
  RT-->>ADV: atualiza painel
  ADV->>API: GET /v1/documents/{id} (fatos + evidencia clicavel)
```

### 5.8 Cron (`pg_cron`)

| ID | Varredura | Frequência | Ação | Idempotência |
|---|---|---|---|---|
| CRN-01 | Prazos **internos** próximos do vencimento | Diária (e janela configurável por tenant) | Enfileira `request.reminder_due` **por tenant** (fan-out por tenant, nunca job global com bypass) | `dedupe_key = reminder:<request_item>:<dia>` |
| CRN-02 | Tarefas atrasadas e processos inativos | Diária | Enfileira `task.overdue` / `case.inactive` | por tarefa/caso/dia |
| CRN-03 | Reaper de leases e mensagens presas | Frequente | Devolve à fila jobs com lease expirado; move excedentes à DLQ | idempotente |
| CRN-04 | Expiração de grants/links do portal e de `download_grants` | Frequente | Marca expirados | idempotente |
| CRN-05 | Rollup de metering | Horária (VERIFICAR custo) | Agrega `usage_events` em `usage_rollups` | por janela |
| CRN-06 | Verificação da cadeia de hash do audit | Diária | Recalcula e compara com `audit_chain_heads`; alerta divergência | por tenant/dia |
| CRN-07 | Alertas de DLQ e idade de fila | Frequente | Escreve métricas/alertas | — |

Regras: (a) cron **só executa SQL curto que enfileira**; (b) cron **jamais** cria ou confirma prazo processual (RI-4); (c) fuso: timestamps em `timestamptz` e janelas por `tenant.timezone` (padrão America/Sao_Paulo); (d) VERIFICAR intervalo mínimo e concorrência de jobs do módulo Cron do Supabase no plano (PEND-02).

---

## 6. Tempo real

| ID | Regra |
|---|---|
| ARQ-RT-001 | Realtime é **canal de invalidação, não de dados**. O banco é a fonte da verdade; o evento diz "o caso X mudou"; o cliente **refaz a leitura** via API. Perda de mensagem é tolerada (reconexão força *refetch*). |
| ARQ-RT-002 | Mecanismo: **Broadcast a partir do banco** (`realtime.send` em função chamada por handlers/triggers) em **canais privados**, com políticas de autorização sobre `realtime.messages`. A documentação oficial descreve a flag `is_private` e a verificação por RLS na entrada do canal. Preferido a *Postgres Changes* para dados sensíveis, porque o payload é controlado por nós e não replica linhas. |
| ARQ-RT-003 | Tópicos: `t:{tenant_id}:inbox:{user_id}` (notificações pessoais), `t:{tenant_id}:case:{case_id}` (workspace), `t:{tenant_id}:board` (painel administrativo). A política exige que o JWT tenha o mesmo `tenant_id` e membership ativa (e, para `case`, permissão sobre o caso). |
| ARQ-RT-004 | Payload mínimo: `{type, ref_id, version, ts}`. **Nunca** nome de cliente, texto, valor ou trecho de documento. |
| ARQ-RT-005 | Indicadores do painel: contadores incrementais em `tenant_metrics` atualizados por handler; evento Realtime apenas sinaliza "métricas mudaram". Sem agregação pesada sob demanda a cada evento. |
| ARQ-RT-006 | **Portal do cliente não usa Realtime na Fase 1** (atualização por *refetch*/polling leve). Evita expor canais a identidades de baixa fricção. Reavaliar com SPK-07. |
| ARQ-RT-007 | VERIFICAR limites de conexões simultâneas, tamanho de mensagem e taxa por canal no plano (PEND-02); dimensionar tópicos para não gerar *fan-out* por tenant (ex.: um `board` por tenant e não por linha). |

---

## 7. Armazenamento e URLs assinadas

### 7.1 Modelo

| ID | Regra |
|---|---|
| ARQ-STO-001 | **Bucket privado único** `documents` (sem acesso público). Convenção de chave: `{tenant_id}/{case_id}/{document_id}/{version_no}` conforme spec (`/{tenant_id}/{processo_id}/`). Artefatos derivados em prefixos distintos: `{tenant_id}/{case_id}/derived/...`, `{tenant_id}/{case_id}/exports/...`. |
| ARQ-STO-002 | **Políticas em `storage.objects`** restringem por prefixo de `tenant_id` do JWT (defesa em profundidade; o acesso normal é por URL assinada emitida pela API). |
| ARQ-STO-003 | **Objetos são imutáveis por convenção e por política**: nova versão = novo objeto (sem *upsert*); a versão registra `sha256` e tamanho. Exclusão é lógica (estado em `document_versions`) com retenção definida em ADR-026. |
| ARQ-STO-004 | **Upload direto**: a API valida (autorização, quota MOD-23, tipo, tamanho) e emite **URL assinada de upload**; o navegador envia direto ao Storage (evita memória/timeout no NestJS e redes móveis ruins); em seguida chama `finalize`, que confirma o objeto, registra `sha256` e dispara o pipeline. Sem depender de evento de Storage para disparar processamento (determinístico). VERIFICAR suporte a upload resumível e limite de tamanho por objeto no plano (PEND-02). |
| ARQ-STO-005 | **URLs assinadas de download** são emitidas **somente** pela API, após autorização (RBAC/ABAC + grant do cliente) e, no caso de exportação, após checagem de aprovação (RI-3). TTL **curto** (PROPOSTA: ordem de minutos, calibrar com UX do celular); `Content-Disposition: attachment`; cada emissão grava `download_grants` + auditoria (quem, quando, qual versão/hash). Nenhuma URL é persistida em tabela de negócio, apenas o evento de emissão. |
| ARQ-STO-006 | Documentos recebidos entram em estado `quarantined` até a varredura (ARQ-WRK-001, ADR-013) concluir; só então ficam visíveis ao advogado como `received`. |
| ARQ-STO-007 | Criptografia em repouso: spec afirma "armazenamento criptografado"; VERIFICAR documentação do Supabase sobre criptografia em repouso e gestão de chaves (PEND-02). Criptografia por tenant em nível de aplicação **não** é adotada agora (ADR-026, gatilho). |

### 7.2 Artefatos de exportação

Snapshot aprovado e saídas (`.docx`, `.pdf`) vivem em `exports/` com hash registrado em `export_artifacts`; o download exige `approval_id` vigente (ADR-009). O arquivo baixado é **o mesmo objeto** cujo hash foi registrado.

---

## 8. Multi-tenancy: RLS + autorização na aplicação (D3)

### 8.1 Modelo

| ID | Regra |
|---|---|
| ARQ-TEN-001 | **Toda tabela de negócio** possui `tenant_id uuid NOT NULL` e **RLS habilitada e forçada** (`FORCE ROW LEVEL SECURITY`, para que nem o dono da tabela ignore a política). |
| ARQ-TEN-002 | **Chaves estrangeiras compostas** `(tenant_id, parent_id) → parent(tenant_id, id)` para impedir referência entre tenants por erro de aplicação. Toda PK tem UNIQUE `(tenant_id, id)` de apoio. |
| ARQ-TEN-003 | **Índices iniciam por `tenant_id`**. Particionamento por tenant não é adotado agora (gatilho em ADR-003). |
| ARQ-TEN-004 | Fonte do tenant: claim assinada no JWT (`app_metadata.tenant_id`, não editável pelo usuário). Função `app.current_tenant_id()` a lê; políticas usam `tenant_id = (select app.current_tenant_id())` para permitir avaliação única por consulta (prática recomendada na documentação do Supabase; confirmar ganho no SPK-06). |
| ARQ-TEN-005 | Todo handler de job confere `payload.tenant_id` contra o `tenant_id` da linha-alvo; divergência é erro permanente + alerta de segurança. |
| ARQ-TEN-006 | **Nenhum papel usado em runtime tem `BYPASSRLS`.** `service_role` (que ignora RLS) não é usado pelo `api` nem pelos workers; fica restrito a migração e operações de plataforma, sem caminho a partir de requisição. Existe teste de inventário de papéis (seção 8.4). |
| ARQ-TEN-007 | **Views** que expõem dados de negócio usam `security_invoker` (senão contornam RLS do dono). Funções `SECURITY DEFINER` são **lista fechada**, com `search_path` fixo, verificação explícita de `tenant_id` e revisão obrigatória em PR. |
| ARQ-TEN-008 | **Data API (PostgREST) não expõe schemas de negócio.** Só Realtime (canais) e Storage (por política) usam o JWT diretamente; o restante passa pelo NestJS (ARQ-PRN-002). VERIFICAR configuração para desabilitar/limitar exposição por schema (PEND-02). |
| ARQ-TEN-009 | Usuário pode ter membership em mais de um tenant no modelo de dados; **cada sessão tem um tenant ativo** (troca = novo token). Decisão de produto a confirmar (PEND-14). |

### 8.2 Como o contexto de tenant chega ao banco

1. `api` verifica o JWT (assinatura/expiração) e carrega `memberships` (cache curto).
2. Abre transação e executa, dentro dela, `SET LOCAL ROLE <papel_de_runtime>` e `set_config('request.jwt.claims', <claims>, true)` (escopo da transação — funciona em qualquer modo de *pooling*). VERIFICAR o mecanismo exato de leitura de claims por `auth.jwt()` na versão do projeto e a compatibilidade do pooler (PEND-02).
3. Todas as consultas da requisição rodam nessa transação, **sob RLS**.
4. Workers fazem o mesmo, com claims sintetizadas `{role:'worker', tenant_id}` a partir do job; papel `worker_runtime` tem privilégios mínimos por tabela.
5. Varreduras de cron enumeram tenants e **enfileiram um job por tenant** (nunca um job que atravessa tenants).

### 8.3 Autorização na aplicação (papéis e atributos)

RLS isola **tenants**; ela não expressa a matriz de permissões do escritório. A aplicação decide:

| Dimensão | Exemplos | Onde |
|---|---|---|
| Papel (RBAC) | administrador, advogado, colaborador (estagiário/administrativo), cliente | `role_permissions` versionada + `PolicyService` (MOD-02) |
| Atributo/escopo | advogado só aprova minuta de caso sob sua responsabilidade ou delegação; colaborador não aprova; cliente só vê o que tem `portal_grant` | Guard por rota + checagem no serviço |
| Estado | minuta só é aprovável em `in_review`; exportação só com `approved` vigente | Máquina de estados (ADR-009) |
| Ação "humana obrigatória" | aprovar, rejeitar, confirmar prazo processual, confirmar classificação | `HumanActorGuard` + privilégio de banco (ADR-009) |

Princípios: **negar por padrão**; `404` (e não `403`) para recurso de outro tenant (não vazar existência); decisões de autorização relevantes vão para o audit (RI-5); a matriz é dado versionado, testável por tabela (papel × ação × estado).

### 8.4 Prova em CI (RI-7)

| ID | Teste automatizado | Falha quando |
|---|---|---|
| ARQ-CI-001 | **Lint de catálogo**: toda tabela nos schemas de negócio tem `tenant_id NOT NULL`, RLS habilitada e forçada, ao menos uma política, FK composta para pais | Tabela nova sem isso |
| ARQ-CI-002 | **Matriz cruzada gerada do catálogo**: para cada tabela × {SELECT, INSERT, UPDATE, DELETE}, sessão do tenant A tentando tocar linhas do tenant B → 0 linhas/erro | Qualquer vazamento |
| ARQ-CI-003 | **Inventário de papéis**: apenas papéis da lista fechada têm `BYPASSRLS`/superusuário; runtime não está nela | Papel novo ou privilégio ampliado |
| ARQ-CI-004 | **IDOR em API**: para cada rota com identificador, chamar com token do tenant A e id do tenant B → 404 | Resposta diferente de 404 |
| ARQ-CI-005 | **Storage**: tentar assinar/baixar objeto de outro tenant por API e por política direta → negado | Acesso concedido |
| ARQ-CI-006 | **Realtime**: assinar tópico de outro tenant → negado | Assinatura aceita |
| ARQ-CI-007 | **Jobs**: payload com `tenant_id` divergente da linha → falha permanente, sem efeito | Handler processa |
| ARQ-CI-008 | **Funções `SECURITY DEFINER`**: lista fechada; verifica `search_path` e parâmetro de tenant | Função fora da lista |
| ARQ-CI-009 | **Views**: todas com `security_invoker` | View sem a opção |
| ARQ-CI-010 | **RAG/pgvector**: consulta de similaridade sempre filtra `tenant_id` e `case_id`; teste com vetores idênticos em tenants diferentes não cruza | Resultado cruzado |

Esses testes são **bloqueantes** no pipeline. O relatório do job é arquivado como evidência de RI-7.

---

## 9. Governança técnica: trava de aprovação, exportação, auditoria, evidência, prazos e índice

Esta seção traduz RI-1 a RI-6 em mecanismos verificáveis. As decisões completas estão nos ADR-009 a ADR-011, ADR-018 e ADR-019.

### 9.1 Definições operacionais

| ID | Termo | Definição verificável |
|---|---|---|
| DEF-01 | **Trava técnica de aprovação** | A transição de uma minuta/documento para `approved` só é executável por **principal humano autenticado com papel habilitado**, por **uma única função SQL**, cujo `EXECUTE` é negado ao papel de banco usado por workers/IA e cuja chamada é coberta por teste negativo em CI. Não depende de política de uso. |
| DEF-02 | **Imutável** | (a) Nenhum papel de runtime tem `UPDATE`/`DELETE`/`TRUNCATE` em `audit_log`, `approvals`, `draft_versions`, `document_versions`, `export_artifacts` (as duas últimas, após selagem); (b) *triggers* rejeitam mutações como segunda barreira; (c) cada linha de `audit_log` encadeia o hash da anterior por tenant (**evidência de adulteração**) e o *head* da cadeia é ancorado fora do banco. Imutabilidade absoluta contra o dono da infraestrutura não é prometida: o desenho é *tamper-evident*, não *tamper-proof*. |
| DEF-03 | **Exportação idêntica à última versão aprovada** | O artefato `.docx` entregue é o **objeto binário selado no momento da aprovação** (mesmo `sha256`); o `.pdf` é render determinado a partir desse snapshot, com hash próprio e `derived_from` apontando o snapshot. A API recusa (409) se o hash do objeto lido diferir do hash gravado na aprovação. |
| DEF-04 | **Evidência** | Registro `(document_version_id, page_no, trecho citado, offsets/bbox quando disponíveis, extractor, run)` que sustenta um fato. **Grounding** = verificação determinística de que o trecho citado existe no texto da página citada; confirma **presença**, não **correção** nem vigência (limite a declarar na UI). |
| DEF-05 | **Prazo interno / prazo processual** | Interno: prazo de equipe/cliente (envio de documento, revisão) — pode ser criado, lembrado e escalado automaticamente. Processual: fatal/judicial — só existe como `confirmed` com `confirmed_by` humano; nunca é calculado nem marcado como cumprido por automação. |

### 9.2 Máquina de estados da minuta

```mermaid
stateDiagram-v2
  [*] --> ai_generated: draft.generated (actor ai/system)
  ai_generated --> in_edit: advogado abre para edicao
  in_edit --> in_edit: nova versao de blocos
  in_edit --> in_review: solicita revisao (humano)
  ai_generated --> in_review: humano envia direto
  in_review --> in_edit: rejeita ou pede ajustes (humano, com justificativa)
  in_review --> approved: APROVA (somente humano habilitado, funcao unica)
  approved --> superseded: nova versao criada a partir da aprovada
  approved --> revoked: revogacao registrada (humano) - nunca apaga
  superseded --> [*]
  revoked --> [*]
```

Regras: aprovação é **por versão**; editar após aprovar cria nova versão em `in_edit` e a anterior fica `approved`→`superseded` **somente quando a nova for aprovada** (até lá, a "última aprovada" continua exportável e a UI sinaliza que há versão mais nova não aprovada); revogação é evento, não deleção.

### 9.3 Sequência de aprovação e exportação

```mermaid
sequenceDiagram
  autonumber
  participant ADV as Advogado (humano)
  participant API as NestJS api
  participant PG as Postgres
  participant WD as worker-docs
  participant STO as Storage

  ADV->>API: POST /v1/drafts/{id}/versions/{v}/approve (Idempotency-Key)
  API->>API: HumanActorGuard - papel, escopo, sessao recente
  API->>PG: TX - SELECT app.approve_draft_version(v, content_hash_visto, claims)
  PG->>PG: valida estado=in_review, hash igual ao da versao, auth.uid humano habilitado
  PG->>PG: INSERT approvals + UPDATE estado + INSERT audit_log (encadeado)
  PG->>PG: pgmq.send(draft_render, dedupe=render:approval:fmt)
  PG-->>API: approval_id
  WD->>PG: read(draft_render)
  WD->>STO: sela snapshot docx e calcula sha256
  WD->>WD: render PDF a partir do snapshot
  WD->>PG: TX - export_artifacts (sha256, derived_from) + evento export.ready
  ADV->>API: GET /v1/exports/{id}/download
  API->>PG: confere approval vigente e hash registrado
  API->>STO: confere sha256 do objeto
  API-->>ADV: URL assinada curta + audit (quem, quando, hash)
```

O `content_hash_visto` enviado pelo cliente impede "aprovar uma coisa e exportar outra" (condição de corrida entre edição e aprovação): se a versão mudou entre a leitura e o clique, a função falha.

### 9.4 Camadas da trava de RI-1 (defesa em profundidade)

| Camada | Mecanismo | Falha detectada por |
|---|---|---|
| L1 Identidade | Principais são `human`, `system` ou `ai`. O modelo nunca recebe token de usuário; jobs de IA rodam com claims de `worker`. | Teste de contrato dos jobs |
| L2 Privilégio de banco | Papel `worker_runtime` **sem** `EXECUTE` em `app.approve_draft_version` e sem `INSERT/UPDATE` em `approvals`; sem `UPDATE` na coluna de estado protegida. | CI: tentar aprovar com papel de worker → deve falhar |
| L3 Estado | *Trigger* rejeita transição para `approved` sem linha em `approvals` criada na mesma transação por principal humano. | Teste de transição inválida |
| L4 Aplicação | `HumanActorGuard` + exigência de sessão recente (VERIFICAR suporte a reautenticação/MFA no Supabase Auth; PEND-05) + papel/escopo via MOD-02. | Teste de autorização |
| L5 Ausência de capacidade | Sem conector de protocolo, sem custódia de certificado, sem rota que assine. Egress de workers só para destinos da lista. | Revisão de egress; teste de rotas |
| L6 Ferramentas do LLM | O gateway não expõe *function calling* com efeito colateral; saída é JSON validado e gravada só em tabelas de proposta. | Teste do gateway |
| L7 Auditoria | Toda aprovação, rejeição, revogação e exportação gera `audit_log` encadeado. | CRN-06 |

**Limite honesto**: a trava protege contra a IA, contra erro de programação e contra uso indevido de papel; **não** protege contra comprometimento total da infraestrutura (um atacante com superusuário do banco). Isso é declarado na documentação de segurança do produto.

### 9.4.1 Telemetria de confiança (H6/H7)

Para apoiar H6 (confiança do advogado na triagem citada) sem criar PII extra, registrar eventos agregáveis `evidence.opened`, `fact.confirmed`, `fact.rejected`, `fact.edited`, `finding.dismissed` com ids opacos. Alimenta decisão de produto; não é spike técnico. H7 (disposição a pagar) é validação comercial; a arquitetura só contribui com `usage_events` (MOD-23).

### 9.5 Prazos (RI-4)

Tabela `deadlines(kind in ('internal','procedural'), status, confirmed_by, confirmed_at, source)`. `CHECK`: se `kind='procedural'` então `status` só pode ser `confirmed`/`cancelled` quando `confirmed_by IS NOT NULL`. Sugestões de IA a partir de intimações (se o produto as quiser) ficam em `deadline_suggestions` e **precisam ser confirmadas por humano** para virar `deadlines` (PEND-12: decisão de produto sobre permitir sugestões). Cron só lê/age sobre `kind='internal'` (papel do cron sem `UPDATE` em procedurais). Alertas sobre prazos processuais confirmados podem ser emitidos, mas o sistema nunca os marca como "seguros" ou "cumpridos" e a UI mantém aviso de conferência manual.

### 9.6 Índice de Preparação (RI-6)

Cálculo **determinístico em SQL/TypeScript, sem IA**: `concluídas / total` das etapas operacionais do fluxo do caso (documentos recebidos, documentos analisados, análise jurídica, minuta, revisão profissional — configuráveis por fluxo, MOD-07). Persistido em `case_readiness(case_id, percent, steps_done, steps_total, formula_version, computed_at)`; recalculado por evento (`document.validated`, `flow.step_completed`, `draft.version_created`, `draft.approved`). Exibe sempre "n de m etapas" e a nota da spec de que **não é avaliação de mérito**. Fórmula versionada (ADR-019).

---

## 10. Camada de IA

| ID | Regra |
|---|---|
| ARQ-IA-001 | **Porta única `LlmGateway`** (MOD-10) com operações tipadas por caso de uso (`classify`, `extract`, `summarize`, `draftBlocks`, `reviewDraft`, `embed`), não um `chat()` genérico. Cada operação tem schema de entrada/saída e versão de prompt. |
| ARQ-IA-002 | **Um provedor em produção** (ADR-004). Adaptador de segundo provedor existe como implementação de contrato e é exercitado em avaliação, **não** roteado em produção até gatilho. Roteamento entre **modelos do mesmo provedor** (camadas de custo/qualidade) é permitido por configuração. |
| ARQ-IA-003 | **Minimização**: enviar apenas trechos/páginas necessários ao passo; nunca o dossiê inteiro por padrão; sem identificadores desnecessários. |
| ARQ-IA-004 | **Zero data retention** é **requisito contratual e técnico** a ser comprovado antes de dados reais (SPK-03): contrato/DPA, escopo coberto (quais endpoints/recursos), região de processamento, lista de suboperadores (PEND-03). Sem comprovação, a plataforma processa apenas dados sintéticos. |
| ARQ-IA-005 | **Entrada não confiável**: texto de documento de cliente pode conter *prompt injection*. Mitigações: instruções do sistema separadas do conteúdo; o modelo **não tem ferramentas** com efeito colateral (ARQ-PRN-004); saída validada por schema; *grounding* determinístico; recuperação sempre filtrada por `tenant_id` + `case_id`. |
| ARQ-IA-006 | **Registro sem conteúdo**: `llm_calls` guarda ids, versões, tokens, custo, latência, status; **não** guarda prompt nem resposta. Se necessário depurar, usar amostra com consentimento e retenção curta, em ADR próprio. |
| ARQ-IA-007 | **Harness de avaliação** com conjunto dourado anonimizado por tipo de documento e qualidade (digital, escaneado bom/ruim, foto de celular), medindo: precisão de campo, página correta, taxa de *grounding*, falsos "grounded", custo/página. Executa na troca de modelo/prompt (regressão) e é a base da escolha do provedor (D4). |
| ARQ-IA-008 | **Transparência de limites** na UI e nos termos: *grounding* confirma que o trecho aparece, não que está correto ou vigente (lição da Lavraria no benchmarking, que declara limite análogo). |
| ARQ-IA-009 | **Cota e custo**: antes de enfileirar `doc_extract`/`draft_generate`, MOD-23 checa a franquia (páginas de OCR/IA do plano); excedente gera aviso e política (bloquear vs. cobrar pacote adicional) definida pelo produto (PEND-12). |
| ARQ-IA-010 | **Pesquisa jurídica (D.4)** permanece fora da Fase 1; quando entrar, exige fonte oficial verificável por citação e passa por ADR próprio. |

---

## 11. Versionamento de API, eventos e esquema (ADR-020)

| ID | Regra |
|---|---|
| ARQ-API-001 | **REST sob `/v1`** (versão maior na URI). Mudança **aditiva** (campo opcional novo, rota nova, valor de enum novo documentado como "extensível") não quebra; **quebra** exige `/v2` coexistindo com `/v1` por janela de depreciação definida em política (duração a decidir; sem data neste documento). |
| ARQ-API-002 | **OpenAPI gerado do código** (decoradores do NestJS) e publicado como artefato de build; **detector de quebra de contrato** no CI compara contra a versão anterior (ferramenta a escolher; VERIFICAR). Cliente TypeScript do Next.js é gerado do OpenAPI (sem tipos escritos à mão). |
| ARQ-API-003 | **Erros** com formato único (`type`, `title`, `status`, `detail`, `code` estável, `correlation_id`); `code` é contrato. |
| ARQ-API-004 | **Idempotência** e **paginação por cursor** padronizadas; `ETag/If-Match` ou campo `version` para concorrência otimista em minutas e prazos. |
| ARQ-API-005 | **Eventos e jobs** carregam `type` + `payload_version`; consumidores toleram campos desconhecidos e suportam N e N-1; remoção de campo só após *expand → migrate → contract*. |
| ARQ-API-006 | **Banco**: migrações *expand/contract*; proibido renomear/remover coluna em uso no mesmo release; migrações de dados longas rodam como job idempotente, não na migração. Revisão obrigatória de migração (RLS, índices por `tenant_id`, bloqueios). |
| ARQ-API-007 | **Versões de domínio** são independentes da versão de API: `template_versions`, `prompt_versions`, `flow_versions`, `formula_version` do índice, `engine_version` de OCR. Cada artefato derivado registra as versões usadas (reprodutibilidade/auditoria). |
| ARQ-API-008 | API pública para terceiros/MCP (movimento visto em concorrentes no benchmarking) **não** está no escopo da Fase 1; o desenho `/v1` + autenticação por chave escopada por tenant fica como extensão futura sem alterar módulos. |
| ARQ-API-009 | **Flags por tenant** em tabela simples `tenant_features` (sem serviço de flags externo). |

---

## 12. Ambientes, CI/CD, observabilidade, backup (ADR-021, ADR-022)

### 12.1 Ambientes

| Ambiente | Supabase | Computação | Dados | IA | Observações |
|---|---|---|---|---|---|
| `local` | Stack local via CLI do Supabase | Docker Compose: `api`, `worker-domain`, `worker-docs` | Sintéticos | Adaptador *fake/replay* determinístico | Testes de isolamento e de migração rodam aqui e no CI |
| `dev` | Projeto próprio | Contêineres compartilhados | Sintéticos | Provedor real **apenas com dados sintéticos** | Integração contínua de ponta a ponta |
| `staging` | Projeto próprio, mesma versão/plano de produção quando possível | Idêntico a produção (escala menor) | Sintéticos + conjunto dourado anonimizado | Provedor real, **sem** dado real de cliente | Ensaio de migração, carga (SPK-05), restauração |
| `production` | Projeto próprio | Contêineres, mínimo de 2 réplicas de `api` | Reais | Provedor com ZDR comprovado | Deploy com aprovação manual; *feature flags* por tenant |

Regras: **dado real de cliente não sai de produção** (nem para depurar); segredos por ambiente em cofre da hospedagem; chaves de IA distintas por ambiente; projeto Supabase separado por ambiente (VERIFICAR custo/plano; ramificações de banco do Supabase são opcionais para *preview*). Região: preferir região do Brasil se disponível no plano (VERIFICAR; PEND-02), por LGPD/latência no Nordeste e porque transferência internacional ocorre de qualquer forma no caminho de IA (PEND-07).

### 12.2 Pipeline

| Estágio | Conteúdo | Bloqueante |
|---|---|---|
| Qualidade | Lint, tipos, testes unitários, lint de fronteira de módulos (ARQ-MOD-001) | Sim |
| Banco | Migrações aplicadas em Postgres local; **suíte de isolamento (ARQ-CI-001..010)**; testes negativos de trava (ARQ-CI-011, abaixo); verificação de migração (expand/contract) | Sim |
| Contrato | OpenAPI gerado + detector de quebra; testes de contrato de eventos/jobs | Sim |
| Segurança | Análise de dependências e de segredos; varredura de imagem de contêiner | Sim (críticas) |
| IA | Avaliação de regressão no conjunto dourado quando prompt/modelo/schema mudam | Sim para mudanças de IA |
| Entrega | `staging` automático; `production` com aprovação humana | — |

| ID | Teste adicional de governança | Falha quando |
|---|---|---|
| ARQ-CI-011 | Com papel `worker_runtime`, executar função de aprovação e escrever em `approvals`/estado protegido → **deve falhar** | Sucesso |
| ARQ-CI-012 | `UPDATE/DELETE/TRUNCATE` em `audit_log`, `approvals`, `draft_versions` por qualquer papel de runtime → **deve falhar** | Sucesso |
| ARQ-CI-013 | Exportar versão não aprovada, aprovada-revogada ou com hash divergente → 409/403 | Retorna URL |
| ARQ-CI-014 | Inserir prazo processual sem `confirmed_by` via qualquer papel de automação → **deve falhar** | Sucesso |
| ARQ-CI-015 | Persistir fato exibível como confirmado sem `document_version_id` e `page_no` → **deve falhar** (restrição de banco) | Sucesso |
| ARQ-CI-016 | Rotas existentes não incluem nenhuma de protocolo/assinatura; egress de workers coincide com a lista | Rota/egresso fora da lista |

### 12.3 Observabilidade

| ID | Regra |
|---|---|
| ARQ-OBS-001 | Logs JSON estruturados com `correlation_id`, `tenant_id`, `job_id`, `route`, `status`, `duration`; **sem conteúdo/PII** (ARQ-PRN-009); lista de campos proibidos verificada por teste de *log scrubbing*. |
| ARQ-OBS-002 | Métricas mínimas: profundidade e idade da mensagem mais antiga por fila; `dead_jobs` por tipo; latência e taxa de erro por tipo de job; custo e tokens de IA por tenant/dia; páginas OCR por tenant; falhas de *grounding*; tempo de aprovação→exportação. |
| ARQ-OBS-003 | Alertas: DLQ não vazia em tipo crítico; fila envelhecendo; divergência da cadeia de hash do audit; erro de isolamento (job com tenant divergente); falha de renovação de webhook/templates Meta. |
| ARQ-OBS-004 | Ferramenta: começar com logs e painéis da hospedagem + painel do Supabase; adotar *tracing* distribuído (padrão aberto) somente quando o gatilho do ADR-022 ocorrer. |
| ARQ-OBS-005 | **Auditoria ≠ log de aplicação.** `audit_log` é registro de negócio imutável e consultável pelo escritório (spec, "Auditoria"); logs de aplicação são operacionais e rotativos. |

### 12.4 Continuidade

Backup/restauração e recuperação a ponto no tempo dependem do plano (VERIFICAR; PEND-02). Metas de RPO/RTO a definir com o PO antes do primeiro cliente real; **ensaio de restauração em `staging`** é critério de saída da Fase 0/1. Storage tem política de retenção própria (ADR-026). A cadeia de hash e seus *heads* ancorados permitem verificar integridade pós-restauração.

---

## 13. Segurança e LGPD (resumo arquitetural)

| ID | Tema | Decisão |
|---|---|---|
| ARQ-SEC-001 | Autenticação de equipe | Supabase Auth; MFA para administradores se suportado (VERIFICAR; PEND-05); sessão curta; revalidação de membership por requisição. |
| ARQ-SEC-002 | Portal do cliente | Identidade de baixa fricção com mitigação de *link prefetch*: link abre página intermediária com ação explícita (POST), código/PIN adicional, tentativas limitadas, escopo por `portal_grant`, expiração curta (ADR-016). |
| ARQ-SEC-003 | Arquivos | Tipo real por assinatura (não extensão), limites de tamanho/páginas, varredura de malware, PDF tratado como não confiável (ARQ-WRK-001). |
| ARQ-SEC-004 | Segredos | Em cofre por ambiente; rotação; nunca em imagem/código; credenciais Meta e de IA separadas por tenant quando houver conta própria do escritório (WhatsApp por tenant). |
| ARQ-SEC-005 | Consentimento e opt-out | `consents` por cliente/canal/finalidade; **opt-out respeitado antes de qualquer envio** (checagem em MOD-19); janela, frequência e templates aprovados (spec 4.3). |
| ARQ-SEC-006 | Ciência/consentimento do cliente para uso de IA | Possível funcionalidade derivada da Recomendação OAB 01/2024 (itens sobre formalizar ao cliente o uso de IA e arquivar o documento): **VERIFICAR texto oficial antes de citar** e decidir no produto; a arquitetura reserva `consents.purpose='ai_use'` e armazenamento do termo assinado (PEND-06). |
| ARQ-SEC-007 | Retenção vs. direitos do titular | Conflito entre auditoria imutável e eliminação sob LGPD resolvido por **pseudonimização no audit** (ids opacos; PII em tabelas mutáveis) e **eliminação criptográfica/lógica** de objetos (ADR-026). Prazos de guarda por exigência profissional: consultar assessoria jurídica (PEND-06). |
| ARQ-SEC-008 | Hospedagem e transferência | Região Brasil quando possível; transferência internacional no caminho de IA documentada em RIPD/DPA (PEND-07). |

---

## 14. Registro de decisões (ADRs)

Formato de cada ADR: **Status · Contexto · Opções · Decisão · Consequências · Gatilho de revisão · Validação · Relações**. Todos os ADRs estão em **Proposto** até a conclusão dos spikes citados.

### 14.A Catálogo de tecnologia e justificativa ("boring tech")

| Tecnologia | Na spec? | Justificativa | Alternativa mais simples descartada | Custo de saída |
|---|---|---|---|---|
| Postgres (Supabase) + RLS | Sim | Isolamento, transações, SQL | — | Baixo (Postgres padrão); RLS é SQL portável |
| `pgmq` via Supabase Queues | Sim | Fila **transacional** com os dados; zero componente novo | Redis + biblioteca de filas (novo serviço, perde transação com o domínio) | Médio-baixo (porta `JobPublisher/Consumer`) |
| `pg_cron` via Supabase Cron | Sim | Agendamento dentro do banco, apenas enfileira | Agendador externo (novo componente) | Baixo |
| `pgvector` | Sim | Busca semântica escopada por caso/tenant | Serviço vetorial dedicado (novo) | Médio (reindexar) |
| Supabase Auth / Storage / Realtime | Sim | Já contratados; Storage com URL assinada; Realtime privado | Auth próprio; S3 direto | Médio |
| NestJS monólito modular | Sim | Estrutura e DI para módulos com fronteira | Microsserviços (custo operacional sem benefício) | Baixo |
| Edge Function (1 função) | Sim | Ingress de webhook com disponibilidade independente | Rota no NestJS (opção de recuo) | Baixo |
| **Driver Postgres direto com transação por requisição** | **Novo** | Necessário para `SET LOCAL ROLE` + claims + transações multi-instrução (Data API não permite) | Cliente HTTP do Supabase (sem transação, sem contexto de RLS no backend) | Baixo |
| **Contêineres de longa duração em hospedagem de contêiner** | **Novo** | Workers precisam de binários nativos, tempo longo e controle de egress; Edge/serverless não servem (seção 4.2) | Rodar tudo em Edge Functions (inviável pelos limites) | Baixo; hospedagem a decidir (PEND-11) |
| **OpenAPI gerado do NestJS** | **Novo** | Contrato versionado e cliente tipado | Tipos manuais (deriva) | Baixo |
| **Manipulação direta de OOXML (.docx)** | **Novo** | Preservar cabeçalho, rodapé, estilos do modelo (RI de fidelidade, H1) | Gerar DOCX do zero (perde identidade visual) | Médio; biblioteca a escolher no SPK-01 (VERIFICAR) |
| **Renderizador LibreOffice headless (candidato)** | **Novo** | Converter DOCX→PDF sem Word | Serviço de conversão pago (dado sai do controle) | Médio; fidelidade é hipótese H1 |
| **Motor de OCR (candidatos: Tesseract/OCRmyPDF, serviço de nuvem, LLM com visão)** | **Novo** | Escaneados são parte do problema (H2) | Só PDF nativo (insuficiente) | Médio; porta `OcrEngine` |
| **Varredura de malware (ferramenta a escolher)** | **Novo** | Upload de terceiros não confiável | Sem varredura (inaceitável para sigilo profissional) | Baixo |
| **Harness de avaliação de IA (conjunto dourado)** | **Novo** | Trocar modelo/prompt sem regressão silenciosa (D4) | Avaliação manual (não reprodutível) | Baixo |
| **Suíte de isolamento gerada do catálogo** | **Novo** | RI-7 exige prova automática | Revisão manual (não escala) | Baixo |
| Motor de workflow (Temporal e similares) | Não | **Não adotado** (ADR-008) | Máquina de estados + jobs encadeados | — |
| Redis/BullMQ, Kafka, RabbitMQ | Não | **Não adotados** (ADR-005) | `pgmq` | — |
| ORM completo | Não | **Não adotado** por esconder o contexto transacional/RLS (ADR-007) | SQL explícito + repositórios | — |
| Biblioteca de autorização (CASL e similares) | Não | **Adiada**; começar com guards e matriz versionada | — | — |

---

### ADR-001 — D1: Fronteira NestJS x Edge Functions x workers

- **Status**: Proposto
- **Contexto**: A spec lista Edge Functions para "webhooks leves, validações de entrada e orquestração rápida" e "workers server-side" para OCR, parsing, LLM e render. É preciso fixar **onde mora cada regra** para não duplicar lógica nem espalhar autorização. Os limites das Edge Functions (memória, CPU, duração; sem bibliotecas multithread nativas) inviabilizam OCR/render. A equipe é pequena: cada runtime adicional custa operação.
- **Opções**:

| Opção | Descrição | Prós | Contras |
|---|---|---|---|
| A | Tudo no NestJS + workers; **sem Edge Functions** | Um runtime de aplicação; um deploy | Ingress de webhook acoplado à disponibilidade/deploy da API |
| B | **NestJS (regra) + workers (pesado) + 1 Edge Function de ingress (sem regra)** | Ingress desacoplado; função minúscula e testável; aproveita a plataforma | Runtime Deno extra (pequeno); segredo da Meta em dois lugares |
| C | Lógica distribuída em várias Edge Functions e RPCs SQL (estilo "Supabase-first") | Poucos contêineres | Autorização espalhada; limites de execução; difícil testar isolamento; viola ARQ-PRN-002 |
| D | Microsserviços por domínio | Isolamento forte | Custo operacional desproporcional |

- **Decisão**: **Opção B**, com a matriz da seção 4.1 e as regras ARQ-EDG-001..004 e ARQ-WRK-001..005. NestJS contém **toda regra de negócio e autorização**; workers executam trabalho pesado/hostil com a mesma base de código de domínio; Edge Function faz somente ingress (verifica assinatura, persiste cru, enfileira, responde); cron enfileira.
- **Consequências**:
  - (+) Um único lugar para autorizar e auditar (ARQ-PRN-002); ingress da Meta sobrevive a *deploy* da API; limites das Edge Functions deixam de ser um risco para OCR/LLM.
  - (+) Três entrypoints da mesma imagem simplificam CI e tipos.
  - (−) Dois runtimes (Node e Deno) e dois lugares com segredo de webhook; cobertura de teste específica para a Edge Function.
  - (−) Workers exigem hospedagem de contêiner (PEND-11).
  - Risco: tentação de "só mais uma" Edge Function com lógica. Mitigação: ARQ-EDG-004 (ADR obrigatório).
- **Gatilho de revisão**: (1) SPK-08 mostrar complexidade/instabilidade na Edge Function (migrar webhook para rota do NestJS: Opção A); (2) a Meta exigir resposta mais lenta que o orçamento da função; (3) segunda necessidade legítima de ingress público (ex.: assinatura eletrônica de terceiro) — avaliar nova função ou rota.
- **Validação**: SPK-08 (ingress de webhook, idempotência, latência, falha da API a jusante), SPK-05 (consumo por workers).
- **Relações**: ADR-005, ADR-008, ADR-017; RI-1, RI-7.

---

### ADR-002 — D2: Linguagem única de worker

- **Status**: Proposto
- **Contexto**: A spec admite "workers Node / Python". Dois ecossistemas dobram toolchain, CI, imagens, observabilidade, tipos compartilhados e *on-call*. O trabalho pesado real é invocar OCR/render/LLM (binários e APIs), onde a linguagem do orquestrador pesa pouco; manipulação de OOXML e PDF existe em ambos os ecossistemas, com maturidade desigual (VERIFICAR no SPK-01/02).
- **Opções**:

| Opção | Prós | Contras |
|---|---|---|
| A. **Node/TypeScript único** | Mesma linguagem do NestJS e do Next.js; tipos/contratos compartilhados; uma imagem; um pipeline; domínio reutilizado em worker | Bibliotecas de PDF/OOXML/OCR podem ser menos ricas que em Python (a validar) |
| B. Python único | Ecossistema forte de documentos/ML | Segundo toolchain; reimplementar contratos e acesso a dados com RLS; sem reuso de domínio |
| C. Node para orquestração + Python por tarefa (sidecars) | Melhor ferramenta por tarefa | Duas linguagens em produção; fronteira de processo a manter |
| D. Poliglota livre | — | Complexidade inaceitável para equipe pequena |

- **Decisão**: **Opção A (Node/TS)** como linguagem de todos os workers. **Exceção condicionada**: se o SPK-01/02 mostrar que uma tarefa específica (OCR/layout ou OOXML) não atinge o critério em Node, admite-se **um único** serviço Python **isolado**, com contrato estreito (CLI ou HTTP interno, entrada = objeto de Storage, saída = JSON versionado), sem acesso ao banco e sem credenciais de IA; exceção registrada em novo ADR.
- **Consequências**:
  - (+) Reuso de módulos de domínio, tipos e acesso a dados sob RLS; operação simples.
  - (−) Risco de restringir a escolha de biblioteca de documento; mitigado pelas portas `OcrEngine` e `DocRenderer` e pela exceção.
  - (−) Concentra expertise em TS; aceitável para o perfil da equipe.
- **Gatilho de revisão**: SPK-01/02 reprovar em Node; ou um motor de documento indispensável só existir em Python; ou volume exigir processamento de imagem intensivo (ex.: pré-processamento de escaneados) em que Python/nativo tenha ganho material medido.
- **Validação**: SPK-01 (DOCX), SPK-02 (OCR/layout).
- **Relações**: ADR-012, ADR-013, ARQ-WRK-005.

---

### ADR-003 — D3: RLS + autorização na aplicação

- **Status**: Proposto
- **Contexto**: A spec exige RLS por `tenant_id` e RBAC. Só RLS é insuficiente para regras de negócio (carteira, estado, "humano obrigatório"); só aplicação é frágil (um `WHERE` esquecido vaza dados de escritório — dado sigiloso). RI-7 exige **prova automatizada** de isolamento.
- **Opções**:

| Opção | Descrição | Prós | Contras |
|---|---|---|---|
| A | Só autorização na aplicação; backend com credencial que ignora RLS | Simples, rápido | Um bug vaza tudo; RLS vira decoração; prova de isolamento fraca |
| B | Só RLS (inclusive papéis e regras de negócio) | Barreira única no banco | Políticas complexas e lentas; difícil testar regra de negócio; lógica em SQL |
| C | **RLS para isolamento de tenant (sempre, inclusive para o backend) + autorização fina na aplicação + invariantes críticas em SQL** | Defesa em profundidade; backend sob RLS | Exige contexto transacional por requisição; custo de desempenho a medir |
| D | Banco/schema por tenant | Isolamento físico | Migrações × N; operação cara; não escala para muitos escritórios pequenos |

- **Decisão**: **Opção C.** Regras ARQ-TEN-001..009, 8.2 (contexto de tenant na transação), 8.3 (autorização) e 8.4 (CI). Em resumo: `tenant_id` + RLS forçada em todas as tabelas; FKs compostas; nenhum papel de runtime com `BYPASSRLS`; `api` e workers operam **sob RLS** com claims de contexto; autorização por papel/atributo/estado na aplicação; invariantes de governança em funções/privilégios SQL (ADR-009); Data API não expõe schemas de negócio.
- **Consequências**:
  - (+) Falha da aplicação não vira vazamento entre tenants; RI-7 testável por catálogo (ARQ-CI-001..010).
  - (+) Desempenho previsível se políticas forem simples (`tenant_id = (select ...)` + índices por `tenant_id`).
  - (−) Toda requisição abre transação com `SET LOCAL ROLE` e claims: custo de latência e de conexões a medir; conexões longas de contêiner (não *serverless*) amenizam.
  - (−) Mais disciplina de migração (checagens automáticas) e de testes.
  - Risco: política com função não otimizável degradar consultas → SPK-06.
- **Gatilho de revisão**: (1) SPK-06 mostrar custo de RLS acima do orçamento de latência; (2) cliente Enterprise exigir isolamento físico/infra dedicada (spec prevê "infraestrutura dedicada"): oferecer **projeto Supabase dedicado** por tenant (mesma aplicação, outra *connection string*), não schema por tenant; (3) tenant único com volume que justifique particionamento por `tenant_id`.
- **Validação**: SPK-06.
- **Relações**: ADR-007, ADR-009, ADR-025; RI-7, RI-5.

---

### ADR-004 — D4: Provedor de IA único atrás de interface

- **Status**: Proposto
- **Contexto**: A spec cita "abstração Gemini/Claude" com roteamento por complexidade e Zero Data Retention. Para uma operação pequena, manter dois provedores em produção duplica contratos, DPAs, avaliação, prompts, tratamento de erros e superfície de risco de privacidade. O benchmarking mostra que a camada de IA tende a virar commodity e que transparência de provedor/retenção é diferencial (Lavraria é a referência atual); portanto o **contrato de dados** com o provedor é decisão de produto, não só técnica.
- **Opções**:

| Opção | Prós | Contras |
|---|---|---|
| A. Chamar o SDK do provedor direto nos módulos | Mais rápido de início | Acoplamento; difícil trocar/avaliar; *prompt injection* e logging dispersos |
| B. **Porta `LlmGateway` com operações tipadas + um provedor em produção + adaptador alternativo mantido como contrato testado** | Uma relação contratual/ZDR em produção; troca possível; avaliação comparável | Disciplina de interface; adaptador alternativo pode apodrecer se não for exercitado |
| C. Dois provedores ativos com roteamento automático (spec literal) | Resiliência, otimização de custo | Dois contratos ZDR, dois conjuntos de prompts/avaliações; risco de privacidade duplicado |
| D. Gateway/agregador de terceiros | Troca fácil | Intermediário adicional recebendo dado sigiloso |
| E. Modelo auto-hospedado | Controle total | Custo e operação; qualidade em PT-BR jurídico a provar; fora da Fase 1 |

- **Decisão**: **Opção B.** `LlmGateway` (ARQ-IA-001..010): operações por caso de uso, saída estruturada validada, versões de prompt, registro sem conteúdo, quota. **Um** provedor em produção; **qual** é decidido **por evidência** do SPK-02/03 com critérios pré-registrados (ZDR contratual e escopo, região/processamento, qualidade em PT-BR jurídico e em entrada PDF/visão, saída estruturada, custo por página, limites de taxa, suporte) — e **não** por preferência. Roteamento entre modelos **do mesmo provedor** por custo/complexidade é permitido por configuração. Um segundo adaptador é mantido apenas como **teste de contrato e de avaliação** (fora do caminho de produção).
- **Consequências**:
  - (+) Superfície de privacidade e contrato reduzida; avaliação comparável via harness (ARQ-IA-007).
  - (+) Troca de provedor vira tarefa de adaptador + reavaliação, não reescrita.
  - (−) Dependência de um provedor (disponibilidade, preço, política): aceita e monitorada; fila e *retry* absorvem indisponibilidade curta; `doc_extract` é assíncrono, então a degradação é "mais lento", não "fora do ar".
  - (−) Desvio da spec literal (roteamento entre provedores): registrar para aprovação da fundadora.
- **Gatilho de revisão**: (1) ZDR não comprovado ou escopo exclui recurso necessário (ex.: entrada de PDF); (2) regressão de qualidade ou aumento de custo acima do orçamento de margem das franquias; (3) indisponibilidade recorrente acima do aceito; (4) exigência regulatória/cliente por processamento no Brasil/on-premise (cartilha OAB-RJ menciona considerar on-premise; PEND-06/07).
- **Validação**: SPK-02 (qualidade/página), SPK-03 (ZDR e dados), harness ARQ-IA-007.
- **Relações**: ADR-013, ADR-023; H2, H3.

---

### ADR-005 — D5: Supabase Queues (`pgmq`) e seus limites

- **Status**: Proposto
- **Contexto**: A spec adota Supabase Queues + Cron. Pela documentação oficial lida: é fila Postgres-nativa sobre `pgmq`, **pull-based, FIFO, sem prioridades**; entrega "exatamente uma vez" **dentro de uma janela de visibilidade** (fora dela, reentrega); mensagens duráveis e arquiváveis; filas *unlogged* podem perder mensagens; filas particionadas constavam como "em breve"; acesso por Data API é opcional e exige RLS nas tabelas `q_*`. Não há DLQ nativa descrita, nem *fan-out* (cada fila tem consumidores concorrentes), nem justiça entre tenants.
- **Limites relevantes e tratamento**:

| Limite/propriedade | Impacto | Tratamento no desenho |
|---|---|---|
| Sem prioridade | Lote de OCR atrasa geração interativa | Filas separadas por classe (Q-04 x Q-05) |
| FIFO global | **Vizinho barulhento**: um tenant com muitas páginas bloqueia outros | Quota na entrada (MOD-23); teto de concorrência por tenant no consumidor (reapresentar mensagem acima do teto com atraso); filas por classe; medir no SPK-05 |
| At-least-once efetivo | Reprocessamento | Idempotência obrigatória (seção 5.5) |
| Sem DLQ nativa | Mensagens venenosas ficam em ciclo | DLQ de aplicação por contagem de leituras (ARQ-DLQ-002; VERIFICAR `read_ct`; PEND-01) |
| Atraso/backoff só por visibilidade/`sleep_seconds` | Backoff exponencial manual | Ajustar visibilidade por tentativa (VERIFICAR função; PEND-01) |
| Fila no mesmo Postgres | Carga de fila compete com transacional; *bloat* por churn | Mensagens pequenas (ponteiros); arquivar/purgar; monitorar vacuum; SPK-05 mede impacto |
| Consumo por *polling* | Latência vs. carga | Intervalo adaptativo; espera longa se disponível (VERIFICAR; PEND-01); notificação por LISTEN/NOTIFY só com conexão de sessão (VERIFICAR) |
| Observabilidade | Filas "invisíveis" | Métricas próprias (CRN-07) + painel do Supabase |
| Particionadas | Crescimento de arquivo | Política de retenção de `a_*`; reavaliar quando GA (VERIFICAR) |

- **Opções**:

| Opção | Prós | Contras |
|---|---|---|
| A. **`pgmq` (Supabase Queues) atrás de `JobPublisher/Consumer`** | Enfileiramento **na mesma transação** do domínio (outbox gratuito); zero serviço novo; durável | Limites acima; compartilha o banco |
| B. Redis + biblioteca de filas | Maduro, prioridades, atrasos, métricas | Novo serviço durável; **perde atomicidade** com o domínio → precisa de outbox + relay |
| C. Serviço gerenciado de filas de nuvem | Escala, DLQ nativa | Novo fornecedor; sem atomicidade; mais custo e credenciais |
| D. Tabela de jobs própria com `FOR UPDATE SKIP LOCKED` | Controle total (prioridade, fairness, DLQ) | Reimplementar o que o `pgmq` já oferece; manutenção própria |

- **Decisão**: **Opção A**, **sempre atrás de `JobPublisher`/`JobConsumer`** (ARQ-JOB-002) e com as mitigações da tabela. Mensagens carregam ponteiros, não conteúdo. A Opção D permanece como **caminho de evolução dentro do Postgres** se faltar prioridade/justiça, antes de considerar B ou C.
- **Consequências**:
  - (+) Atomicidade evento↔estado sem componente extra; operação mínima; tudo em SQL.
  - (−) Risco de acoplar carga de fila à carga transacional; vizinho barulhento exige trabalho próprio; DLQ e backoff são nossos.
  - (−) Dependência de funcionalidade de módulo gerenciado em evolução (versão do `pgmq` do projeto; PEND-01).
- **Gatilho de revisão** (qualquer um sustentado no SPK-05/produção): idade da mensagem mais antiga acima do limiar de SLA por mais de uma janela; CPU/IO do banco atribuível à fila degradando consultas de usuário; necessidade real de prioridade/limites por tenant/fan-out que as filas separadas não resolvam; mais consumidores concorrentes do que o banco aguenta; indisponibilidade de recurso necessário na versão do `pgmq`. Ação: migrar para D (tabela com `SKIP LOCKED`) e só depois B/C.
- **Validação**: SPK-05 (throughput, justiça entre tenants, impacto no banco, DLQ/backoff, reaper).
- **Relações**: ADR-008, ADR-001; AUT-01..09.

---

### ADR-006 — Monólito modular NestJS (sem microsserviços) e frontend sem regra de negócio

- **Status**: Proposto
- **Contexto**: Domínio coeso (processo, documento, minuta, aprovação) com forte consistência transacional; equipe pequena; backend primeiro.
- **Opções**: A. Monólito modular com três entrypoints; B. Microsserviços por domínio; C. BFF no Next.js com regra de negócio no frontend/server actions.
- **Decisão**: **A.** Fronteiras por módulo (seção 3) impostas por lint e teste; **Next.js sem regra de negócio** e chamando o NestJS por REST com JWT (sem BFF com lógica). Sem comunicação de rede entre módulos.
- **Consequências**: (+) transações locais, depuração simples, um deploy; (−) disciplina de fronteira necessária; um defeito pode afetar o processo todo (mitigado por separar `api` e workers).
- **Gatilho de revisão**: módulo com perfil de escala/segurança radicalmente distinto (ex.: pipeline de documentos como produto próprio) ou time maior com ownership separado; extrair primeiro `worker-docs`, que já é deployável isolado.
- **Validação**: teste de fronteiras no CI (ARQ-MOD-001); revisão trimestral de acoplamento (sem datas: a cada marco de fase).
- **Relações**: ADR-001, ADR-007.

### ADR-007 — Acesso a dados: SQL explícito, transação por requisição com contexto de tenant, Data API fechada

- **Status**: Proposto
- **Contexto**: RLS no backend exige executar cada requisição numa transação com papel e claims definidos (seção 8.2). ORMs completos escondem a conexão/transação; o cliente HTTP do Supabase não oferece transação multi-instrução.
- **Opções**: A. ORM completo; B. Cliente do Supabase (Data API) no backend; C. **Driver Postgres + repositórios em SQL explícito + construtor de consultas leve opcional**; D. RPCs SQL para tudo.
- **Decisão**: **C.** Um `TenantTransaction` (decorador/interceptor) abre transação, define papel e claims, injeta o executor nos repositórios e confirma/aborta; migrações em SQL versionado pelo CLI do Supabase. Data API não expõe schemas de negócio (ARQ-TEN-008). Biblioteca concreta (driver/construtor) decidida no SPK-06 por ergonomia e compatibilidade com *pooling* (VERIFICAR modo do pooler e *prepared statements*; PEND-02). Conexões de contêineres de longa duração com *pool* pequeno e **orçamento de conexões** somado entre `api` + workers (VERIFICAR limite do plano).
- **Consequências**: (+) RLS efetiva no backend; transação com outbox; SQL legível e testável; (−) mais código de repositório e mapeamento manual; risco de esquecer o contexto → impossível por construção (o executor só existe dentro de `TenantTransaction`; fora dele não há conexão injetável).
- **Gatilho de revisão**: custo de manutenção do SQL manual alto demais (adotar construtor tipado); limite de conexões atingido (pooler em modo transação, redesenho do *pool*).
- **Validação**: SPK-06.
- **Relações**: ADR-003, ADR-005, ADR-008.

### ADR-008 — Outbox transacional, idempotência, DLQ e pipeline por máquina de estados (sem motor de workflow)

- **Status**: Proposto
- **Contexto**: Pipeline de documento tem passos sequenciais curtos com falhas parciais; efeitos externos caros/irreversíveis (LLM pago, WhatsApp ao cliente).
- **Opções**: A. Encadear jobs com estado explícito no Postgres; B. Motor de workflow durável; C. Orquestração síncrona dentro de um único job longo.
- **Decisão**: **A**, com ARQ-JOB-001..005, idempotência (5.5) e DLQ (5.6). `pgmq.send` na transação do domínio faz as vezes de outbox (ADR-005); para saída portável, a interface `JobPublisher` pode gravar em tabela `outbox` + *relay* caso se migre de fila.
- **Consequências**: (+) sem componente novo; estados auditáveis e reprocessáveis por passo; (−) coreografia exige disciplina de teste (cada passo idempotente) e visualização do estado por documento; sem *timers* duráveis nem espera de humano longa embutida (modelada como estado + evento).
- **Gatilho de revisão**: ≥ 3 fluxos com ramificação/compensação complexa, *sagas* com esperas longas, ou necessidade de visibilidade de execução que a tabela de estado não dê → avaliar motor de workflow (novo ADR).
- **Validação**: SPK-05 (retry/DLQ/reaper), testes de caos de worker (matar processo no meio do passo).
- **Relações**: ADR-005, ADR-013.

### ADR-009 — Trava técnica de aprovação e exportação controlada (RI-1, RI-3)

- **Status**: Proposto
- **Contexto**: Diferencial #1 do benchmarking: nenhum concorrente descreve trava técnica verificável; o Lexio alega "nada entra sem o seu clique" e o Escritório.APP registra atividades, mas sem detalhe técnico. A spec exige IA "tecnicamente impedida" de aprovar/assinar/protocolar e exportação idêntica à última versão aprovada.
- **Opções**: A. Política e verificação em código da aplicação; B. **Camadas: identidade + privilégio de banco + função única + trigger + ausência de capacidade + testes negativos**; C. Assinatura criptográfica por usuário (par de chaves do advogado) em cada aprovação.
- **Decisão**: **B** (seção 9.4), com DEF-01, DEF-03, máquina de estados 9.2 e sequência 9.3. Detalhes: (1) `app.approve_draft_version(...)` é a única forma de criar `approvals` e mudar para `approved`; `EXECUTE` só para o papel do `api` e checagem interna de que o contexto é de **usuário humano habilitado** (claim de usuário presente, papel/escopo válidos) e de que o `content_hash` visto coincide; (2) `approvals` guarda `subject_id`, `content_hash`, `decided_by`, `decided_at` (carimbo do servidor), `decision`, `reason`, `session_ref` e `request_id`; (3) **selagem**: aprovar grava snapshot imutável e `sha256`; exportar é função do snapshot (DEF-03); (4) revogação é novo registro; (5) a **mesma** função genérica aplica-se à validação de documento recebido do cliente (`document_version`), com `decision in ('approved','rejected','changes_requested')` e justificativa obrigatória na rejeição. **C** (assinatura por chave do advogado) fica **adiada**: agrega prova forte mas exige gestão de chaves/certificados e conflita com ARQ-PRN-010 se confundida com assinatura da peça; avaliar como "assinatura da aprovação" (não da peça) no futuro.
- **Consequências**: (+) trava verificável por teste negativo em CI (ARQ-CI-011..013, 016); (+) exportação reprodutível por hash; (−) a função confia no `api` para afirmar a identidade do humano (limite declarado em 9.4); (−) fluxo de edição→aprovação precisa lidar com condição de corrida (resolvida por `content_hash`).
- **Gatilho de revisão**: exigência regulatória/cliente por prova criptográfica do aprovador (adotar C); incidente em que um caminho de código contornou a função; demanda de aprovação multinível (adicionar quórum por fluxo).
- **Validação**: SPK-09.
- **Relações**: ADR-010, ADR-023; RI-1, RI-3, RI-5.

### ADR-010 — Auditoria imutável com encadeamento de hash

- **Status**: Proposto
- **Contexto**: RI-5 e módulo "Auditoria" da spec; nenhuma fonte do benchmarking define "imutável" em termos verificáveis.
- **Opções**: A. Tabela comum com políticas; B. **Append-only por privilégio + trigger + hash encadeado por tenant + âncora externa do head**; C. Armazém externo de log imutável (WORM).
- **Decisão**: **B** conforme DEF-02. Campos: `tenant_id, seq, occurred_at, actor_type, actor_id, action, subject_type, subject_id, ref_hashes, request_id, prev_hash, row_hash`. `row_hash = H(prev_hash || conteúdo canônico)`; sequência por tenant com `UNIQUE(tenant_id, seq)`; inserção por função que bloqueia o *head* (linha em `audit_chain_heads`) na transação do fato auditado; **âncora**: periodicamente exportar o head por tenant para local fora do projeto (ex.: objeto em outro armazenamento com retenção; VERIFICAR suporte a bloqueio de objeto/retenção no Storage e alternativas; PEND-02). Conteúdo do audit é **pseudonimizado** (ids; hashes; sem texto de documento).
- **Consequências**: (+) evidência de adulteração verificável (CRN-06); (+) compatível com LGPD por pseudonimização; (−) serialização por tenant na escrita do audit (ponto de contenção): medir; (−) promessa limitada a *tamper-evident*.
- **Gatilho de revisão**: contenção do *head* sob carga (usar lotes/múltiplas cadeias por tipo); exigência contratual por WORM externo; auditorias regulatórias pedindo carimbo de tempo de terceiro (avaliar carimbo qualificado; VERIFICAR).
- **Validação**: SPK-09.
- **Relações**: ADR-009, ADR-026.

### ADR-011 — Modelo de evidência e rastreabilidade por página (RI-2)

- **Status**: Proposto
- **Contexto**: Diferencial #2. Só a Lavraria alega "trecho e página de origem", sem mecanismo; admite limites de verificação em pesquisa. Falha provável: PDFs escaneados ruins.
- **Opções**: A. Citar página em texto livre gerado pelo LLM; B. **Fato estruturado com evidência obrigatória + grounding determinístico + referências de fato nas minutas**; C. Só OCR com *bounding boxes* e sem LLM.
- **Decisão**: **B.**
  - `extracted_facts(id, tenant_id, case_id, kind, value, normalized_value, status ∈ {proposed, confirmed, rejected}, grounding ∈ {grounded, ungrounded}, confidence, extraction_run_id)`.
  - `fact_evidence(fact_id, document_version_id, page_no, quote, char_start, char_end, bbox?)` com `NOT NULL` em `document_version_id` e `page_no` (RI-2 por restrição de banco; ARQ-CI-015).
  - `document_pages(document_version_id, page_no, text, text_source ∈ {native, ocr}, ocr_engine, ocr_quality)`; o texto de página é a base do grounding e dos *chunks* (ADR-024).
  - **Grounding**: após a extração, o worker normaliza (caixa, espaços, hifenização, acentos) e verifica que `quote` ocorre em `document_pages.text` da página citada; falha → `ungrounded`, **não elegível** para preenchimento de minuta nem para exibição como "confirmado".
  - **Confirmação**: só humano muda `proposed → confirmed`.
  - **Minutas**: cada variável/bloco preenchido por fato referencia `fact_id`; blocos narrativos do LLM usam marcadores de fato resolvidos e validados; bloco sem fonte é marcado `sem_fonte` (alimenta o revisor).
  - **Interface**: cada fato abre o documento na página (e destaca o trecho quando houver coordenadas); a UI declara o limite do grounding (ARQ-IA-008).
- **Consequências**: (+) rastreabilidade verificável e testável; (+) base do revisor assistivo (diferencial #3); (−) para escaneado, "página correta" é melhor garantida que "trecho exato"; coordenadas dependem do motor de OCR (SPK-02); (−) armazenar texto de página aumenta superfície de dado sensível (mesmo RLS, retenção e criptografia).
- **Gatilho de revisão**: taxa de falsos *grounded* > 0 no conjunto dourado (bloqueante); grounding por correspondência exata falhar em escaneados de baixa qualidade (adotar correspondência aproximada com limiar e sinalização de menor confiança).
- **Validação**: SPK-02.
- **Relações**: ADR-012, ADR-013, ADR-024; RI-2.

### ADR-012 — Modelo canônico de minuta em blocos e geração DOCX/PDF a partir do modelo do escritório

- **Status**: Proposto
- **Contexto**: H1 (fidelidade DOCX) é a hipótese técnica mais arriscada e o diferencial #5 é o mais fraco do benchmarking (IAs gerais atuam dentro do Word). Mesmo assim a spec exige `.docx` com cabeçalho, rodapé, margens e identidade, edição integrada e comparação de versões. Fazer *round-trip* DOCX↔editor web perde fidelidade e rastreabilidade.
- **Opções**: A. DOCX como representação canônica e editor web que o edita; B. **Representação canônica em blocos estruturados (JSON) + DOCX do modelo como "moldura" (renderização por injeção)**; C. Sem editor integrado; só gerar DOCX e o advogado edita no Word.
- **Decisão**: **B**, com **modo de exceção** `external_docx`: o advogado pode subir um `.docx` editado fora; essa versão é aceita como versão **sem vínculo de fatos** (rastreabilidade reduzida, sinalizada) e passa pelo revisor/aprovação como qualquer outra.
  - Modelo: `draft_versions` imutável com `blocks` (parágrafos com estilo nomeado do modelo, texto com marcas limitadas, listas, tabelas simples, `fact_refs`).
  - Modelo `.docx` parametrizado por **controles de conteúdo/variáveis** declarados em `template_variables`; a renderização **edita o pacote OOXML** preservando partes não tocadas (cabeçalho, rodapé, estilos, numeração, seções), nunca regenerando o documento.
  - PDF: converter o snapshot DOCX com motor sem Word (candidato: LibreOffice headless) — **fidelidade é hipótese**, com risco de fontes ausentes/licenciamento (PEND-08); fallback: marcar o PDF como "render de referência" e o `.docx` como entrega de fidelidade total.
  - Comparação de versões: *diff* por blocos.
  - Biblioteca OOXML: **a escolher no SPK-01** entre opções em Node (VERIFICAR); tratar manipulação XML própria como opção se nenhuma servir.
- **Consequências**: (+) comparação, rastreabilidade e revisor funcionam sobre estrutura; (+) fidelidade do modelo preservada por injeção; (−) o editor web cobre um subconjunto de formatação (as marcas dos estilos do modelo); (−) conversão para PDF pode divergir do Word.
- **Gatilho de revisão**: SPK-01 mostrar que modelos reais do escritório quebram na injeção (revisar modelo canônico); demanda dominante por edição livre no Word (promover `external_docx`, perdendo rastreabilidade); cliente exigir paridade de PDF (renderizador pago/dedicado, avaliar dado sensível).
- **Validação**: SPK-01 (conjunto de modelos reais anonimizados; comparação visual e estrutural).
- **Relações**: ADR-009, ADR-011, ADR-002; H1.

### ADR-013 — Pipeline de OCR e extração: texto nativo primeiro, OCR sob porta, extração com evidência

- **Status**: Proposto
- **Contexto**: H2 (OCR + LLM com página). Documentos chegam como PDF nativo, escaneado ou **foto de celular** (portal mobile). Custos por página compõem a franquia (spec: páginas OCR/mês por plano).
- **Opções**: A. OCR local (ex.: Tesseract via pré-processamento) por padrão; B. OCR de provedor em nuvem; C. LLM com visão lendo a imagem diretamente; D. **Estratégia em camadas atrás de `OcrEngine`**: texto nativo se houver camada de texto confiável → senão OCR → LLM só sobre **texto de página** (e, se justificado, visão em casos de baixa qualidade).
- **Decisão**: **D.** Motor(es) concretos decididos no SPK-02 contra o conjunto dourado (qualidade em PT-BR, custo/página, privacidade: OCR em nuvem é mais um subprocessador). Verificações de legibilidade/qualidade por página (`ocr_quality`) com *threshold* que gera pedido de reenvio ao cliente (spec D.2/fluxo). Pré-processamento de imagem de celular (rotação, perspectiva) a avaliar. Cada execução registra `engine`, `engine_version`, parâmetros.
- **Consequências**: (+) custo e privacidade controláveis; (+) comparabilidade; (−) múltiplos caminhos aumentam testes; (−) escaneados ruins permanecem o ponto de falha provável — a UI deve admitir e pedir reenvio, nunca "inventar" campo.
- **Gatilho de revisão**: qualidade de OCR abaixo do critério para uma classe comum de documento; custo/página inviabilizando franquia; exceção Python justificada (ADR-002).
- **Validação**: SPK-02.
- **Relações**: ADR-002, ADR-004, ADR-011; H2.

### ADR-014 — Tempo real por Broadcast privado a partir do banco, como sinal de invalidação

- **Status**: Proposto
- **Contexto**: Spec prevê atualização instantânea de status/indicadores. Realtime tem modos (Broadcast, Presence, Postgres Changes); autorização de canais privados via RLS sobre `realtime.messages` (documentação oficial).
- **Opções**: A. Postgres Changes sobre tabelas de negócio; B. **Broadcast do banco com payload mínimo**; C. WebSocket próprio no NestJS; D. Só *polling*.
- **Decisão**: **B** (seção 6): canais privados por tenant/caso/usuário, payload mínimo, *refetch* pela API. Portal do cliente sem Realtime na Fase 1.
- **Consequências**: (+) sem vazamento de linha; payload controlado; sem servidor de WebSocket próprio; (−) cliente precisa refazer leitura; entrega não garantida (aceita); (−) política de autorização em `realtime.messages` é mais uma superfície a testar (ARQ-CI-006).
- **Gatilho de revisão**: limites de conexão/taxa do plano atingidos; necessidade de colaboração em edição simultânea de minuta (avaliar presença/CRDT, novo ADR); portal exigindo atualização instantânea.
- **Validação**: SPK-07.
- **Relações**: ADR-003; ARQ-RT-001..007.

### ADR-015 — Armazenamento: bucket privado único, chave por tenant/caso, upload direto, download por URL assinada emitida pela API

- **Status**: Proposto
- **Contexto**: Spec: buckets privados segregados por escritório e processo, URLs assinadas de curta duração validadas por permissão.
- **Opções**: A. Bucket por tenant; B. **Bucket único com prefixo `{tenant_id}/{case_id}/...` + políticas por prefixo**; C. Upload através do NestJS (proxy).
- **Decisão**: **B**, com upload direto (ARQ-STO-004) e download por URL emitida pela API (ARQ-STO-005). Bucket por tenant escala mal em operação (criação/política por escritório) e não acrescenta isolamento além de política + prefixo.
- **Consequências**: (+) simples e testável (ARQ-CI-005); (+) NestJS fora do caminho de bytes; (−) erro de prefixo na aplicação é mitigado por política em `storage.objects`; (−) dependência do comportamento de URL assinada do Supabase (TTL, revogação: **URL assinada não é revogável antes do vencimento** — VERIFICAR; por isso TTL curto).
- **Gatilho de revisão**: exigência de chaves de criptografia por tenant ou residência/infra dedicada (projeto dedicado, ADR-003); limites de tamanho/resumable inadequados ao celular.
- **Validação**: SPK-11.
- **Relações**: ADR-003, ADR-016, ADR-026.

### ADR-016 — Identidade: Supabase Auth para equipe e cliente; portal por link com mitigação de prefetch

- **Status**: Proposto
- **Contexto**: Spec: Supabase Auth, RBAC para equipe e Magic Links temporários para clientes; notificação WhatsApp com link seguro. O cliente muitas vezes só tem telefone; links podem ser "consumidos" por pré-visualização/antivírus; o benchmarking cita, como referência de mercado, link com validade, código por e-mail e bloqueio por tentativas (Lavraria, declaração do fornecedor).
- **Opções**: A. **Cliente como usuário do Supabase Auth, link gerado pelo backend e entregue por WhatsApp**; B. Token opaco próprio emitido pelo NestJS (sessão de portal assinada por chave distinta); C. Login por telefone/SMS OTP.
- **Decisão**: **A como padrão provisório**, com: página intermediária (a ação de entrar é um POST explícito), código/PIN adicional para ações sensíveis, limite de tentativas, `portal_grants` por caso e expiração curta; fallback **B** se o SPK-11 mostrar que A não permite gerar/entregar o link por canal externo ou controlar expiração/uso único. Equipe: e-mail+senha ou magic link, MFA para administradores se suportado (VERIFICAR).
- **Consequências**: (+) uma única fonte de identidade e JWT para RLS/Realtime/Storage; (−) cliente vira `auth.users` (ciclo de vida e LGPD a gerir); (−) B exigiria sessão de portal separada e *authz* própria.
- **Gatilho de revisão**: SPK-11 reprovar A; incidente de *link prefetch*/compartilhamento; necessidade de login sem e-mail.
- **Validação**: SPK-11.
- **Relações**: ADR-003, ADR-015, ADR-017; H4.

### ADR-017 — WhatsApp Cloud API: ingress na Edge Function, envio por worker idempotente, conta por tenant

- **Status**: Proposto
- **Contexto**: Templates homologados, janela de horário, frequência máxima, status de entrega e consentimento (spec 4.3); H4 (cliente envia documentos via WhatsApp) e H5 (aprovação de templates) são hipóteses abertas.
- **Opções**: A. Número/conta única da plataforma para todos; B. **Conta de WhatsApp Business do próprio escritório conectada por tenant** (spec: "conexão da conta oficial de WhatsApp"); C. Provedor intermediário (BSP) revendendo.
- **Decisão**: **B**, com `wa_accounts` por tenant (credenciais em cofre), `wa_templates` espelhando status de aprovação, **envio** em `wa_outbound` com `outbound_messages` idempotente e estado `unknown` reconciliável por webhook de status (5.5), **ingresso** conforme ADR-001/ARQ-EDG-002. Mídia recebida: baixar com urgência (VERIFICAR expiração do link de mídia; PEND-04) para Storage em `quarantined`, e **vincular automaticamente só se o telefone corresponder a exatamente um cliente com solicitação aberta**; caso contrário, vai para caixa de triagem manual (nunca anexar por adivinhação). Checagens antes de enviar: consentimento/opt-out, janela de horário, frequência, tipo de template (VERIFICAR regras de janela de 24 h e categorias; PEND-04).
- **Consequências**: (+) alinhado à spec e à autonomia do escritório; (+) falha de um tenant não afeta outros; (−) onboarding por escritório (verificação da conta, aprovação de templates) é parte da implantação assistida e fonte de atraso (H5); (−) segredos por tenant.
- **Gatilho de revisão**: aprovação de templates ou verificação inviabilizar prazo de implantação (avaliar BSP, C); regra de custos/janelas da Meta mudar o modelo de franquia; H4 refutada (remover mídia inbound da Fase 1).
- **Validação**: SPK-04, SPK-08.
- **Relações**: ADR-001, ADR-008, ARQ-SEC-005.

### ADR-018 — Segregação de prazos internos e processuais no modelo de dados (RI-4)

- **Status**: Proposto
- **Contexto**: Spec exige distinção rigorosa; erro aqui é erro profissional grave. Concorrentes divergem sobre cálculo de prazos e lembretes (por exemplo, termos do Lexio dizem não haver lembretes automáticos e que a calculadora ignora feriados municipais — vendor, não verificado).
- **Opções**: A. Tabela única com campo tipo; B. **Tabelas/estados separados com restrições e privilégios distintos**; C. Cálculo automático de prazos processuais.
- **Decisão**: **B** (seção 9.5). Sem calculadora autônoma de prazo processual (C não adotada); eventual **assistente de contagem** é apenas rascunho em `deadline_suggestions`, confirmado por humano com justificativa.
- **Consequências**: (+) trava verificável (ARQ-CI-014); (−) fricção de produto (confirmação manual) é intencional.
- **Gatilho de revisão**: decisão de produto por oferecer cálculo assistido com fontes e regras de contagem auditáveis (requer ADR próprio e validação jurídica).
- **Validação**: teste negativo ARQ-CI-014.
- **Relações**: ADR-009; RI-4; PEND-12.

### ADR-019 — Índice de Preparação Processual: cálculo determinístico, versionado e orientado a eventos (RI-6)

- **Status**: Proposto
- **Contexto**: Único diferencial de gestão sem concorrente nas páginas lidas; spec: percentual sobre etapas operacionais concluídas, sem juízo de mérito.
- **Opções**: A. Calcular na leitura; B. **Persistir `case_readiness` recalculado por evento**; C. Ponderar por IA.
- **Decisão**: **B**, fórmula `etapas concluídas / total` com possibilidade de pesos **por fluxo** (configuração versionada, `formula_version`), sem IA; exibe "n de m". Exposto a MOD-22 por view de contrato.
- **Consequências**: (+) filtros e ordenações eficientes no painel; (+) reprodutível; (−) recomputação ao mudar fluxo (job idempotente por `flow_version`).
- **Gatilho de revisão**: pedido por pesos dinâmicos complexos ou por predição (exigiria cuidado para não ser lido como avaliação de mérito).
- **Validação**: testes unitários da fórmula e de recálculo por evento.
- **Relações**: MOD-07, MOD-21; RI-6.

### ADR-020 — Versionamento de API, eventos, jobs e esquema

- **Status**: Proposto
- **Contexto**: Front depois do backend: o contrato precisa ser estável antes do consumidor existir; jobs em voo atravessam *deploys*.
- **Opções**: A. Sem versão explícita; B. **`/v1` na URI + OpenAPI + detector de quebra + `payload_version` em jobs/eventos + migrações expand/contract**; C. Versão por cabeçalho/mídia; D. GraphQL.
- **Decisão**: **B** (seção 11). REST e URI simples por serem de menor surpresa; GraphQL não adotado (sem necessidade demonstrada).
- **Consequências**: (+) previsibilidade; (−) custo de manter `/v1` e `/v2`; disciplina de migração.
- **Gatilho de revisão**: consumidores externos (parceiros/MCP) → política de depreciação formal e chaves de API; necessidade de consultas flexíveis que REST não atenda.
- **Validação**: CI com detector de quebra de contrato.
- **Relações**: ARQ-API-001..009.

### ADR-021 — Ambientes e hospedagem de contêineres

- **Status**: Proposto
- **Contexto**: Workers e API precisam de contêineres de longa duração; a spec não define hospedagem; dado sigiloso exige região e controle de egress.
- **Opções**: A. PaaS de contêineres gerenciado; B. VM(s) com Docker Compose; C. Orquestrador (Kubernetes).
- **Decisão**: **A como alvo** (menor operação), **B como alternativa** se custo/região/egress exigirem; **C não adotado**. Fornecedor/região **a decidir no SPK-12** com critérios: região no Brasil, controle de *egress*, custo, *deploy* por imagem, segredos, escala horizontal, suporte. Ambientes e pipeline conforme seção 12.
- **Consequências**: (+) operação enxuta; (−) dependência do fornecedor escolhido; controle de egress fino pode exigir B.
- **Gatilho de revisão**: necessidade de *autoscaling* por profundidade de fila; exigência de infraestrutura dedicada de cliente Enterprise.
- **Validação**: SPK-12.
- **Relações**: ADR-001, ADR-022; PEND-11.

### ADR-022 — Observabilidade e metering sem conteúdo sensível

- **Status**: Proposto
- **Contexto**: Operar filas, IA paga e franquias por plano exige métricas por tenant sem expor conteúdo.
- **Opções**: A. Só logs; B. **Logs estruturados + métricas por fila/tenant + `usage_events` append-only**; C. Plataforma completa de tracing/APM desde o início.
- **Decisão**: **B** (ARQ-OBS-001..005); **tracing distribuído** adotado quando o gatilho ocorrer. `usage_events(tenant_id, kind, qty, job_id UNIQUE, occurred_at)` alimentam `usage_rollups` e a checagem de franquia antes de enfileirar (ARQ-IA-009); idempotente por `job_id`.
- **Consequências**: (+) visibilidade de margem por tenant (insumo de H7); (−) disciplina de não logar conteúdo.
- **Gatilho de revisão**: depuração de latência entre contêineres sem causa raiz clara → adotar tracing padrão aberto; custo de métricas alto.
- **Validação**: teste de *log scrubbing*; SPK-05 (métricas de fila).
- **Relações**: ADR-005, ARQ-IA-009.

### ADR-023 — Postura de segurança de IA: modelo sem ferramentas com efeito colateral, entrada não confiável, recuperação escopada

- **Status**: Proposto
- **Contexto**: Documentos de clientes são entrada não confiável; RI-1 e sigilo profissional.
- **Opções**: A. Agente com ferramentas (criar tarefa, enviar mensagem, aprovar) — como parte do mercado vende; B. **LLM apenas produz propostas estruturadas; ações são executadas por código determinístico após confirmação humana quando exigido**.
- **Decisão**: **B** (ARQ-PRN-004, ARQ-IA-005, camada L6). Nenhum *function calling* com efeito colateral; qualquer "ação sugerida" é registro de proposta com `actor_type='ai'`.
- **Consequências**: (+) superfície de ataque e de erro menor; alinhado ao diferencial #1; (−) menos "autonomia" percebida frente a concorrentes que vendem agentes autônomos — posicionamento deliberado (verificabilidade em vez de automação, conforme benchmarking).
- **Gatilho de revisão**: decisão de produto de permitir automações de IA de baixo risco (ex.: criar tarefa) com política explícita — somente para ações não protegidas e com registro.
- **Validação**: testes de gateway e de injeção (conjunto de documentos com instruções embutidas) no harness.
- **Relações**: ADR-004, ADR-009.

### ADR-024 — Busca semântica: `pgvector` escopada por caso, sem índice aproximado inicialmente

- **Status**: Proposto
- **Contexto**: Spec: indexação vetorial de trechos filtrada por tenant e processo. Índices aproximados com filtros podem retornar menos resultados do que o esperado (filtragem após a busca); busca por caso envolve poucos *chunks*.
- **Opções**: A. Índice aproximado global; B. **Filtro por `tenant_id` + `case_id` e varredura exata dentro do caso**; C. Serviço vetorial dedicado.
- **Decisão**: **B** na Fase 1; `doc_chunks(tenant_id, case_id, document_version_id, page_no, text, embedding, embed_model, embed_dim)` com referência obrigatória à página (evidência). Troca de modelo de *embedding* = reindexação por job idempotente.
- **Consequências**: (+) recall exato e isolamento simples (ARQ-CI-010); (−) não serve para busca entre casos/carteira inteira.
- **Gatilho de revisão**: requisito de busca em toda a carteira/escritório (adicionar índice aproximado e validar recall com filtros), ou casos com volume que degrade a varredura.
- **Validação**: SPK-10.
- **Relações**: ADR-011, ARQ-CI-010.

### ADR-025 — Provas de isolamento e de governança como testes bloqueantes de CI

- **Status**: Proposto
- **Contexto**: RI-7 exige prova automatizada; RI-1/3/4/5 se beneficiam do mesmo método (testes negativos).
- **Opções**: A. Revisão manual; B. **Suíte gerada do catálogo + testes negativos de governança, bloqueantes**; C. Pentest periódico apenas.
- **Decisão**: **B** (8.4 e 12.2), com relatório arquivado por execução como evidência; pentest externo complementa, não substitui.
- **Consequências**: (+) regressão impedida na origem; (−) custo de manutenção da suíte; dependência de Postgres real no CI.
- **Gatilho de revisão**: tempo de CI excessivo (paralelizar/particionar suíte); nova classe de recurso (ex.: nova fila) sem cobertura.
- **Validação**: introduzir defeito proposital (tabela sem RLS, rota sem guard) e confirmar que o CI falha.
- **Relações**: ADR-003, ADR-009.

### ADR-026 — Retenção, LGPD e imutabilidade: pseudonimização no audit e eliminação de conteúdo sem quebrar a cadeia

- **Status**: Proposto
- **Contexto**: Auditoria imutável conflita, em tese, com pedido de eliminação de dados; há deveres profissionais de guarda e sigilo (PEND-06). Criptografia por tenant está fora do escopo da spec.
- **Opções**: A. Reter tudo indefinidamente; B. **Separar PII (mutável/eliminável) de registros imutáveis (ids, hashes)**, retenção por classe e eliminação lógica + remoção do objeto; C. Criptografia por tenant com destruição de chave.
- **Decisão**: **B** agora; **C** adiada. Classes: (1) audit/aprovações/versões — imutáveis, só ids/hashes; (2) documentos e texto de página — retenção definida com assessoria jurídica, eliminação por solicitação/encerramento com remoção do objeto e de `document_pages`/`doc_chunks`, mantendo apenas hash e metadados não pessoais; (3) logs operacionais — rotativos; (4) backups — sobrevivem pelo ciclo do plano (declarar). Encerramento de contrato: exportação portável e eliminação.
- **Consequências**: (+) conciliável com LGPD; (−) versões aprovadas referenciam conteúdo eliminado (a prova de integridade sobrevive, o conteúdo não); prazos e bases legais a confirmar.
- **Gatilho de revisão**: exigência Enterprise por chaves por tenant/HSM (adotar C); definição formal de prazos de guarda pela assessoria jurídica; orientação ANPD relevante.
- **Validação**: roteiro de eliminação em `staging` (ensaio ponta a ponta incluindo `doc_chunks` e Storage).
- **Relações**: ADR-010, ADR-015; PEND-06, PEND-07.

---

## 15. Spikes de validação — Fase 0

Objetivo: **provar ou refutar** as decisões de risco antes de construir a Fase 1. Cada spike tem critério de aceite **pré-registrado** (fixado por escrito antes de rodar, com o PO), saída documentada e plano B. Limiares numéricos são **PROPOSTA** a calibrar; onde não há número, o critério é binário.

| ID | Valida | Pergunta | Método | Critério de aceite | Plano B se falhar |
|---|---|---|---|---|---|
| SPK-01 | H1, ADR-012, ADR-002 | A injeção em OOXML preserva cabeçalho, rodapé, margens, estilos e numeração de modelos reais do escritório? O PDF via motor sem Word é aceitável? | Reunir conjunto de modelos `.docx` reais anonimizados (de pelo menos o escritório-piloto, com variedade de origem/versão do Word); parametrizar; renderizar com dados sintéticos; comparar estrutura (diff de partes OOXML não tocadas) e aparência (render lado a lado); testar fontes ausentes | Partes não tocadas **idênticas** no pacote; revisão visual por advogado sem divergência material em limiar a fixar; PDF aceito pelo piloto ou rotulado "referência" | Reduzir modelo canônico (ADR-012 gatilho); exceção Python (ADR-002); renderização de PDF dedicada |
| SPK-02 | H2, ADR-011, ADR-013, ADR-004 | OCR + extração entrega página correta e trecho *grounded* em PDF nativo, escaneado e foto de celular? Qual motor/provedor? | Conjunto dourado anonimizado por tipo e qualidade; rodar candidatos de OCR e do provedor de IA; medir precisão de campo, página correta, *grounding*, **falsos grounded**, custo/página, latência | **0 falsos grounded**; precisão e página correta acima de limiares por classe a fixar; custo/página compatível com margem da franquia (PEND-12) | Ajustar UX (reenvio/qualidade), trocar motor, restringir classes na Fase 1, correspondência aproximada |
| SPK-03 | H3, ADR-004, ARQ-IA-004 | ZDR está **disponível, contratável e cobre** os recursos usados (entrada PDF/visão, saída estruturada, cache, lotes)? | Revisão contratual/técnica do provedor candidato; teste com marcadores sintéticos únicos; checar região, suboperadores, termos de retenção por recurso; registrar evidências | Evidência escrita do escopo ZDR cobrindo o fluxo; DPA aplicável; região documentada | Provedor alternativo; restringir recursos; processamento reduzido; opção on-premise (ADR-004 gatilho) |
| SPK-04 | H4, H5, ADR-017 | Cliente consegue enviar documento por WhatsApp e vincular com segurança? Quanto leva a aprovação de templates? | Conta de teste; fluxo de mídia inbound; criar templates de lembrete e orientação; medir esforço e rejeições; testar janela e opt-out | Fluxo de mídia funcional com vínculo seguro; templates aprovados em esforço aceitável (a fixar); sem envio fora de regra | Portal-only na Fase 1; BSP (ADR-017 C) |
| SPK-05 | D5, ADR-005, ADR-008 | `pgmq` sustenta carga, justiça entre tenants, retry/DLQ/reaper e coexistência com carga transacional? | Carga sintética: lote de um tenant + tráfego de outros; matar workers no meio do passo; medir idade da mensagem, CPU/IO do banco, latência de consultas de usuário, duplicatas; testar `read_ct`/visibilidade/backoff (PEND-01) | Sem perda; duplicatas absorvidas pela idempotência; DLQ funcional; tenant leve **não** degrada além do limiar com tenant pesado ativo; impacto em consulta de usuário dentro de limiar | Tabela de jobs com `SKIP LOCKED` (ADR-005 D); filas extras; só depois Redis/serviço de fila |
| SPK-06 | D3, ADR-003, ADR-007 | RLS sob papel de runtime com claims por transação tem custo aceitável? O contexto funciona com o *pooling* escolhido? | Esquema representativo + volume sintético; consultas típicas (painel, workspace, listas); comparar com e sem `(select ...)` na política; testar `SET LOCAL ROLE` + claims; testar pooler | Latência p95 das consultas-chave dentro de orçamento (a fixar); contexto de tenant nunca vaza entre requisições (teste de reuso de conexão) | Simplificar políticas; denormalizar `tenant_id`; conexão direta; revisar D3 |
| SPK-07 | ADR-014 | Broadcast privado com autorização por RLS funciona, é seguro e escala para o uso do painel? | Canais por tenant/caso/usuário; tentativa cross-tenant; carga de eventos; reconexão e *refetch* | Cross-tenant negado; entrega suficiente com *refetch*; dentro dos limites do plano (PEND-02) | Polling com ETag no painel |
| SPK-08 | ADR-001, ADR-017 | Edge Function de ingress é estável, idempotente e rápida? Verificação de assinatura funciona na plataforma? | Simular rajada, duplicatas, falha do banco; medir latência; testar HMAC | Resposta rápida; zero perda; duplicata descartada | Mover ingress para NestJS (ADR-001 Opção A) |
| SPK-09 | ADR-009, ADR-010 | A trava e o audit encadeado resistem a tentativa deliberada de contorno? Quanto custa o *head* serializado? | Teste adversarial: worker role tenta aprovar/alterar; `UPDATE/DELETE` em tabelas protegidas; corrida edição×aprovação; carga de escrita de audit por tenant | ARQ-CI-011..013 verdes; cadeia verificável; contenção do *head* dentro de limiar | Cadeias por tipo; lotes; revisar função |
| SPK-10 | ADR-024 | Varredura exata por caso atende latência? Há risco de vazamento entre tenants em consulta vetorial? | Casos sintéticos de tamanhos variados; embeddings duplicados entre tenants | Latência dentro de limiar; ARQ-CI-010 verde | Índice aproximado com validação de recall com filtros |
| SPK-11 | ADR-015, ADR-016 | Link de portal por WhatsApp resiste a *prefetch*, tem expiração/uso controlados e funciona em celular modesto? URLs assinadas e upload funcionam em rede móvel ruim? | Gerar link pelo backend; simular pré-visualizador; testar expiração, tentativas, PIN; upload de foto grande em rede lenta; resumível | Link não é consumido por *prefetch*; expiração respeitada; upload concluído em condições alvo | Token opaco próprio (ADR-016 B); upload por partes |
| SPK-12 | ADR-021 | Qual hospedagem de contêineres atende região, egress, custo e operação? | Comparar candidatas com `api` + `worker-docs` reais; teste de egress restrito; deploy e rollback | Atende critérios; custo dentro de limiar | VM + Compose |

### 15.1 Ordem e portões

1. **Portão A (bloqueia a Fase 1)**: SPK-03 (ZDR), SPK-02 (OCR/evidência), SPK-06 (RLS), SPK-05 (fila), SPK-09 (trava/audit). Sem eles, não há dado real.
2. **Portão B (bloqueia o módulo afetado)**: SPK-01 antes de `templates/drafting/export`; SPK-04 antes de `comms` inbound; SPK-11 antes de `portal`; SPK-08 antes de ligar WhatsApp; SPK-12 antes do primeiro deploy fora do `local`.
3. SPK-07 e SPK-10 correm em paralelo e não bloqueiam.
4. Cada spike encerra com **nota de resultado** (dados, decisão, ADR atualizado para Aceito/Rejeitado) arquivada junto ao ADR.

H6 e H7 não têm spike técnico: são validações de produto/comercial (9.4.1).

---

## 16. Registro de riscos de arquitetura

| ID | Risco | Probabilidade/Impacto (qualitativo) | Mitigação | Spike/ADR |
|---|---|---|---|---|
| RSK-01 | Fidelidade DOCX/PDF insuficiente para modelos reais | Alta / Alto | Modelo em blocos + injeção; `external_docx`; PDF "referência" | SPK-01, ADR-012 |
| RSK-02 | OCR ruim em escaneados/fotos quebra a rastreabilidade | Alta / Alto | Qualidade por página, pedido de reenvio, grounding, UI honesta | SPK-02, ADR-011/013 |
| RSK-03 | ZDR indisponível/escopo insuficiente | Média / Crítico | Dados sintéticos até comprovar; troca de provedor; on-premise | SPK-03, ADR-004 |
| RSK-04 | Vizinho barulhento nas filas | Média / Alto | Filas por classe, quotas, teto por tenant | SPK-05, ADR-005 |
| RSK-05 | Custo/latência da RLS por requisição | Média / Médio | Políticas simples, índices, medição | SPK-06, ADR-003 |
| RSK-06 | Vazamento entre tenants por erro de aplicação | Baixa / Crítico | RLS forçada, FKs compostas, sem BYPASSRLS, CI | ADR-003, ADR-025 |
| RSK-07 | IA aprova/age por caminho não previsto | Baixa / Crítico | Camadas L1–L7, testes negativos, sem tools com efeito | ADR-009, ADR-023 |
| RSK-08 | Prompt injection em documento de cliente | Média / Alto | Sem tools, schema, grounding, recuperação escopada | ADR-023 |
| RSK-09 | Templates Meta não aprovados/atrasados; H4 refutada | Média / Médio | Portal primeiro; templates cedo na implantação; BSP | SPK-04, ADR-017 |
| RSK-10 | Link de portal consumido por *prefetch* ou compartilhado | Média / Alto | Página intermediária, PIN, escopo e expiração | SPK-11, ADR-016 |
| RSK-11 | Arquivo malicioso compromete worker | Média / Alto | Sandbox, egress restrito, sem credenciais amplas, varredura | ARQ-WRK-001 |
| RSK-12 | Custo de IA/OCR corrói a margem das franquias | Média / Alto | Metering por tenant, quotas, roteamento por modelo, medição SPK-02 | ADR-022, ARQ-IA-009 |
| RSK-13 | "Imutável" prometido além do que o desenho garante | Média / Médio | DEF-02 (tamper-evident), âncora externa, texto honesto | ADR-010 |
| RSK-14 | Conflito audit imutável × eliminação LGPD | Média / Médio | Pseudonimização, retenção por classe, assessoria jurídica | ADR-026 |
| RSK-15 | Complexidade operacional para equipe pequena (3 entrypoints, filas, Edge) | Média / Médio | Uma imagem, sem serviços extras, runbooks, gatilhos explícitos | ADR-001/006 |
| RSK-16 | Dependência de recursos gerenciados em evolução (Queues, Cron, Realtime) | Média / Médio | Portas, SPKs, versão fixada, monitorar notas de versão | ADR-005 |
| RSK-17 | Concorrentes/IAs gerais comoditizam geração de minuta | Alta / Médio | Investir no diferencial verificável (governança, evidência), não na geração | ADR-009/011 |

---

## 17. Matriz de rastreabilidade: regras invioláveis → mecanismo → prova

| Regra | Mecanismo principal | ADR/Seção | Prova automatizada |
|---|---|---|---|
| RI-1 IA nunca aprova/assina/protocola | Camadas L1–L7; função única; sem capacidade de protocolo/assinatura; LLM sem tools | ADR-009, ADR-023, 9.4 | ARQ-CI-011, 013, 016 |
| RI-2 Dado extraído cita documento + página | `fact_evidence` NOT NULL; grounding; `fact_id` em minuta | ADR-011 | ARQ-CI-015; harness SPK-02 |
| RI-3 Exportação só após aprovação, idêntica à última | Snapshot selado, hash, download condicionado | ADR-009, DEF-03, 9.3 | ARQ-CI-013 |
| RI-4 Prazos internos auto; processuais manuais | Segregação de dados, CHECK, privilégio do cron | ADR-018, 9.5 | ARQ-CI-014 |
| RI-5 Auditoria e versões imutáveis | Append-only por privilégio + trigger + hash encadeado + âncora | ADR-010, DEF-02 | ARQ-CI-012; CRN-06 |
| RI-6 Índice de Preparação por caso | `case_readiness` por evento, fórmula versionada | ADR-019, 9.6 | Testes de fórmula e de recálculo |
| RI-7 Isolamento provado em CI | RLS forçada, FKs compostas, sem BYPASSRLS, suíte gerada do catálogo | ADR-003, ADR-025, 8.4 | ARQ-CI-001..010 |

| Hipótese | Onde é tratada |
|---|---|
| H1 Fidelidade DOCX | SPK-01, ADR-012 |
| H2 OCR + LLM com página | SPK-02, ADR-011/013 |
| H3 Zero retention | SPK-03, ADR-004 |
| H4 Cliente sobe docs via WhatsApp | SPK-04, ADR-017 |
| H5 Aprovação de templates Meta | SPK-04 |
| H6 Confiança do advogado na triagem citada | Telemetria 9.4.1 (validação de produto) |
| H7 Disposição a pagar | Metering (ADR-022); validação comercial |

---

## 18. Pendências de verificação

| ID | VERIFICAR | Impacto | Como/Quem |
|---|---|---|---|
| PEND-01 | **Supabase Queues/`pgmq`**: contador de leituras (`read_ct`), função de ajuste de visibilidade, espera longa na leitura, métricas, existência de DLQ nativa, status de filas particionadas, tamanho máximo de mensagem, versão do `pgmq` no projeto | ADR-005, ARQ-DLQ-002 | Documentação + SPK-05 |
| PEND-02 | **Supabase (plano/região)**: região Brasil; limites de Realtime (conexões, tamanho, taxa); Storage (tamanho por objeto, upload resumível, criptografia em repouso, retenção/bloqueio de objeto, URL assinada revogável); PITR e backups; limites de conexões e modos do pooler (prepared statements); mecanismo de claims (`auth.jwt()`) com `SET LOCAL ROLE`; configuração para não expor schemas na Data API; intervalo mínimo/concorrência do Cron | ADR-003/005/007/010/014/015 | Documentação do plano + SPK-06/07/11 |
| PEND-03 | **ZDR do provedor de IA**: escopo por recurso, região de processamento, suboperadores, termos contratuais/DPA, retenção de abuso/monitoramento | ADR-004, ARQ-IA-004 | SPK-03 + jurídico |
| PEND-04 | **Meta WhatsApp Cloud API**: assinatura/cabeçalho do webhook, política de reentrega, expiração do link de mídia, janela de atendimento, categorias e prazos de aprovação de templates, preço/modelo de cobrança, idempotência de envio, limites de taxa | ADR-017, 5.5 | Documentação oficial + SPK-04/08 |
| PEND-05 | **Supabase Auth**: geração de link sem envio de e-mail, expiração configurável e uso único, MFA, reautenticação para ação sensível, hook de claim de tenant, SMTP próprio | ADR-016, L4 | SPK-11 |
| PEND-06 | **Regulatório**: texto oficial da Recomendação OAB 01/2024 (conferir itens antes de citar; o benchmarking os obteve por resumo de ferramenta); situação da Resolução OAB-RJ 616/2026 (ad referendum) e eventual posição do Conselho; deveres de guarda/sigilo e prazos de retenção; funcionalidade de ciência/consentimento do cliente | ARQ-SEC-006/007, ADR-026 | Assessoria jurídica |
| PEND-07 | **LGPD**: base legal por finalidade, RIPD, transferência internacional no caminho de IA, retenção em backups | ARQ-SEC-008, ADR-026 | Assessoria jurídica/DPO |
| PEND-08 | **Renderização**: fidelidade do LibreOffice (ou alternativa) a modelos reais; licenciamento/disponibilidade de fontes dos escritórios; bibliotecas OOXML em Node e sua maturidade | ADR-012, SPK-01 | SPK-01 |
| PEND-09 | **OCR**: desempenho em PT-BR para escaneados e fotos de celular; custo por página; escolha de motor | ADR-013 | SPK-02 |
| PEND-10 | **Limites de Edge Functions** (memória, CPU, duração, restrições de bibliotecas) no plano contratado — valores lidos na documentação durante a redação; reconfirmar | ADR-001 | Documentação + SPK-08 |
| PEND-11 | **Hospedagem de contêineres**: fornecedor, região, controle de egress, custo | ADR-021 | SPK-12 |
| PEND-12 | **Decisões de produto**: permitir sugestões de IA para prazos processuais?; política ao exceder franquia (bloquear x cobrar); metas de qualidade/limiares dos spikes; custo máximo por página | ADR-018, ARQ-IA-009, SPKs | PO/Fundadora |
| PEND-13 | **Ferramentas a escolher** (sem nome definido neste documento): lint de fronteira de módulos, detector de quebra OpenAPI, varredura de malware, ferramenta de análise de dependências/segredos | CI | Fase 0 |
| PEND-14 | **Produto**: usuário em mais de um tenant? troca de tenant na sessão? | ARQ-TEN-009 | PO |
| PEND-15 | **Desvio da spec (D4)**: um provedor em produção em vez de roteamento entre Gemini/Claude — requer aprovação explícita da fundadora | ADR-004 | Fundadora |

---

*Fim do documento 03.*
