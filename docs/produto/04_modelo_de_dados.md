# 04 — Modelo de Dados (PostgreSQL / Supabase)

**Plataforma de Gestão Jurídica Inteligente com IA — SaaS multi-tenant**
Documento do Engenheiro de Dados/Backend. Leia antes: `00_BRIEF_COMPARTILHADO.md`. Par com `05_api_eventos.md` (endpoints e eventos que operam sobre este modelo).

| Item | Valor |
|---|---|
| Estado | Proposta técnica para revisão do Arquiteto (ADRs D1–D5) e do jurídico |
| Alvo | PostgreSQL (Supabase). DDL escrito para PostgreSQL 15 ou superior (VERIFICAR a versão efetiva do projeto Supabase, OPEN-DAT-002) |
| Validação executada | O DDL das migrações 0001–0011 foi aplicado do zero em PostgreSQL 16.15 local, com *stubs* de `auth` e sem `pgvector`, e submetido a 91 asserções automatizadas (isolamento, travas de aprovação, citações, auditoria, purge, mensageria, portal). Ver seção 14. Nada foi testado ainda em Supabase real, com `pgvector`, `pg_cron`, Realtime ou carga |
| Convenção de IDs | `REQ-DAT-nnn` requisito, `ADR-DAT-nnn` decisão, `TST-DAT-nnn` teste de CI, `OPEN-DAT-nnn` pendência de verificação |

## 1. Escopo, premissas e dependências

### 1.1 O que este documento cobre

Modelo relacional completo para todos os módulos do produto: tenants, usuários e papéis, clientes e contatos, casos e processos, partes, prazos (internos e processuais), tarefas e agenda, solicitações documentais, documentos (versões, páginas, texto OCR, trechos vetoriais), extrações com citação de documento e página, resumo processual, modelos `.docx`, minutas, revisor assistivo, aprovações, exportações, auditoria imutável, notificações e WhatsApp, financeiro e honorários, indicadores, billing do SaaS, plataforma (suporte, chaves de API, webhooks de saída) e infraestrutura transacional (outbox, idempotência, inbox de webhooks).

Não há corte de escopo: o que muda é a ordem de construção (seção 13.3 sugere a ordem das migrações por fase).

### 1.2 Premissas assumidas sobre decisões do Arquiteto

O Arquiteto decide D1–D5 com ADR própria. Este modelo adota as hipóteses abaixo e indica o ponto de ajuste se a decisão for outra.

| Decisão | Premissa deste modelo | Se mudar |
|---|---|---|
| D1 fronteira NestJS x Edge Functions x workers | NestJS é a única porta de escrita de negócio; Edge Functions só recebem webhooks e gravam em `ops.webhook_inbox`/enfileiram; workers escrevem apenas o resultado do pipeline | Os privilégios da seção 7.3 acompanham o papel que cada componente usar |
| D2 linguagem de worker | Indiferente ao banco: todos os workers usam o papel `app_worker` | Nenhum |
| D3 RLS + autorização na aplicação | **Ambos.** A aplicação aplica RBAC fino e escopo de caso; o banco impõe isolamento por tenant, escopo de caso e as travas das regras invioláveis (ADR-DAT-003) | Se o Arquiteto optar por RLS como única camada, as políticas de `case_scope` já cobrem a leitura; a escrita por permissão exigiria novas políticas |
| D4 provedor de IA único atrás de interface | `ai_runs.provider/model` guardam valores lógicos da camada de abstração; não há coluna específica de fornecedor | Nenhuma alteração de esquema |
| D5 limites do Supabase Queues | O outbox (`ops.outbox_events`) é a fonte de verdade; a fila é transporte. O relay é substituível (OPEN-DAT-004) | Trocar o relay não muda o esquema |

### 1.3 Convenções de leitura

- `VERIFICAR: ...` marca algo que não foi confirmado em fonte primária. Todas as ocorrências estão consolidadas na seção 17.
- Comentários SQL em português descrevem a intenção; nomes de objetos seguem inglês técnico em `snake_case`.
- O DDL abaixo é a fonte normativa. Os trechos estão na ordem exata de aplicação.

## 2. Requisitos de dados

| ID | Requisito | Onde é imposto |
|---|---|---|
| REQ-DAT-001 | Toda tabela de negócio possui `tenant_id uuid not null` com FK para `app.tenants`. Exceções globais (allowlist): `user_profiles`, `permissions`, `default_role_permissions`, `billing.plans`, `billing.plan_prices` e `tenants` | DDL; TST-DAT-001 |
| REQ-DAT-002 | RLS habilitada e **forçada** (`FORCE ROW LEVEL SECURITY`) em toda tabela com `tenant_id`; nenhum papel de aplicação tem `BYPASSRLS` | Migração 0011; TST-DAT-001 |
| REQ-DAT-003 | Integridade referencial entre tenants é impossível: toda FK entre tabelas de negócio é composta `(tenant_id, id)` | DDL; TST-DAT-002 |
| REQ-DAT-004 | Casos têm escopo: papéis `owner`/`admin` veem todos; demais veem casos `team`, casos em que são responsáveis ou membros ativos; o cliente só vê casos com autorização explícita | Política `case_scope` em `app.cases`; TST-DAT-003 |
| REQ-DAT-005 | Dados de entidades filhas de caso herdam o escopo do caso (`app.can_access_case`) | Migração 0011 |
| REQ-DAT-006 | IA, workers e chaves de API não aprovam, não assinam e não protocolam: trava técnica em cinco camadas (privilégio, contexto humano, carimbo autoral, máquina de estados, ausência de integração de protocolo). A marcação de "protocolado" é ato manual do advogado | Seção 8; TST-DAT-004 |
| REQ-DAT-007 | Todo registro de aprovação grava `decided_by` (membership humana), `decided_at` (relógio do banco), hash do conteúdo, hashes dos artefatos, IP e contexto de autenticação | `app.approvals` |
| REQ-DAT-008 | Exportação só existe para a última versão aprovada e com bytes cuja SHA-256 é idêntica à registrada na aprovação | `app.exports_guard` |
| REQ-DAT-009 | Todo fato extraído, item de resumo (exceto seções de lacuna), referência de minuta sem fato e achado de divergência documental possui ao menos uma citação com documento e página; o trecho citado deve existir literalmente nos offsets informados | `app.citations`; constraint triggers; TST-DAT-005 |
| REQ-DAT-010 | Prazos internos (automatizáveis) e prazos processuais (somente humanos) vivem em tabelas distintas; o papel de worker não tem privilégio de escrita nos processuais; só existe prazo processual com `confirmed_by` humano | `app.internal_deadlines`, `app.procedural_deadlines` |
| REQ-DAT-011 | A trilha de auditoria é append-only (privilégio, gatilho `ENABLE ALWAYS`, particionamento) e detectável contra adulteração (hash por linha e selos encadeados) | Migração 0010; TST-DAT-006 |
| REQ-DAT-012 | Versões de documento, de texto de página, de modelo homologado e de minuta são imutáveis em seus bytes/conteúdo | Gatilhos `forbid_column_change`/`forbid_mutation` |
| REQ-DAT-013 | Cada caso mantém o Índice de Preparação Processual calculado por fórmula versionada, com cache e histórico | `app.case_readiness*` |
| REQ-DAT-014 | O isolamento por tenant é provado por testes automatizados em CI, incluindo varredura de cobertura de RLS e de índices de FK | Seção 14 |
| REQ-DAT-015 | Objetos de Storage obedecem `/{tenant_id}/{case_id}/...` (documentos e artefatos) e `/{tenant_id}/templates/...` (modelos), garantido por `CHECK` | `document_versions`, `draft_version_artifacts`, `template_versions` |
| REQ-DAT-016 | Documentos de identificação (CPF/CNPJ) não são armazenados em claro: cifra de envelope no aplicativo, HMAC por tenant para busca e unicidade, últimos dígitos para exibição | `clients`, `parties` |
| REQ-DAT-017 | Consentimentos LGPD e ciência do uso de IA são eventos append-only, com versão do texto apresentado | `app.consent_events` |
| REQ-DAT-018 | Nenhuma mensagem WhatsApp é enfileirada sem consentimento, canal ativo, template aprovado, janela de horário e limite de frequência | `app.messaging_gate` |
| REQ-DAT-019 | Etapas do pipeline documental são idempotentes por `(versão, etapa, chave)` e contabilizam páginas para a franquia | `document_processing_jobs`, `billing.consume` |
| REQ-DAT-020 | Eventos de domínio saem por outbox transacional; o tenant do evento é sempre o do contexto da transação | `ops.emit_event` |
| REQ-DAT-021 | O consumo de franquias (OCR, IA, WhatsApp) é atômico, idempotente e consultável por período | `billing.consume`, `usage_*` |
| REQ-DAT-022 | O registro de execução de IA guarda manifesto de entrada (IDs e páginas), nunca o texto enviado, e exige atestado de retenção zero | `app.ai_runs` |
| REQ-DAT-023 | Exclusão física de caso só ocorre por rotina de purge legal, restrita ao `owner`, com motivo, referência de autorização e evento de auditoria próprio | `app.legal_purge_case` |
| REQ-DAT-024 | Toda FK possui índice cobrindo as colunas de abertura da FK | TST-DAT-007 |
| REQ-DAT-025 | Migrações são compatíveis com implantação contínua (expandir, migrar, contrair) e verificadas por lint | Seção 12 |
| REQ-DAT-026 | A classificação jurídica sugerida pela IA nunca preenche os campos oficiais do caso sem confirmação do advogado | `cases` (`CHECK` + gatilho) |
| REQ-DAT-027 | Texto ao cliente redigido por IA só é enviado após aprovação de pessoa da equipe | `document_requests` (`CHECK`) |
| REQ-DAT-028 | Links de portal enviados por WhatsApp guardam apenas o hash do token, com validade, limite de usos e bloqueio por tentativas | `app.portal_links` |
| REQ-DAT-029 | Acesso do suporte da plataforma a um tenant exige concessão registrada, com motivo e prazo, dada por owner/admin do escritório | `app.support_access_grants` |
| REQ-DAT-030 | Preço do SaaS é fixo por período; nenhum campo vincula cobrança ao resultado dos casos do escritório | `billing.subscriptions` (ADR-DAT-013) |

## 3. Decisões de projeto (ADR)

| ID | Decisão | Motivo | Consequência / alternativa rejeitada |
|---|---|---|---|
| ADR-DAT-001 | Schemas `app` (negócio), `audit`, `ops`, `billing`; mesma base e mesmo schema para todos os tenants, discriminados por `tenant_id` | Menor custo operacional para pequenos e médios escritórios; RLS nativa. | Rejeitado: schema ou banco por tenant (custo de migração e de conexões); fica como opção Enterprise "infraestrutura dedicada" da spec (seção 6.3) |
| ADR-DAT-002 | FKs compostas `(tenant_id, id)` e `UNIQUE (tenant_id, id)` em todo pai | Uma linha do tenant A nunca referencia uma do tenant B, mesmo com bug de aplicação ou política errada | Mais colunas nos índices; todas as FKs do DDL já nascem com índice `(tenant_id, coluna)` |
| ADR-DAT-003 | RLS forçada + contexto de sessão; autorização fina na aplicação; travas de regras invioláveis no banco | D3: o banco é a última linha de defesa e a prova testável do isolamento | RLS não substitui RBAC por ação; ver seção 7 |
| ADR-DAT-004 | Nenhum papel de aplicação com `BYPASSRLS`; operações cross-tenant mínimas por funções `SECURITY DEFINER` de escopo fixo | Um worker comprometido continua preso ao tenant do job | Varreduras (prazos, selos) iteram por tenant ou usam função dedicada; VERIFICAR como criar papéis no Supabase (OPEN-DAT-005) |
| ADR-DAT-005 | Escopo de caso definido **somente** na política de `app.cases`; filhas consultam `app.can_access_case`; `case_members` e `case_client_access` são visíveis à equipe do tenant | Evita recursão de políticas e duplicação de regra | Um membro da equipe vê quem participa de casos restritos (não o conteúdo). Aceito |
| ADR-DAT-006 | O portal do cliente é servido pelo NestJS; políticas do ator `client` existem como defesa em profundidade; a Data API do Supabase não deve expor os schemas de negócio | Portal sem acesso direto ao banco; menos superfície | VERIFICAR a configuração de schemas expostos (OPEN-DAT-006) |
| ADR-DAT-007 | Prazos internos e processuais em tabelas separadas; IA só escreve `procedural_deadline_suggestions`, que apontam para um fato citado | Trava técnica por privilégio, não só política (regra 4) | `v_agenda` une as duas para a visão do advogado |
| ADR-DAT-008 | Minuta: cópia de trabalho mutável (`draft_working_copies`) e versões **seladas** imutáveis; artefatos `.docx`/`.pdf` renderizados **antes** da aprovação; a aprovação referencia os hashes | O advogado aprova exatamente os bytes que vai exportar; PDF não é determinístico, então não se re-renderiza na exportação | Mais armazenamento; exportação não depende do renderizador estar disponível |
| ADR-DAT-009 | Citação em tabela única com proprietário exclusivo (`num_nonnulls = 1`), apontando para a **revisão de texto** da página por FK composta (versão do documento + número da página); o trecho é verificado por gatilho nos offsets | Rastreabilidade por página auditável e imune a reprocessamento de OCR | Reprocessar OCR cria nova revisão; citações antigas continuam válidas sobre a revisão em que foram feitas |
| ADR-DAT-010 | Trechos vetoriais (`document_chunks`) nunca cruzam páginas | A página de origem da resposta é sempre exata | Chunks menores em páginas curtas; aceitável |
| ADR-DAT-011 | Auditoria: tabela única particionada por mês; `row_hash` por linha; selos encadeados por tenant com ancoragem externa opcional; PII redigida; ordenação por `(txid, id)` | Imutabilidade verificável sem serializar escritas por tenant | Ver seção 9; ancoragem WORM depende de provedor (OPEN-DAT-008) |
| ADR-DAT-012 | Exclusão física somente por purge legal em cascata a partir de `app.cases` | Conciliar LGPD/guarda com imutabilidade: nada é apagado por caminho comum | FKs filhas de caso usam `ON DELETE CASCADE`; `DELETE` em `cases` é bloqueado fora da rotina |
| ADR-DAT-013 | Cobrança do SaaS com preço fixo por período, sem componente variável atrelado a êxito | A Resolução OAB-RJ 616/2026 (ad referendum) veda remuneração de empresa de tecnologia atrelada ao resultado e preço único de tecnologia com serviço jurídico (conforme o benchmarking; VERIFICAR o texto oficial) | Franquias e excedentes são por **uso técnico** (páginas, mensagens), não por resultado |
| ADR-DAT-014 | Tipos enumerados para conjuntos fechados que sustentam invariantes; `text` + catálogo por tenant para conjuntos abertos (`doc_type`, `doc_kind`, `category` de despesa) | Invariantes tipadas sem engessar o vocabulário jurídico de cada escritório | `ALTER TYPE ... ADD VALUE` exige cuidado (seção 12) |
| ADR-DAT-015 | Outbox transacional; o relay só reivindica eventos com `txid < xmin` do snapshot; eventos finos (IDs e campos alterados), sem PII; consumidores idempotentes por `(consumer, event_id)` | Ordem por agregado sem "buraco de commit"; PII não trafega em fila | Consumidores buscam o dado atual pela API/banco |
| ADR-DAT-016 | Idempotência HTTP persistida em `ops.idempotency_keys` com hash do pedido | Retentativas seguras de cliente, worker e webhook | Detalhes em `05_api_eventos.md` |
| ADR-DAT-017 | Identificadores pessoais: cifra de envelope no aplicativo + HMAC por tenant | Busca e unicidade sem expor CPF/CNPJ no banco nem em backups | Gestão de chaves fora do banco (OPEN-DAT-014) |
| ADR-DAT-018 | Chaves primárias `uuid` v4 por `gen_random_uuid()` | Disponível sem extensão; sem vazamento de sequência entre tenants | UUID v7 (melhor localidade de índice) fica para quando a versão do Postgres do projeto suportar (OPEN-DAT-002) |
| ADR-DAT-019 | No início, só `audit.events` é particionada; demais tabelas têm critérios explícitos de revisão (seção 10) | Particionar sem necessidade complica chaves únicas e migrações | Revisão guiada por métricas |
| ADR-DAT-020 | Índice de Preparação: fórmula versionada (`formula_version`), `case_readiness` como cache e `case_readiness_history` como série | O exemplo numérico da spec é inconsistente (OPEN-DAT-001); a fórmula precisa poder mudar sem perder histórico | Recalcular é barato (poucas etapas por caso) |
| ADR-DAT-021 | `ai_runs.zdr_attested` com `CHECK`: execução sem atestado de retenção zero não é registrada | Transforma a política H3 em barreira técnica | Se H3 falhar para algum provedor, a constraint é removida por ADR, não por acidente |
| ADR-DAT-022 | O portão de mensageria vive no banco (`BEFORE INSERT` em `outbound_messages`) | Consentimento, janela de horário e frequência não dependem de cada chamador lembrar | O worker trata a exceção como `suppressed` e registra o motivo |

## 4. Convenções do esquema

| Tema | Convenção |
|---|---|
| Nomes | `snake_case`, tabelas no plural, FKs `<entidade>_id`, índices `<tabela>_<coluna>_idx` |
| Identidade | `id uuid primary key default gen_random_uuid()`; `unique (tenant_id, id)` em todo pai |
| Tempo | `timestamptz` sempre; `clock_timestamp()` para carimbos de decisão e auditoria (relógio real, não o início da transação); datas de calendário em `date` (prazos processuais) |
| Dinheiro | `numeric(14,2)` em reais; sem `float`; moeda implícita BRL nas tabelas de honorários, `currency char(3)` onde há preço de plano |
| Concorrência otimista | `row_version integer` + `updated_at`, mantidos por `app.touch_row()`; a API expõe como `ETag`/`If-Match` |
| Exclusão | Exclusão lógica (`archived_at`, `deleted_at`, `revoked_at`); `DELETE` físico concedido só a tabelas efêmeras |
| Telefone | E.164 com `CHECK` (`^\+[1-9][0-9]{7,14}$`) |
| Número do processo | Formato CNJ com `CHECK` por expressão regular; o dígito verificador é validado na aplicação (OPEN-DAT-015) |
| JSON | `jsonb` só para dados semiestruturados (configuração, manifesto, componentes de template); campos consultados regularmente são colunas |
| Contexto | `app.begin_request(...)` grava `app.tenant_id`, `app.membership_id`, `app.member_role`, `app.actor_kind`, `app.actor_type`, `app.user_id`, `app.contact_id`, `app.request_id`, `app.client_ip` em escopo de transação |

### 4.1 Tipos de ator

| `actor_type` | Quem | Pode decidir (aprovar, confirmar, protocolar)? |
|---|---|---|
| `user` | Pessoa da equipe autenticada | Sim, conforme permissão |
| `client` | Contato do cliente no portal | Não (só consentimentos e envio de documentos) |
| `system` | Cron, rotinas internas | Não |
| `ai` | Worker executando tarefa de IA | Não |
| `integration` | Chave de API do escritório | Não |

`actor_kind` (`staff`, `client`, `system`) define a família de políticas RLS aplicáveis; `actor_type` define o que o ator pode **decidir**.
## 5. Diagramas ER (Mermaid)

O modelo tem 98 tabelas relacionais (81 em `app`). Para legibilidade, o ER foi dividido em cinco domínios; os diagramas foram **gerados do catálogo do banco** após a aplicação do DDL (não desenhados à mão). Convenções: `||` pai obrigatório, `|o` pai opcional, `o{` muitos filhos, `o|` no máximo um filho. Todo filho de negócio também referencia `TENANTS` por `tenant_id` (omitido). Referências de autoria (`created_by`, `updated_by` etc.) para `MEMBERSHIPS` e as de `AI_RUNS` não essenciais foram omitidas; as de decisão (`decided_by`, `confirmed_by`, `responsible_membership_id`, ...) aparecem. `USERS` é `auth.users`.

### 5.1 Tenancy, identidade, clientes e consentimento

```mermaid
erDiagram
  CLIENTS ||--o{ CLIENT_CONTACTS : "client_id"
  MEMBERSHIPS |o--o{ CLIENTS : "responsible_membership_id"
  CLIENT_CONTACTS ||--o{ CONSENT_EVENTS : "contact_id"
  CLIENT_CONTACTS ||--o{ CONTACT_CHANNELS : "contact_id"
  CLIENTS |o--o{ PARTIES : "linked_client_id"
  CLIENT_CONTACTS ||--o| PORTAL_IDENTITIES : "contact_id"
  USERS ||--o| PORTAL_IDENTITIES : "auth_user_id"
  CLIENT_CONTACTS ||--o{ PORTAL_LINKS : "contact_id"
  DOCUMENT_REQUESTS |o--o{ PORTAL_LINKS : "document_request_id"
  SPECIALTIES |o--o{ SPECIALTIES : "parent_id"
  MEMBERSHIPS ||--o{ SUPPORT_ACCESS_GRANTS : "granted_by"
  USERS ||--o{ SUPPORT_ACCESS_GRANTS : "staff_user_id"
  WEBHOOK_ENDPOINTS ||--o{ WEBHOOK_DELIVERIES : "endpoint_id"
```

### 5.2 Casos, fluxos, prazos, tarefas e agenda

```mermaid
erDiagram
  CALENDAR_EVENTS ||--o{ CALENDAR_EVENT_ATTENDEES : "event_id"
  MEMBERSHIPS ||--o{ CALENDAR_EVENT_ATTENDEES : "membership_id"
  CASES |o--o{ CALENDAR_EVENTS : "case_id"
  CASES ||--o{ CASE_CLIENT_ACCESS : "case_id"
  CLIENT_CONTACTS ||--o{ CASE_CLIENT_ACCESS : "contact_id"
  MEMBERSHIPS ||--o{ CASE_CLIENT_ACCESS : "granted_by"
  CASES ||--o{ CASE_MEMBERS : "case_id"
  MEMBERSHIPS ||--o{ CASE_MEMBERS : "membership_id"
  MEMBERSHIPS |o--o{ CASE_MEMBERS : "granted_by"
  CASES ||--o{ CASE_PARTIES : "case_id"
  PARTIES ||--o{ CASE_PARTIES : "party_id"
  CASES ||--o| CASE_READINESS : "case_id"
  CASES ||--o{ CASE_READINESS_HISTORY : "case_id"
  CASES ||--o{ CASE_RESPONSIBLE_HISTORY : "case_id"
  CASES ||--o{ CASE_STAGE_EVENTS : "case_id"
  CASES ||--o{ CASE_UPDATES : "case_id"
  MEMBERSHIPS |o--o{ CASE_UPDATES : "published_by"
  APPROVALS |o--o{ CASE_WORKFLOW_STEPS : "approval_id"
  CASES ||--o{ CASE_WORKFLOW_STEPS : "case_id"
  MEMBERSHIPS |o--o{ CASE_WORKFLOW_STEPS : "assignee_membership_id"
  WORKFLOW_TEMPLATE_STEPS |o--o{ CASE_WORKFLOW_STEPS : "template_step_id"
  CLIENTS ||--o{ CASES : "client_id"
  MEMBERSHIPS |o--o{ CASES : "responsible_membership_id"
  SPECIALTIES |o--o{ CASES : "specialty_id"
  SPECIALTIES |o--o{ CASES : "subspecialty_id"
  WORKFLOW_TEMPLATES ||--o{ CHECKLIST_TEMPLATE_ITEMS : "template_id"
  INTERNAL_DEADLINES |o--o{ DEADLINE_REMINDERS : "internal_deadline_id"
  PROCEDURAL_DEADLINES |o--o{ DEADLINE_REMINDERS : "procedural_deadline_id"
  CASE_WORKFLOW_STEPS |o--o{ INTERNAL_DEADLINES : "workflow_step_id"
  CASES ||--o{ INTERNAL_DEADLINES : "case_id"
  DOCUMENT_REQUESTS |o--o{ INTERNAL_DEADLINES : "document_request_id"
  MEMBERSHIPS |o--o{ INTERNAL_DEADLINES : "responsible_membership_id"
  TASKS |o--o{ INTERNAL_DEADLINES : "task_id"
  CASES |o--o{ NOTIFICATIONS : "case_id"
  MEMBERSHIPS ||--o{ NOTIFICATIONS : "recipient_membership_id"
  CASES ||--o{ PROCEDURAL_DEADLINE_SUGGESTIONS : "case_id"
  EXTRACTED_FACTS ||--o{ PROCEDURAL_DEADLINE_SUGGESTIONS : "fact_id,case_id"
  MEMBERSHIPS |o--o{ PROCEDURAL_DEADLINE_SUGGESTIONS : "decided_by"
  CASES ||--o{ PROCEDURAL_DEADLINES : "case_id"
  MEMBERSHIPS ||--o{ PROCEDURAL_DEADLINES : "responsible_membership_id"
  MEMBERSHIPS ||--o{ PROCEDURAL_DEADLINES : "confirmed_by"
  PROCEDURAL_DEADLINE_SUGGESTIONS |o--o{ PROCEDURAL_DEADLINES : "suggestion_id"
  PROCEEDINGS |o--o{ PROCEDURAL_DEADLINES : "proceeding_id"
  CASES ||--o{ PROCEEDINGS : "case_id"
  TASKS ||--o{ TASK_COMMENTS : "task_id"
  CASE_WORKFLOW_STEPS |o--o{ TASKS : "case_workflow_step_id"
  CASES |o--o{ TASKS : "case_id"
  DOCUMENT_REQUESTS |o--o{ TASKS : "document_request_id"
  DOCUMENTS |o--o{ TASKS : "document_id"
  DRAFTS |o--o{ TASKS : "draft_id"
  MEMBERSHIPS |o--o{ TASKS : "assignee_membership_id"
  TEMPLATE_FAMILIES |o--o{ WORKFLOW_TEMPLATE_STEPS : "linked_template_family_id"
  WORKFLOW_TEMPLATES ||--o{ WORKFLOW_TEMPLATE_STEPS : "template_id"
  SPECIALTIES |o--o{ WORKFLOW_TEMPLATES : "specialty_id"
```

### 5.3 Documentos, solicitações, IA, fatos e citações

```mermaid
erDiagram
  CASES |o--o{ AI_RUNS : "case_id"
  CASES ||--o{ CASE_SUMMARIES : "case_id"
  MEMBERSHIPS |o--o{ CASE_SUMMARIES : "reviewed_by"
  CASE_SUMMARIES ||--o{ CASE_SUMMARY_ITEMS : "summary_id"
  CASES ||--o{ CASE_SUMMARY_ITEMS : "case_id"
  CASE_SUMMARY_ITEMS |o--o{ CITATIONS : "summary_item_id"
  DOCUMENT_PAGE_TEXTS ||--o{ CITATIONS : "page_text_id,document_version_id,page_no"
  DOCUMENT_VERSIONS ||--o{ CITATIONS : "document_version_id,case_id"
  DRAFT_VERSION_REFERENCES |o--o{ CITATIONS : "draft_reference_id"
  EXTRACTED_FACTS |o--o{ CITATIONS : "fact_id"
  REVIEW_FINDINGS |o--o{ CITATIONS : "finding_id"
  CASES ||--o{ DOCUMENT_CHUNKS : "case_id"
  DOCUMENT_PAGE_TEXTS ||--o{ DOCUMENT_CHUNKS : "page_text_id"
  DOCUMENT_VERSIONS ||--o{ DOCUMENT_CLASSIFICATIONS : "document_version_id,case_id"
  MEMBERSHIPS |o--o{ DOCUMENT_CLASSIFICATIONS : "confirmed_by"
  DOCUMENT_PAGES ||--o{ DOCUMENT_PAGE_TEXTS : "page_id"
  DOCUMENT_VERSIONS ||--o{ DOCUMENT_PAGE_TEXTS : "document_version_id,case_id"
  DOCUMENT_VERSIONS ||--o{ DOCUMENT_PAGES : "document_version_id,case_id"
  DOCUMENT_VERSIONS ||--o{ DOCUMENT_PROCESSING_JOBS : "document_version_id,case_id"
  DOCUMENT_REQUESTS ||--o{ DOCUMENT_REQUEST_ITEMS : "request_id,case_id"
  DOCUMENTS |o--o{ DOCUMENT_REQUEST_ITEMS : "last_document_id"
  CASES ||--o{ DOCUMENT_REQUESTS : "case_id"
  CLIENT_CONTACTS ||--o{ DOCUMENT_REQUESTS : "contact_id"
  CLIENT_CONTACTS |o--o{ DOCUMENT_VERSIONS : "uploaded_by_contact"
  DOCUMENTS ||--o{ DOCUMENT_VERSIONS : "document_id,case_id"
  CASES ||--o{ DOCUMENTS : "case_id"
  CLIENT_CONTACTS |o--o{ DOCUMENTS : "received_from_contact_id"
  DOCUMENT_REQUEST_ITEMS |o--o{ DOCUMENTS : "request_item_id"
  DOCUMENT_VERSIONS |o--o{ DOCUMENTS : "current_version_id"
  AI_RUNS |o--o{ EXTRACTED_FACTS : "ai_run_id"
  CASES ||--o{ EXTRACTED_FACTS : "case_id"
  EXTRACTED_FACTS |o--o{ EXTRACTED_FACTS : "superseded_by"
  MEMBERSHIPS |o--o{ EXTRACTED_FACTS : "reviewed_by"
```

### 5.4 Modelos, minutas, revisão, aprovação e exportação

```mermaid
erDiagram
  CASE_WORKFLOW_STEPS |o--o{ APPROVALS : "case_step_id"
  CASES ||--o{ APPROVALS : "case_id"
  DOCUMENT_VERSIONS |o--o{ APPROVALS : "document_version_id,case_id"
  DRAFT_VERSIONS |o--o{ APPROVALS : "draft_version_id,case_id"
  MEMBERSHIPS ||--o{ APPROVALS : "decided_by"
  DRAFT_VERSIONS ||--o{ DRAFT_VERSION_ARTIFACTS : "draft_version_id,case_id"
  DRAFT_VERSIONS ||--o{ DRAFT_VERSION_EVENTS : "draft_version_id,case_id"
  DRAFT_VERSIONS ||--o{ DRAFT_VERSION_FIELDS : "draft_version_id,case_id"
  EXTRACTED_FACTS |o--o{ DRAFT_VERSION_FIELDS : "fact_id,case_id"
  DRAFT_VERSIONS ||--o{ DRAFT_VERSION_REFERENCES : "draft_version_id,case_id"
  EXTRACTED_FACTS |o--o{ DRAFT_VERSION_REFERENCES : "fact_id,case_id"
  AI_RUNS |o--o{ DRAFT_VERSIONS : "ai_run_id"
  DRAFT_VERSIONS |o--o{ DRAFT_VERSIONS : "parent_version_id"
  DRAFTS ||--o{ DRAFT_VERSIONS : "draft_id,case_id"
  TEMPLATE_VERSIONS ||--o{ DRAFT_VERSIONS : "template_version_id"
  DRAFTS ||--o{ DRAFT_WORKING_COPIES : "draft_id,case_id"
  CASES ||--o{ DRAFTS : "case_id"
  DRAFT_VERSIONS |o--o{ DRAFTS : "current_approved_version_id"
  TEMPLATE_VERSIONS ||--o{ DRAFTS : "template_version_id"
  APPROVALS ||--o{ EXPORTS : "approval_id"
  DRAFT_VERSION_ARTIFACTS ||--o{ EXPORTS : "artifact_id,draft_version_id"
  DRAFT_VERSIONS ||--o{ EXPORTS : "draft_version_id,case_id"
  MEMBERSHIPS ||--o{ EXPORTS : "exported_by"
  DRAFT_VERSIONS ||--o{ REVIEW_FINDINGS : "draft_version_id,case_id"
  SPECIALTIES |o--o{ TEMPLATE_FAMILIES : "specialty_id"
  TEMPLATE_VERSIONS |o--o{ TEMPLATE_FAMILIES : "current_version_id"
  TEMPLATE_VERSIONS ||--o{ TEMPLATE_VARIABLES : "template_version_id"
  TEMPLATE_FAMILIES ||--o{ TEMPLATE_VERSIONS : "family_id"
```

### 5.5 Comunicação, financeiro e billing

```mermaid
erDiagram
  CASES |o--o{ EXPENSES : "case_id"
  CLIENTS |o--o{ EXPENSES : "client_id"
  DOCUMENTS |o--o{ EXPENSES : "receipt_document_id"
  RECEIVABLES |o--o{ EXPENSES : "receivable_id"
  CASES |o--o{ FEE_AGREEMENTS : "case_id"
  CLIENTS ||--o{ FEE_AGREEMENTS : "client_id"
  DOCUMENTS |o--o{ FEE_AGREEMENTS : "terms_document_id"
  CLIENT_CONTACTS |o--o{ INBOUND_MESSAGES : "contact_id"
  DOCUMENT_VERSIONS |o--o{ INBOUND_MESSAGES : "document_version_id"
  WHATSAPP_ACCOUNTS ||--o{ INBOUND_MESSAGES : "account_id"
  INVOICES ||--o{ INVOICE_LINES : "invoice_id"
  MEMBERSHIPS |o--o{ KPI_SNAPSHOTS : "membership_id"
  SPECIALTIES |o--o{ KPI_SNAPSHOTS : "specialty_id"
  OUTBOUND_MESSAGES ||--o{ MESSAGE_STATUS_EVENTS : "outbound_message_id"
  CASES |o--o{ OUTBOUND_MESSAGES : "case_id"
  CLIENT_CONTACTS ||--o{ OUTBOUND_MESSAGES : "contact_id"
  DOCUMENT_REQUESTS |o--o{ OUTBOUND_MESSAGES : "document_request_id"
  WHATSAPP_ACCOUNTS ||--o{ OUTBOUND_MESSAGES : "account_id"
  WHATSAPP_TEMPLATES ||--o{ OUTBOUND_MESSAGES : "template_id"
  PAYMENTS |o--o{ PAYMENTS : "reverses_payment_id"
  RECEIVABLES ||--o{ PAYMENTS : "receivable_id"
  PLANS ||--o{ PLAN_PRICES : "plan_id"
  CASES |o--o{ RECEIVABLES : "case_id"
  CLIENTS ||--o{ RECEIVABLES : "client_id"
  FEE_AGREEMENTS |o--o{ RECEIVABLES : "agreement_id"
  SUBSCRIPTIONS ||--o{ SUBSCRIPTION_ADDONS : "subscription_id"
  PLANS ||--o{ SUBSCRIPTIONS : "plan_id"
  CASES ||--o{ TIME_ENTRIES : "case_id"
  FEE_AGREEMENTS |o--o{ TIME_ENTRIES : "agreement_id"
  MEMBERSHIPS ||--o{ TIME_ENTRIES : "membership_id"
  RECEIVABLES |o--o{ TIME_ENTRIES : "receivable_id"
  WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_TEMPLATES : "account_id"
```
## 6. DDL (ordem de aplicação)

Cada bloco é uma migração. Aplicar na ordem. O DDL foi executado integralmente (exceto `pgvector`, ver seção 14.2). Os índices HNSW e o tipo `vector(1024)` dependem da extensão; a dimensão é provisória (OPEN-DAT-003).

### 6.1 `0001_foundation`

Extensões, schemas, papéis de banco, enumerações, funções de contexto (`begin_request`, `ctx`, `assert_human_staff`) e gatilhos genéricos de imutabilidade.

```sql
-- 0001_foundation.sql
-- Extensões, schemas, papéis de banco, tipos enumerados e funções de contexto.
create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists btree_gist;
create extension if not exists unaccent;
create extension if not exists vector;          -- pgvector

create schema if not exists app;                -- dados de negócio (todas com tenant_id)
create schema if not exists audit;              -- trilha imutável
create schema if not exists ops;                -- outbox, idempotência, inbox de webhooks
create schema if not exists billing;            -- planos, assinatura, uso, faturas

-- Papéis de banco (sem LOGIN aqui; os papéis de login herdam destes).
-- Nenhum possui BYPASSRLS. A varredura cross-tenant usa funções SECURITY DEFINER
-- de ops.* pertencentes a um papel dedicado (ver ADR-DAT-004).
do $$
declare r text;
begin
  foreach r in array array['app_backend','app_worker','audit_sealer','app_purge_owner'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin noinherit', r);
    end if;
  end loop;
end $$;

-- ---------- Tipos enumerados (conjuntos fechados que sustentam invariantes) ----------
create type app.member_role          as enum ('owner','admin','lawyer','paralegal','finance','viewer');
create type app.member_status        as enum ('invited','active','suspended','removed');
create type app.actor_type           as enum ('user','client','system','ai','integration');
create type app.tenant_status        as enum ('onboarding','active','suspended','canceled');
create type app.case_visibility      as enum ('team','restricted');
create type app.case_status          as enum ('active','on_hold','closed','archived');
create type app.case_stage           as enum ('intake','awaiting_documents','document_analysis','legal_analysis',
                                              'drafting','professional_review','ready_to_file','filed','monitoring','closed');
create type app.party_kind           as enum ('individual','company');
create type app.document_id_kind     as enum ('cpf','cnpj','other');
create type app.case_party_role      as enum ('client','plaintiff','defendant','third_party','witness','expert','representative','opposing_counsel','other');
create type app.case_access_level    as enum ('owner','collaborator','viewer');
create type app.step_status          as enum ('not_started','in_progress','completed','skipped');
create type app.task_status          as enum ('todo','in_progress','blocked','done','canceled');
create type app.task_priority        as enum ('low','normal','high','urgent');
create type app.task_origin          as enum ('manual','automation','ai_suggested');
create type app.task_kind            as enum ('general','review_document','review_draft','request_documents','follow_up','confirm_deadline');
create type app.internal_deadline_status   as enum ('open','done','missed','canceled');
create type app.procedural_deadline_status as enum ('pending_confirmation','confirmed','fulfilled','missed','canceled','dismissed');
create type app.document_origin      as enum ('client_portal','client_whatsapp','staff_upload','system_generated','import');
create type app.scan_status          as enum ('pending','clean','infected','error');
create type app.validation_status    as enum ('pending','under_review','approved','rejected','resubmission_requested');
create type app.text_source          as enum ('native_pdf','ocr','manual_correction');
create type app.job_stage            as enum ('scan','render_pages','ocr','classify','extract','embed','quality_check');
create type app.job_status           as enum ('queued','running','succeeded','failed','dead');
create type app.request_status       as enum ('draft','sent','partial','complete','overdue','canceled');
create type app.request_item_status  as enum ('pending','received','under_review','approved','rejected','waived');
create type app.ai_purpose           as enum ('classification','extraction','summary','draft_generation','draft_adjustment','review','client_message','quality_check');
create type app.ai_run_status        as enum ('queued','running','succeeded','failed','canceled');
create type app.fact_type            as enum ('date','amount','party_qualification','identifier','address','event','clause','claim','other');
create type app.fact_status          as enum ('proposed','confirmed','corrected','rejected');
create type app.summary_section      as enum ('facts','parties','claims','document_inventory','timeline','further_investigation','missing_information','pending_tasks');
create type app.template_status      as enum ('draft','homologated','retired');
create type app.variable_type        as enum ('text','date','money','number','party','list','ai_block');
create type app.field_source         as enum ('human','extracted_fact','ai_generated','default','computed');
create type app.review_state         as enum ('sealed','rendering','render_failed','in_review','approved','rejected','superseded');
create type app.finding_category     as enum ('contradiction','document_divergence','unfilled_variable','missing_document','unsourced_reference','structural');
create type app.finding_severity     as enum ('info','warning','critical');
create type app.finding_status       as enum ('open','acknowledged','resolved','dismissed');
create type app.approval_decision    as enum ('approved','rejected','changes_requested');
create type app.export_format        as enum ('docx','pdf');
create type app.consent_purpose      as enum ('whatsapp_notifications','data_processing','ai_use_disclosure','portal_terms');
create type app.consent_event_kind   as enum ('granted','revoked');
create type app.channel_kind         as enum ('whatsapp','email');
create type app.message_status       as enum ('queued','suppressed','sending','sent','delivered','read','failed','canceled');
create type app.wa_template_category as enum ('utility','marketing','authentication');
create type app.wa_template_status   as enum ('draft','pending','approved','rejected','paused','disabled');
create type app.inbound_kind         as enum ('text','image','document','audio','video','other');
create type app.inbound_status       as enum ('received','linked','ignored','failed');
create type app.fee_kind             as enum ('fixed','hourly','contingency','retainer','mixed');
create type app.receivable_status    as enum ('open','partially_paid','paid','overdue','canceled','written_off');
create type app.payment_method       as enum ('pix','boleto','card','transfer','cash','other');
create type billing.subscription_status as enum ('trialing','active','past_due','suspended','canceled');
create type billing.usage_metric     as enum ('ocr_pages','ai_runs','whatsapp_messages','storage_bytes');
create type billing.invoice_status   as enum ('draft','open','paid','void','uncollectible');
create type billing.setup_modality   as enum ('assisted_onboarding','premium_setup','self_service');
create type ops.event_status         as enum ('pending','published','failed','dead');

-- ---------- Contexto de requisição ----------
-- Backend/worker fazem SET LOCAL via app.begin_request() a cada transação.
-- Clientes JWT (Realtime, se usado) usam app_metadata assinado pelo Auth.
create function app.begin_request(
  p_tenant uuid, p_membership uuid, p_role text, p_actor_kind text,
  p_actor_type text, p_user uuid, p_contact uuid, p_request_id uuid, p_ip inet
) returns void language plpgsql as $$
begin
  perform set_config('app.tenant_id',     coalesce(p_tenant::text,''), true);
  perform set_config('app.membership_id', coalesce(p_membership::text,''), true);
  perform set_config('app.member_role',   coalesce(p_role,''), true);
  perform set_config('app.actor_kind',    coalesce(p_actor_kind,''), true);   -- staff | client | system
  perform set_config('app.actor_type',    coalesce(p_actor_type,''), true);   -- user | client | system | ai | integration
  perform set_config('app.user_id',       coalesce(p_user::text,''), true);
  perform set_config('app.contact_id',    coalesce(p_contact::text,''), true);
  perform set_config('app.request_id',    coalesce(p_request_id::text,''), true);
  perform set_config('app.client_ip',     coalesce(host(p_ip),''), true);
end $$;

-- Claims do JWT: o PostgREST/Realtime do Supabase gravam o JSON em request.jwt.claims (VERIFICAR no projeto).
create function app.jwt_claims() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

-- Sessão "de servidor": o login de conexão (session_user) é membro de app_backend/app_worker.
-- Só nesse caso os GUCs app.* são confiáveis; sessões PostgREST/Realtime (login "authenticator") nunca são.
create function app.is_server_session() returns boolean language sql stable as $$
  select pg_has_role(session_user, 'app_backend', 'member') or pg_has_role(session_user, 'app_worker', 'member')
$$;

create function app.ctx(p_key text) returns text language sql stable as $$
  select case
    when app.is_server_session() then nullif(current_setting('app.' || p_key, true), '')
    else nullif(app.jwt_claims() -> 'app_metadata' ->> p_key, '')       -- app_metadata só o servidor grava; user_metadata NUNCA é usado
  end
$$;

create function app.tenant_id()     returns uuid language sql stable as $$ select app.ctx('tenant_id')::uuid $$;
create function app.membership_id() returns uuid language sql stable as $$ select app.ctx('membership_id')::uuid $$;
create function app.contact_id()    returns uuid language sql stable as $$ select app.ctx('contact_id')::uuid $$;
create function app.ctx_role()      returns text language sql stable as $$ select app.ctx('member_role') $$;
create function app.actor_kind()    returns text language sql stable as $$ select app.ctx('actor_kind') $$;
create function app.ctx_actor_type() returns text language sql stable as $$ select app.ctx('actor_type') $$;

-- Trava técnica de "humano no circuito": falha se o ator não é pessoa autenticada da equipe.
create function app.assert_human_staff() returns void language plpgsql stable as $$
begin
  if app.ctx_actor_type() is distinct from 'user' or app.actor_kind() is distinct from 'staff'
     or app.membership_id() is null then
    raise exception 'ação reservada a usuário humano da equipe (ator=%, tipo=%)',
      coalesce(app.ctx_actor_type(),'?'), coalesce(app.actor_kind(),'?') using errcode = 'P0403';
  end if;
end $$;

-- ---------- Triggers genéricos ----------
create function app.touch_row() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end $$;

-- Purge legal (LGPD/fim de retenção): o DELETE em cascata a partir de app.cases só passa quando
-- (a) a função app.legal_purge_case() sinalizou a operação e (b) quem executa é o DONO da tabela:
-- ações referenciais do Postgres rodam com o privilégio do dono, então um papel de aplicação que
-- apenas "liga a flag" continua bloqueado (current_user = app_backend).
create function app.in_purge(p_relid oid) returns boolean language sql stable as $$
  select current_setting('app.purge_in_progress', true) = 'on'
     and current_user = (select pg_get_userbyid(relowner) from pg_class where oid = p_relid)
$$;

-- Tabela totalmente imutável (append-only).
create function app.forbid_mutation() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and app.in_purge(tg_relid) then return old; end if;
  raise exception 'tabela %.% é imutável: % bloqueado', tg_table_schema, tg_table_name, tg_op using errcode = '55000';
end $$;

-- Colunas listadas (TG_ARGV) não podem mudar após a criação da linha.
create function app.forbid_column_change() returns trigger language plpgsql as $$
declare c text;
begin
  if tg_op = 'DELETE' then
    if app.in_purge(tg_relid) then return old; end if;
    raise exception 'DELETE bloqueado em %.%', tg_table_schema, tg_table_name using errcode = '55000';
  end if;
  foreach c in array tg_argv loop
    if (to_jsonb(old) -> c) is distinct from (to_jsonb(new) -> c) then
      raise exception 'coluna %.%.% é imutável', tg_table_schema, tg_table_name, c using errcode = '55000';
    end if;
  end loop;
  return new;
end $$;
```

### 6.2 `0002_tenancy_identity_clients`

Tenants, perfis, memberships, matriz de permissões, especialidades, clientes, contatos, canais, consentimentos, portal e partes.

```sql
-- 0002_tenancy_identity_clients.sql
-- Normalização para busca (immutable, necessária para índices trigram).
create function app.norm(t text) returns text language sql immutable parallel safe as $$
  select lower(public.unaccent('public.unaccent', coalesce(t, '')))
$$;

-- ===================== Tenants =====================
create table app.tenants (
  id                       uuid primary key default gen_random_uuid(),
  slug                     citext not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  legal_name               text not null check (length(btrim(legal_name)) > 0),
  display_name             text not null check (length(btrim(display_name)) > 0),
  cnpj                     text check (cnpj ~ '^[0-9]{14}$'),
  status                   app.tenant_status not null default 'onboarding',
  timezone                 text not null default 'America/Sao_Paulo',
  default_case_visibility  app.case_visibility not null default 'team',
  -- política de mensageria (valores iniciais propostos; calibrar com H4/H5)
  msg_quiet_start          time not null default '20:00',
  msg_quiet_end            time not null default '08:00',
  msg_max_per_contact_day  smallint not null default 3 check (msg_max_per_contact_day between 1 and 20),
  -- governança configurável (nunca abaixo do piso técnico)
  approval_blocks_on_critical_findings boolean not null default true,
  branding                 jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  settings                 jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  row_version              integer not null default 1
);

-- ===================== Identidade global e papéis =====================
-- Tabela GLOBAL (sem tenant_id): perfil da pessoa autenticada. Allowlist no teste de cobertura.
create table app.user_profiles (
  user_id     uuid primary key references auth.users(id) on delete restrict,
  email       citext not null,
  full_name   text not null,
  phone_e164  text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  locale      text not null default 'pt-BR',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1
);

create table app.memberships (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  user_id     uuid not null references app.user_profiles(user_id),
  role        app.member_role not null,
  status      app.member_status not null default 'invited',
  oab_number  text,
  oab_uf      char(2) check (oab_uf ~ '^[A-Z]{2}$'),
  invited_by  uuid,
  joined_at   timestamptz,
  removed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, user_id),
  check ((oab_number is null) = (oab_uf is null)),
  foreign key (tenant_id, invited_by) references app.memberships (tenant_id, id)
);
create index memberships_user_idx on app.memberships (user_id);
create index memberships_invited_by_idx on app.memberships (tenant_id, invited_by);

-- Catálogo global de permissões e matriz padrão por papel; overrides por tenant.
create table app.permissions (
  code        text primary key check (code ~ '^[a-z_]+\.[a-z_.]+$'),
  description text not null,
  is_sensitive boolean not null default false
);
create table app.default_role_permissions (
  role app.member_role not null,
  permission_code text not null references app.permissions(code),
  primary key (role, permission_code)
);
create table app.tenant_role_permissions (
  tenant_id uuid not null references app.tenants(id),
  role app.member_role not null,
  permission_code text not null references app.permissions(code),
  granted boolean not null,
  primary key (tenant_id, role, permission_code),
  -- piso técnico: estas permissões nunca podem ser concedidas a papéis sem habilitação profissional
  check (not (granted and permission_code in ('draft.approve','procedural_deadline.confirm','document.validate')
              and role in ('paralegal','finance','viewer')))
);

create index default_role_permissions_code_idx on app.default_role_permissions (permission_code);
create index tenant_role_permissions_code_idx on app.tenant_role_permissions (permission_code);

create function app.has_permission(p_code text) returns boolean language sql stable as $$
  select coalesce(
    (select t.granted from app.tenant_role_permissions t
      where t.tenant_id = app.tenant_id() and t.role = app.ctx_role()::app.member_role and t.permission_code = p_code),
    exists (select 1 from app.default_role_permissions d
      where d.role = app.ctx_role()::app.member_role and d.permission_code = p_code),
    false)
$$;

-- ===================== Especialidades =====================
create table app.specialties (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  parent_id   uuid,
  name        text not null check (length(btrim(name)) > 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, parent_id) references app.specialties (tenant_id, id)
);
create unique index specialties_name_uq on app.specialties (tenant_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), app.norm(name));
create index specialties_parent_idx on app.specialties (tenant_id, parent_id);

-- ===================== Clientes e contatos =====================
create table app.clients (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  kind               app.party_kind not null,
  name               text not null check (length(btrim(name)) > 0),
  legal_name         text,
  document_kind      app.document_id_kind,
  -- documento NUNCA em claro: cifra de envelope no app + HMAC (pepper por tenant) para busca/unicidade
  document_ciphertext bytea,
  document_hmac      bytea,
  document_last4     text check (document_last4 ~ '^[0-9A-Za-z]{1,4}$'),
  birth_date         date,
  address            jsonb check (address is null or jsonb_typeof(address) = 'object'),
  notes              text,
  responsible_membership_id uuid,
  archived_at        timestamptz,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  check ((document_kind is null) = (document_hmac is null)),
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create unique index clients_document_uq on app.clients (tenant_id, document_kind, document_hmac) where document_hmac is not null;
create index clients_name_trgm on app.clients using gin (app.norm(name) gin_trgm_ops);
create index clients_responsible_idx on app.clients (tenant_id, responsible_membership_id);
create index clients_created_by_idx on app.clients (tenant_id, created_by);

create table app.client_contacts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  client_id   uuid not null,
  name        text not null check (length(btrim(name)) > 0),
  role_label  text,
  email       citext,
  phone_e164  text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  is_primary  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  check (email is not null or phone_e164 is not null),
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id)
);
create unique index client_contacts_primary_uq on app.client_contacts (tenant_id, client_id) where is_primary;
create index client_contacts_client_idx on app.client_contacts (tenant_id, client_id);
create index client_contacts_phone_idx on app.client_contacts (tenant_id, phone_e164) where phone_e164 is not null;

create table app.contact_channels (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references app.tenants(id),
  contact_id      uuid not null,
  channel         app.channel_kind not null,
  address         text not null,                       -- E.164 (whatsapp) ou e-mail
  verified_at     timestamptz,
  last_inbound_at timestamptz,                         -- base da janela de atendimento do WhatsApp (VERIFICAR regra vigente)
  opted_out_at    timestamptz,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, contact_id, channel, address),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id)
);
create index contact_channels_lookup_idx on app.contact_channels (tenant_id, channel, address);

-- Consentimento LGPD / ciência de uso de IA: append-only; estado atual derivado.
create table app.consent_events (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  contact_id    uuid not null,
  purpose       app.consent_purpose not null,
  kind          app.consent_event_kind not null,
  text_version  text not null,                          -- versão do texto apresentado (rastreio do que foi aceito)
  evidence      jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),  -- ip, user-agent, método
  recorded_by   uuid,                                   -- membership, se registrado pela equipe
  occurred_at   timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, recorded_by) references app.memberships (tenant_id, id)
);
create index consent_events_current_idx on app.consent_events (tenant_id, contact_id, purpose, occurred_at desc);
create index consent_events_recorded_by_idx on app.consent_events (tenant_id, recorded_by);

create view app.consent_current with (security_invoker = true) as
  select distinct on (tenant_id, contact_id, purpose)
         tenant_id, contact_id, purpose, (kind = 'granted') as is_granted, occurred_at, text_version
    from app.consent_events
   order by tenant_id, contact_id, purpose, occurred_at desc, id desc;

create function app.has_consent(p_contact uuid, p_purpose app.consent_purpose) returns boolean
language sql stable as $$
  select coalesce((select c.is_granted from app.consent_current c
                    where c.tenant_id = app.tenant_id() and c.contact_id = p_contact and c.purpose = p_purpose), false)
$$;

-- Acesso ao portal (magic link via Auth) e links curtos enviados por WhatsApp.
create table app.portal_identities (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  contact_id    uuid not null,
  auth_user_id  uuid not null unique references auth.users(id),
  last_login_at timestamptz,
  disabled_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, contact_id),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id)
);

create table app.portal_links (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  contact_id       uuid not null,
  token_hash       bytea not null unique,               -- SHA-256 do token; o token em claro nunca é persistido
  purpose          text not null check (purpose in ('portal_access','document_request')),
  document_request_id uuid,
  expires_at       timestamptz not null,
  max_uses         smallint not null default 1 check (max_uses between 1 and 100),
  used_count       smallint not null default 0 check (used_count >= 0),
  failed_attempts  smallint not null default 0,
  locked_until     timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  check (expires_at > created_at),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id)
);
create index portal_links_contact_idx on app.portal_links (tenant_id, contact_id);
create index portal_links_expiry_idx on app.portal_links (expires_at) where revoked_at is null;

-- ===================== Partes (adversas, terceiros, representados) =====================
create table app.parties (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  kind             app.party_kind not null,
  name             text not null check (length(btrim(name)) > 0),
  document_kind    app.document_id_kind,
  document_ciphertext bytea,
  document_hmac    bytea,
  document_last4   text,
  linked_client_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check ((document_kind is null) = (document_hmac is null)),
  foreign key (tenant_id, linked_client_id) references app.clients (tenant_id, id)
);
create index parties_document_idx on app.parties (tenant_id, document_hmac) where document_hmac is not null;   -- conflito de interesses
create index parties_name_trgm on app.parties using gin (app.norm(name) gin_trgm_ops);
create index parties_client_idx on app.parties (tenant_id, linked_client_id);
```

### 6.3 `0003_cases_workflow`

Casos, processos, escopo de caso, acesso do cliente, históricos, fluxos configuráveis e Índice de Preparação.

```sql
-- 0003_cases_workflow.sql
-- Contador atômico por tenant para o código legível do caso (reversões de transação podem deixar lacunas na numeração).
create table app.tenant_counters (
  tenant_id uuid not null references app.tenants(id),
  key       text not null,
  value     bigint not null default 0,
  primary key (tenant_id, key)
);
create function app.next_counter(p_tenant uuid, p_key text) returns bigint language sql as $$
  insert into app.tenant_counters (tenant_id, key, value) values (p_tenant, p_key, 1)
  on conflict (tenant_id, key) do update set value = app.tenant_counters.value + 1
  returning value
$$;

-- ===================== Casos (workspace único) =====================
create table app.cases (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references app.tenants(id),
  client_id                  uuid not null,
  code                       text not null,                  -- ex.: 2026-000123 (gerado pela aplicação)
  title                      text not null check (length(btrim(title)) > 0),
  specialty_id               uuid,
  subspecialty_id            uuid,
  demand_type                text,
  status                     app.case_status not null default 'active',
  stage                      app.case_stage not null default 'intake',
  responsible_membership_id  uuid,
  visibility                 app.case_visibility not null default 'team',
  claim_value                numeric(14,2) check (claim_value is null or claim_value >= 0),
  opened_at                  timestamptz not null default now(),
  closed_at                  timestamptz,
  -- classificação: a IA apenas SUGERE (jsonb); a coluna oficial só é preenchida com confirmação humana
  ai_classification          jsonb check (ai_classification is null or jsonb_typeof(ai_classification) = 'object'),
  classification_confirmed_by uuid,
  classification_confirmed_at timestamptz,
  -- "protocolado" é marcação manual do advogado; a plataforma nunca protocola (REQ-DAT-006)
  filed_marked_at            timestamptz,
  filed_marked_by            uuid,
  search_tsv                 tsvector generated always as (to_tsvector('portuguese', coalesce(title,'') || ' ' || coalesce(demand_type,'') || ' ' || code)) stored,
  created_by                 uuid,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  row_version                integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, code),
  check ((specialty_id is null) or (classification_confirmed_by is not null and classification_confirmed_at is not null)),
  check ((status in ('closed','archived')) = (closed_at is not null) or status = 'archived'),
  check ((filed_marked_at is null) = (filed_marked_by is null)),
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id),
  foreign key (tenant_id, specialty_id) references app.specialties (tenant_id, id),
  foreign key (tenant_id, subspecialty_id) references app.specialties (tenant_id, id),
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, classification_confirmed_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, filed_marked_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index cases_client_idx on app.cases (tenant_id, client_id);
create index cases_responsible_idx on app.cases (tenant_id, responsible_membership_id) where status = 'active';
create index cases_stage_idx on app.cases (tenant_id, status, stage);
create index cases_specialty_idx on app.cases (tenant_id, specialty_id);
create index cases_subspecialty_idx on app.cases (tenant_id, subspecialty_id);
create index cases_opened_idx on app.cases (tenant_id, opened_at desc);
create index cases_created_by_idx on app.cases (tenant_id, created_by);
create index cases_classif_by_idx on app.cases (tenant_id, classification_confirmed_by);
create index cases_filed_by_idx on app.cases (tenant_id, filed_marked_by);
create index cases_search_idx on app.cases using gin (search_tsv);

-- Processos judiciais/administrativos do caso (um caso pode ter vários: recursos, cumprimento etc.)
create table app.proceedings (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  cnj_number    text check (cnj_number ~ '^[0-9]{7}-[0-9]{2}\.[0-9]{4}\.[0-9]\.[0-9]{2}\.[0-9]{4}$'),
  court         text,
  instance_label text,
  forum         text,
  distributed_on date,
  is_primary    boolean not null default false,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade
);
create unique index proceedings_cnj_uq on app.proceedings (tenant_id, cnj_number) where cnj_number is not null;
create unique index proceedings_primary_uq on app.proceedings (tenant_id, case_id) where is_primary;
create index proceedings_case_idx on app.proceedings (tenant_id, case_id);

-- Escopo de caso (RBAC + escopo): quem, além de admin/owner e responsável, enxerga um caso 'restricted'.
create table app.case_members (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  membership_id uuid not null,
  access        app.case_access_level not null default 'collaborator',
  granted_by    uuid,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id)
);
create unique index case_members_active_uq on app.case_members (tenant_id, case_id, membership_id) where revoked_at is null;
create index case_members_membership_idx on app.case_members (tenant_id, membership_id) where revoked_at is null;
create index case_members_granted_by_idx on app.case_members (tenant_id, granted_by);

create table app.case_parties (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  party_id      uuid not null,
  role          app.case_party_role not null,
  qualification_note text,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_id, party_id, role),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, party_id) references app.parties (tenant_id, id)
);
create index case_parties_party_idx on app.case_parties (tenant_id, party_id);

-- Autorização explícita do cliente (portal): o cliente só vê o que consta aqui.
create table app.case_client_access (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id),
  case_id             uuid not null,
  contact_id          uuid not null,
  can_view_documents  boolean not null default false,
  can_view_updates    boolean not null default true,
  can_upload          boolean not null default true,
  granted_by          uuid not null,
  granted_at          timestamptz not null default now(),
  revoked_at          timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id)
);
create unique index case_client_access_active_uq on app.case_client_access (tenant_id, case_id, contact_id) where revoked_at is null;
create index case_client_access_contact_idx on app.case_client_access (tenant_id, contact_id) where revoked_at is null;
create index case_client_access_granted_by_idx on app.case_client_access (tenant_id, granted_by);

create table app.case_updates (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  title         text not null,
  body          text not null,
  source        text not null default 'manual' check (source in ('manual','ai_translation')),
  visible_to_client boolean not null default false,
  published_by  uuid,
  published_at  timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  -- publicação ao cliente exige pessoa responsável (liberação pelo advogado)
  check (not visible_to_client or (published_by is not null and published_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, published_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index case_updates_case_idx on app.case_updates (tenant_id, case_id, created_at desc);
create index case_updates_published_by_idx on app.case_updates (tenant_id, published_by);
create index case_updates_created_by_idx on app.case_updates (tenant_id, created_by);

-- Históricos append-only (base dos indicadores de permanência por etapa e carga por advogado).
create table app.case_stage_events (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  from_stage    app.case_stage,
  to_stage      app.case_stage not null,
  actor_type    app.actor_type not null,
  actor_membership_id uuid,
  occurred_at   timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, actor_membership_id) references app.memberships (tenant_id, id)
);
create index case_stage_events_case_idx on app.case_stage_events (tenant_id, case_id, occurred_at);
create index case_stage_events_actor_idx on app.case_stage_events (tenant_id, actor_membership_id);

create table app.case_responsible_history (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  from_membership_id uuid,
  to_membership_id   uuid,
  reason        text,
  changed_by    uuid,
  occurred_at   timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, from_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, to_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, changed_by) references app.memberships (tenant_id, id)
);
create index case_resp_hist_case_idx on app.case_responsible_history (tenant_id, case_id, occurred_at);
create index case_resp_hist_from_idx on app.case_responsible_history (tenant_id, from_membership_id);
create index case_resp_hist_to_idx on app.case_responsible_history (tenant_id, to_membership_id);
create index case_resp_hist_by_idx on app.case_responsible_history (tenant_id, changed_by);

-- ===================== Fluxos jurídicos configuráveis =====================
create table app.workflow_templates (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  specialty_id  uuid,
  name          text not null,
  version       integer not null default 1 check (version > 0),
  is_active     boolean not null default true,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, specialty_id, name, version),
  foreign key (tenant_id, specialty_id) references app.specialties (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index workflow_templates_specialty_idx on app.workflow_templates (tenant_id, specialty_id);
create index workflow_templates_created_by_idx on app.workflow_templates (tenant_id, created_by);

create table app.workflow_template_steps (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  template_id   uuid not null,
  position      smallint not null check (position > 0),
  key           text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name          text not null,
  description   text,
  requires_approval   boolean not null default false,
  counts_for_readiness boolean not null default true,
  weight        smallint not null default 1 check (weight between 1 and 100),
  default_assignee_role app.member_role,
  internal_due_offset interval check (internal_due_offset is null or internal_due_offset >= interval '0'),
  linked_template_family_id uuid,                  -- FK adicionada em 0005 (modelos de peça vinculados)
  unique (tenant_id, id),
  unique (template_id, position),
  unique (template_id, key),
  foreign key (tenant_id, template_id) references app.workflow_templates (tenant_id, id) on delete cascade
);
create index wf_steps_template_idx on app.workflow_template_steps (tenant_id, template_id);

create table app.checklist_template_items (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  template_id   uuid not null,
  doc_type      text not null,                      -- código do catálogo de tipos documentais do tenant
  name          text not null,
  instructions  text,
  is_required   boolean not null default true,
  position      smallint not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, template_id) references app.workflow_templates (tenant_id, id) on delete cascade
);
create index checklist_items_template_idx on app.checklist_template_items (tenant_id, template_id);

create table app.case_workflow_steps (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  case_id       uuid not null,
  template_step_id uuid,
  position      smallint not null check (position > 0),
  key           text not null,
  name          text not null,
  status        app.step_status not null default 'not_started',
  requires_approval    boolean not null default false,
  counts_for_readiness boolean not null default true,
  weight        smallint not null default 1 check (weight between 1 and 100),
  assignee_membership_id uuid,
  internal_due_at timestamptz,
  started_at    timestamptz,
  completed_at  timestamptz,
  completed_by  uuid,
  approval_id   uuid,                               -- FK adicionada em 0005 (aprovação formal da etapa)
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1,
  unique (tenant_id, id),
  unique (case_id, key),
  check ((status = 'completed') = (completed_at is not null)),
  check (not (status = 'completed' and requires_approval and approval_id is null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, template_step_id) references app.workflow_template_steps (tenant_id, id),
  foreign key (tenant_id, assignee_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, completed_by) references app.memberships (tenant_id, id)
);
create index case_wf_steps_case_idx on app.case_workflow_steps (tenant_id, case_id, position);
create index case_wf_steps_tpl_idx on app.case_workflow_steps (tenant_id, template_step_id);
create index case_wf_steps_assignee_idx on app.case_workflow_steps (tenant_id, assignee_membership_id) where status <> 'completed';
create index case_wf_steps_completed_by_idx on app.case_workflow_steps (tenant_id, completed_by);

-- ===================== Índice de Preparação Processual =====================
create table app.case_readiness (
  case_id          uuid primary key,
  tenant_id        uuid not null references app.tenants(id),
  pct              numeric(5,2) not null check (pct between 0 and 100),
  steps_counted    smallint not null,
  steps_completed  smallint not null,
  formula_version  smallint not null,
  computed_at      timestamptz not null default now(),
  unique (tenant_id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade
);
create table app.case_readiness_history (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  pct              numeric(5,2) not null check (pct between 0 and 100),
  formula_version  smallint not null,
  reason           text,
  computed_at      timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade
);
create index case_readiness_hist_idx on app.case_readiness_history (tenant_id, case_id, computed_at desc);

-- Fórmula v1: soma(peso * progresso) / soma(peso) sobre etapas que contam; 'skipped' sai do denominador.
-- Fator de "em andamento" vem de tenants.settings->>'readiness_in_progress_factor' (padrão 0). VERIFICAR (OPEN-DAT-001): exemplo de 75% na spec não reproduz 2/5.
create function app.compute_case_readiness(p_case uuid) returns numeric language plpgsql stable as $$
declare f numeric; num numeric; den numeric;
begin
  select coalesce((t.settings ->> 'readiness_in_progress_factor')::numeric, 0)
    into f from app.cases c join app.tenants t on t.id = c.tenant_id where c.id = p_case;
  select coalesce(sum(weight * case status when 'completed' then 1 when 'in_progress' then f else 0 end), 0),
         coalesce(sum(weight), 0)
    into num, den
    from app.case_workflow_steps
   where case_id = p_case and counts_for_readiness and status <> 'skipped';
  if den = 0 then return 0; end if;
  return round(100 * num / den, 2);
end $$;

create function app.refresh_case_readiness(p_case uuid, p_reason text default null) returns numeric
language plpgsql as $$
declare v_tenant uuid; v_pct numeric; v_cnt int; v_done int;
begin
  select tenant_id into v_tenant from app.cases where id = p_case;
  if v_tenant is null then return null; end if;
  v_pct := app.compute_case_readiness(p_case);
  select count(*) filter (where counts_for_readiness and status <> 'skipped'),
         count(*) filter (where counts_for_readiness and status = 'completed')
    into v_cnt, v_done from app.case_workflow_steps where case_id = p_case;
  insert into app.case_readiness (case_id, tenant_id, pct, steps_counted, steps_completed, formula_version)
  values (p_case, v_tenant, v_pct, v_cnt, v_done, 1)
  on conflict (case_id) do update set pct = excluded.pct, steps_counted = excluded.steps_counted,
      steps_completed = excluded.steps_completed, formula_version = excluded.formula_version, computed_at = now();
  insert into app.case_readiness_history (tenant_id, case_id, pct, formula_version, reason) values (v_tenant, p_case, v_pct, 1, p_reason);
  return v_pct;
end $$;

create function app.trg_refresh_readiness() returns trigger language plpgsql as $$
begin
  perform app.refresh_case_readiness(coalesce(new.case_id, old.case_id), 'workflow_step_change');
  return null;
end $$;
create trigger case_wf_steps_readiness after insert or update of status, weight, counts_for_readiness or delete
  on app.case_workflow_steps for each row execute function app.trg_refresh_readiness();
```

### 6.4 `0004_ai_runs_documents_requests`

Execuções de IA, documentos, versões, páginas, textos, trechos vetoriais, classificação, pipeline e solicitações documentais.

```sql
-- 0004_ai_runs_documents_requests.sql

-- ===================== Execuções de IA (custo, proveniência, ZDR) =====================
create table app.ai_runs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid,
  purpose          app.ai_purpose not null,
  status           app.ai_run_status not null default 'queued',
  provider         text not null,                    -- valor lógico da camada de abstração (ADR do Arquiteto, D4)
  model            text not null,
  prompt_template  text not null,
  prompt_version   text not null,
  -- manifesto de entrada: IDs/páginas usados, NUNCA o texto (minimização LGPD); hash para reprodutibilidade
  input_manifest   jsonb not null default '{}'::jsonb check (jsonb_typeof(input_manifest) = 'object'),
  input_sha256     bytea,
  tokens_in        integer check (tokens_in >= 0),
  tokens_out       integer check (tokens_out >= 0),
  cost_amount      numeric(14,6) check (cost_amount >= 0),
  cost_currency    char(3),
  latency_ms       integer check (latency_ms >= 0),
  retention_policy text not null,                    -- evidência da política contratada no momento da chamada
  zdr_attested     boolean not null,                 -- trava: sem atestado de retenção zero, a execução não é registrada (H3)
  provider_request_id text,
  requested_by     uuid,
  idempotency_key  text,
  error_code       text,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  check (zdr_attested),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, requested_by) references app.memberships (tenant_id, id)
);
create index ai_runs_case_idx on app.ai_runs (tenant_id, case_id, created_at desc);
create index ai_runs_requested_by_idx on app.ai_runs (tenant_id, requested_by);
create index ai_runs_usage_idx on app.ai_runs (tenant_id, created_at);

-- ===================== Documentos =====================
create table app.documents (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id),
  case_id             uuid not null,
  title               text not null check (length(btrim(title)) > 0),
  doc_type            text,                              -- confirmado por humano; sugestão da IA fica em document_classifications
  origin              app.document_origin not null,
  received_from_contact_id uuid,
  request_item_id     uuid,                              -- FK adicionada abaixo (referência circular)
  current_version_id  uuid,                              -- FK adicionada abaixo
  visible_to_client   boolean not null default false,
  legal_hold          boolean not null default false,    -- impede purge enquanto verdadeiro
  deleted_at          timestamptz,                       -- exclusão lógica; purge físico só via app.legal_purge_case()
  created_by_actor    app.actor_type not null default 'user',
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  row_version         integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, received_from_contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index documents_case_idx on app.documents (tenant_id, case_id) where deleted_at is null;
create index documents_contact_idx on app.documents (tenant_id, received_from_contact_id);
create index documents_created_by_idx on app.documents (tenant_id, created_by);
create index documents_request_item_idx on app.documents (tenant_id, request_item_id);

-- Versões: bytes imutáveis (storage_path, sha256...). Só o estado de processamento/validação muda.
create table app.document_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  document_id      uuid not null,
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  storage_bucket   text not null default 'documents',
  storage_path     text not null,
  sha256           bytea not null check (octet_length(sha256) = 32),
  size_bytes       bigint not null check (size_bytes > 0),
  mime_type        text not null,
  original_filename text,
  page_count       integer check (page_count > 0),
  scan_status      app.scan_status not null default 'pending',   -- varredura de malware: VERIFICAR ferramenta
  validation_status app.validation_status not null default 'pending',
  rejection_reason text,
  uploaded_by_actor app.actor_type not null,
  uploaded_by      uuid,
  uploaded_by_contact uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  unique (document_id, version_no),
  unique (storage_bucket, storage_path),
  -- convenção da spec: /{tenant_id}/{case_id}/... garantida por constraint
  check (storage_path like tenant_id::text || '/' || case_id::text || '/%'),
  check (validation_status not in ('rejected','resubmission_requested') or length(btrim(coalesce(rejection_reason,''))) >= 3),
  check (num_nonnulls(uploaded_by, uploaded_by_contact) <= 1),
  foreign key (tenant_id, document_id, case_id) references app.documents (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, uploaded_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, uploaded_by_contact) references app.client_contacts (tenant_id, id)
);
create index document_versions_case_idx on app.document_versions (tenant_id, case_id);
create index document_versions_doc_idx on app.document_versions (tenant_id, document_id);
create index document_versions_pending_idx on app.document_versions (tenant_id, validation_status) where validation_status in ('pending','under_review');
create index document_versions_uploader_idx on app.document_versions (tenant_id, uploaded_by);
create index document_versions_uploader_contact_idx on app.document_versions (tenant_id, uploaded_by_contact);
create trigger document_versions_immutable before update or delete on app.document_versions
  for each row execute function app.forbid_column_change('tenant_id','document_id','case_id','version_no','storage_bucket','storage_path','sha256','size_bytes','mime_type','original_filename','uploaded_by_actor','uploaded_by','uploaded_by_contact','created_at');

alter table app.documents
  add constraint documents_current_version_fk foreign key (tenant_id, current_version_id) references app.document_versions (tenant_id, id) deferrable initially deferred;
create index documents_current_version_idx on app.documents (tenant_id, current_version_id);

-- Páginas e revisões de texto (OCR/nativo). Cada revisão é imutável; reprocessar cria nova revisão.
create table app.document_pages (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  document_version_id uuid not null,
  case_id          uuid not null,
  page_no          integer not null check (page_no > 0),
  width_px         integer check (width_px > 0),
  height_px        integer check (height_px > 0),
  rotation_deg     smallint not null default 0 check (rotation_deg in (0,90,180,270)),
  image_path       text,
  legibility_score numeric(4,3) check (legibility_score between 0 and 1),
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (document_version_id, page_no),
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade
);
create index document_pages_case_idx on app.document_pages (tenant_id, case_id);

create table app.document_page_texts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  page_id          uuid not null,
  document_version_id uuid not null,
  case_id          uuid not null,
  page_no          integer not null check (page_no > 0),
  revision         integer not null check (revision > 0),
  source           app.text_source not null,
  engine           text,
  engine_version   text,
  confidence       numeric(4,3) check (confidence between 0 and 1),
  language         text,
  text             text not null,
  text_sha256      bytea not null check (octet_length(text_sha256) = 32),
  is_current       boolean not null default true,
  ai_run_id        uuid,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, document_version_id, page_no),    -- alvo da FK composta das citações (documento + página)
  unique (page_id, revision),
  foreign key (tenant_id, page_id) references app.document_pages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred
);
create unique index document_page_texts_current_uq on app.document_page_texts (page_id) where is_current;
create index document_page_texts_page_idx on app.document_page_texts (tenant_id, page_id);
create index document_page_texts_ver_idx on app.document_page_texts (tenant_id, document_version_id, page_no);
create index document_page_texts_case_idx on app.document_page_texts (tenant_id, case_id);
create index document_page_texts_ai_run_idx on app.document_page_texts (tenant_id, ai_run_id);
create index document_page_texts_fts on app.document_page_texts using gin (to_tsvector('portuguese', text)) where is_current;
create trigger document_page_texts_immutable before update or delete on app.document_page_texts
  for each row execute function app.forbid_column_change('tenant_id','page_id','document_version_id','case_id','page_no','revision','source','engine','engine_version','confidence','language','text','text_sha256','ai_run_id','created_at');
-- is_current é a única coluna mutável (troca de revisão corrente), sempre auditada.

-- Trechos para busca semântica: SEMPRE contidos em uma única página (rastreabilidade por página).
create table app.document_chunks (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  page_text_id     uuid not null,
  chunk_no         integer not null check (chunk_no >= 0),
  char_start       integer not null check (char_start >= 0),
  char_end         integer not null,
  content          text not null,
  token_count      integer check (token_count > 0),
  embedding        vector(1024),                       -- dimensão provisória: VERIFICAR após ADR do provedor de embeddings (D4)
  embedding_model  text,
  created_at       timestamptz not null default now(),
  unique (page_text_id, chunk_no),
  check (char_end > char_start),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, page_text_id) references app.document_page_texts (tenant_id, id) on delete cascade
);
create index document_chunks_case_idx on app.document_chunks (tenant_id, case_id);
create index document_chunks_page_text_idx on app.document_chunks (tenant_id, page_text_id);
create index document_chunks_embedding_idx on app.document_chunks using hnsw (embedding vector_cosine_ops) where embedding is not null;

create table app.document_classifications (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  document_version_id uuid not null,
  case_id          uuid not null,
  doc_type         text not null,
  confidence       numeric(4,3) not null check (confidence between 0 and 1),
  legible          boolean,
  ai_run_id        uuid,
  confirmed_by     uuid,
  confirmed_at     timestamptz,
  created_at       timestamptz not null default now(),
  check ((confirmed_by is null) = (confirmed_at is null)),
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, confirmed_by) references app.memberships (tenant_id, id)
);
create index doc_class_version_idx on app.document_classifications (tenant_id, document_version_id);
create index doc_class_case_idx on app.document_classifications (tenant_id, case_id);
create index doc_class_ai_run_idx on app.document_classifications (tenant_id, ai_run_id);
create index doc_class_confirmed_idx on app.document_classifications (tenant_id, confirmed_by);

-- Estado do pipeline (idempotência e retries; a fila em si é Supabase Queues, ver D5)
create table app.document_processing_jobs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  document_version_id uuid not null,
  case_id          uuid not null,
  stage            app.job_stage not null,
  status           app.job_status not null default 'queued',
  attempts         smallint not null default 0,
  max_attempts     smallint not null default 5,
  idempotency_key  text not null,
  last_error       text,
  billable_units   integer not null default 0 check (billable_units >= 0),   -- páginas OCR para franquia
  queued_at        timestamptz not null default now(),
  started_at       timestamptz,
  finished_at      timestamptz,
  unique (document_version_id, stage, idempotency_key),
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade
);
create index doc_jobs_version_idx on app.document_processing_jobs (tenant_id, document_version_id);
create index doc_jobs_case_idx on app.document_processing_jobs (tenant_id, case_id);
create index doc_jobs_status_idx on app.document_processing_jobs (status, queued_at) where status in ('queued','running','failed');

-- ===================== Solicitações documentais =====================
create table app.document_requests (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  contact_id       uuid not null,
  title            text not null,
  status           app.request_status not null default 'draft',
  due_at           timestamptz,                         -- PRAZO INTERNO de envio (automatizável)
  instruction_text text,
  instruction_source text not null default 'human' check (instruction_source in ('human','ai_draft')),
  instruction_ai_run_id uuid,
  instruction_approved_by uuid,
  instruction_approved_at timestamptz,
  sent_at          timestamptz,
  completed_at     timestamptz,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  -- texto redigido por IA só pode ser enviado ao cliente após aprovação de pessoa da equipe
  check (status = 'draft' or instruction_source = 'human' or (instruction_approved_by is not null and instruction_approved_at is not null)),
  check (status = 'draft' or sent_at is not null or status = 'canceled'),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, instruction_ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, instruction_approved_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index doc_requests_case_idx on app.document_requests (tenant_id, case_id);
create index doc_requests_contact_idx on app.document_requests (tenant_id, contact_id);
create index doc_requests_due_idx on app.document_requests (due_at) where status in ('sent','partial');
create index doc_requests_ai_run_idx on app.document_requests (tenant_id, instruction_ai_run_id);
create index doc_requests_approved_by_idx on app.document_requests (tenant_id, instruction_approved_by);
create index doc_requests_created_by_idx on app.document_requests (tenant_id, created_by);

create table app.document_request_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  request_id       uuid not null,
  case_id          uuid not null,
  doc_type         text not null,
  name             text not null,
  instructions     text,
  is_required      boolean not null default true,
  status           app.request_item_status not null default 'pending',
  due_at           timestamptz,
  last_document_id uuid,
  rejection_reason text,
  position         smallint not null default 1,
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (status <> 'rejected' or length(btrim(coalesce(rejection_reason,''))) >= 3),
  foreign key (tenant_id, request_id, case_id) references app.document_requests (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, last_document_id) references app.documents (tenant_id, id)
);
create index doc_req_items_request_idx on app.document_request_items (tenant_id, request_id);
create index doc_req_items_case_idx on app.document_request_items (tenant_id, case_id);
create index doc_req_items_doc_idx on app.document_request_items (tenant_id, last_document_id);
create index doc_req_items_pending_idx on app.document_request_items (tenant_id, due_at) where status in ('pending','rejected');

alter table app.documents
  add constraint documents_request_item_fk foreign key (tenant_id, request_item_id) references app.document_request_items (tenant_id, id) deferrable initially deferred;
alter table app.portal_links
  add constraint portal_links_request_fk foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id);
create index portal_links_request_idx on app.portal_links (tenant_id, document_request_id);
```

### 6.5 `0005_extractions_summaries_templates_drafts`

Fatos extraídos, resumo, modelos, minutas, versões seladas, artefatos, achados do revisor e citações.

```sql
-- 0005_extractions_summaries_templates_drafts.sql

-- ===================== Fatos extraídos =====================
create table app.extracted_facts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  fact_type        app.fact_type not null,
  label            text not null,                       -- ex.: "valor do contrato", "data do fato"
  value_text       text,
  value_numeric    numeric(18,4),
  value_date       date,
  value_json       jsonb,
  unit             text,
  original_value   jsonb,                               -- valor proposto pela IA quando um humano corrige
  confidence       numeric(4,3) check (confidence between 0 and 1),
  status           app.fact_status not null default 'proposed',
  ai_run_id        uuid,
  created_by       uuid,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  superseded_by    uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  check (num_nonnulls(value_text, value_numeric, value_date, value_json) >= 1),
  check (ai_run_id is not null or created_by is not null),
  check (status = 'proposed' or (reviewed_by is not null and reviewed_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, reviewed_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, superseded_by) references app.extracted_facts (tenant_id, id)
);
create index facts_case_idx on app.extracted_facts (tenant_id, case_id, fact_type) where superseded_by is null;
create index facts_ai_run_idx on app.extracted_facts (tenant_id, ai_run_id);
create index facts_created_by_idx on app.extracted_facts (tenant_id, created_by);
create index facts_reviewed_by_idx on app.extracted_facts (tenant_id, reviewed_by);
create index facts_superseded_idx on app.extracted_facts (tenant_id, superseded_by);
create index facts_review_queue_idx on app.extracted_facts (tenant_id, case_id) where status = 'proposed';

-- ===================== Resumo processual =====================
create table app.case_summaries (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  ai_run_id        uuid,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (case_id, version_no),
  check ((reviewed_by is null) = (reviewed_at is null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, reviewed_by) references app.memberships (tenant_id, id)
);
create index case_summaries_case_idx on app.case_summaries (tenant_id, case_id);
create index case_summaries_ai_run_idx on app.case_summaries (tenant_id, ai_run_id);
create index case_summaries_reviewer_idx on app.case_summaries (tenant_id, reviewed_by);

create table app.case_summary_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  summary_id       uuid not null,
  case_id          uuid not null,
  section          app.summary_section not null,
  position         integer not null check (position >= 0),
  text             text not null,
  event_date       date,                                -- linha do tempo
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (summary_id, section, position),
  foreign key (tenant_id, summary_id) references app.case_summaries (tenant_id, id) on delete cascade,
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade
);
create index summary_items_summary_idx on app.case_summary_items (tenant_id, summary_id);
create index summary_items_case_idx on app.case_summary_items (tenant_id, case_id);

-- ===================== Modelos (templates .docx) =====================
create table app.template_families (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  name             text not null,
  doc_kind         text not null,                       -- petição inicial, contestação, réplica, recurso, contrato, procuração...
  specialty_id     uuid,
  demand_type      text,
  is_active        boolean not null default true,
  current_version_id uuid,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, specialty_id) references app.specialties (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index template_families_specialty_idx on app.template_families (tenant_id, specialty_id);
create index template_families_created_by_idx on app.template_families (tenant_id, created_by);

create table app.template_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  family_id        uuid not null,
  version_no       integer not null check (version_no > 0),
  status           app.template_status not null default 'draft',
  storage_path     text not null,
  sha256           bytea not null check (octet_length(sha256) = 32),
  size_bytes       bigint not null check (size_bytes > 0),
  parse_report     jsonb not null default '{}'::jsonb,  -- variáveis detectadas, avisos de fidelidade (H1)
  homologated_by   uuid,
  homologated_at   timestamptz,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (family_id, version_no),
  unique (tenant_id, storage_path),
  check (storage_path like tenant_id::text || '/templates/%'),
  check (status = 'draft' or (homologated_by is not null and homologated_at is not null)),
  foreign key (tenant_id, family_id) references app.template_families (tenant_id, id) on delete cascade,
  foreign key (tenant_id, homologated_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index template_versions_family_idx on app.template_versions (tenant_id, family_id);
create index template_versions_homol_idx on app.template_versions (tenant_id, homologated_by);
create index template_versions_created_by_idx on app.template_versions (tenant_id, created_by);
create trigger template_versions_immutable before update or delete on app.template_versions
  for each row execute function app.forbid_column_change('tenant_id','family_id','version_no','storage_path','sha256','size_bytes','created_at');

create function app.template_version_guard() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' and new.status = 'draft' then
    raise exception 'versão de modelo homologada não volta a rascunho' using errcode = '55000';
  end if;
  if old.status = 'retired' and new.status <> 'retired' then
    raise exception 'versão de modelo aposentada é terminal' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger template_versions_state before update on app.template_versions
  for each row execute function app.template_version_guard();

alter table app.template_families
  add constraint template_families_current_fk foreign key (tenant_id, current_version_id) references app.template_versions (tenant_id, id) deferrable initially deferred;
create index template_families_current_idx on app.template_families (tenant_id, current_version_id);
alter table app.workflow_template_steps
  add constraint wf_steps_family_fk foreign key (tenant_id, linked_template_family_id) references app.template_families (tenant_id, id);
create index wf_steps_family_idx on app.workflow_template_steps (tenant_id, linked_template_family_id);

create table app.template_variables (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  template_version_id uuid not null,
  key              text not null check (key ~ '^[a-z][a-z0-9_.]{0,60}$'),
  label            text not null,
  type             app.variable_type not null,
  is_required      boolean not null default true,
  source_fact_type app.fact_type,                       -- dica de preenchimento automático
  default_value    jsonb,
  validation       jsonb,
  ai_instruction   text,                                -- para type = ai_block
  position         smallint not null default 1,
  unique (tenant_id, id),
  unique (template_version_id, key),
  check (type <> 'ai_block' or ai_instruction is not null),
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id) on delete cascade
);
create index template_variables_ver_idx on app.template_variables (tenant_id, template_version_id);
create function app.template_variables_guard() returns trigger language plpgsql as $$
declare v_status app.template_status; v_id uuid;
begin
  v_id := coalesce(new.template_version_id, old.template_version_id);
  select status into v_status from app.template_versions where id = v_id;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'variáveis de modelo homologado são imutáveis' using errcode = '55000';
  end if;
  return coalesce(new, old);
end $$;
create trigger template_variables_guard before insert or update or delete on app.template_variables
  for each row execute function app.template_variables_guard();

-- ===================== Minutas =====================
create table app.drafts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  template_version_id uuid not null,
  title            text not null,
  current_approved_version_id uuid,                     -- somente o gatilho de aprovação preenche
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index drafts_case_idx on app.drafts (tenant_id, case_id);
create index drafts_template_idx on app.drafts (tenant_id, template_version_id);
create index drafts_created_by_idx on app.drafts (tenant_id, created_by);
create index drafts_approved_idx on app.drafts (tenant_id, current_approved_version_id);

-- Cópia de trabalho mutável (autosave do editor). Só versões seladas têm valor probatório.
create table app.draft_working_copies (
  draft_id         uuid primary key,
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  base_version_id  uuid,
  content          jsonb not null,
  field_values     jsonb not null default '{}'::jsonb,
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, draft_id),
  foreign key (tenant_id, draft_id, case_id) references app.drafts (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, updated_by) references app.memberships (tenant_id, id)
);
create index draft_wc_case_idx on app.draft_working_copies (tenant_id, case_id);
create index draft_wc_updated_by_idx on app.draft_working_copies (tenant_id, updated_by);

create table app.draft_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_id         uuid not null,
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  parent_version_id uuid,
  template_version_id uuid not null,
  content          jsonb not null,
  content_sha256   bytea not null default '\x00'::bytea,   -- recalculado pelo gatilho BEFORE INSERT (o banco é a autoridade)
  generation_directives jsonb,
  unfilled_variables integer not null default 0 check (unfilled_variables >= 0),
  created_by_actor app.actor_type not null,
  created_by       uuid,
  ai_run_id        uuid,
  review_state     app.review_state not null default 'sealed',
  state_changed_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  unique (draft_id, version_no),
  check (created_by_actor <> 'ai' or ai_run_id is not null),
  check (created_by_actor in ('ai','system') or created_by is not null),
  foreign key (tenant_id, draft_id, case_id) references app.drafts (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, parent_version_id) references app.draft_versions (tenant_id, id),
  foreign key (tenant_id, template_version_id) references app.template_versions (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred
);
create index draft_versions_draft_idx on app.draft_versions (tenant_id, draft_id, version_no desc);
create index draft_versions_case_idx on app.draft_versions (tenant_id, case_id);
create index draft_versions_parent_idx on app.draft_versions (tenant_id, parent_version_id);
create index draft_versions_template_idx on app.draft_versions (tenant_id, template_version_id);
create index draft_versions_creator_idx on app.draft_versions (tenant_id, created_by);
create index draft_versions_ai_run_idx on app.draft_versions (tenant_id, ai_run_id);
create index draft_versions_review_queue_idx on app.draft_versions (tenant_id, case_id) where review_state = 'in_review';
create trigger draft_versions_immutable before update or delete on app.draft_versions
  for each row execute function app.forbid_column_change('tenant_id','draft_id','case_id','version_no','parent_version_id','template_version_id','content','content_sha256','generation_directives','unfilled_variables','created_by_actor','created_by','ai_run_id','created_at');

create function app.draft_versions_hash() returns trigger language plpgsql set search_path = public, extensions, pg_temp as $$
begin
  new.content_sha256 := digest(convert_to(new.content::text || '|tpl:' || new.template_version_id::text, 'UTF8'), 'sha256');
  return new;
end $$;
create trigger draft_versions_hash before insert on app.draft_versions
  for each row execute function app.draft_versions_hash();

alter table app.drafts
  add constraint drafts_approved_version_fk foreign key (tenant_id, current_approved_version_id) references app.draft_versions (tenant_id, id) deferrable initially deferred;

create table app.draft_version_fields (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_version_id uuid not null,
  case_id          uuid not null,
  variable_key     text not null,
  value            jsonb,
  source           app.field_source not null,
  fact_id          uuid,
  unique (draft_version_id, variable_key),
  check (source <> 'extracted_fact' or fact_id is not null),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id)
);
create index draft_fields_ver_idx on app.draft_version_fields (tenant_id, draft_version_id);
create index draft_fields_fact_idx on app.draft_version_fields (tenant_id, fact_id);
create index draft_fields_case_idx on app.draft_version_fields (tenant_id, case_id);

-- Afirmações factuais do texto → fato (com citação) ou citação direta. Referência sem fonte é sinalizada pelo revisor.
create table app.draft_version_references (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_version_id uuid not null,
  case_id          uuid not null,
  anchor           text not null,                       -- identificador do trecho no content (ex.: id do nó do editor)
  fact_id          uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id)
);
create index draft_refs_ver_idx on app.draft_version_references (tenant_id, draft_version_id);
create index draft_refs_fact_idx on app.draft_version_references (tenant_id, fact_id);
create index draft_refs_case_idx on app.draft_version_references (tenant_id, case_id);

create table app.draft_version_artifacts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_version_id uuid not null,
  case_id          uuid not null,
  format           app.export_format not null,
  storage_path     text not null,
  sha256           bytea not null check (octet_length(sha256) = 32),
  size_bytes       bigint not null check (size_bytes > 0),
  renderer         text not null,
  renderer_version text not null,
  generated_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, draft_version_id),
  unique (draft_version_id, format),
  unique (tenant_id, storage_path),
  check (storage_path like tenant_id::text || '/' || case_id::text || '/%'),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade
);
create index draft_artifacts_case_idx on app.draft_version_artifacts (tenant_id, case_id);

create table app.draft_version_events (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_version_id uuid not null,
  case_id          uuid not null,
  from_state       app.review_state,
  to_state         app.review_state not null,
  actor_type       app.actor_type not null,
  actor_membership_id uuid,
  note             text,
  occurred_at      timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, actor_membership_id) references app.memberships (tenant_id, id)
);
create index draft_events_ver_idx on app.draft_version_events (tenant_id, draft_version_id, occurred_at);
create index draft_events_case_idx on app.draft_version_events (tenant_id, case_id);
create index draft_events_actor_idx on app.draft_version_events (tenant_id, actor_membership_id);

-- Revisor jurídico assistivo: achados vinculados a uma versão selada da minuta.
create table app.review_findings (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  draft_version_id uuid not null,
  case_id          uuid not null,
  category         app.finding_category not null,
  severity         app.finding_severity not null,
  status           app.finding_status not null default 'open',
  message          text not null,
  anchor           text,
  ai_run_id        uuid,
  resolved_by      uuid,
  resolved_at      timestamptz,
  resolution_note  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (status = 'open' or (resolved_by is not null and resolved_at is not null)),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, resolved_by) references app.memberships (tenant_id, id)
);
create index findings_ver_idx on app.review_findings (tenant_id, draft_version_id);
create index findings_case_idx on app.review_findings (tenant_id, case_id);
create index findings_ai_run_idx on app.review_findings (tenant_id, ai_run_id);
create index findings_resolved_by_idx on app.review_findings (tenant_id, resolved_by);
create index findings_open_critical_idx on app.review_findings (tenant_id, draft_version_id) where status = 'open' and severity = 'critical';

-- ===================== CITAÇÕES (documento + página) =====================
-- Um proprietário e somente um (fato, item de resumo, referência de minuta ou achado do revisor).
create table app.citations (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  fact_id          uuid,
  summary_item_id  uuid,
  draft_reference_id uuid,
  finding_id       uuid,
  document_version_id uuid not null,
  page_text_id     uuid not null,
  page_no          integer not null,
  quote            text not null check (length(quote) > 0),
  char_start       integer not null check (char_start >= 0),
  char_end         integer not null,
  bbox             jsonb,                                -- caixa na imagem da página (opcional, para destaque visual)
  created_at       timestamptz not null default now(),
  check (num_nonnulls(fact_id, summary_item_id, draft_reference_id, finding_id) = 1),
  check (char_end > char_start),
  -- FK composta: página, versão e revisão de texto são consistentes entre si
  foreign key (tenant_id, page_text_id, document_version_id, page_no)
    references app.document_page_texts (tenant_id, id, document_version_id, page_no) on delete cascade,
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, fact_id) references app.extracted_facts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, summary_item_id) references app.case_summary_items (tenant_id, id) on delete cascade,
  foreign key (tenant_id, draft_reference_id) references app.draft_version_references (tenant_id, id) on delete cascade,
  foreign key (tenant_id, finding_id) references app.review_findings (tenant_id, id) on delete cascade
);
create index citations_fact_idx on app.citations (tenant_id, fact_id) where fact_id is not null;
create index citations_summary_idx on app.citations (tenant_id, summary_item_id) where summary_item_id is not null;
create index citations_ref_idx on app.citations (tenant_id, draft_reference_id) where draft_reference_id is not null;
create index citations_finding_idx on app.citations (tenant_id, finding_id) where finding_id is not null;
create index citations_page_text_idx on app.citations (tenant_id, page_text_id, document_version_id, page_no);
create index citations_version_idx on app.citations (tenant_id, document_version_id, case_id);
create index citations_case_idx on app.citations (tenant_id, case_id);

-- O trecho citado DEVE existir literalmente na revisão de texto citada, nos offsets informados,
-- e o proprietário da citação deve pertencer ao mesmo caso.
create function app.citations_validate() returns trigger language plpgsql as $$
declare v_text text; v_owner_case uuid;
begin
  select text into v_text from app.document_page_texts where id = new.page_text_id;
  if v_text is null or new.char_end > char_length(v_text)
     or substr(v_text, new.char_start + 1, new.char_end - new.char_start) is distinct from new.quote then
    raise exception 'citação inválida: trecho não confere com o texto da página % do documento', new.page_no using errcode = '23514';
  end if;
  select case_id into v_owner_case from (
    select case_id from app.extracted_facts where id = new.fact_id
    union all select case_id from app.case_summary_items where id = new.summary_item_id
    union all select case_id from app.draft_version_references where id = new.draft_reference_id
    union all select case_id from app.review_findings where id = new.finding_id) o;
  if v_owner_case is distinct from new.case_id then
    raise exception 'citação e proprietário pertencem a casos diferentes' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger citations_validate before insert on app.citations
  for each row execute function app.citations_validate();
create trigger citations_immutable before update or delete on app.citations
  for each row execute function app.forbid_mutation();

-- Regra 2 (rastreabilidade): fato/resumo/referência/achado sem citação não sobrevive ao COMMIT.
create function app.assert_has_citation() returns trigger language plpgsql as $$
declare v_col text := tg_argv[0]; v_ok boolean;
begin
  execute format('select exists (select 1 from app.citations where %I = $1)', v_col) into v_ok using new.id;
  if not v_ok then
    raise exception '% % sem citação (documento + página) é proibido', tg_table_name, new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger facts_need_citation after insert on app.extracted_facts
  deferrable initially deferred for each row execute function app.assert_has_citation('fact_id');
create constraint trigger summary_items_need_citation after insert on app.case_summary_items
  deferrable initially deferred for each row
  when (new.section not in ('missing_information','further_investigation','pending_tasks'))
  execute function app.assert_has_citation('summary_item_id');
create constraint trigger refs_need_citation after insert on app.draft_version_references
  deferrable initially deferred for each row when (new.fact_id is null)
  execute function app.assert_has_citation('draft_reference_id');
create constraint trigger findings_need_citation after insert on app.review_findings
  deferrable initially deferred for each row
  when (new.category = 'document_divergence')
  execute function app.assert_has_citation('finding_id');
```

### 6.6 `0006_approvals_exports_human_locks`

Aprovações, exportações, máquina de estados da minuta, carimbos humanos, histórico automático e funções de decisão.

```sql
-- 0006_approvals_exports_human_locks.sql
-- ===================== Aprovações (append-only) =====================
create table app.approvals (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  draft_version_id uuid,
  document_version_id uuid,
  case_step_id     uuid,
  decision         app.approval_decision not null,
  decided_by       uuid not null,                          -- SEMPRE uma membership humana (nunca NULL, nunca IA)
  decided_at       timestamptz not null default clock_timestamp(),
  reason           text,
  content_sha256   bytea check (content_sha256 is null or octet_length(content_sha256) = 32),
  artifact_hashes  jsonb check (artifact_hashes is null or jsonb_typeof(artifact_hashes) = 'object'),   -- {"docx":"<hex>","pdf":"<hex>"}
  acknowledged_findings uuid[] not null default '{}',
  auth_context     jsonb not null default '{}'::jsonb,      -- método/nível de autenticação e reautenticação (VERIFICAR claims do Auth)
  client_ip        inet,
  user_agent       text,
  request_id       uuid,
  unique (tenant_id, id),
  check (num_nonnulls(draft_version_id, document_version_id, case_step_id) = 1),
  check (decision = 'approved' or length(btrim(coalesce(reason, ''))) >= 3),
  check (draft_version_id is null or decision <> 'approved'
         or (content_sha256 is not null and artifact_hashes ? 'docx' and artifact_hashes ? 'pdf')),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, case_step_id) references app.case_workflow_steps (tenant_id, id) on delete cascade,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id)
);
create unique index approvals_one_approved_per_draft_version on app.approvals (draft_version_id) where decision = 'approved' and draft_version_id is not null;
create unique index approvals_one_approved_per_step on app.approvals (case_step_id) where decision = 'approved' and case_step_id is not null;
create index approvals_case_idx on app.approvals (tenant_id, case_id, decided_at desc);
create index approvals_draft_ver_idx on app.approvals (tenant_id, draft_version_id) where draft_version_id is not null;
create index approvals_doc_ver_idx on app.approvals (tenant_id, document_version_id) where document_version_id is not null;
create index approvals_step_idx on app.approvals (tenant_id, case_step_id) where case_step_id is not null;
create index approvals_decided_by_idx on app.approvals (tenant_id, decided_by, decided_at desc);
create trigger approvals_immutable before update or delete on app.approvals
  for each row execute function app.forbid_mutation();

alter table app.case_workflow_steps
  add constraint case_wf_steps_approval_fk foreign key (tenant_id, approval_id) references app.approvals (tenant_id, id);
create index case_wf_steps_approval_idx on app.case_workflow_steps (tenant_id, approval_id);

-- Trava técnica nº 1: só pessoa humana autenticada da equipe, com permissão e habilitação, decide.
create function app.approvals_guard() returns trigger language plpgsql as $$
declare
  m record; v record; v_perm text; v_missing int; v_tenant_flag boolean; a record; v_hash_ok boolean := true;
begin
  perform app.assert_human_staff();
  if new.tenant_id is distinct from app.tenant_id() then
    raise exception 'tenant divergente do contexto' using errcode = 'P0403';
  end if;
  if new.decided_by is distinct from app.membership_id() then
    raise exception 'decided_by deve ser o próprio usuário autenticado' using errcode = 'P0403';
  end if;
  select * into m from app.memberships where id = new.decided_by and tenant_id = new.tenant_id;
  if m.id is null or m.status <> 'active' then
    raise exception 'membership inativa' using errcode = 'P0403';
  end if;

  v_perm := case when new.draft_version_id is not null then 'draft.approve'
                 when new.document_version_id is not null then 'document.validate'
                 else 'workflow.step.approve' end;
  if not app.has_permission(v_perm) then
    raise exception 'papel % sem permissão %', app.ctx_role(), v_perm using errcode = 'P0403';
  end if;

  new.decided_at := clock_timestamp();
  new.client_ip  := coalesce(new.client_ip, nullif(app.ctx('client_ip'), '')::inet);
  new.request_id := coalesce(new.request_id, nullif(app.ctx('request_id'), '')::uuid);

  if new.draft_version_id is not null then
    select dv.*, d.current_approved_version_id into v
      from app.draft_versions dv join app.drafts d on d.id = dv.draft_id where dv.id = new.draft_version_id;
    if v.review_state <> 'in_review' then
      raise exception 'versão não está em revisão (estado=%)', v.review_state using errcode = '55000';
    end if;
    if new.decision = 'approved' then
      if m.oab_number is null then
        raise exception 'aprovação de minuta exige inscrição OAB registrada' using errcode = 'P0403';
      end if;
      if new.content_sha256 is distinct from v.content_sha256 then
        raise exception 'hash do conteúdo difere da versão selada' using errcode = '23514';
      end if;
      if v.unfilled_variables > 0 then
        raise exception 'versão com % variável(is) não preenchida(s)', v.unfilled_variables using errcode = '23514';
      end if;
      for a in select format, sha256 from app.draft_version_artifacts where draft_version_id = new.draft_version_id loop
        if (new.artifact_hashes ->> a.format::text) is distinct from encode(a.sha256, 'hex') then v_hash_ok := false; end if;
      end loop;
      if not v_hash_ok or (select count(*) from app.draft_version_artifacts where draft_version_id = new.draft_version_id) <> 2 then
        raise exception 'artefatos .docx/.pdf ausentes ou com hash divergente' using errcode = '23514';
      end if;
      select approval_blocks_on_critical_findings into v_tenant_flag from app.tenants where id = new.tenant_id;
      select count(*) into v_missing from app.review_findings
        where draft_version_id = new.draft_version_id and severity = 'critical' and status = 'open';
      if v_tenant_flag and v_missing > 0 then
        raise exception '% achado(s) crítico(s) em aberto', v_missing using errcode = '23514';
      end if;
    end if;
  elsif new.document_version_id is not null then
    select * into v from app.document_versions where id = new.document_version_id;
    if v.validation_status not in ('pending','under_review') then
      raise exception 'documento já decidido (%)', v.validation_status using errcode = '55000';
    end if;
    if new.decision = 'approved' and new.content_sha256 is distinct from v.sha256 then
      raise exception 'hash do arquivo difere da versão armazenada' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger approvals_guard before insert on app.approvals
  for each row execute function app.approvals_guard();

-- Efeitos colaterais da decisão (atômicos com a própria aprovação).
create function app.approvals_apply() returns trigger language plpgsql as $$
declare v_prev uuid;
begin
  if new.draft_version_id is not null then
    if new.decision = 'approved' then
      select current_approved_version_id into v_prev from app.drafts
       where id = (select draft_id from app.draft_versions where id = new.draft_version_id);
      update app.draft_versions set review_state = 'approved', state_changed_at = now() where id = new.draft_version_id;
      update app.drafts set current_approved_version_id = new.draft_version_id
       where id = (select draft_id from app.draft_versions where id = new.draft_version_id);
      if v_prev is not null and v_prev <> new.draft_version_id then
        update app.draft_versions set review_state = 'superseded', state_changed_at = now() where id = v_prev;
      end if;
    else
      update app.draft_versions set review_state = 'rejected', state_changed_at = now() where id = new.draft_version_id;
    end if;
  elsif new.document_version_id is not null then
    update app.document_versions
       set validation_status = case new.decision when 'approved' then 'approved'::app.validation_status
                                                 when 'rejected' then 'rejected'
                                                 else 'resubmission_requested' end,
           rejection_reason = case when new.decision = 'approved' then null else new.reason end,
           updated_at = now()
     where id = new.document_version_id;
  elsif new.case_step_id is not null and new.decision = 'approved' then
    update app.case_workflow_steps
       set status = 'completed', completed_at = now(), completed_by = new.decided_by, approval_id = new.id, updated_at = now()
     where id = new.case_step_id;
  end if;
  return null;
end $$;
create trigger approvals_apply after insert on app.approvals
  for each row execute function app.approvals_apply();

-- Máquina de estados da versão da minuta (a transição para 'approved' exige linha em approvals).
create function app.draft_version_state_guard() returns trigger language plpgsql as $$
begin
  if new.review_state = old.review_state then return new; end if;
  if not (
       (old.review_state = 'sealed'        and new.review_state in ('rendering','superseded'))
    or (old.review_state = 'rendering'     and new.review_state in ('in_review','render_failed','superseded'))
    or (old.review_state = 'render_failed' and new.review_state in ('rendering','superseded'))
    or (old.review_state = 'in_review'     and new.review_state in ('approved','rejected','superseded'))
    or (old.review_state = 'approved'      and new.review_state = 'superseded')
  ) then
    raise exception 'transição inválida % -> %', old.review_state, new.review_state using errcode = '55000';
  end if;
  if new.review_state = 'approved' and not exists (
       select 1 from app.approvals a where a.draft_version_id = new.id and a.decision = 'approved') then
    raise exception 'estado approved exige registro de aprovação humana' using errcode = 'P0403';
  end if;
  if new.review_state = 'rejected' and not exists (
       select 1 from app.approvals a where a.draft_version_id = new.id and a.decision in ('rejected','changes_requested')) then
    raise exception 'estado rejected exige registro de decisão humana' using errcode = 'P0403';
  end if;
  if new.review_state = 'in_review' and (select count(*) from app.draft_version_artifacts where draft_version_id = new.id) <> 2 then
    raise exception 'revisão só começa com .docx e .pdf renderizados' using errcode = '23514';
  end if;
  new.state_changed_at := now();
  return new;
end $$;
create trigger draft_versions_state_guard before update of review_state on app.draft_versions
  for each row execute function app.draft_version_state_guard();

create function app.draft_version_state_log() returns trigger language plpgsql as $$
begin
  insert into app.draft_version_events (tenant_id, draft_version_id, case_id, from_state, to_state, actor_type, actor_membership_id)
  values (new.tenant_id, new.id, new.case_id, old.review_state, new.review_state,
          coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'), app.membership_id());
  return null;
end $$;
create trigger draft_versions_state_log after update of review_state on app.draft_versions
  for each row when (old.review_state is distinct from new.review_state) execute function app.draft_version_state_log();
create trigger draft_version_events_immutable before update or delete on app.draft_version_events
  for each row execute function app.forbid_mutation();

-- ===================== Exportações (append-only) =====================
create table app.exports (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  draft_version_id uuid not null,
  approval_id      uuid not null,
  artifact_id      uuid not null,
  format           app.export_format not null,
  sha256           bytea not null check (octet_length(sha256) = 32),   -- hash dos bytes efetivamente entregues
  exported_by      uuid not null,
  exported_at      timestamptz not null default clock_timestamp(),
  client_ip        inet,
  request_id       uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, approval_id) references app.approvals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, artifact_id, draft_version_id) references app.draft_version_artifacts (tenant_id, id, draft_version_id) on delete cascade,
  foreign key (tenant_id, exported_by) references app.memberships (tenant_id, id)
);
create index exports_case_idx on app.exports (tenant_id, case_id, exported_at desc);
create index exports_version_idx on app.exports (tenant_id, draft_version_id);
create index exports_approval_idx on app.exports (tenant_id, approval_id);
create index exports_artifact_idx on app.exports (tenant_id, artifact_id, draft_version_id);
create index exports_by_idx on app.exports (tenant_id, exported_by);
create trigger exports_immutable before update or delete on app.exports
  for each row execute function app.forbid_mutation();

-- Trava técnica nº 3 (regra 3): exportar só a ÚLTIMA versão aprovada, com bytes idênticos aos aprovados.
create function app.exports_guard() returns trigger language plpgsql as $$
declare ap record; art record; cur uuid;
begin
  perform app.assert_human_staff();
  if new.exported_by is distinct from app.membership_id() then
    raise exception 'exported_by deve ser o usuário autenticado' using errcode = 'P0403';
  end if;
  if not app.has_permission('export.create') then
    raise exception 'sem permissão export.create' using errcode = 'P0403';
  end if;
  select * into ap from app.approvals where id = new.approval_id;
  if ap.id is null or ap.decision <> 'approved' or ap.draft_version_id is distinct from new.draft_version_id then
    raise exception 'exportação exige aprovação formal da própria versão' using errcode = 'P0403';
  end if;
  select current_approved_version_id into cur from app.drafts
   where id = (select draft_id from app.draft_versions where id = new.draft_version_id);
  if cur is distinct from new.draft_version_id then
    raise exception 'versão não é a última aprovada' using errcode = 'P0403';
  end if;
  select * into art from app.draft_version_artifacts where id = new.artifact_id;
  if art.format <> new.format or art.sha256 <> new.sha256
     or (ap.artifact_hashes ->> new.format::text) is distinct from encode(new.sha256, 'hex') then
    raise exception 'arquivo exportado difere do aprovado' using errcode = '23514';
  end if;
  new.exported_at := clock_timestamp();
  new.client_ip := coalesce(new.client_ip, nullif(app.ctx('client_ip'), '')::inet);
  new.request_id := coalesce(new.request_id, nullif(app.ctx('request_id'), '')::uuid);
  return new;
end $$;
create trigger exports_guard before insert on app.exports
  for each row execute function app.exports_guard();

-- ===================== Carimbos humanos genéricos =====================
-- Colunas "*_by" de decisão só podem ser preenchidas por pessoa da equipe, em nome próprio.
create function app.require_human_stamp() returns trigger language plpgsql as $$
declare c text; nv uuid; ov uuid;
begin
  foreach c in array tg_argv loop
    nv := (to_jsonb(new) ->> c)::uuid;
    ov := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> c)::uuid else null end;
    if nv is not null and nv is distinct from ov then
      perform app.assert_human_staff();
      if nv is distinct from app.membership_id() then
        raise exception 'coluna % só pode ser carimbada pelo próprio usuário autenticado', c using errcode = 'P0403';
      end if;
    end if;
  end loop;
  return new;
end $$;
create trigger facts_human_stamp before insert or update on app.extracted_facts
  for each row execute function app.require_human_stamp('reviewed_by');
create trigger doc_class_human_stamp before insert or update on app.document_classifications
  for each row execute function app.require_human_stamp('confirmed_by');
create trigger case_updates_human_stamp before insert or update on app.case_updates
  for each row execute function app.require_human_stamp('published_by');
create trigger doc_requests_human_stamp before insert or update on app.document_requests
  for each row execute function app.require_human_stamp('instruction_approved_by');
create trigger findings_human_stamp before insert or update on app.review_findings
  for each row execute function app.require_human_stamp('resolved_by');
create trigger tpl_versions_human_stamp before insert or update on app.template_versions
  for each row execute function app.require_human_stamp('homologated_by');
create trigger summaries_human_stamp before insert or update on app.case_summaries
  for each row execute function app.require_human_stamp('reviewed_by');

-- Casos: carimbos humanos, histórico automático e DELETE só via purge.
create function app.cases_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_user = 'app_purge_owner' and current_setting('app.purge_in_progress', true) = 'on' then return old; end if;
    raise exception 'exclusão física de caso só via app.legal_purge_case()' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and new.filed_marked_by is distinct from old.filed_marked_by and new.filed_marked_by is not null then
    perform app.assert_human_staff();
    if new.filed_marked_by is distinct from app.membership_id() then
      raise exception 'marcação de protocolo é ato pessoal do advogado' using errcode = 'P0403';
    end if;
  end if;
  if (tg_op = 'INSERT' or new.classification_confirmed_by is distinct from old.classification_confirmed_by)
     and new.classification_confirmed_by is not null then
    perform app.assert_human_staff();
    if new.classification_confirmed_by is distinct from app.membership_id() then
      raise exception 'confirmação de classificação é ato pessoal do advogado' using errcode = 'P0403';
    end if;
  end if;
  return new;
end $$;
create trigger cases_guard before insert or update or delete on app.cases
  for each row execute function app.cases_guard();

create function app.cases_history() returns trigger language plpgsql as $$
declare v_actor app.actor_type := coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system');
begin
  if tg_op = 'INSERT' then
    insert into app.case_stage_events (tenant_id, case_id, from_stage, to_stage, actor_type, actor_membership_id)
    values (new.tenant_id, new.id, null, new.stage, v_actor, app.membership_id());
    return null;
  end if;
  if new.stage is distinct from old.stage then
    insert into app.case_stage_events (tenant_id, case_id, from_stage, to_stage, actor_type, actor_membership_id)
    values (new.tenant_id, new.id, old.stage, new.stage, v_actor, app.membership_id());
  end if;
  if new.responsible_membership_id is distinct from old.responsible_membership_id then
    insert into app.case_responsible_history (tenant_id, case_id, from_membership_id, to_membership_id, changed_by)
    values (new.tenant_id, new.id, old.responsible_membership_id, new.responsible_membership_id, app.membership_id());
  end if;
  return null;
end $$;
create trigger cases_history after insert or update of stage, responsible_membership_id on app.cases
  for each row execute function app.cases_history();
create trigger case_stage_events_immutable before update or delete on app.case_stage_events
  for each row execute function app.forbid_mutation();
create trigger case_resp_hist_immutable before update or delete on app.case_responsible_history
  for each row execute function app.forbid_mutation();

-- ===================== Funções de aplicação (invocador = backend; as travas acima decidem) =====================
create function app.approve_draft_version(p_version uuid, p_content_sha256 bytea, p_ack_findings uuid[], p_auth_context jsonb)
returns uuid language plpgsql as $$
declare v_case uuid; v_id uuid; v_hashes jsonb;
begin
  select case_id into v_case from app.draft_versions where id = p_version;
  select jsonb_object_agg(format::text, encode(sha256, 'hex')) into v_hashes from app.draft_version_artifacts where draft_version_id = p_version;
  insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, content_sha256, artifact_hashes, acknowledged_findings, auth_context)
  values (app.tenant_id(), v_case, p_version, 'approved', app.membership_id(), p_content_sha256, v_hashes, coalesce(p_ack_findings, '{}'), coalesce(p_auth_context, '{}'))
  returning id into v_id;
  return v_id;
end $$;

create function app.reject_draft_version(p_version uuid, p_decision app.approval_decision, p_reason text)
returns uuid language plpgsql as $$
declare v_case uuid; v_id uuid;
begin
  if p_decision = 'approved' then raise exception 'use app.approve_draft_version'; end if;
  select case_id into v_case from app.draft_versions where id = p_version;
  insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, reason)
  values (app.tenant_id(), v_case, p_version, p_decision, app.membership_id(), p_reason) returning id into v_id;
  return v_id;
end $$;

create function app.decide_document_version(p_version uuid, p_decision app.approval_decision, p_reason text default null)
returns uuid language plpgsql as $$
declare v_case uuid; v_sha bytea; v_id uuid;
begin
  select case_id, sha256 into v_case, v_sha from app.document_versions where id = p_version;
  insert into app.approvals (tenant_id, case_id, document_version_id, decision, decided_by, reason, content_sha256)
  values (app.tenant_id(), v_case, p_version, p_decision, app.membership_id(), p_reason, v_sha) returning id into v_id;
  return v_id;
end $$;

create function app.mark_case_filed(p_case uuid) returns void language plpgsql as $$
begin
  perform app.assert_human_staff();
  if not app.has_permission('case.mark_filed') then raise exception 'sem permissão case.mark_filed' using errcode = 'P0403'; end if;
  update app.cases set filed_marked_at = now(), filed_marked_by = app.membership_id(), stage = 'filed' where id = p_case;
end $$;

-- ===================== Imutabilidade adicional (append-only) =====================
create trigger consent_events_immutable before update or delete on app.consent_events
  for each row execute function app.forbid_mutation();
create trigger draft_version_fields_immutable before update or delete on app.draft_version_fields
  for each row execute function app.forbid_mutation();
create trigger draft_version_references_immutable before update or delete on app.draft_version_references
  for each row execute function app.forbid_mutation();
create trigger draft_version_artifacts_immutable before update or delete on app.draft_version_artifacts
  for each row execute function app.forbid_mutation();
create trigger case_summary_items_immutable before update or delete on app.case_summary_items
  for each row execute function app.forbid_mutation();
create trigger case_readiness_history_immutable before update or delete on app.case_readiness_history
  for each row execute function app.forbid_mutation();
```

### 6.7 `0007_tasks_deadlines_calendar_notifications`

Tarefas, agenda, prazos internos e processuais, sugestões, lembretes e notificações internas.

```sql
-- 0007_tasks_deadlines_calendar_notifications.sql

-- ===================== Tarefas =====================
create table app.tasks (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid,
  title            text not null check (length(btrim(title)) > 0),
  description      text,
  kind             app.task_kind not null default 'general',
  status           app.task_status not null default 'todo',
  priority         app.task_priority not null default 'normal',
  origin           app.task_origin not null default 'manual',
  assignee_membership_id uuid,
  due_at           timestamptz,
  case_workflow_step_id uuid,
  document_id      uuid,
  draft_id         uuid,
  document_request_id uuid,
  created_by_actor app.actor_type not null default 'user',
  created_by       uuid,
  started_at       timestamptz,
  completed_at     timestamptz,
  completed_by     uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check ((status = 'done') = (completed_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, assignee_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, case_workflow_step_id) references app.case_workflow_steps (tenant_id, id) on delete set null (case_workflow_step_id),
  foreign key (tenant_id, document_id) references app.documents (tenant_id, id) on delete set null (document_id),
  foreign key (tenant_id, draft_id) references app.drafts (tenant_id, id) on delete set null (draft_id),
  foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id) on delete set null (document_request_id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id),
  foreign key (tenant_id, completed_by) references app.memberships (tenant_id, id)
);
create index tasks_assignee_idx on app.tasks (tenant_id, assignee_membership_id, due_at) where status in ('todo','in_progress','blocked');
create index tasks_case_idx on app.tasks (tenant_id, case_id);
create index tasks_overdue_idx on app.tasks (tenant_id, due_at) where status in ('todo','in_progress','blocked');
create index tasks_step_idx on app.tasks (tenant_id, case_workflow_step_id);
create index tasks_document_idx on app.tasks (tenant_id, document_id);
create index tasks_draft_idx on app.tasks (tenant_id, draft_id);
create index tasks_request_idx on app.tasks (tenant_id, document_request_id);
create index tasks_created_by_idx on app.tasks (tenant_id, created_by);
create index tasks_completed_by_idx on app.tasks (tenant_id, completed_by);

create table app.task_comments (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  task_id     uuid not null,
  author_id   uuid not null,
  body        text not null check (length(btrim(body)) > 0),
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, task_id) references app.tasks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, author_id) references app.memberships (tenant_id, id)
);
create index task_comments_task_idx on app.task_comments (tenant_id, task_id, created_at);
create index task_comments_author_idx on app.task_comments (tenant_id, author_id);

-- ===================== Agenda =====================
create table app.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  case_id     uuid,
  kind        text not null check (kind in ('hearing','meeting','appointment','other')),
  title       text not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  all_day     boolean not null default false,
  location    text,
  notes       text,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  check (ends_at is null or ends_at >= starts_at),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index calendar_events_range_idx on app.calendar_events (tenant_id, starts_at);
create index calendar_events_case_idx on app.calendar_events (tenant_id, case_id);
create index calendar_events_created_by_idx on app.calendar_events (tenant_id, created_by);

create table app.calendar_event_attendees (
  tenant_id     uuid not null references app.tenants(id),
  event_id      uuid not null,
  membership_id uuid not null,
  primary key (event_id, membership_id),
  foreign key (tenant_id, event_id) references app.calendar_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id)
);
create index calendar_attendees_member_idx on app.calendar_event_attendees (tenant_id, membership_id);
create index calendar_attendees_event_idx on app.calendar_event_attendees (tenant_id, event_id);

-- ===================== Prazos INTERNOS (automatizáveis) =====================
create table app.internal_deadlines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  kind             text not null check (kind in ('client_document_submission','internal_review','team_task','custom')),
  title            text not null,
  due_at           timestamptz not null,
  status           app.internal_deadline_status not null default 'open',
  source           text not null default 'rule' check (source in ('rule','manual')),
  workflow_step_id uuid,
  document_request_id uuid,
  task_id          uuid,
  responsible_membership_id uuid,
  reminder_offsets interval[] not null default array['3 days'::interval, '1 day'::interval],
  completed_at     timestamptz,
  created_by_actor app.actor_type not null default 'system',
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check ((status = 'done') = (completed_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, workflow_step_id) references app.case_workflow_steps (tenant_id, id) on delete set null (workflow_step_id),
  foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id) on delete set null (document_request_id),
  foreign key (tenant_id, task_id) references app.tasks (tenant_id, id) on delete set null (task_id),
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index int_deadlines_due_idx on app.internal_deadlines (due_at) where status = 'open';
create index int_deadlines_case_idx on app.internal_deadlines (tenant_id, case_id);
create index int_deadlines_resp_idx on app.internal_deadlines (tenant_id, responsible_membership_id, due_at) where status = 'open';
create index int_deadlines_step_idx on app.internal_deadlines (tenant_id, workflow_step_id);
create index int_deadlines_request_idx on app.internal_deadlines (tenant_id, document_request_id);
create index int_deadlines_task_idx on app.internal_deadlines (tenant_id, task_id);
create index int_deadlines_created_by_idx on app.internal_deadlines (tenant_id, created_by);

-- ===================== Prazos PROCESSUAIS (somente humanos) =====================
-- Trava técnica nº 2 (regra 4): papéis de worker/IA não têm INSERT/UPDATE nesta tabela, e o carimbo
-- de confirmação é obrigatório (NOT NULL) e exige contexto humano. Sem cálculo automático de contagem.
create table app.procedural_deadlines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  proceeding_id    uuid,
  title            text not null,
  act_type         text,
  trigger_event_date date,                               -- data da intimação/publicação informada pelo advogado
  due_date         date not null,                        -- data final calculada e CONFIRMADA por pessoa
  is_fatal         boolean not null default true,
  counting_notes   text not null,                        -- como o advogado contou (dias úteis, feriados, suspensões...)
  legal_basis      text,
  status           app.procedural_deadline_status not null default 'confirmed',
  suggestion_id    uuid,                                 -- sugestão que originou o prazo (opcional)
  responsible_membership_id uuid not null,
  confirmed_by     uuid not null,
  confirmed_at     timestamptz not null default now(),
  reminder_offsets interval[] not null default array['7 days'::interval, '3 days'::interval, '1 day'::interval],
  fulfilled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (status <> 'pending_confirmation' and status <> 'dismissed'),
  check ((status = 'fulfilled') = (fulfilled_at is not null)),
  check (length(btrim(counting_notes)) >= 3),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, proceeding_id) references app.proceedings (tenant_id, id) on delete set null (proceeding_id),
  foreign key (tenant_id, responsible_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, confirmed_by) references app.memberships (tenant_id, id)
);
create index proc_deadlines_due_idx on app.procedural_deadlines (due_date) where status = 'confirmed';
create index proc_deadlines_case_idx on app.procedural_deadlines (tenant_id, case_id);
create index proc_deadlines_proceeding_idx on app.procedural_deadlines (tenant_id, proceeding_id);
create index proc_deadlines_resp_idx on app.procedural_deadlines (tenant_id, responsible_membership_id, due_date) where status = 'confirmed';
create index proc_deadlines_confirmed_by_idx on app.procedural_deadlines (tenant_id, confirmed_by);
create trigger proc_deadlines_human_stamp before insert or update on app.procedural_deadlines
  for each row execute function app.require_human_stamp('confirmed_by');

-- A IA/worker só SUGERE; a sugestão aponta para um fato extraído (que já exige citação documento+página).
create table app.procedural_deadline_suggestions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  fact_id          uuid not null,
  hint_text        text not null,
  ai_run_id        uuid,
  status           text not null default 'pending' check (status in ('pending','accepted','dismissed')),
  decided_by       uuid,
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  check (status = 'pending' or (decided_by is not null and decided_at is not null)),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id) on delete cascade,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) deferrable initially deferred,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id)
);
create index proc_sugg_case_idx on app.procedural_deadline_suggestions (tenant_id, case_id) where status = 'pending';
create index proc_sugg_fact_idx on app.procedural_deadline_suggestions (tenant_id, fact_id);
create index proc_sugg_ai_run_idx on app.procedural_deadline_suggestions (tenant_id, ai_run_id);
create index proc_sugg_decided_idx on app.procedural_deadline_suggestions (tenant_id, decided_by);
create trigger proc_sugg_human_stamp before insert or update on app.procedural_deadline_suggestions
  for each row execute function app.require_human_stamp('decided_by');
alter table app.procedural_deadlines
  add constraint proc_deadlines_suggestion_fk foreign key (tenant_id, suggestion_id) references app.procedural_deadline_suggestions (tenant_id, id);
create index proc_deadlines_suggestion_idx on app.procedural_deadlines (tenant_id, suggestion_id);

-- Lembretes: prazos processuais notificam SOMENTE a equipe (nunca o cliente).
create table app.deadline_reminders (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  internal_deadline_id uuid,
  procedural_deadline_id uuid,
  remind_at        timestamptz not null,
  audience         text not null default 'responsible' check (audience in ('responsible','client')),
  status           text not null default 'pending' check (status in ('pending','sent','skipped')),
  sent_at          timestamptz,
  created_at       timestamptz not null default now(),
  check (num_nonnulls(internal_deadline_id, procedural_deadline_id) = 1),
  check (procedural_deadline_id is null or audience = 'responsible'),
  foreign key (tenant_id, internal_deadline_id) references app.internal_deadlines (tenant_id, id) on delete cascade,
  foreign key (tenant_id, procedural_deadline_id) references app.procedural_deadlines (tenant_id, id) on delete cascade
);
create unique index deadline_reminders_int_uq on app.deadline_reminders (internal_deadline_id, remind_at, audience) where internal_deadline_id is not null;
create unique index deadline_reminders_proc_uq on app.deadline_reminders (procedural_deadline_id, remind_at) where procedural_deadline_id is not null;
create index deadline_reminders_due_idx on app.deadline_reminders (remind_at) where status = 'pending';
create index deadline_reminders_int_idx on app.deadline_reminders (tenant_id, internal_deadline_id);
create index deadline_reminders_proc_idx on app.deadline_reminders (tenant_id, procedural_deadline_id);

create view app.v_agenda with (security_invoker = true) as
  select tenant_id, case_id, 'internal_deadline'::text as item_type, id as item_id, title, due_at as at,
         responsible_membership_id as membership_id, (status = 'open') as is_open
    from app.internal_deadlines
  union all
  select tenant_id, case_id, 'procedural_deadline', id, title, (due_date::timestamp at time zone 'America/Sao_Paulo'),
         responsible_membership_id, (status = 'confirmed')
    from app.procedural_deadlines
  union all
  select tenant_id, case_id, 'event', id, title, starts_at, created_by, true from app.calendar_events;

-- ===================== Notificações internas (Realtime) =====================
create table app.notifications (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  recipient_membership_id uuid not null,
  kind             text not null,
  severity         text not null default 'info' check (severity in ('info','warning','critical')),
  title            text not null,
  body             text,
  case_id          uuid,
  link_path        text,
  source_event_id  uuid,
  dedupe_key       text,
  read_at          timestamptz,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, recipient_membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade
);
create unique index notifications_dedupe_uq on app.notifications (tenant_id, recipient_membership_id, dedupe_key) where dedupe_key is not null;
create index notifications_inbox_idx on app.notifications (tenant_id, recipient_membership_id, created_at desc) where read_at is null;
create index notifications_case_idx on app.notifications (tenant_id, case_id);
```

### 6.8 `0008_messaging_finance`

WhatsApp (contas, templates, mensagens, status, entrada), portão de mensageria e financeiro dos honorários.

```sql
-- 0008_messaging_finance.sql

-- ===================== WhatsApp (Meta Cloud API) =====================
create table app.whatsapp_accounts (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  waba_id            text not null,
  phone_number_id    text not null unique,                -- chave global: resolve o tenant no webhook de entrada
  display_phone      text,
  status             text not null default 'pending' check (status in ('pending','connected','disconnected','restricted')),
  token_secret_ref   text not null,                       -- referência ao cofre de segredos; o token nunca fica no banco (VERIFICAR cofre)
  app_secret_ref     text not null,                       -- segredo de assinatura do webhook (X-Hub-Signature-256)
  quality_rating     text,                                -- VERIFICAR campos/valores atuais da Cloud API
  connected_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id)
);
create index wa_accounts_tenant_idx on app.whatsapp_accounts (tenant_id);

create table app.whatsapp_templates (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  account_id         uuid not null,
  name               text not null,
  language           text not null default 'pt_BR',
  category           app.wa_template_category not null,
  status             app.wa_template_status not null default 'draft',   -- mapeamento dos status da Meta: VERIFICAR
  purpose            text not null check (purpose in ('document_request','document_reminder','document_rejected','portal_access','case_update','generic_utility')),
  components         jsonb not null,
  variable_map       jsonb not null default '[]'::jsonb,
  meta_template_id   text,
  rejection_reason   text,
  last_synced_at     timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  unique (account_id, name, language),
  foreign key (tenant_id, account_id) references app.whatsapp_accounts (tenant_id, id)
);
create index wa_templates_account_idx on app.whatsapp_templates (tenant_id, account_id);

create table app.outbound_messages (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  account_id         uuid not null,
  contact_id         uuid not null,
  case_id            uuid,
  document_request_id uuid,
  template_id        uuid not null,
  variables          jsonb not null default '{}'::jsonb,
  idempotency_key    text not null,
  status             app.message_status not null default 'queued',
  scheduled_for      timestamptz not null default now(),
  sent_at            timestamptz,
  provider_message_id text,
  suppression_reason text,
  error_code         text,
  error_detail       text,
  attempts           smallint not null default 0,
  created_by_actor   app.actor_type not null default 'system',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  check (status <> 'suppressed' or suppression_reason is not null),
  foreign key (tenant_id, account_id) references app.whatsapp_accounts (tenant_id, id),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, document_request_id) references app.document_requests (tenant_id, id) on delete set null (document_request_id),
  foreign key (tenant_id, template_id) references app.whatsapp_templates (tenant_id, id)
);
create unique index outbound_provider_msg_uq on app.outbound_messages (account_id, provider_message_id) where provider_message_id is not null;
create index outbound_due_idx on app.outbound_messages (scheduled_for) where status = 'queued';
create index outbound_contact_idx on app.outbound_messages (tenant_id, contact_id, created_at desc);
create index outbound_case_idx on app.outbound_messages (tenant_id, case_id);
create index outbound_request_idx on app.outbound_messages (tenant_id, document_request_id);
create index outbound_account_idx on app.outbound_messages (tenant_id, account_id);
create index outbound_template_idx on app.outbound_messages (tenant_id, template_id);

create table app.message_status_events (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  outbound_message_id uuid not null,
  provider_status    text not null,                        -- valor bruto do provedor (VERIFICAR enumeração vigente)
  provider_timestamp timestamptz,
  error_code         text,
  received_at        timestamptz not null default now(),
  unique (outbound_message_id, provider_status, provider_timestamp),
  foreign key (tenant_id, outbound_message_id) references app.outbound_messages (tenant_id, id) on delete cascade
);
create index msg_status_events_msg_idx on app.message_status_events (tenant_id, outbound_message_id);
create trigger msg_status_events_immutable before update or delete on app.message_status_events
  for each row execute function app.forbid_mutation();

create table app.inbound_messages (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  account_id         uuid not null,
  contact_id         uuid,
  from_address       text not null,
  provider_message_id text not null,
  kind               app.inbound_kind not null,
  text_body          text,
  media_ref          jsonb,
  status             app.inbound_status not null default 'received',
  document_version_id uuid,                                  -- H4: mídia ingerida no pipeline documental (somente após triagem)
  provider_timestamp timestamptz,
  received_at        timestamptz not null default now(),
  unique (tenant_id, id),
  unique (account_id, provider_message_id),
  foreign key (tenant_id, account_id) references app.whatsapp_accounts (tenant_id, id),
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id),
  foreign key (tenant_id, document_version_id) references app.document_versions (tenant_id, id)
);
create index inbound_contact_idx on app.inbound_messages (tenant_id, contact_id, received_at desc);
create index inbound_account_idx on app.inbound_messages (tenant_id, account_id);
create index inbound_docver_idx on app.inbound_messages (tenant_id, document_version_id);

-- Portão de envio: consentimento, canal ativo, template aprovado, janela de horário, frequência máxima.
create function app.messaging_gate(p_contact uuid, p_template uuid, p_when timestamptz) returns text
language plpgsql stable as $$
declare t record; ch record; v_local time; v_count int; v_status app.wa_template_status; v_acc text;
begin
  select * into t from app.tenants where id = app.tenant_id();
  select wt.status, wa.status into v_status, v_acc
    from app.whatsapp_templates wt join app.whatsapp_accounts wa on wa.id = wt.account_id where wt.id = p_template;
  if v_status is distinct from 'approved' then return 'template_not_approved'; end if;
  if v_acc is distinct from 'connected' then return 'account_not_connected'; end if;
  if not app.has_consent(p_contact, 'whatsapp_notifications') then return 'no_consent'; end if;
  select * into ch from app.contact_channels where contact_id = p_contact and channel = 'whatsapp' order by verified_at nulls last limit 1;
  if ch.id is null then return 'no_channel'; end if;
  if ch.opted_out_at is not null then return 'opted_out'; end if;
  v_local := (p_when at time zone t.timezone)::time;
  if (t.msg_quiet_start > t.msg_quiet_end and (v_local >= t.msg_quiet_start or v_local < t.msg_quiet_end))
     or (t.msg_quiet_start <= t.msg_quiet_end and v_local >= t.msg_quiet_start and v_local < t.msg_quiet_end) then
    return 'quiet_hours';
  end if;
  select count(*) into v_count from app.outbound_messages
   where contact_id = p_contact and status not in ('suppressed','canceled','failed') and created_at > now() - interval '24 hours';
  if v_count >= t.msg_max_per_contact_day then return 'frequency_cap'; end if;
  return null;
end $$;

create function app.outbound_messages_gate() returns trigger language plpgsql as $$
declare v_reason text;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.contact_id::text, 0));
  if new.status in ('queued','sending','sent') then
    v_reason := app.messaging_gate(new.contact_id, new.template_id, new.scheduled_for);
    if v_reason is not null then
      raise exception 'envio bloqueado pelo portão de mensageria: %', v_reason using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger outbound_messages_gate before insert on app.outbound_messages
  for each row execute function app.outbound_messages_gate();

-- ===================== Financeiro / honorários =====================
create table app.fee_agreements (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid,
  client_id        uuid not null,
  kind             app.fee_kind not null,
  description      text,
  total_amount     numeric(14,2) check (total_amount >= 0),
  hourly_rate      numeric(12,2) check (hourly_rate >= 0),
  contingency_pct  numeric(5,2) check (contingency_pct between 0 and 100),
  retainer_amount  numeric(14,2) check (retainer_amount >= 0),
  billing_day      smallint check (billing_day between 1 and 28),
  starts_on        date not null default current_date,
  ends_on          date,
  status           text not null default 'draft' check (status in ('draft','active','ended','canceled')),
  terms_document_id uuid,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (ends_on is null or ends_on >= starts_on),
  check (kind <> 'fixed' or total_amount is not null),
  check (kind <> 'hourly' or hourly_rate is not null),
  check (kind <> 'contingency' or contingency_pct is not null),
  check (kind <> 'retainer' or retainer_amount is not null),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id),
  foreign key (tenant_id, terms_document_id) references app.documents (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index fee_agreements_case_idx on app.fee_agreements (tenant_id, case_id);
create index fee_agreements_client_idx on app.fee_agreements (tenant_id, client_id);
create index fee_agreements_terms_idx on app.fee_agreements (tenant_id, terms_document_id);
create index fee_agreements_created_by_idx on app.fee_agreements (tenant_id, created_by);

create table app.receivables (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  agreement_id     uuid,
  case_id          uuid,
  client_id        uuid not null,
  description      text not null,
  installment_no   smallint check (installment_no > 0),
  issued_on        date not null default current_date,
  due_on           date not null,
  amount           numeric(14,2) not null check (amount > 0),
  status           app.receivable_status not null default 'open',
  external_provider text,                                  -- gateway de cobrança: VERIFICAR (fora do escopo da spec)
  external_ref     text,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, agreement_id) references app.fee_agreements (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create unique index receivables_external_uq on app.receivables (tenant_id, external_provider, external_ref) where external_ref is not null;
create index receivables_agreement_idx on app.receivables (tenant_id, agreement_id);
create index receivables_case_idx on app.receivables (tenant_id, case_id);
create index receivables_client_idx on app.receivables (tenant_id, client_id);
create index receivables_due_idx on app.receivables (tenant_id, due_on) where status in ('open','partially_paid','overdue');
create index receivables_created_by_idx on app.receivables (tenant_id, created_by);

create table app.payments (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  receivable_id    uuid not null,
  amount           numeric(14,2) not null check (amount <> 0),
  paid_on          date not null,
  method           app.payment_method not null,
  reference        text,
  reverses_payment_id uuid,
  recorded_by      uuid,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  check ((amount < 0) = (reverses_payment_id is not null)),
  foreign key (tenant_id, receivable_id) references app.receivables (tenant_id, id),
  foreign key (tenant_id, reverses_payment_id) references app.payments (tenant_id, id),
  foreign key (tenant_id, recorded_by) references app.memberships (tenant_id, id)
);
create unique index payments_reversal_uq on app.payments (tenant_id, reverses_payment_id) where reverses_payment_id is not null;
create index payments_receivable_idx on app.payments (tenant_id, receivable_id);
create index payments_recorded_by_idx on app.payments (tenant_id, recorded_by);
create trigger payments_immutable before update or delete on app.payments
  for each row execute function app.forbid_mutation();

create function app.payments_apply() returns trigger language plpgsql as $$
declare v_paid numeric; v_amount numeric; v_status app.receivable_status;
begin
  select amount into v_amount from app.receivables where id = new.receivable_id for update;
  select coalesce(sum(amount), 0) into v_paid from app.payments where receivable_id = new.receivable_id;
  v_status := case when v_paid >= v_amount then 'paid' when v_paid > 0 then 'partially_paid' else 'open' end;
  update app.receivables set status = v_status, updated_at = now() where id = new.receivable_id and status not in ('canceled','written_off');
  return null;
end $$;
create trigger payments_apply after insert on app.payments for each row execute function app.payments_apply();

create table app.expenses (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid,
  client_id        uuid,
  description      text not null,
  category         text not null,
  amount           numeric(14,2) not null check (amount > 0),
  incurred_on      date not null,
  reimbursable     boolean not null default false,
  receivable_id    uuid,
  receipt_document_id uuid,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id),
  foreign key (tenant_id, receivable_id) references app.receivables (tenant_id, id),
  foreign key (tenant_id, receipt_document_id) references app.documents (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index expenses_case_idx on app.expenses (tenant_id, case_id);
create index expenses_client_idx on app.expenses (tenant_id, client_id);
create index expenses_receivable_idx on app.expenses (tenant_id, receivable_id);
create index expenses_receipt_idx on app.expenses (tenant_id, receipt_document_id);
create index expenses_created_by_idx on app.expenses (tenant_id, created_by);

create table app.time_entries (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id),
  case_id          uuid not null,
  membership_id    uuid not null,
  agreement_id     uuid,
  receivable_id    uuid,
  started_at       timestamptz not null,
  duration         interval not null check (duration > interval '0'),
  description      text,
  billable         boolean not null default true,
  hourly_rate      numeric(12,2) check (hourly_rate >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, agreement_id) references app.fee_agreements (tenant_id, id),
  foreign key (tenant_id, receivable_id) references app.receivables (tenant_id, id)
);
create index time_entries_case_idx on app.time_entries (tenant_id, case_id, started_at);
create index time_entries_member_idx on app.time_entries (tenant_id, membership_id, started_at);
create index time_entries_agreement_idx on app.time_entries (tenant_id, agreement_id);
create index time_entries_receivable_idx on app.time_entries (tenant_id, receivable_id);
```

### 6.9 `0009_indicators_billing_platform_ops`

Indicadores, billing do SaaS, cotas, onboarding, suporte, chaves de API, webhooks de saída, outbox, idempotência e inbox.

```sql
-- 0009_indicators_billing_platform_ops.sql

-- ===================== Indicadores =====================
create table app.kpi_snapshots (
  id            bigint generated always as identity primary key,
  tenant_id     uuid not null references app.tenants(id),
  snapshot_date date not null,
  metric        text not null check (metric ~ '^[a-z_]+$'),
  membership_id uuid,
  specialty_id  uuid,
  value         numeric(18,4) not null,
  computed_at   timestamptz not null default now(),
  foreign key (tenant_id, membership_id) references app.memberships (tenant_id, id),
  foreign key (tenant_id, specialty_id) references app.specialties (tenant_id, id)
);
create unique index kpi_snapshots_uq on app.kpi_snapshots
  (tenant_id, snapshot_date, metric, coalesce(membership_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(specialty_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index kpi_snapshots_member_idx on app.kpi_snapshots (tenant_id, membership_id);
create index kpi_snapshots_specialty_idx on app.kpi_snapshots (tenant_id, specialty_id);

-- Painel administrativo: todos os indicadores da spec, com os filtros (status, advogado, especialidade, cliente, preparação).
create function app.kpi_overview(
  p_from timestamptz, p_to timestamptz,
  p_member uuid default null, p_specialty uuid default null, p_client uuid default null,
  p_readiness_min numeric default null, p_readiness_max numeric default null
) returns table (
  active_cases bigint, new_cases bigint, unassigned_cases bigint, awaiting_documents bigint,
  in_legal_analysis bigint, drafts_awaiting_approval bigint, overdue_tasks bigint, requests_near_due bigint
) language sql stable as $$
  with c as (
    select cs.* from app.cases cs left join app.case_readiness r on r.case_id = cs.id
     where (p_member is null or cs.responsible_membership_id = p_member)
       and (p_specialty is null or cs.specialty_id = p_specialty)
       and (p_client is null or cs.client_id = p_client)
       and (p_readiness_min is null or coalesce(r.pct, 0) >= p_readiness_min)
       and (p_readiness_max is null or coalesce(r.pct, 0) <= p_readiness_max)
  )
  select
    (select count(*) from c where status = 'active'),
    (select count(*) from c where opened_at >= p_from and opened_at < p_to),
    (select count(*) from c where status = 'active' and responsible_membership_id is null),
    (select count(*) from c where status = 'active' and stage = 'awaiting_documents'),
    (select count(*) from c where status = 'active' and stage = 'legal_analysis'),
    (select count(*) from app.draft_versions dv join c on c.id = dv.case_id where dv.review_state = 'in_review'),
    (select count(*) from app.tasks t join c on c.id = t.case_id where t.status in ('todo','in_progress','blocked') and t.due_at < now()),
    (select count(*) from app.document_request_items i join c on c.id = i.case_id
       where i.status in ('pending','rejected') and coalesce(i.due_at, (select due_at from app.document_requests r where r.id = i.request_id)) between now() and now() + interval '3 days')
$$;

create view app.v_workload_by_member with (security_invoker = true) as
  select m.tenant_id, m.id as membership_id,
         (select count(*) from app.cases c where c.responsible_membership_id = m.id and c.status = 'active') as active_cases,
         (select count(*) from app.tasks t where t.assignee_membership_id = m.id and t.status in ('todo','in_progress','blocked')) as open_tasks,
         (select count(*) from app.tasks t where t.assignee_membership_id = m.id and t.status in ('todo','in_progress','blocked') and t.due_at < now()) as overdue_tasks
    from app.memberships m where m.status = 'active';

-- Permanência por etapa (base do "tempo médio entre etapas").
create view app.v_stage_dwell with (security_invoker = true) as
  select e.tenant_id, e.case_id, e.to_stage as stage, e.occurred_at as entered_at,
         lead(e.occurred_at) over (partition by e.case_id order by e.occurred_at, e.id) as left_at,
         coalesce(lead(e.occurred_at) over (partition by e.case_id order by e.occurred_at, e.id), now()) - e.occurred_at as dwell
    from app.case_stage_events e;

-- ===================== Billing (SaaS) =====================
create table billing.plans (                       -- GLOBAL
  id                       uuid primary key default gen_random_uuid(),
  key                      text not null unique check (key ~ '^[a-z][a-z0-9_]+$'),
  name                     text not null,
  max_users                integer check (max_users > 0),
  max_active_cases         integer check (max_active_cases > 0),    -- NULL = ilimitado
  max_templates            integer check (max_templates > 0),
  ocr_pages_per_month      integer check (ocr_pages_per_month >= 0),
  whatsapp_messages_per_month integer check (whatsapp_messages_per_month >= 0),  -- VERIFICAR: a spec não define a franquia
  ai_runs_per_month        integer check (ai_runs_per_month >= 0),
  features                 jsonb not null default '{}'::jsonb,
  is_public                boolean not null default true,
  created_at               timestamptz not null default now()
);
create table billing.plan_prices (                 -- GLOBAL; valores vêm de configuração comercial, não deste DDL
  id          uuid primary key default gen_random_uuid(),
  plan_id     uuid not null references billing.plans(id),
  kind        text not null check (kind in ('monthly','setup')),
  amount      numeric(12,2) not null check (amount >= 0),
  currency    char(3) not null default 'BRL',
  valid_from  date not null,
  valid_to    date,
  check (valid_to is null or valid_to > valid_from)
);
create index plan_prices_plan_idx on billing.plan_prices (plan_id);

create table billing.subscriptions (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id),
  plan_id            uuid not null references billing.plans(id),
  status             billing.subscription_status not null default 'trialing',
  current_period_start date not null,
  current_period_end   date not null,
  trial_ends_at      timestamptz,
  -- Preço SEMPRE fixo por período: nenhum campo vincula a cobrança ao resultado dos casos do escritório
  -- (ADR-DAT-013; conferir Resolução OAB-RJ 616/2026 — VERIFICAR com assessoria jurídica).
  price_monthly      numeric(12,2) not null check (price_monthly >= 0),
  discount_pct       numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  provider           text,                                  -- gateway de cobrança: VERIFICAR (não definido na spec)
  provider_customer_id text,
  provider_subscription_id text,
  canceled_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  row_version        integer not null default 1,
  unique (tenant_id, id),
  check (current_period_end > current_period_start)
);
create unique index subscriptions_one_live_uq on billing.subscriptions (tenant_id) where status in ('trialing','active','past_due');
create index subscriptions_plan_idx on billing.subscriptions (plan_id);

create table billing.subscription_addons (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references app.tenants(id),
  subscription_id uuid not null,
  metric          billing.usage_metric not null,
  quantity        bigint not null check (quantity > 0),
  price           numeric(12,2) not null check (price >= 0),
  valid_from      date not null,
  valid_to        date,
  foreign key (tenant_id, subscription_id) references billing.subscriptions (tenant_id, id),
  check (valid_to is null or valid_to > valid_from)
);
create index addons_sub_idx on billing.subscription_addons (tenant_id, subscription_id);

create table billing.usage_events (
  id              bigint generated always as identity primary key,
  tenant_id       uuid not null references app.tenants(id),
  metric          billing.usage_metric not null,
  quantity        bigint not null check (quantity > 0),
  occurred_at     timestamptz not null default now(),
  source_type     text not null,
  source_id       uuid,
  idempotency_key text not null,
  unique (tenant_id, idempotency_key)
);
create index usage_events_period_idx on billing.usage_events (tenant_id, metric, occurred_at);

create table billing.usage_counters (
  tenant_id    uuid not null references app.tenants(id),
  metric       billing.usage_metric not null,
  period_start date not null,
  used         bigint not null default 0 check (used >= 0),
  primary key (tenant_id, metric, period_start)
);

-- Franquia do período: plano + pacotes adicionais vigentes. NULL = ilimitado.
create function billing.quota_for(p_tenant uuid, p_metric billing.usage_metric, p_period date) returns bigint
language plpgsql stable as $$
declare pl billing.plans; base bigint; extra bigint;
begin
  select p.* into pl from billing.subscriptions s join billing.plans p on p.id = s.plan_id
   where s.tenant_id = p_tenant and s.status in ('trialing','active','past_due') limit 1;
  if pl.id is null then return 0; end if;
  base := case p_metric when 'ocr_pages' then pl.ocr_pages_per_month
                        when 'whatsapp_messages' then pl.whatsapp_messages_per_month
                        when 'ai_runs' then pl.ai_runs_per_month
                        else null end;
  if base is null then return null; end if;
  select coalesce(sum(a.quantity), 0) into extra from billing.subscription_addons a
   where a.tenant_id = p_tenant and a.metric = p_metric and a.valid_from <= p_period and (a.valid_to is null or a.valid_to > p_period);
  return base + extra;
end $$;

-- Consumo atômico e idempotente. Retorna false se excede a franquia (a aplicação decide bloquear/cobrar excedente).
create function billing.consume(p_tenant uuid, p_metric billing.usage_metric, p_qty bigint, p_key text, p_source_type text, p_source_id uuid)
returns boolean language plpgsql as $$
declare v_period date := date_trunc('month', now())::date; v_inserted integer; v_used bigint; v_quota bigint;
begin
  insert into billing.usage_events (tenant_id, metric, quantity, source_type, source_id, idempotency_key)
  values (p_tenant, p_metric, p_qty, p_source_type, p_source_id, p_key)
  on conflict (tenant_id, idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    insert into billing.usage_counters (tenant_id, metric, period_start, used) values (p_tenant, p_metric, v_period, p_qty)
    on conflict (tenant_id, metric, period_start) do update set used = billing.usage_counters.used + excluded.used;
  end if;
  select used into v_used from billing.usage_counters where tenant_id = p_tenant and metric = p_metric and period_start = v_period;
  v_quota := billing.quota_for(p_tenant, p_metric, v_period);
  return v_quota is null or coalesce(v_used, 0) <= v_quota;
end $$;

create table billing.invoices (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  number        text not null,
  period_start  date not null,
  period_end    date not null,
  status        billing.invoice_status not null default 'draft',
  subtotal      numeric(12,2) not null check (subtotal >= 0),
  total         numeric(12,2) not null check (total >= 0),
  due_on        date,
  paid_at       timestamptz,
  provider_invoice_id text,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  check (period_end >= period_start)
);
create table billing.invoice_lines (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id),
  invoice_id  uuid not null,
  kind        text not null check (kind in ('subscription','setup','overage','addon','adjustment')),
  metric      billing.usage_metric,
  description text not null,
  quantity    numeric(14,2) not null default 1,
  unit_price  numeric(12,2) not null,
  amount      numeric(12,2) not null,
  foreign key (tenant_id, invoice_id) references billing.invoices (tenant_id, id) on delete cascade
);
create index invoice_lines_invoice_idx on billing.invoice_lines (tenant_id, invoice_id);

create table billing.setup_orders (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  modality      billing.setup_modality not null,
  status        text not null default 'contracted' check (status in ('contracted','mapping','parameterization','training','go_live','closed','canceled')),
  price         numeric(12,2) not null check (price >= 0),
  contracted_at timestamptz not null default now(),
  go_live_at    timestamptz,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   integer not null default 1
);
create index setup_orders_tenant_idx on billing.setup_orders (tenant_id);

-- Onboarding guiado (spec 5.1)
create table app.onboarding_steps (
  tenant_id    uuid not null references app.tenants(id),
  key          text not null check (key in ('branding','specialties','users','permissions_matrix','templates_import','whatsapp_connection','first_client_case')),
  status       app.step_status not null default 'not_started',
  completed_at timestamptz,
  completed_by uuid,
  primary key (tenant_id, key),
  check ((status = 'completed') = (completed_at is not null)),
  foreign key (tenant_id, completed_by) references app.memberships (tenant_id, id)
);
create index onboarding_completed_by_idx on app.onboarding_steps (tenant_id, completed_by);

-- ===================== Plataforma: suporte, chaves de API, webhooks de saída =====================
create table app.support_access_grants (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  staff_user_id uuid not null references auth.users(id),
  reason        text not null check (length(btrim(reason)) >= 10),
  granted_by    uuid not null,                          -- membership owner/admin do escritório: consentimento explícito
  granted_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  unique (tenant_id, id),
  check (expires_at > granted_at),
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id)
);
create index support_grants_staff_idx on app.support_access_grants (staff_user_id);
create index support_grants_tenant_idx on app.support_access_grants (tenant_id, granted_by);

create table app.api_keys (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  name          text not null,
  key_prefix    text not null unique,
  key_hash      bytea not null,                         -- hash da chave; a chave em claro é exibida uma única vez
  scopes        text[] not null,
  created_by    uuid not null,
  last_used_at  timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index api_keys_created_by_idx on app.api_keys (tenant_id, created_by);

create table app.webhook_endpoints (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  url           text not null check (url ~ '^https://'),
  secret_ref    text not null,
  event_types   text[] not null,
  is_active     boolean not null default true,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id)
);
create index webhook_endpoints_created_by_idx on app.webhook_endpoints (tenant_id, created_by);

create table app.webhook_deliveries (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references app.tenants(id),
  endpoint_id   uuid not null,
  event_id      uuid not null,
  status        text not null default 'pending' check (status in ('pending','delivered','failed','dead')),
  attempts      smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_status_code integer,
  last_error    text,
  delivered_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (endpoint_id, event_id),
  foreign key (tenant_id, endpoint_id) references app.webhook_endpoints (tenant_id, id) on delete cascade
);
create index webhook_deliveries_due_idx on app.webhook_deliveries (next_attempt_at) where status in ('pending','failed');
create index webhook_deliveries_endpoint_idx on app.webhook_deliveries (tenant_id, endpoint_id);

-- ===================== OPS: outbox, idempotência, inbox de webhooks, rate limit =====================
create table ops.outbox_events (
  seq             bigint generated always as identity primary key,   -- ordem global de emissão
  event_id        uuid not null default gen_random_uuid() unique,
  tenant_id       uuid not null references app.tenants(id),
  aggregate_type  text not null,
  aggregate_id    uuid not null,
  event_type      text not null check (event_type ~ '^[a-z_]+(\.[a-z_]+)+$'),
  event_version   smallint not null default 1,
  payload         jsonb not null check (jsonb_typeof(payload) = 'object'),
  actor_type      app.actor_type not null,
  actor_id        uuid,
  correlation_id  uuid,
  causation_id    uuid,
  occurred_at     timestamptz not null default clock_timestamp(),
  txid            xid8 not null default pg_current_xact_id(),
  status          ops.event_status not null default 'pending',
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  published_at    timestamptz,
  last_error      text
);
create index outbox_pending_idx on ops.outbox_events (next_attempt_at, seq) where status in ('pending','failed');
create index outbox_aggregate_idx on ops.outbox_events (tenant_id, aggregate_type, aggregate_id, seq);
create index outbox_published_idx on ops.outbox_events (published_at) where status = 'published';

-- Emissão: o tenant é SEMPRE o do contexto (impossível forjar evento de outro tenant).
create function ops.emit_event(p_aggregate_type text, p_aggregate_id uuid, p_event_type text, p_payload jsonb, p_event_version smallint default 1)
returns uuid language plpgsql security definer set search_path = ops, app, pg_temp as $$
declare v_id uuid;
begin
  if app.tenant_id() is null then raise exception 'emit_event sem contexto de tenant' using errcode = 'P0403'; end if;
  insert into ops.outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, event_version, payload, actor_type, actor_id, correlation_id)
  values (app.tenant_id(), p_aggregate_type, p_aggregate_id, p_event_type, p_event_version, p_payload,
          coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          coalesce(app.membership_id(), app.contact_id()), nullif(app.ctx('request_id'), '')::uuid)
  returning event_id into v_id;
  return v_id;
end $$;

-- Relay: só reivindica eventos cuja transação já terminou (preserva ordem; evita "buraco" de commit tardio).
create function ops.claim_outbox(p_batch int default 100) returns setof ops.outbox_events
language sql security definer set search_path = ops, pg_temp as $$
  update ops.outbox_events o set attempts = attempts + 1, next_attempt_at = now() + interval '30 seconds'
   where o.seq in (
     select seq from ops.outbox_events
      where status in ('pending','failed') and next_attempt_at <= now()
        and txid < pg_snapshot_xmin(pg_current_snapshot())
      order by seq limit p_batch for update skip locked)
  returning o.*
$$;

create table ops.processed_events (
  consumer     text not null,
  event_id     uuid not null,
  processed_at timestamptz not null default now(),
  primary key (consumer, event_id)
);
create table ops.dead_letters (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,
  event_id    uuid,
  tenant_id   uuid,
  payload     jsonb not null,
  error       text not null,
  failed_at   timestamptz not null default now(),
  replayed_at timestamptz
);
create index dead_letters_open_idx on ops.dead_letters (failed_at) where replayed_at is null;

create table ops.idempotency_keys (
  tenant_id      uuid not null references app.tenants(id),
  key            text not null check (length(key) between 8 and 128),
  scope          text not null,                       -- MÉTODO + rota normalizada
  request_hash   bytea not null,
  state          text not null default 'in_progress' check (state in ('in_progress','completed')),
  response_status integer,
  response_body  jsonb,
  locked_until   timestamptz not null default now() + interval '60 seconds',
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default now() + interval '24 hours',
  primary key (tenant_id, key)
);
create index idempotency_expiry_idx on ops.idempotency_keys (expires_at);

create table ops.webhook_inbox (
  id             uuid primary key default gen_random_uuid(),
  provider       text not null check (provider in ('whatsapp')),
  dedupe_key     text not null,
  tenant_id      uuid references app.tenants(id),      -- resolvido por phone_number_id (pode ser nulo se desconhecido)
  signature_valid boolean not null,
  payload        jsonb not null,
  received_at    timestamptz not null default now(),
  processed_at   timestamptz,
  status         text not null default 'received' check (status in ('received','processed','ignored','failed')),
  error          text,
  unique (provider, dedupe_key)
);
create index webhook_inbox_tenant_idx on ops.webhook_inbox (tenant_id) where tenant_id is not null;
create index webhook_inbox_pending_idx on ops.webhook_inbox (received_at) where status = 'received';

create unlogged table ops.rate_limit_windows (
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (bucket, window_start)
);

-- Resolução cross-tenant mínima para o webhook (única leitura sem contexto de tenant).
create function ops.resolve_whatsapp_account(p_phone_number_id text)
returns table (tenant_id uuid, account_id uuid, app_secret_ref text)
language sql stable security definer set search_path = app, pg_temp as $$
  select a.tenant_id, a.id, a.app_secret_ref from app.whatsapp_accounts a where a.phone_number_id = p_phone_number_id
$$;
```

### 6.10 `0010_audit_immutable`

Auditoria particionada, captura, hash por linha, selos e verificação.

```sql
-- 0010_audit_immutable.sql
-- Trilha de auditoria append-only, particionada por mês, com hash por linha e selos encadeados por tenant.
create table audit.events (
  id                 bigint generated always as identity,
  tenant_id          uuid not null,                        -- sem FK: a trilha sobrevive à exclusão do tenant
  occurred_at        timestamptz not null default clock_timestamp(),
  txid               xid8 not null default pg_current_xact_id(),
  actor_type         app.actor_type not null,
  actor_user_id      uuid,
  actor_membership_id uuid,
  actor_contact_id   uuid,
  ai_run_id          uuid,
  support_grant_id   uuid,
  action             text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),   -- ex.: draft.approve, document.download
  entity_type        text not null,
  entity_id          uuid,
  case_id            uuid,
  changed_fields     text[],
  before_data        jsonb,                                -- sem colunas PII (lista de redação por tabela)
  after_data         jsonb,
  metadata           jsonb not null default '{}'::jsonb,
  request_id         uuid,
  client_ip          inet,
  user_agent         text,
  row_hash           bytea not null,
  primary key (occurred_at, id)
) partition by range (occurred_at);

create index audit_events_tenant_time_idx   on audit.events (tenant_id, occurred_at desc);
create index audit_events_entity_idx        on audit.events (tenant_id, entity_type, entity_id, occurred_at desc);
create index audit_events_case_idx          on audit.events (tenant_id, case_id, occurred_at desc) where case_id is not null;
create index audit_events_actor_idx         on audit.events (tenant_id, actor_membership_id, occurred_at desc) where actor_membership_id is not null;
create index audit_events_seal_idx          on audit.events (tenant_id, txid, id);

create function audit.row_digest(e audit.events) returns bytea language sql immutable set search_path = public, extensions, pg_temp as $$
  select digest(convert_to(concat_ws('|', e.tenant_id, e.occurred_at, e.txid, e.actor_type, coalesce(e.actor_user_id::text,''),
    coalesce(e.actor_membership_id::text,''), coalesce(e.actor_contact_id::text,''), coalesce(e.ai_run_id::text,''),
    e.action, e.entity_type, coalesce(e.entity_id::text,''), coalesce(e.case_id::text,''),
    coalesce(e.before_data::text,''), coalesce(e.after_data::text,''), e.metadata::text,
    coalesce(e.request_id::text,'')), 'UTF8'), 'sha256')
$$;

create function audit.before_insert() returns trigger language plpgsql as $$
begin
  new.occurred_at := coalesce(new.occurred_at, clock_timestamp());
  new.row_hash := audit.row_digest(new);
  return new;
end $$;
create trigger events_hash before insert on audit.events for each row execute function audit.before_insert();

create function audit.forbid() returns trigger language plpgsql as $$
begin
  raise exception 'audit.events é imutável (%)', tg_op using errcode = '55000';
end $$;
create trigger events_no_mutation before update or delete on audit.events for each row execute function audit.forbid();
create trigger events_no_truncate before truncate on audit.events for each statement execute function audit.forbid();
alter table audit.events enable always trigger events_no_mutation;
alter table audit.events enable always trigger events_no_truncate;
alter table audit.events enable always trigger events_hash;

-- Partições mensais + partição DEFAULT (nunca perder evento por falta de partição; monitorar tamanho dela).
create function audit.ensure_partitions(p_months_ahead int default 3) returns void language plpgsql as $$
declare m date; part text;
begin
  for i in 0..p_months_ahead loop
    m := (date_trunc('month', now()) + make_interval(months => i))::date;
    part := format('events_y%sm%s', to_char(m, 'YYYY'), to_char(m, 'MM'));
    if to_regclass('audit.' || part) is null then
      execute format('create table audit.%I partition of audit.events for values from (%L) to (%L)', part, m, (m + interval '1 month')::date);
      execute format('create trigger %I before truncate on audit.%I for each statement execute function audit.forbid()', part || '_no_truncate', part);
      execute format('alter table audit.%I enable always trigger %I', part, part || '_no_truncate');
      execute format('alter table audit.%I enable always trigger events_no_mutation', part);
      execute format('alter table audit.%I enable always trigger events_hash', part);
    end if;
  end loop;
end $$;
create table audit.events_default partition of audit.events default;
create trigger events_default_no_truncate before truncate on audit.events_default for each statement execute function audit.forbid();
alter table audit.events_default enable always trigger events_default_no_truncate;
select audit.ensure_partitions(3);

-- Registro explícito (aprovação, exportação, download/visualização de documento, login, mudança de permissão...).
create function audit.log(p_action text, p_entity_type text, p_entity_id uuid, p_case_id uuid default null, p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql as $$
begin
  insert into audit.events (tenant_id, actor_type, actor_user_id, actor_membership_id, actor_contact_id, action, entity_type, entity_id, case_id, metadata, request_id, client_ip)
  values (app.tenant_id(), coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          nullif(app.ctx('user_id'), '')::uuid, app.membership_id(), app.contact_id(),
          p_action, p_entity_type, p_entity_id, p_case_id, p_metadata,
          nullif(app.ctx('request_id'), '')::uuid, nullif(app.ctx('client_ip'), '')::inet);
end $$;

-- Captura automática de mudanças: TG_ARGV = colunas PII a REDIGIR (nunca vão para a trilha).
create function audit.capture() returns trigger language plpgsql as $$
declare b jsonb; a jsonb; v_changed text[]; v_tenant uuid; v_row jsonb; v_id uuid;
begin
  if current_setting('app.purge_in_progress', true) = 'on' then return null; end if;   -- purge gera 1 evento próprio
  b := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) - tg_argv end;
  a := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) - tg_argv end;
  v_row := coalesce(to_jsonb(new), to_jsonb(old));
  v_tenant := coalesce((v_row ->> 'tenant_id')::uuid, case when tg_table_name = 'tenants' then (v_row ->> 'id')::uuid end);
  v_id := nullif(v_row ->> 'id', '')::uuid;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_changed from jsonb_object_keys(a) k
     where (a -> k) is distinct from (b -> k) and k not in ('updated_at','row_version');
    if v_changed is null then return null; end if;                       -- só mudou carimbo técnico
    b := (select jsonb_object_agg(k, b -> k) from unnest(v_changed) k);
    a := (select jsonb_object_agg(k, a -> k) from unnest(v_changed) k);
  end if;
  insert into audit.events (tenant_id, actor_type, actor_user_id, actor_membership_id, actor_contact_id, action, entity_type, entity_id, case_id,
                            changed_fields, before_data, after_data, request_id, client_ip)
  values (v_tenant, coalesce(nullif(app.ctx_actor_type(), '')::app.actor_type, 'system'),
          nullif(app.ctx('user_id'), '')::uuid, app.membership_id(), app.contact_id(),
          tg_table_name || '.' || lower(tg_op), tg_table_name, v_id, nullif(v_row ->> 'case_id', '')::uuid,
          v_changed, b, a, nullif(app.ctx('request_id'), '')::uuid, nullif(app.ctx('client_ip'), '')::inet);
  return null;
end $$;

-- ===================== Selos encadeados (detecção de adulteração) =====================
create table audit.seals (
  tenant_id        uuid not null,
  seal_no          bigint not null,
  last_txid        xid8 not null,
  last_id          bigint not null,
  rows_count       bigint not null check (rows_count > 0),
  rows_hash        bytea not null,
  chain_hash       bytea not null,
  sealed_at        timestamptz not null default now(),
  anchored_at      timestamptz,                       -- preenchido após exportar o selo para armazenamento externo imutável (VERIFICAR provedor WORM)
  anchor_ref       text,
  primary key (tenant_id, seal_no)
);
create trigger seals_no_delete before delete or truncate on audit.seals for each statement execute function audit.forbid();
create function audit.seals_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'anchored_at' - 'anchor_ref') = (to_jsonb(old) - 'anchored_at' - 'anchor_ref') and old.anchored_at is null then
    return new;       -- única mutação permitida: registrar a âncora externa uma vez
  end if;
  raise exception 'audit.seals é imutável' using errcode = '55000';
end $$;
create trigger seals_guard before update on audit.seals for each row execute function audit.seals_guard();
create trigger seals_no_delete_row before delete on audit.seals for each row execute function audit.forbid();

-- Sela as linhas cuja transação já terminou (txid < xmin do snapshot): nenhuma linha "chega atrasada" abaixo do selo.
create function audit.seal_tenant(p_tenant uuid) returns bigint language plpgsql security definer set search_path = audit, public, extensions, pg_temp as $$
declare prev audit.seals; v_xmin xid8 := pg_snapshot_xmin(pg_current_snapshot());
        v_cnt bigint; v_hash bytea; v_ltx xid8; v_lid bigint; v_no bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('audit.seal:' || p_tenant::text, 0));
  select * into prev from audit.seals where tenant_id = p_tenant order by seal_no desc limit 1;
  select count(*), digest(string_agg(encode(row_hash, 'hex'), '' order by txid, id), 'sha256'),
         (array_agg(txid order by txid desc, id desc))[1], (array_agg(id order by txid desc, id desc))[1]
    into v_cnt, v_hash, v_ltx, v_lid
    from audit.events
   where tenant_id = p_tenant and txid < v_xmin
     and (prev.seal_no is null or (txid, id) > (prev.last_txid, prev.last_id));
  if v_cnt = 0 then return null; end if;
  v_no := coalesce(prev.seal_no, 0) + 1;
  insert into audit.seals (tenant_id, seal_no, last_txid, last_id, rows_count, rows_hash, chain_hash)
  values (p_tenant, v_no, v_ltx, v_lid, v_cnt, v_hash,
          digest(coalesce(prev.chain_hash, ''::bytea) || v_hash || convert_to(p_tenant::text || ':' || v_no, 'UTF8'), 'sha256'));
  return v_no;
end $$;

-- Verificação: recomputa hash de cada linha e de cada selo; qualquer divergência é reportada.
create function audit.verify_tenant(p_tenant uuid) returns table (seal_no bigint, ok boolean, reason text)
language plpgsql security definer set search_path = audit, public, extensions, pg_temp as $$
declare s audit.seals; prev audit.seals; v_hash bytea; v_cnt bigint; v_bad bigint;
begin
  for s in select * from audit.seals where tenant_id = p_tenant order by seal_no loop
    select count(*) into v_bad from audit.events e
     where e.tenant_id = p_tenant and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id))
       and e.row_hash is distinct from audit.row_digest(e);
    select count(*), digest(string_agg(encode(row_hash, 'hex'), '' order by txid, id), 'sha256') into v_cnt, v_hash
      from audit.events e where e.tenant_id = p_tenant and (e.txid, e.id) <= (s.last_txid, s.last_id)
       and (prev.seal_no is null or (e.txid, e.id) > (prev.last_txid, prev.last_id));
    seal_no := s.seal_no;
    if v_bad > 0 then ok := false; reason := v_bad || ' linha(s) com hash divergente';
    elsif v_cnt <> s.rows_count or v_hash is distinct from s.rows_hash then ok := false; reason := 'conjunto de linhas divergente do selo (remoção/inclusão)';
    elsif s.chain_hash is distinct from digest(coalesce(prev.chain_hash, ''::bytea) || s.rows_hash || convert_to(p_tenant::text || ':' || s.seal_no, 'UTF8'), 'sha256')
      then ok := false; reason := 'encadeamento quebrado';
    else ok := true; reason := null; end if;
    return next;
    prev := s;
  end loop;
end $$;
alter function audit.seal_tenant(uuid) owner to audit_sealer;
alter function audit.verify_tenant(uuid) owner to audit_sealer;
```

### 6.11 `0011_rls_grants_audit_seeds`

Gatilhos genéricos, auditoria por tabela, RLS, privilégios por papel, purge legal e sementes de permissões.

```sql
-- 0011_rls_grants_audit_seeds.sql

-- ===================== Gatilhos genéricos: updated_at/row_version e auditoria =====================
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('app','billing') and c.relkind = 'r'
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'row_version' and not a.attisdropped)
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'updated_at' and not a.attisdropped)
  loop
    execute format('create trigger %I before update on %I.%I for each row execute function app.touch_row()',
                   r.relname || '_touch', case when r.relname in ('subscriptions','setup_orders') then 'billing' else 'app' end, r.relname);
  end loop;
end $$;

-- 'tabela:col1,col2' = colunas PII redigidas na trilha.
do $$
declare spec text; t text; cols text[];
begin
  foreach spec in array array[
    'tenants:', 'memberships:oab_number', 'tenant_role_permissions:',
    'clients:document_ciphertext,document_hmac,document_last4,birth_date,address,notes',
    'client_contacts:email,phone_e164', 'contact_channels:address', 'parties:document_ciphertext,document_hmac,document_last4',
    'consent_events:evidence', 'cases:ai_classification', 'proceedings:', 'case_members:', 'case_client_access:', 'case_parties:qualification_note',
    'internal_deadlines:', 'procedural_deadlines:counting_notes', 'tasks:description', 'documents:', 'document_versions:original_filename',
    'document_requests:instruction_text', 'document_request_items:', 'extracted_facts:value_text,value_numeric,value_date,value_json,original_value',
    'case_summaries:', 'template_families:', 'template_versions:parse_report', 'drafts:', 'draft_versions:content,generation_directives',
    'approvals:auth_context,user_agent', 'exports:', 'whatsapp_accounts:', 'whatsapp_templates:', 'outbound_messages:variables',
    'fee_agreements:', 'receivables:', 'payments:reference', 'expenses:', 'api_keys:key_hash', 'support_access_grants:', 'webhook_endpoints:'
  ] loop
    t := split_part(spec, ':', 1);
    cols := case when split_part(spec, ':', 2) = '' then '{}'::text[] else string_to_array(split_part(spec, ':', 2), ',') end;
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function audit.capture(%s)',
                   t || '_audit', t, coalesce((select string_agg(quote_literal(c), ',') from unnest(cols) c), ''));
  end loop;
end $$;

-- ===================== RLS =====================
create function app.can_access_case(p_case uuid) returns boolean language sql stable as $$
  select exists (select 1 from app.cases c where c.id = p_case)         -- a política de app.cases é a única fonte do escopo
$$;

-- Habilita e FORÇA RLS em toda tabela de negócio (inclusive para o dono).
do $$
declare r record;
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind = 'r' and (
                  (n.nspname = 'app' and c.relname not in ('permissions','default_role_permissions')) or
                  (n.nspname = 'billing' and c.relname not in ('plans','plan_prices')) or
                  (n.nspname = 'ops' and c.relname = 'idempotency_keys'))
  loop
    execute format('alter table %I.%I enable row level security', r.nspname, r.relname);
    execute format('alter table %I.%I force row level security', r.nspname, r.relname);
  end loop;
end $$;
alter table audit.events enable row level security;  alter table audit.events force row level security;
alter table audit.seals  enable row level security;  alter table audit.seals  force row level security;

-- (1) Tabelas só de tenant (sem case_id), exceto as tratadas à parte.
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'app' and c.relkind = 'r'
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
              and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'case_id' and not a.attisdropped)
              and c.relname not in ('clients','client_contacts','case_members','case_client_access','consent_events','fee_agreements','receivables','payments','expenses',
                                    'tenants','user_profiles','permissions','default_role_permissions','cases','tenant_role_permissions','document_requests','document_request_items',
                                    'documents','document_versions','case_updates','audit_events')
  loop
    execute format($f$create policy tenant_isolation on app.%I
      using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
      with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))$f$, r.relname);
  end loop;
end $$;

-- (2) Tabelas com case_id: tenant + escopo de caso (a política de cases decide o escopo).
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'app' and c.relkind = 'r'
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'case_id' and not a.attisdropped)
              and c.relname not in ('cases','document_requests','document_request_items','documents','document_versions','case_updates',
                                    'case_members','case_client_access','payments','expenses','fee_agreements','receivables')
  loop
    execute format($f$create policy case_scope on app.%I
      using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and (case_id is null or app.can_access_case(case_id)))
      with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and (case_id is null or app.can_access_case(case_id)))$f$, r.relname);
  end loop;
end $$;

-- (3) Casos: escopo por papel / visibilidade / membro / responsável; cliente só com autorização explícita.
create policy case_scope on app.cases
  using (tenant_id = (select app.tenant_id()) and (
    ((select app.actor_kind()) = 'system')
    or ((select app.actor_kind()) = 'staff' and (
          (select app.ctx_role()) in ('owner','admin') or visibility = 'team'
          or responsible_membership_id = (select app.membership_id())
          or exists (select 1 from app.case_members m where m.tenant_id = cases.tenant_id and m.case_id = cases.id
                      and m.membership_id = (select app.membership_id()) and m.revoked_at is null)))
    or ((select app.actor_kind()) = 'client' and exists (select 1 from app.case_client_access a
          where a.tenant_id = cases.tenant_id and a.case_id = cases.id and a.contact_id = (select app.contact_id()) and a.revoked_at is null))))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));

-- (4) Escopo de membros/acessos: visíveis à equipe do tenant (evita recursão com app.cases — ADR-DAT-005).
create policy tenant_staff on app.case_members using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy tenant_staff on app.case_client_access using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy client_self on app.case_client_access for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()));

-- (5) Portal do cliente: políticas mínimas (defesa em profundidade; o portal é servido pelo backend, ver ADR-DAT-006).
create policy staff on app.clients using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy staff on app.client_contacts using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy client_self on app.client_contacts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and id = (select app.contact_id()));

create policy staff on app.consent_events using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy client_self_read on app.consent_events for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()));
create policy client_self_write on app.consent_events for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()));

create policy staff on app.case_updates
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy client_read on app.case_updates for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and visible_to_client
         and exists (select 1 from app.case_client_access a where a.case_id = case_updates.case_id and a.contact_id = (select app.contact_id())
                      and a.revoked_at is null and a.can_view_updates));

create policy staff on app.document_requests
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy client_read on app.document_requests for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and contact_id = (select app.contact_id()) and status <> 'draft'
         and exists (select 1 from app.case_client_access a where a.case_id = document_requests.case_id and a.contact_id = (select app.contact_id()) and a.revoked_at is null));
create policy staff on app.document_request_items
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy client_read on app.document_request_items for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client'
         and exists (select 1 from app.document_requests r where r.id = document_request_items.request_id));    -- herda a política do pedido

create policy staff on app.documents
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy client_read on app.documents for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and (
           received_from_contact_id = (select app.contact_id())
           or (visible_to_client and exists (select 1 from app.case_client_access a where a.case_id = documents.case_id
                 and a.contact_id = (select app.contact_id()) and a.revoked_at is null and a.can_view_documents))));
create policy client_upload on app.documents for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and origin = 'client_portal'
         and received_from_contact_id = (select app.contact_id())
         and exists (select 1 from app.case_client_access a where a.case_id = documents.case_id and a.contact_id = (select app.contact_id())
                      and a.revoked_at is null and a.can_upload));
create policy staff on app.document_versions
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy client_read on app.document_versions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client'
         and exists (select 1 from app.documents d where d.id = document_versions.document_id));              -- herda a política do documento
create policy client_upload on app.document_versions for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'client' and uploaded_by_actor = 'client'
         and uploaded_by_contact = (select app.contact_id()));

-- (6) Financeiro: escopo de caso + permissão.
do $$
declare t text;
begin
  foreach t in array array['fee_agreements','receivables','payments','expenses'] loop
    execute format($f$create policy fin_select on app.%1$I for select using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
        and app.has_permission('finance.read') and (%2$s))$f$, t,
        case when t = 'payments' then 'true' else 'case_id is null or app.can_access_case(case_id)' end);
    execute format($f$create policy fin_insert on app.%1$I for insert with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system')
        and app.has_permission('finance.write'))$f$, t);
    if t <> 'payments' then
      execute format($f$create policy fin_update on app.%1$I for update using (tenant_id = (select app.tenant_id()) and app.has_permission('finance.write'))
        with check (tenant_id = (select app.tenant_id()) and app.has_permission('finance.write'))$f$, t);
    end if;
  end loop;
end $$;

-- (7) Tenants, perfis, permissões, auditoria, billing, idempotência.
create policy self on app.tenants using (id = (select app.tenant_id())) with check (id = (select app.tenant_id()));
create policy co_members on app.user_profiles for select
  using (user_id = (select nullif(app.jwt_claims() ->> 'sub', '')::uuid) or exists (select 1 from app.memberships m where m.user_id = user_profiles.user_id and m.tenant_id = (select app.tenant_id())));
create policy self_write on app.user_profiles for update using (user_id = (select nullif(app.jwt_claims() ->> 'sub', '')::uuid)) with check (user_id = (select nullif(app.jwt_claims() ->> 'sub', '')::uuid));
create policy tenant_isolation on app.tenant_role_permissions
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy audit_read on audit.events for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.has_permission('audit.read'));
create policy audit_insert on audit.events for insert with check (tenant_id = (select app.tenant_id()));
create policy sealer_read on audit.events for select to audit_sealer using (true);
create policy seals_read on audit.seals for select using (tenant_id = (select app.tenant_id()) and app.has_permission('audit.read'));
create policy sealer_all on audit.seals to audit_sealer using (true) with check (true);

create policy billing_read on billing.subscriptions for select using (tenant_id = (select app.tenant_id()) and app.has_permission('billing.read'));
create policy billing_read on billing.subscription_addons for select using (tenant_id = (select app.tenant_id()) and app.has_permission('billing.read'));
create policy billing_read on billing.invoices for select using (tenant_id = (select app.tenant_id()) and app.has_permission('billing.read'));
create policy billing_read on billing.invoice_lines for select using (tenant_id = (select app.tenant_id()) and app.has_permission('billing.read'));
create policy billing_read on billing.setup_orders for select using (tenant_id = (select app.tenant_id()) and app.has_permission('billing.read'));
create policy usage_rw on billing.usage_events using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy usage_rw on billing.usage_counters using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));
create policy tenant_isolation on ops.idempotency_keys using (tenant_id = (select app.tenant_id())) with check (tenant_id = (select app.tenant_id()));

-- ===================== Privilégios (menor privilégio por papel) =====================
revoke all on schema app, billing, ops, audit from public;
revoke all on all tables in schema app, billing, ops, audit from public;
revoke all on all functions in schema app, billing, ops, audit from public;
grant usage on schema app, billing, ops, audit to app_backend, app_worker;
grant usage on schema audit to audit_sealer;
grant usage on schema app, ops, audit to app_purge_owner;

-- Backend (NestJS): leitura geral e escrita, sem DELETE (exclusão lógica) salvo tabelas efêmeras.
grant select, insert, update on all tables in schema app, billing to app_backend;
revoke insert, update, delete on app.permissions, app.default_role_permissions, billing.plans, billing.plan_prices from app_backend;
grant select on app.permissions, app.default_role_permissions, billing.plans, billing.plan_prices to app_backend, app_worker;
grant delete on app.tasks, app.task_comments, app.calendar_events, app.calendar_event_attendees, app.notifications, app.draft_working_copies,
      app.template_variables, app.workflow_template_steps, app.checklist_template_items, app.deadline_reminders to app_backend;
revoke insert, update on billing.subscriptions, billing.subscription_addons, billing.invoices, billing.invoice_lines, billing.setup_orders, billing.usage_events, billing.usage_counters from app_backend;
grant select on billing.subscriptions, billing.subscription_addons, billing.invoices, billing.invoice_lines, billing.setup_orders to app_backend;
grant select, insert on billing.usage_events to app_backend, app_worker;
grant select, insert, update on billing.usage_counters to app_backend, app_worker;
grant select, insert, update, delete on ops.idempotency_keys to app_backend;
grant select, insert on audit.events to app_backend, app_worker;
grant select on audit.seals to app_backend;
grant usage on all sequences in schema app, billing, audit to app_backend, app_worker;
grant execute on all functions in schema app to app_backend, app_worker, app_purge_owner;
grant execute on function ops.emit_event(text, uuid, text, jsonb, smallint) to app_backend, app_worker;
grant execute on function audit.log(text, text, uuid, uuid, jsonb), audit.capture() to app_backend, app_worker;
grant execute on function billing.consume(uuid, billing.usage_metric, bigint, text, text, uuid), billing.quota_for(uuid, billing.usage_metric, date) to app_backend, app_worker;
grant execute on function audit.seal_tenant(uuid), audit.verify_tenant(uuid) to audit_sealer;

-- Worker (OCR/IA/renderização/cron): escreve apenas o que o pipeline produz. NÃO recebe privilégios sobre
-- approvals, exports, procedural_deadlines nem sobre colunas de decisão humana (Trava técnica nº 1/2).
grant select on all tables in schema app to app_worker;
grant insert on app.ai_runs, app.document_pages, app.document_page_texts, app.document_chunks, app.document_classifications, app.document_processing_jobs,
      app.document_versions, app.documents, app.extracted_facts, app.citations, app.case_summaries, app.case_summary_items, app.draft_versions, app.draft_version_fields,
      app.draft_version_references, app.draft_version_artifacts, app.draft_version_events, app.review_findings, app.internal_deadlines, app.procedural_deadline_suggestions,
      app.tasks, app.notifications, app.outbound_messages, app.message_status_events, app.inbound_messages, app.deadline_reminders, app.case_readiness,
      app.case_readiness_history, app.kpi_snapshots, app.case_stage_events, app.document_request_items, app.case_updates to app_worker;
grant update on app.ai_runs, app.document_pages, app.document_page_texts, app.document_classifications, app.document_processing_jobs, app.extracted_facts, app.internal_deadlines,
      app.deadline_reminders, app.outbound_messages, app.inbound_messages, app.case_readiness, app.document_request_items, app.case_workflow_steps, app.tasks,
      app.whatsapp_templates, app.contact_channels to app_worker;
grant update (scan_status, page_count, updated_at) on app.document_versions to app_worker;
grant update (review_state, state_changed_at) on app.draft_versions to app_worker;
grant update (stage, ai_classification, updated_at, row_version) on app.cases to app_worker;
grant update (status, instruction_text, instruction_source, instruction_ai_run_id, updated_at, row_version) on app.document_requests to app_worker;
grant insert on audit.events to app_worker;

-- Purge legal: único caminho de DELETE físico (ver app.legal_purge_case).
grant select on all tables in schema app to app_purge_owner;
grant delete on app.cases to app_purge_owner;
grant insert on audit.events to app_purge_owner;
grant usage on all sequences in schema audit to app_purge_owner;
grant execute on function ops.emit_event(text, uuid, text, jsonb, smallint) to app_purge_owner;
grant execute on function app.begin_request(uuid, uuid, text, text, text, uuid, uuid, uuid, inet) to app_backend, app_worker;
grant select on all tables in schema audit to audit_sealer;
grant insert, update on audit.seals to audit_sealer;
grant execute on function audit.row_digest(audit.events) to audit_sealer, app_backend, app_worker, app_purge_owner;
-- Funções-chave só para o backend (o worker nem as enxerga):
revoke execute on function app.approve_draft_version(uuid, bytea, uuid[], jsonb), app.reject_draft_version(uuid, app.approval_decision, text),
      app.decide_document_version(uuid, app.approval_decision, text), app.mark_case_filed(uuid) from app_worker;

-- ===================== Purge legal controlado =====================
create function app.legal_purge_case(p_case uuid, p_reason text, p_authorization_ref text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_tenant uuid := app.tenant_id();
begin
  perform app.assert_human_staff();
  if app.ctx_role() <> 'owner' or not app.has_permission('case.purge') then
    raise exception 'purge exige papel owner e permissão case.purge' using errcode = 'P0403';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 or length(btrim(coalesce(p_authorization_ref, ''))) < 3 then
    raise exception 'purge exige motivo e referência de autorização' using errcode = '23514';
  end if;
  if exists (select 1 from app.documents where case_id = p_case and legal_hold) then
    raise exception 'caso possui documento sob guarda legal (legal_hold)' using errcode = '55000';
  end if;
  insert into audit.events (tenant_id, actor_type, actor_user_id, actor_membership_id, action, entity_type, entity_id, case_id, metadata)
  values (v_tenant, 'user', nullif(app.ctx('user_id'), '')::uuid, app.membership_id(), 'case.purge', 'cases', p_case, p_case,
          jsonb_build_object('reason', p_reason, 'authorization_ref', p_authorization_ref));
  perform set_config('app.purge_in_progress', 'on', true);
  delete from app.cases where id = p_case and tenant_id = v_tenant;     -- cascata remove todo o conteúdo do caso
  perform set_config('app.purge_in_progress', 'off', true);
  -- Objetos do Storage em /{tenant_id}/{case_id}/ são removidos pelo worker a partir do evento case.purged.
  perform ops.emit_event('case', p_case, 'case.purged', jsonb_build_object('caseId', p_case));
end $$;
alter function app.legal_purge_case(uuid, text, text) owner to app_purge_owner;
revoke execute on function app.legal_purge_case(uuid, text, text) from public, app_worker;
grant execute on function app.legal_purge_case(uuid, text, text) to app_backend;

-- ===================== Seeds: catálogo de permissões e matriz padrão =====================
insert into app.permissions (code, description, is_sensitive) values
 ('tenant.manage','Configurar escritório, identidade visual e onboarding',false),
 ('member.read','Listar usuários',false), ('member.manage','Convidar, alterar papel e suspender usuários',true),
 ('permission.manage','Editar matriz de permissões do escritório',true),
 ('client.read','Ver clientes',false), ('client.write','Criar/editar clientes e contatos',false),
 ('case.read','Ver casos no escopo',false), ('case.create','Criar casos',false), ('case.update','Editar casos',false),
 ('case.assign','Atribuir/redistribuir responsável e membros do caso',false),
 ('case.classification.confirm','Confirmar classificação sugerida pela IA',true),
 ('case.mark_filed','Marcar caso como protocolado (ato manual)',true), ('case.purge','Excluir caso definitivamente (LGPD)',true),
 ('party.write','Gerir partes do caso',false), ('task.write','Criar/editar tarefas',false), ('task.read_all','Ver tarefas de toda a equipe',false),
 ('deadline.internal.write','Gerir prazos internos',false),
 ('procedural_deadline.write','Cadastrar prazos processuais',true), ('procedural_deadline.confirm','Confirmar prazos processuais',true),
 ('document.read','Ver documentos',false), ('document.upload','Enviar documentos',false), ('document.download','Baixar documentos',true),
 ('document.validate','Aprovar/rejeitar documentos recebidos',true), ('request.write','Criar e enviar solicitações documentais',false),
 ('ai.run','Acionar IA (classificação, extração, resumo, minuta)',false), ('fact.review','Confirmar/corrigir fatos extraídos',true),
 ('template.manage','Gerir biblioteca de modelos',false), ('template.homologate','Homologar versões de modelo',true),
 ('draft.create','Criar minutas',false), ('draft.edit','Editar minutas',false), ('draft.approve','Aprovar/rejeitar minutas',true),
 ('export.create','Exportar minuta aprovada',true), ('finding.resolve','Tratar achados do revisor',false),
 ('workflow.manage','Gerir fluxos jurídicos',false), ('workflow.step.approve','Aprovar etapas que exigem aprovação formal',true),
 ('audit.read','Consultar trilha de auditoria',true), ('indicator.read','Ver indicadores',false),
 ('whatsapp.manage','Conectar conta e gerir templates WhatsApp',false), ('message.send','Disparar mensagens ao cliente',false),
 ('consent.write','Registrar consentimentos',false), ('finance.read','Ver financeiro',true), ('finance.write','Lançar financeiro',true),
 ('billing.read','Ver plano, uso e faturas',false), ('billing.manage','Gerir assinatura',true),
 ('apikey.manage','Gerir chaves de API',true), ('webhook.manage','Gerir webhooks de saída',false), ('support.grant','Conceder acesso ao suporte da plataforma',true);

insert into app.default_role_permissions (role, permission_code)
select r::app.member_role, p from (values
  ('owner', array(select code from app.permissions)),
  ('admin', array(select code from app.permissions where code not in ('draft.approve','export.create','procedural_deadline.confirm','document.validate','case.purge','fact.review','workflow.step.approve','case.mark_filed','case.classification.confirm'))),
  ('lawyer', array['client.read','client.write','case.read','case.create','case.update','case.assign','case.classification.confirm','case.mark_filed','party.write','task.write','task.read_all',
                   'deadline.internal.write','procedural_deadline.write','procedural_deadline.confirm','document.read','document.upload','document.download','document.validate',
                   'request.write','ai.run','fact.review','draft.create','draft.edit','draft.approve','export.create','finding.resolve','workflow.step.approve','indicator.read',
                   'message.send','consent.write','member.read']),
  ('paralegal', array['client.read','client.write','case.read','case.create','case.update','party.write','task.write','deadline.internal.write','document.read','document.upload',
                      'document.download','request.write','ai.run','draft.create','draft.edit','message.send','consent.write','member.read']),
  ('finance', array['client.read','case.read','finance.read','finance.write','billing.read','member.read']),
  ('viewer', array['client.read','case.read','document.read','indicator.read','member.read'])
) as t(r, perms), unnest(perms) as p
on conflict do nothing;
```
## 7. Isolamento, RLS e autorização no banco

### 7.1 Contexto de requisição

O banco não conhece "usuário logado" por si; recebe o contexto da aplicação. Dois canais, nunca misturados:

| Canal | Quem usa | Fonte de verdade | Confiável quando |
|---|---|---|---|
| GUCs `app.*` por transação | NestJS e workers (`app_backend`, `app_worker`) | `app.begin_request(...)` | O login de conexão (`session_user`) é membro de `app_backend` ou `app_worker` (`app.is_server_session()`) |
| Claims do JWT em `request.jwt.claims` → `app_metadata` | Sessões Realtime ou Data API (`authenticator`/`authenticated`) | Token assinado pelo Auth | O claim está em `app_metadata` (gravável só pelo servidor). `user_metadata`, editável pelo usuário, **nunca** é lido |

Consequência testada (TST-DAT-008): numa sessão `authenticated`, gravar `app.tenant_id` por `set_config` não concede acesso; `user_metadata` forjado também não. VERIFICAR: o nome exato do GUC de claims no projeto Supabase e o mecanismo para injetar `tenant_id`, `membership_id`, `member_role` e `actor_kind` no `app_metadata` (Custom Access Token Hook ou equivalente) — OPEN-DAT-006.

Abertura de transação no NestJS (padrão obrigatório; um *interceptor* o aplica a toda requisição autenticada):

```sql
begin;
select app.begin_request(
  p_tenant     => '<tenant_id do token>',
  p_membership => '<membership_id ou null>',
  p_role       => 'lawyer',
  p_actor_kind => 'staff',          -- staff | client | system
  p_actor_type => 'user',           -- user | client | system | ai | integration
  p_user       => '<auth.users.id>',
  p_contact    => null,
  p_request_id => '<X-Request-Id>',
  p_ip         => '<ip do cliente>');
-- ... comandos da requisição ...
commit;
```

Um *pooler* em modo transação é compatível porque os GUCs são locais à transação (`set_config(..., true)`). VERIFICAR o modo de pool adotado (OPEN-DAT-006).

### 7.2 Famílias de políticas

| Família | Tabelas | Política |
|---|---|---|
| Tenant puro | Tabelas sem `case_id` (clientes, memberships, modelos, WhatsApp, billing de uso...) | `tenant_id = tenant_id()` e `actor_kind in ('staff','system')` |
| Escopo de caso | Tabelas com `case_id` (documentos, fatos, citações, minutas, tarefas, prazos...) | Tenant + `case_id is null or can_access_case(case_id)`; a visibilidade vem da política de `cases` |
| Casos | `app.cases` | `system` vê todo o tenant; `staff` vê se `owner`/`admin`, visibilidade `team`, responsável ou membro ativo; `client` só com `case_client_access` ativo |
| Financeiro | `fee_agreements`, `receivables`, `payments`, `expenses` | Tenant + escopo de caso + `has_permission('finance.read'/'finance.write')` |
| Portal | `client_contacts`, `case_client_access`, `consent_events`, `case_updates`, `document_requests`, `document_request_items`, `documents`, `document_versions` | Políticas adicionais para `actor_kind = 'client'` (leitura própria; envio de documentos em caso autorizado com `can_upload`; consentimento próprio). Itens e versões herdam a política do pedido e do documento |
| Globais | `permissions`, `default_role_permissions`, `billing.plans`, `billing.plan_prices` | Sem RLS; só `SELECT` concedido |
| Auditoria | `audit.events`, `audit.seals` | Leitura por `audit.read`; inserção com `tenant_id` do contexto; papel `audit_sealer` lê tudo |
| Infra | `ops.*` | Sem acesso direto da aplicação; funções `SECURITY DEFINER` de escopo fixo |

### 7.3 Privilégios por papel de banco

| Papel | Pode | Não pode (por privilégio) |
|---|---|---|
| `app_backend` (NestJS) | Ler tudo no escopo RLS; inserir/atualizar tabelas de negócio; `DELETE` só em tabelas efêmeras; executar `approve_*`, `decide_*`, `mark_case_filed`, `legal_purge_case` | `DELETE` em `cases`, imutáveis e auditoria; escrever em `billing.subscriptions` e afins; ler `ops.outbox_events` |
| `app_worker` (OCR/IA/render/cron) | Inserir o que o pipeline produz (páginas, texto, chunks, fatos, citações, versões seladas, artefatos, achados, prazos internos, sugestões, tarefas, notificações, mensagens); atualizar colunas operacionais (`scan_status`, `review_state`, `stage`, `ai_classification`) | `INSERT/UPDATE` em `approvals`, `exports`, `procedural_deadlines`; atualizar colunas de decisão humana; executar funções de decisão |
| `audit_sealer` | Ler `audit.*`, gravar `audit.seals`, executar `seal_tenant`/`verify_tenant` | Qualquer outra coisa |
| `app_purge_owner` | Dono de `legal_purge_case`; `DELETE` em `cases` | Executar fora da função (o gatilho exige a *flag* de purge e o dono da tabela) |
| `authenticated`/`anon` | Nada nos schemas de negócio (nenhum `GRANT`) | Tudo |

### 7.4 Storage e Realtime

- **Storage:** bucket privado, sem políticas para `anon`/`authenticated` (negação por padrão). Apenas o backend emite URLs assinadas de curta duração, depois de checar permissão e escopo de caso, e registra `document.download`/`document.view` em `audit.log`. O `CHECK` de caminho (`/{tenant_id}/{case_id}/...`) garante a convenção da spec. VERIFICAR: API de URL assinada de upload e política de Storage vigentes (OPEN-DAT-008).
- **Realtime:** publicar apenas `notifications`, `case_readiness`, `document_processing_jobs` e `document_versions` (status). A autorização de canais por tenant e a compatibilidade com RLS forçada precisam de verificação (OPEN-DAT-007).

### 7.5 Desempenho das políticas

- Funções de contexto são `STABLE` e chamadas como `(select app.tenant_id())` para o planejador avaliá-las uma vez por comando (*initplan*).
- Todo índice de acesso por tenant começa por `tenant_id` (ADR-DAT-002).
- `can_access_case` é uma função SQL inlinável (`exists` sobre `app.cases`). Medir com `EXPLAIN (ANALYZE, BUFFERS)` sob carga de 10 mil casos por tenant antes de produção; se necessário, materializar uma coluna `scope_key` em `cases`.

### 7.6 Casos de borda

- **Usuário em dois escritórios:** `memberships` é por tenant; o token carrega um tenant ativo; trocar de tenant exige novo token (`POST /v1/session/switch-tenant`, ver `05`).
- **Revogação:** o token pode estar vivo após suspensão; por isso `approvals_guard` revalida `memberships.status = 'active'` no banco a cada decisão, e a API revalida por requisição.
- **Chave de API:** ator `integration`; nunca decide (ver seção 8).
- **Suporte da plataforma:** acesso só em modo suporte, com `support_access_grants` ativa e `support_grant_id` em todo evento de auditoria (REQ-DAT-029).

## 8. Travas técnicas das regras invioláveis

| Regra do brief | Mecanismo no banco | Camadas | Teste |
|---|---|---|---|
| 1. IA nunca aprova, assina ou protocola | (a) `app_worker` sem `INSERT/UPDATE` em `approvals`/`exports` e sem `EXECUTE` nas funções de decisão; (b) `app.assert_human_staff()` exige `actor_type = 'user'` e `actor_kind = 'staff'` — chaves de API (`integration`), IA, sistema e cliente falham; (c) `decided_by` deve ser o próprio `membership_id` do contexto; (d) estado `approved` de `draft_versions` só é aceito se existir `approvals(decision='approved')` para a versão; (e) `cases.filed_marked_by` e `classification_confirmed_by` exigem contexto humano e autoria própria; (f) nenhuma coluna, tabela ou integração do esquema protocola em tribunal | 5 | TST-DAT-004 |
| 2. Todo dado extraído cita documento e página | `citations` com FK composta `(page_text_id, document_version_id, page_no)`, verificação do trecho por gatilho e *constraint trigger* adiado (`DEFERRABLE INITIALLY DEFERRED`) que reprova no `COMMIT` fato, item de resumo, referência ou achado documental sem citação | 3 | TST-DAT-005 |
| 3. Exportação só após aprovação, idêntica à última aprovada | `exports_guard`: aprovação da própria versão, `drafts.current_approved_version_id` igual à versão, hash do arquivo igual a `artifact_hashes` da aprovação; artefatos imutáveis; aprovação posterior marca a anterior `superseded` | 4 | TST-DAT-004 |
| 4. Prazos internos automatizados; processuais manuais | Tabelas separadas; `app_worker` sem escrita em `procedural_deadlines`; `confirmed_by NOT NULL` com carimbo humano; `counting_notes` obrigatório; lembretes processuais só para a equipe (`CHECK`); IA só em `procedural_deadline_suggestions` ligada a fato citado | 4 | TST-DAT-009 |
| 5. Auditoria e versões imutáveis | Seção 9; `forbid_mutation`/`forbid_column_change` em versões, textos, citações, aprovações, exportações, eventos de estado e consentimentos | 4 | TST-DAT-006 |
| 6. Índice de Preparação por caso | `case_workflow_steps` → gatilho → `case_readiness` e histórico | 2 | TST-DAT-010 |
| 7. Isolamento provado em CI | Varreduras de catálogo (RLS e FKs) e testes comportamentais entre tenants | 3 | TST-DAT-001 a 003 |

Observação de honestidade técnica: um administrador do banco com privilégio de superusuário pode desativar gatilhos. As defesas contra esse cenário são a verificação por selos e a ancoragem externa (seção 9.4), que detectam, mas não impedem.

## 9. Auditoria imutável

### 9.1 O que entra na trilha

| Origem | Mecanismo | Exemplos |
|---|---|---|
| Mudanças de dados críticos | Gatilho `audit.capture()` em 38 tabelas, com lista de colunas PII redigidas por tabela | `cases.update`, `procedural_deadlines.insert`, `approvals.insert`, `exports.insert`, `memberships.update` |
| Ações sem mudança de dado | `audit.log(action, entity_type, entity_id, case_id, metadata)` chamada pela API | `document.download`, `document.view`, `login`, `permission.denied`, `ai.run.requested` |
| Purge | Evento próprio `case.purge`, com motivo e referência de autorização | Seção 13.2 |

A leitura de dados sigilosos é auditada por `audit.log` (a spec exige trilha de visualizações e exportações; o benchmarking registra a leitura auditada como característica de concorrente).

### 9.2 Camadas de imutabilidade

1. **Privilégio:** nenhum papel de aplicação tem `UPDATE`, `DELETE` ou `TRUNCATE` em `audit.events`; só `INSERT` e `SELECT`.
2. **Gatilhos `ENABLE ALWAYS`:** bloqueiam `UPDATE`, `DELETE` e `TRUNCATE` mesmo com `session_replication_role = replica`; clonados em cada partição por `audit.ensure_partitions`.
3. **Particionamento mensal:** a retenção é por `DETACH`/`DROP` de partição inteira, via rotina controlada, nunca por `DELETE`.
4. **Hash por linha:** `row_hash = SHA-256` dos campos canônicos (inclui `before_data`/`after_data`), calculado no `BEFORE INSERT`.
5. **Selos encadeados por tenant:** `audit.seals` guarda o hash do conjunto de linhas de cada intervalo e `chain_hash = SHA-256(chain_hash_anterior ‖ rows_hash ‖ tenant:seal_no)`.
6. **Ancoragem externa:** cada selo é exportado para armazenamento imutável fora do banco; `anchored_at` e `anchor_ref` são preenchidos uma única vez.

### 9.3 Ordenação sem serializar escritas

Cada evento carrega `txid xid8 default pg_current_xact_id()`. O selador só inclui linhas com `txid < pg_snapshot_xmin(pg_current_snapshot())`, ou seja, de transações já terminadas; assim nenhuma linha "chega atrasada" abaixo de um selo. A ordem é `(txid, id)`. Não há *lock* por tenant no caminho de escrita, e a vazão de auditoria não limita a de negócio.

### 9.4 Verificação e adulteração

`audit.verify_tenant(tenant)` recomputa o hash de cada linha, o hash do conjunto de cada selo e o encadeamento. Teste executado (TST-DAT-006): após desativar gatilhos como superusuário e alterar uma linha, a verificação retorna `1 linha(s) com hash divergente`; após remover uma linha, retorna divergência de conjunto ou de hash. A rotina deve rodar periodicamente e a cada exportação de relatório de auditoria. Limitação conhecida: a estabilidade de `jsonb::text` entre versões *major* do Postgres não foi verificada (OPEN-DAT-019); uma migração de versão exige reverificação dos selos antes e depois.

### 9.5 LGPD e imutabilidade

A trilha guarda identificadores (UUIDs) e diferenças de colunas **não PII**. Colunas PII (CPF/CNPJ cifrados, e-mail, telefone, endereço, conteúdo de minuta, valores extraídos) são redigidas na captura. O direito de eliminação é atendido no dado de negócio (purge, seção 13.2) sem reescrever a trilha. VERIFICAR com assessoria jurídica o prazo de guarda da trilha e se a redação atual é suficiente (OPEN-DAT-012).

### 9.6 Leitura da trilha

Leitura exige `audit.read` (por padrão `owner`; o `admin` recebe por matriz do tenant). A consulta à trilha é, ela própria, registrada pela API com `audit.log('audit.read', ...)`.

## 10. Particionamento e escala

| Tabela | Particionar agora? | Justificativa | Critério de revisão |
|---|---|---|---|
| `audit.events` | **Sim**, `RANGE (occurred_at)` mensal + partição `DEFAULT` | Alto volume, só inserção, retenção por partição, consultas quase sempre por janela de tempo | Partição `DEFAULT` com linhas (alarme); partição mensal acima de dezenas de GB |
| `app.document_page_texts` | Não | Texto grande já fica em TOAST; consultas sempre por versão ou página | Tabela acima de dezenas de milhões de linhas ou `VACUUM` lento |
| `app.document_chunks` | Não | Busca vetorial HNSW filtrada por `(tenant_id, case_id)`; particionar por tenant multiplica índices | Ver OPEN-DAT-003: se a busca filtrada degradar, avaliar partição por hash de `tenant_id` |
| `ops.outbox_events` | Não | Tabela de passagem; limpeza periódica de publicados e `autovacuum` ajustado | Atraso de publicação, inchaço > 10% ou retenção maior que a janela de replay |
| `app.outbound_messages`, `app.message_status_events` | Não | Volume proporcional às franquias; índices parciais por status | Mais de dezenas de milhões de linhas |
| `billing.usage_events` | Não | Idempotência exige `UNIQUE (tenant_id, idempotency_key)` global, incompatível com partição por data sem a chave de partição | Se necessário, particionar por mês incluindo o mês na chave de idempotência |
| `ops.webhook_inbox` | Não | `UNIQUE (provider, dedupe_key)` para deduplicar; retenção curta por `DELETE` em lote | Volume que torne o `DELETE` em lote custoso |

Regra geral (ADR-DAT-019): particionar só com evidência de volume ou retenção, porque chaves únicas e FKs exigem a chave de partição.

## 11. Índices e verificação de cobertura

### 11.1 Padrões usados

| Padrão | Uso |
|---|---|
| `(tenant_id, coluna_fk)` | Toda FK composta (REQ-DAT-024) |
| Índice parcial | Filas e pendências: `where status in (...)`, `where revoked_at is null`, `where status = 'open'` |
| `UNIQUE` parcial | "Um ativo por vez": responsável principal, vínculo ativo de membro, aprovação única por versão, assinatura viva por tenant |
| GIN `pg_trgm` sobre `app.norm(nome)` | Busca de clientes e partes (inclui checagem de conflito de interesses) |
| GIN `tsvector` (`portuguese`) | `cases.search_tsv` (coluna gerada) e texto de página corrente |
| HNSW (`vector_cosine_ops`) | `document_chunks.embedding` (OPEN-DAT-003: dimensão e filtro por tenant) |

### 11.2 Consultas de verificação (rodam em CI)

```sql
-- TST-DAT-007: FKs sem índice de abertura (esperado: zero linhas)
with fk as (
  select c.conrelid, c.conname, c.conkey from pg_constraint c join pg_namespace n on n.oid = c.connamespace
   where c.contype = 'f' and n.nspname in ('app','billing','ops','audit'))
select conrelid::regclass::text as tbl, conname from fk
 where not exists (
   select 1 from pg_index i
    where i.indrelid = fk.conrelid and i.indisvalid
      and (string_to_array(i.indkey::text, ' ')::int2[])[1:least(2, array_length(fk.conkey,1))] <@ fk.conkey
      and cardinality((string_to_array(i.indkey::text, ' ')::int2[])[1:least(2, array_length(fk.conkey,1))]) = least(2, array_length(fk.conkey,1)))
 order by 1,2;

-- TST-DAT-001a: tabelas com tenant_id sem RLS forçada ou sem política (esperado: zero linhas)
select n.nspname||'.'||c.relname as sem_rls_ou_politica
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r' and n.nspname in ('app','billing')
   and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
   and (not c.relrowsecurity or not c.relforcerowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid));

-- TST-DAT-001b: tabelas de app sem tenant_id (esperado: exatamente a allowlist global)
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r' and n.nspname = 'app'
   and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
 order by 1;   -- esperado: default_role_permissions, permissions, tenants, user_profiles
```

Nota: o verificador de FK acima exige índice cujas **duas primeiras colunas** (ou a única, se a FK for de uma coluna) estejam entre as da FK. Para FKs com terceira coluna (`case_id`), o índice por `(tenant_id, id_pai)` atende ao acesso por linha-pai; se o *plan* mostrar varredura, estender o índice. A execução local retornou zero linhas.
## 12. Migrações seguras

### 12.1 Princípios (REQ-DAT-025)

1. **Expandir, migrar, contrair.** Nunca renomear ou remover coluna na mesma versão que muda o código. Sequência: (1) adicionar o novo, (2) escrever nos dois, (3) *backfill* em lotes, (4) ler do novo, (5) remover o antigo em migração posterior.
2. **Somente para frente.** Sem `down` em produção; reverter é uma nova migração. Migração destrutiva exige *backup* verificado e aprovação do Arquiteto.
3. **Tempo limitado.** Toda migração abre com `set lock_timeout = '3s'; set statement_timeout = '60s';` e é reexecutável com segurança (retry).
4. **Sem *rewrite* de tabela grande.** Colunas novas com `default` constante são instantâneas nas versões atuais do Postgres; `default` volátil ou mudança de tipo reescrevem a tabela.
5. **Segurança na mesma migração.** Tabela nova nasce com `tenant_id`, `UNIQUE (tenant_id, id)`, FKs compostas, índices de FK, `ENABLE`+`FORCE` RLS, política, grants e gatilho de auditoria se for dado crítico (checklist 12.4).

### 12.2 Receitas

```sql
-- (a) Coluna nova obrigatória, em três passos
alter table app.cases add column risk_note text;                                        -- passo 1: nulo
-- passo 2 (job em lotes, fora da migração): update ... where id in (select id ... limit 1000)
alter table app.cases add constraint cases_risk_note_nn check (risk_note is not null) not valid;
alter table app.cases validate constraint cases_risk_note_nn;                            -- varre sem bloquear escrita
alter table app.cases alter column risk_note set not null;                               -- usa a constraint validada
alter table app.cases drop constraint cases_risk_note_nn;

-- (b) Índice em tabela viva (fora de transação)
create index concurrently if not exists tasks_priority_idx on app.tasks (tenant_id, priority) where status = 'todo';

-- (c) Nova FK sem bloqueio longo
alter table app.tasks add constraint tasks_x_fk foreign key (tenant_id, x_id) references app.x (tenant_id, id) not valid;
alter table app.tasks validate constraint tasks_x_fk;

-- (d) Valor novo em enum: executar em migração própria, antes do código que o usa
alter type app.case_stage add value if not exists 'settlement' after 'professional_review';
-- remover valor de enum NÃO é suportado: criar tipo novo, migrar coluna em lotes e trocar (expandir/contrair)

-- (e) Política RLS: criar a nova antes de remover a antiga, no mesmo commit
create policy case_scope_v2 on app.documents using (...) with check (...);
drop policy case_scope on app.documents;
```

### 12.3 Casos que exigem plano próprio

| Mudança | Risco | Plano |
|---|---|---|
| Trocar dimensão de `embedding` | Reescrita de tabela e do índice HNSW | Nova coluna `embedding_v2`, reindexar em lotes por tenant, `create index concurrently`, trocar a leitura, remover a antiga |
| Alterar fórmula do Índice de Preparação | Histórico incomparável | Incrementar `formula_version`; recalcular por lotes gravando em `case_readiness_history` com `reason = 'formula_vN'` |
| Mudança de colunas imutáveis (ex.: `document_versions.sha256`) | Gatilho bloqueia | Não alterar; criar nova versão. Correção legítima só por rotina de purge com autorização |
| Particionar tabela existente | Bloqueio e chaves únicas | Criar tabela particionada nova, copiar em lotes, trocar por *rename* em janela; revisar PK/UNIQUE |
| Atualizar versão *major* do Postgres | Estabilidade de `jsonb::text` nos hashes de auditoria | Rodar `audit.verify_tenant` antes e depois (OPEN-DAT-019) |
| Habilitar `pg_partman` ou equivalente | Disponibilidade no Supabase | VERIFICAR (OPEN-DAT-017); alternativa: `audit.ensure_partitions` por Cron |

### 12.4 Checklist de revisão de migração

- [ ] `lock_timeout` e `statement_timeout` definidos; sem `ALTER TABLE` que reescreva tabela grande.
- [ ] Índices em tabela existente com `concurrently` (arquivo separado, fora de transação).
- [ ] Tabela nova: `tenant_id`, `unique (tenant_id, id)`, FKs compostas com índice, RLS `enable`+`force`, política nomeada, `grant` mínimo, gatilho de auditoria se crítico.
- [ ] Constraint nova em tabela existente com `not valid` e `validate` posterior.
- [ ] Nenhum `drop` de coluna na mesma versão em que o código deixa de usá-la.
- [ ] Funções `SECURITY DEFINER` com `set search_path` explícito e `revoke execute ... from public`.
- [ ] Testes TST-DAT-001, 002 e 007 verdes no banco migrado e no banco criado do zero (as duas rotas devem produzir o mesmo esquema).
- [ ] Plano de reversão por migração futura descrito no PR.
- [ ] Impacto em `05_api_eventos.md` (DTO, eventos) revisado.

### 12.5 Ferramenta e pipeline

Migrações versionadas em arquivos SQL numerados, aplicadas pela CLI do Supabase em CI e em produção (VERIFICAR o fluxo de migração adotado pelo projeto, OPEN-DAT-002). O pipeline cria um banco vazio, aplica 0001..N, roda os testes da seção 14, e compara o esquema com o de um banco migrado incrementalmente a partir do último release.

## 13. Operação do modelo

### 13.1 Rotinas periódicas

| Rotina | Cadência sugerida (calibrar) | Executor | O que faz |
|---|---|---|---|
| Garantir partições de auditoria | Diária | Cron → `audit.ensure_partitions(3)` | Cria as próximas partições mensais |
| Selar auditoria | Frequente (minutos a horas) | `audit_sealer` por tenant | `audit.seal_tenant`; exporta selo para âncora externa |
| Verificar auditoria | Diária e sob demanda | `audit_sealer` | `audit.verify_tenant`; alerta de divergência |
| Relay do outbox | Contínuo | Worker | `ops.claim_outbox` → fila → marca `published` |
| Varredura de prazos internos | Diária | Cron | Gera `deadline_reminders`; marca `missed`; cria alertas de tarefa atrasada e processo inativo |
| Varredura de solicitações | Diária | Cron | Lembretes de pendência (via portão de mensageria), status `overdue` |
| Expiração de links e idempotência | Horária | Cron | Remove `ops.idempotency_keys` vencidas; revoga links vencidos |
| Limpeza de outbox/inbox | Diária | Cron | Remove eventos publicados e inbox processados fora da janela de replay |
| Snapshot de indicadores | Diária | Cron | Preenche `app.kpi_snapshots` |
| Reconciliação de cotas | Mensal | Cron | Fecha período de `usage_counters`, gera linhas de excedente |

Cada rotina cross-tenant itera por tenant e abre contexto `system` por tenant (ADR-DAT-004).

### 13.2 Retenção, LGPD e purge

| Dado | Regra proposta | Observação |
|---|---|---|
| Documentos e dados de caso | Mantidos enquanto o caso existir e pelo prazo de guarda aplicável | VERIFICAR com o jurídico o prazo de guarda e a base legal (OPEN-DAT-012) |
| Encerramento de relação | Exportação ao escritório e purge por `app.legal_purge_case` | Só `owner`, com motivo e referência; bloqueado se `documents.legal_hold` |
| Objetos de Storage | Removidos pelo worker ao consumir `case.purged`, em `/{tenant_id}/{case_id}/` | O evento sai pelo outbox na mesma transação do purge |
| Trilha de auditoria | Mantida por prazo definido pelo jurídico; sem PII | Retenção por partição |
| Consentimentos | Mantidos enquanto houver relação e pelo prazo de prova | Append-only |
| `ai_runs` | Metadados e manifestos, sem texto enviado | Retenção alinhada à auditoria |

Purge comprovado (TST-DAT-011): o `owner` remove o caso; a cascata elimina documentos, citações, aprovações, exportações e dependentes; o cliente e a trilha são preservados; o `app_backend` não consegue apagar tabela imutável nem ligando a *flag* por conta própria.

### 13.3 Ordem de construção (sem datas)

O esquema completo é aplicado num banco vazio na primeira implantação, pois tabelas vazias têm custo desprezível e evitam retrabalho de FKs e políticas. A **ordem de construção** diz respeito a endpoints, workers e telas:

| Fase | Entrega habilitada | Tabelas principais em uso |
|---|---|---|
| F0 Fundação | Tenants, usuários, papéis, onboarding, clientes, casos, partes, auditoria, outbox, idempotência, CI de isolamento | `tenants`, `memberships`, `permissions*`, `specialties`, `clients*`, `cases`, `case_*`, `audit.*`, `ops.*` |
| F1 Operação documental | Solicitações, portal, upload, WhatsApp, validação humana de documentos | `document_requests*`, `documents*`, `portal_*`, `whatsapp_*`, `outbound_messages`, `consent_events`, `approvals` (documentos) |
| F2 IA documental | OCR, triagem, extração com citação, resumo, índice de preparação | `document_pages`, `document_page_texts`, `document_chunks`, `ai_runs`, `extracted_facts`, `citations`, `case_summaries*`, `case_readiness*` |
| F3 Produção de peças | Modelos `.docx`, minutas, revisor assistivo, aprovação, exportação | `template_*`, `drafts`, `draft_*`, `review_findings`, `approvals`, `exports` |
| F4 Gestão | Prazos, tarefas, agenda, indicadores, fluxos por especialidade | `internal_deadlines`, `procedural_deadlines*`, `tasks*`, `calendar_*`, `workflow_*`, `kpi_*` |
| F5 Negócio | Financeiro dos honorários, billing, cotas, chaves de API, webhooks de saída | `fee_agreements`, `receivables`, `payments`, `expenses`, `time_entries`, `billing.*`, `api_keys`, `webhook_*` |

O Arquiteto pode reordenar as fases sem alterar o DDL.

## 14. Testes em CI e validação executada

### 14.1 Catálogo

| ID | Teste | Tipo |
|---|---|---|
| TST-DAT-001 | RLS forçada e política em toda tabela com `tenant_id`; allowlist de tabelas globais (consultas 11.2) | Catálogo |
| TST-DAT-002 | Inserção com `tenant_id` de outro tenant falha por RLS; FK cruzando tenants falha por constraint | Comportamental |
| TST-DAT-003 | Escopo de caso: paralegal não vê caso restrito sem vínculo; `owner` vê; sem contexto vê zero; tenant B não vê A | Comportamental |
| TST-DAT-004 | Travas de aprovação e exportação (paralegal, worker, chave de API, hash divergente, dupla aprovação, versão antiga, imutabilidade) | Comportamental |
| TST-DAT-005 | Citação: trecho inexistente, página divergente (FK composta), fato sem citação reprovado no `COMMIT` | Comportamental |
| TST-DAT-006 | Auditoria: `UPDATE/DELETE/TRUNCATE` bloqueados, inclusive para superusuário; selo e verificação; adulteração detectada | Comportamental |
| TST-DAT-007 | Cobertura de índices de FK (consulta 11.2) | Catálogo |
| TST-DAT-008 | Contexto: GUC forjado e `user_metadata` forjado não concedem acesso | Comportamental |
| TST-DAT-009 | Prazo processual: worker sem privilégio; confirmação em nome de outro falha; lembrete processual a cliente é rejeitado | Comportamental |
| TST-DAT-010 | Índice de Preparação (fator 0 e 0,5) e etapa com aprovação obrigatória | Comportamental |
| TST-DAT-011 | Purge legal: restrito a `owner`, em cascata, preserva cliente e trilha; backend não burla | Comportamental |
| TST-DAT-012 | Portão de mensageria: sem consentimento, idempotência, limite de frequência | Comportamental |
| TST-DAT-013 | Portal do cliente: vê só caso autorizado; não vê tarefas, fatos, minutas; envio só com `can_upload`; caminho de Storage fora da convenção é rejeitado | Comportamental |
| TST-DAT-014 | Outbox: tenant do evento vem do contexto; backend não lê a tabela; relay reivindica evento | Comportamental |
| TST-DAT-015 | Cotas: consumo idempotente e estouro de franquia | Comportamental |
| TST-DAT-016 | Partição: evento fora das mensais cai na `DEFAULT`; partições criadas | Comportamental |

### 14.2 Resultado da execução local (honesto)

- Ambiente: PostgreSQL 16.15 (pacote Ubuntu), esquema `auth` simulado (`auth.users`, `auth.jwt`), sem a extensão `vector` (coluna e índice HNSW substituídos no teste), sem `pg_cron`, sem Supabase.
- 91 asserções executadas após correções; 0 falhas. Durante a execução foram encontrados e corrigidos: tabelas globais bloqueadas por RLS sem política; funções de contexto sem `EXECUTE` para o worker; `search_path` sem a extensão de criptografia em funções `SECURITY DEFINER`; ordem de exclusão em cascata do purge contra FKs para `ai_runs` (agora `DEFERRABLE INITIALLY DEFERRED`); `current_user` incorreto dentro de funções `SECURITY DEFINER` (agora `session_user`).
- Consultas de cobertura: zero tabelas com `tenant_id` sem RLS forçada e política; zero FKs sem índice de abertura.
- **Não testado:** `pgvector` e HNSW, `pg_cron`, Realtime, Storage, hook de claims do Auth, papéis reais do Supabase (criação de papéis, `GRANT` a `authenticator`), desempenho e *plans* sob carga, concorrência (duas aprovações simultâneas, corrida no portão de mensageria), failover.

### 14.3 Código dos testes

Diretório sugerido `db/tests/`; execução por `psql` ou pgTAP (VERIFICAR a ferramenta de teste de banco adotada, OPEN-DAT-002). Os blocos abaixo são os usados na validação local.

**Helpers** (`t.expect_fail`, `t.expect_ok`, `t.expect_eq`):

```sql
create schema t;
create function t.expect_fail(p_label text, p_sql text, p_like text default null) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if p_like is null or sqlerrm ilike '%' || p_like || '%' then raise notice 'OK   (falha esperada) %: %', p_label, left(sqlerrm, 100); return;
    else raise notice 'FAIL % -> erro inesperado: %', p_label, sqlerrm; return; end if;
  end;
  raise notice 'FAIL % -> deveria falhar', p_label;
end $$;
create function t.expect_ok(p_label text, p_sql text) returns void language plpgsql as $$
begin execute p_sql; raise notice 'OK   %', p_label;
exception when others then raise notice 'FAIL % -> %', p_label, sqlerrm; end $$;
create function t.expect_eq(p_label text, p_sql text, p_expected text) returns void language plpgsql as $$
declare v text;
begin execute p_sql into v;
  if v is not distinct from p_expected then raise notice 'OK   % = %', p_label, v; else raise notice 'FAIL % = % (esperado %)', p_label, v, p_expected; end if;
exception when others then raise notice 'FAIL % -> %', p_label, sqlerrm; end $$;
grant usage on schema t to app_backend, app_worker, audit_sealer, app_purge_owner;
grant execute on all functions in schema t to app_backend, app_worker, audit_sealer, app_purge_owner;

```

**Massa mínima** (2 tenants; A com owner, advogado e paralegal; B com advogado; casos `team`, `restricted` e de B):

```sql
insert into auth.users (id,email) values ('a0000000-0000-0000-0000-000000000001','owner@a'),('a0000000-0000-0000-0000-000000000002','adv@a'),('a0000000-0000-0000-0000-000000000003','par@a'),('b0000000-0000-0000-0000-000000000001','adv@b');
insert into app.user_profiles (user_id,email,full_name) select id,email,email from auth.users;
insert into app.tenants (id,slug,legal_name,display_name) values ('aaaaaaaa-0000-0000-0000-000000000000','esc-a','A','A'),('bbbbbbbb-0000-0000-0000-000000000000','esc-b','B','B');
insert into app.memberships (id,tenant_id,user_id,role,status,oab_number,oab_uf) values
 ('a1000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','a0000000-0000-0000-0000-000000000001','owner','active','1234','MA'),
 ('a1000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','a0000000-0000-0000-0000-000000000002','lawyer','active','5678','MA'),
 ('a1000000-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000000','a0000000-0000-0000-0000-000000000003','paralegal','active',null,null),
 ('b1000000-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000000','b0000000-0000-0000-0000-000000000001','lawyer','active','9999','MA');
insert into app.clients (id,tenant_id,kind,name) values ('c1000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-000000000000','individual','Maria A'),('c1000000-0000-0000-0000-00000000000b','bbbbbbbb-0000-0000-0000-000000000000','individual','Joao B');
insert into app.cases (id,tenant_id,client_id,code,title,visibility,responsible_membership_id) values
 ('ca000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','c1000000-0000-0000-0000-00000000000a','2026-000001','Caso team','team','a1000000-0000-0000-0000-000000000002'),
 ('ca000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','c1000000-0000-0000-0000-00000000000a','2026-000002','Caso restrito','restricted','a1000000-0000-0000-0000-000000000002'),
 ('cb000000-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000000','c1000000-0000-0000-0000-00000000000b','2026-000001','Caso B','team','b1000000-0000-0000-0000-000000000001');
```

**Massa do cenário documental** (documento, página, texto, execução de IA, modelo, minuta com duas versões em revisão e artefatos):

```sql
-- ===== setup (superusuário) =====
insert into app.documents (id,tenant_id,case_id,title,origin,created_by) values ('d0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','Contrato','staff_upload','a1000000-0000-0000-0000-000000000002');
insert into app.document_versions (id,tenant_id,document_id,case_id,version_no,storage_path,sha256,size_bytes,mime_type,uploaded_by_actor,uploaded_by) values
 ('d1000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','d0000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-000000000001',1,
  'aaaaaaaa-0000-0000-0000-000000000000/ca000000-0000-0000-0000-000000000001/contrato.pdf',digest('pdf','sha256'),100,'application/pdf','user','a1000000-0000-0000-0000-000000000002');
insert into app.document_pages (id,tenant_id,document_version_id,case_id,page_no) values ('d2000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','d1000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-000000000001',3);
insert into app.document_page_texts (id,tenant_id,page_id,document_version_id,case_id,page_no,revision,source,text,text_sha256) values
 ('d3000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','d2000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-000000000001',3,1,'native_pdf','O valor total do contrato é R$ 12.500,00 a vencer em 10/01/2026.',digest('t','sha256'));
insert into app.ai_runs (id,tenant_id,case_id,purpose,status,provider,model,prompt_template,prompt_version,retention_policy,zdr_attested) values ('a2000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','extraction','succeeded','p','m','tpl','1','zdr',true);
insert into app.template_families (id,tenant_id,name,doc_kind) values ('f0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','Contestação','contestacao');
insert into app.template_versions (id,tenant_id,family_id,version_no,storage_path,sha256,size_bytes) values ('f1000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','f0000000-0000-0000-0000-000000000001',1,'aaaaaaaa-0000-0000-0000-000000000000/templates/c1.docx',digest('tpl','sha256'),10);
insert into app.drafts (id,tenant_id,case_id,template_version_id,title) values ('e0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','Contestação X');
insert into app.draft_versions (id,tenant_id,draft_id,case_id,version_no,template_version_id,content,created_by_actor,ai_run_id) values
 ('e1000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','e0000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-000000000001',1,'f1000000-0000-0000-0000-000000000001','{"t":"v1"}','ai','a2000000-0000-0000-0000-000000000001'),
 ('e1000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','e0000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-000000000001',2,'f1000000-0000-0000-0000-000000000001','{"t":"v2"}','ai','a2000000-0000-0000-0000-000000000001');
insert into app.draft_version_artifacts (tenant_id,draft_version_id,case_id,format,storage_path,sha256,size_bytes,renderer,renderer_version)
select 'aaaaaaaa-0000-0000-0000-000000000000', v, 'ca000000-0000-0000-0000-000000000001', f::app.export_format,
       'aaaaaaaa-0000-0000-0000-000000000000/ca000000-0000-0000-0000-000000000001/'||v||'.'||f, digest(v||f,'sha256'), 10, 'r','1'
  from (values ('e1000000-0000-0000-0000-000000000001'::uuid),('e1000000-0000-0000-0000-000000000002'::uuid)) a(v), (values ('docx'),('pdf')) b(f);
update app.draft_versions set review_state='rendering' where id in ('e1000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000002');
update app.draft_versions set review_state='in_review' where id in ('e1000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000002');

```

**Cenário de isolamento** (TST-DAT-002, 003 e 008 em parte):

```sql
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000003','paralegal','staff','user','a0000000-0000-0000-0000-000000000003',null,gen_random_uuid(),'127.0.0.1');
select t.expect_eq('paralegal ve casos (team apenas)', 'select count(*)::text from app.cases', '1');
select t.expect_eq('paralegal ve clientes do tenant A', 'select count(*)::text from app.clients', '1');
select t.expect_fail('INSERT cliente em outro tenant', $$insert into app.clients (tenant_id,kind,name) values ('bbbbbbbb-0000-0000-0000-000000000000','individual','x')$$, 'row-level security');
select t.expect_fail('FK composta impede cliente de outro tenant', $$insert into app.cases (tenant_id,client_id,code,title) values ('aaaaaaaa-0000-0000-0000-000000000000','c1000000-0000-0000-0000-00000000000b','x','x')$$, 'foreign key');
select t.expect_fail('DELETE de caso pelo backend', $$delete from app.cases$$, 'permission denied');
select t.expect_fail('paralegal nao carimba classificacao de outro', $$update app.cases set specialty_id = null, classification_confirmed_by = 'a1000000-0000-0000-0000-000000000002' where code='2026-000001'$$, 'pessoal');
rollback;
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000001','owner','staff','user','a0000000-0000-0000-0000-000000000001',null,gen_random_uuid(),'127.0.0.1');
select t.expect_eq('owner ve 2 casos do tenant A', 'select count(*)::text from app.cases', '2');
rollback;
begin; set local role app_backend;
select t.expect_eq('sem contexto: 0 casos', 'select count(*)::text from app.cases', '0');
rollback;
begin; set local role app_backend;
select app.begin_request('bbbbbbbb-0000-0000-0000-000000000000','b1000000-0000-0000-0000-000000000001','lawyer','staff','user','b0000000-0000-0000-0000-000000000001',null,gen_random_uuid(),'127.0.0.1');
select t.expect_eq('tenant B ve apenas seu caso', 'select count(*)::text from app.cases', '1');
select t.expect_eq('tenant B nao enxerga membership de A', $$select count(*)::text from app.memberships where tenant_id='aaaaaaaa-0000-0000-0000-000000000000'$$, '0');
rollback;
```

**Cenário de citações, aprovação e exportação** (TST-DAT-004 e 005):

```sql
-- ===== Aprovação =====
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000003','paralegal','staff','user','a0000000-0000-0000-0000-000000000003',null,gen_random_uuid(),'10.0.0.1');
select t.expect_fail('paralegal nao aprova minuta', $$select app.approve_draft_version('e1000000-0000-0000-0000-000000000001', (select content_sha256 from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'), '{}', '{}')$$, 'sem permissão');
rollback;
begin; set local role app_worker;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000002','lawyer','system','ai',null,null,gen_random_uuid(),null);
select t.expect_fail('worker/IA nao insere aprovacao (privilegio)', $$insert into app.approvals (tenant_id,case_id,draft_version_id,decision,decided_by) values ('aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','approved','a1000000-0000-0000-0000-000000000002')$$, 'permission denied');
select t.expect_fail('worker nao muda estado para approved', $$update app.draft_versions set review_state='approved' where id='e1000000-0000-0000-0000-000000000001'$$, 'aprovação humana');
select t.expect_fail('worker nao insere prazo processual', $$insert into app.procedural_deadlines (tenant_id,case_id,title,due_date,counting_notes,responsible_membership_id,confirmed_by) values ('aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','x',current_date,'abc','a1000000-0000-0000-0000-000000000002','a1000000-0000-0000-0000-000000000002')$$, 'permission denied');
rollback;
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000002','lawyer','staff','integration','a0000000-0000-0000-0000-000000000002',null,gen_random_uuid(),'10.0.0.1');
select t.expect_fail('chave de API (integration) nao aprova', $$select app.approve_draft_version('e1000000-0000-0000-0000-000000000001', (select content_sha256 from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'), '{}', '{}')$$, 'usuário humano');
rollback;
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000002','lawyer','staff','user','a0000000-0000-0000-0000-000000000002',null,gen_random_uuid(),'10.0.0.1');
select t.expect_fail('hash divergente do selado', $$select app.approve_draft_version('e1000000-0000-0000-0000-000000000001', digest('outro','sha256'), '{}', '{}')$$, 'hash do conteúdo');
select t.expect_fail('exportar sem aprovacao', $$insert into app.exports (tenant_id,case_id,draft_version_id,approval_id,artifact_id,format,sha256,exported_by) select 'aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001',gen_random_uuid(),id,'pdf',sha256,'a1000000-0000-0000-0000-000000000002' from app.draft_version_artifacts where draft_version_id='e1000000-0000-0000-0000-000000000001' and format='pdf'$$, 'aprovação formal');
select app.approve_draft_version('e1000000-0000-0000-0000-000000000001', (select content_sha256 from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'), '{}', '{"aal":"aal1","step_up":true}');
select t.expect_eq('v1 aprovada', $$select review_state::text from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'$$, 'approved');
select t.expect_eq('drafts aponta v1', $$select (current_approved_version_id = 'e1000000-0000-0000-0000-000000000001')::text from app.drafts$$, 'true');
select t.expect_fail('aprovacao dupla da mesma versao', $$select app.approve_draft_version('e1000000-0000-0000-0000-000000000001', (select content_sha256 from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'), '{}', '{}')$$);
select t.expect_fail('aprovacao e imutavel (UPDATE)', $$update app.approvals set reason='x'$$, 'imutável');
select t.expect_fail('aprovacao e imutavel (DELETE)', $$delete from app.approvals$$, 'permission denied');
select t.expect_ok('exportar pdf aprovado', $$insert into app.exports (tenant_id,case_id,draft_version_id,approval_id,artifact_id,format,sha256,exported_by) select 'aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001',(select id from app.approvals limit 1),id,'pdf',sha256,'a1000000-0000-0000-0000-000000000002' from app.draft_version_artifacts where draft_version_id='e1000000-0000-0000-0000-000000000001' and format='pdf'$$);
select t.expect_fail('exportar com hash adulterado', $$insert into app.exports (tenant_id,case_id,draft_version_id,approval_id,artifact_id,format,sha256,exported_by) select 'aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001',(select id from app.approvals limit 1),id,'docx',digest('adulterado','sha256'),'a1000000-0000-0000-0000-000000000002' from app.draft_version_artifacts where draft_version_id='e1000000-0000-0000-0000-000000000001' and format='docx'$$, 'difere do aprovado');
-- aprova v2: v1 vira superseded e deixa de ser exportavel
select app.approve_draft_version('e1000000-0000-0000-0000-000000000002', (select content_sha256 from app.draft_versions where id='e1000000-0000-0000-0000-000000000002'), '{}', '{}');
select t.expect_eq('v1 superseded', $$select review_state::text from app.draft_versions where id='e1000000-0000-0000-0000-000000000001'$$, 'superseded');
select t.expect_fail('exportar versao antiga (nao e a ultima aprovada)', $$insert into app.exports (tenant_id,case_id,draft_version_id,approval_id,artifact_id,format,sha256,exported_by) select 'aaaaaaaa-0000-0000-0000-000000000000','ca000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001',(select id from app.approvals where draft_version_id='e1000000-0000-0000-0000-000000000001'),id,'pdf',sha256,'a1000000-0000-0000-0000-000000000002' from app.draft_version_artifacts where draft_version_id='e1000000-0000-0000-0000-000000000001' and format='pdf'$$, 'última aprovada');
select t.expect_fail('conteudo da versao e imutavel', $$update app.draft_versions set content='{"t":"hack"}' where id='e1000000-0000-0000-0000-000000000002'$$, 'imutável');
commit;

-- ===== Auditoria: leitura, imutabilidade, selo =====
begin; set local role app_backend;
select app.begin_request('aaaaaaaa-0000-0000-0000-000000000000','a1000000-0000-0000-0000-000000000001','owner','staff','user','a0000000-0000-0000-0000-000000000001',null,gen_random_uuid(),'10.0.0.9');
select t.expect_eq('owner le auditoria de aprovacoes', $$select count(*)::text from audit.events where action='approvals.insert'$$, '2');
select t.expect_fail('UPDATE em audit.events', $$update audit.events set action='x.y'$$, 'permission denied');
select t.expect_fail('DELETE em audit.events', $$delete from audit.events$$, 'permission denied');
select t.expect_fail('TRUNCATE em audit.events', $$truncate audit.events$$, 'permission denied');
rollback;
select t.expect_fail('superusuario tambem nao altera audit.events', $$update audit.events set action='x.y'$$, 'imutável');
select t.expect_fail('superusuario nao trunca particao', $$truncate audit.events_default$$, 'imutável');
select t.expect_fail('superusuario nao trunca o pai', $$truncate audit.events$$, 'imutável');
```
## 15. Indicadores administrativos

Todos os indicadores da spec (módulo A) são consultas sobre tabelas operacionais, com `security_invoker` ou função invocadora, portanto respeitam RLS e escopo de caso.

| Indicador da spec | Objeto | Observação |
|---|---|---|
| Processos ativos e novos no período | `app.kpi_overview(p_from, p_to, ...)` → `active_cases`, `new_cases` | Filtros: advogado, especialidade, cliente, faixa de preparação |
| Sem advogado responsável | `kpi_overview` → `unassigned_cases` | `responsible_membership_id is null` |
| Aguardando documentos do cliente | `kpi_overview` → `awaiting_documents` | Etapa `awaiting_documents` |
| Em análise jurídica | `kpi_overview` → `in_legal_analysis` | Etapa `legal_analysis` |
| Minutas aguardando aprovação | `kpi_overview` → `drafts_awaiting_approval` | Versões em `in_review` |
| Tarefas atrasadas por responsável | `app.v_workload_by_member.overdue_tasks` | Por membership |
| Solicitações próximas do vencimento | `kpi_overview` → `requests_near_due` | Janela de 3 dias, parametrizável na evolução |
| Volume distribuído por advogado | `app.v_workload_by_member` | Casos ativos, tarefas abertas e atrasadas |
| Tempo médio entre etapas | `app.v_stage_dwell` | Média por etapa: `select stage, avg(dwell) from app.v_stage_dwell where left_at is not null group by stage` |
| Índice de Preparação | `app.case_readiness`, `app.case_readiness_history` | Fórmula v1 em `app.compute_case_readiness` |
| Séries históricas | `app.kpi_snapshots` | Preenchida por Cron diário |

### 15.1 Índice de Preparação Processual (REQ-DAT-013)

- Fórmula v1: `100 × Σ(peso × progresso) / Σ(peso)`, sobre etapas com `counts_for_readiness`; `completed` = 1, `in_progress` = fator do tenant (`tenants.settings.readiness_in_progress_factor`, padrão 0), `not_started` = 0; `skipped` sai do denominador.
- Recalculado por gatilho a cada mudança de status, peso ou flag de etapa, com linha no histórico.
- Etapas com `requires_approval` só podem ser concluídas com `approval_id` (CHECK), ou seja, após aprovação humana registrada.
- **Inconsistência na spec (OPEN-DAT-001):** o exemplo mostra 75% com duas etapas concluídas, uma em andamento e duas não iniciadas, o que daria 40% com fator 0 e 50% com fator 0,5. É preciso decidir pesos e fator de "em andamento" com a fundadora antes de exibir o número a clientes. O percentual representa só conclusão de etapas internas, nunca mérito jurídico (nota da spec); a interface deve manter esse aviso.

## 16. Rastreabilidade

### 16.1 Spec → modelo

| Seção da spec | Objetos |
|---|---|
| 2.A Painel administrativo | `memberships`, `tenant_role_permissions`, `cases`, `case_responsible_history`, `kpi_*`, `audit.*`, `specialties`, `template_families` |
| 2.B Painel do advogado, workspace único | `cases` e filhas; `tasks`, `calendar_events`, `v_agenda`, `drafts`, `approvals` |
| 2.C Portal do cliente | `portal_identities`, `portal_links`, `case_client_access`, `case_updates`, `document_requests*`, `notifications`, políticas `client_*` |
| Fluxo de solicitação documental (passos 1–6) | `document_requests` (instrução humana ou IA aprovada), `outbound_messages`, `documents*`, `document_processing_jobs`, `document_classifications`, `approvals` (documento) |
| 2.D.1 Classificação híbrida | `cases.ai_classification` (sugestão) e colunas oficiais com confirmação; `document_classifications` |
| 2.D.2 Análise com fonte | `document_pages`, `document_page_texts`, `extracted_facts`, `citations` |
| 2.D.3 Resumo processual | `case_summaries`, `case_summary_items` |
| 2.D.5 Revisor assistivo | `review_findings` (+ `citations` para divergência documental) |
| 3.1 Biblioteca de modelos | `template_families`, `template_versions`, `template_variables` |
| 3.2 Produção assistida | `drafts`, `draft_working_copies`, `draft_versions`, `draft_version_fields`, `draft_version_references`, `draft_version_artifacts` |
| 3.3 Governança documental | `approvals`, `exports`, `draft_version_events`, travas da seção 8 |
| 4. Motor de automação | `ops.outbox_events`, `document_processing_jobs`, `deadline_reminders`, `internal_deadlines`, Cron (13.1) |
| 4.3 WhatsApp oficial | `whatsapp_accounts`, `whatsapp_templates`, `outbound_messages`, `message_status_events`, `inbound_messages`, `consent_events`, `messaging_gate` |
| 5.1 Onboarding guiado | `app.onboarding_steps`, `billing.setup_orders` |
| 5.2 Fluxos configuráveis | `workflow_templates`, `workflow_template_steps`, `checklist_template_items`, `case_workflow_steps` |
| 6. Modelo comercial | `billing.plans`, `plan_prices`, `subscriptions`, `subscription_addons`, `usage_*`, `invoices*`, `setup_orders` |
| 7.2 RLS, Storage, IA sem retenção | Seções 7 e 9; `ai_runs.zdr_attested`; `CHECK` de caminho de Storage |

### 16.2 Diferenciais do benchmarking → modelo

| Diferencial (ranking) | Sustentação no modelo |
|---|---|
| 1. Governança com aprovação humana registrada | `approvals` append-only com hashes, autenticação e IP; trava técnica em cinco camadas; auditoria verificável. O benchmarking não encontrou trava técnica descrita em nenhum concorrente (ausência de evidência, não prova de inexistência) |
| 2. Rastreabilidade por página e revisor assistivo | `citations` com FK composta documento+página e trecho verificado; `review_findings` com citação obrigatória em divergência documental |
| 3. Implantação assistida regional | `billing.setup_orders`, `onboarding_steps`; modalidades `assisted_onboarding`/`premium_setup`/`self_service` |
| 4. Índice de preparação e gestão de equipe | `case_readiness*`, `v_workload_by_member`, `v_stage_dwell` |
| 5. Minuta no `.docx` do escritório | `template_versions` (arquivo original imutável), `parse_report`, artefatos renderizados com hash; H1 ainda por validar |
| Recomendação OAB 01/2024 (conferir texto oficial) | Supervisão humana registrada (`approvals`), política de dados (`ai_runs`), ciência ao cliente do uso de IA (`consent_events.purpose = 'ai_use_disclosure'`, com `text_version`). Não citar itens como literais antes de conferir o PDF oficial (OPEN-DAT-010) |

## 17. Pendências de verificação

| ID | VERIFICAR | Impacto se divergir |
|---|---|---|
| OPEN-DAT-001 | Fórmula do Índice de Preparação: pesos e fator de "em andamento"; o exemplo da spec (75%) não bate com as etapas listadas | Número exibido ao cliente incoerente; muda só a função `compute_case_readiness` e `formula_version` |
| OPEN-DAT-002 | Versão efetiva do PostgreSQL no Supabase (o DDL usa `ON DELETE SET NULL (coluna)` e `security_invoker`, que exigem PG15 ou superior; `uuidv7` nativo exigiria versão mais nova); fluxo de migração e ferramenta de teste de banco | Ajustes de sintaxe e ADR-DAT-018 |
| OPEN-DAT-003 | `pgvector`: dimensão do embedding (provisória 1024), comportamento de HNSW com filtro por `(tenant_id, case_id)`, varredura iterativa e estratégia de partição | Qualidade e latência da busca por trecho |
| OPEN-DAT-004 | Supabase Queues: semântica, limites e integração com o relay do outbox (D5) | Troca do relay; esquema intacto |
| OPEN-DAT-005 | Como criar papéis (`app_backend`, `app_worker`, `audit_sealer`, `app_purge_owner`), transferir propriedade de funções e criar gatilhos de evento no Supabase sem superusuário | Ajuste do *runbook* de provisionamento |
| OPEN-DAT-006 | Schemas expostos na Data API; nome do GUC de claims; *hook* de claims para `app_metadata`; modo de *pool* com `set_config` local | Mecanismo de contexto (7.1) |
| OPEN-DAT-007 | Realtime: autorização de canais por tenant e compatibilidade com RLS forçada | Quais tabelas publicar |
| OPEN-DAT-008 | Storage: política padrão, URL assinada de upload e download, e provedor de armazenamento imutável (WORM) para ancorar selos de auditoria | Âncora externa dos selos |
| OPEN-DAT-009 | Meta Cloud API: valores atuais de status de template e de mensagem, categorias, regras da janela de 24 h, campos do webhook e limites de envio | Enumerações e `messaging_gate` |
| OPEN-DAT-010 | Texto oficial da Recomendação OAB 01/2024 (itens sobre ciência e consentimento do cliente) | Conteúdo de `consent_events` e do termo |
| OPEN-DAT-011 | Texto e status (ad referendum) da Resolução OAB-RJ 616/2026 e possível posição do Conselho; desenho de preço fixo (REQ-DAT-030) | Estrutura de cobrança |
| OPEN-DAT-012 | Prazos de guarda de documentos e da trilha de auditoria; base legal do purge | Retenção e rotinas (13.2) |
| OPEN-DAT-013 | Contrato de retenção zero com cada provedor (H3) | Barreira `zdr_attested` |
| OPEN-DAT-014 | Cofre e gestão de chaves para cifra de envelope e segredos do WhatsApp | Colunas `*_ciphertext` e `*_secret_ref` |
| OPEN-DAT-015 | Algoritmo do dígito verificador do número CNJ e tratamento de casos sem número | Validação na aplicação |
| OPEN-DAT-016 | Gateway de cobrança do SaaS e dos honorários (a spec não define) | Colunas `provider_*` |
| OPEN-DAT-017 | Disponibilidade de `pg_partman` e `pg_cron` | Gestão de partições e agenda |
| OPEN-DAT-018 | Ferramenta de varredura de malware em uploads | Quem muda `scan_status` |
| OPEN-DAT-019 | Estabilidade da representação textual de `jsonb` entre versões *major* (hashes de auditoria) | Reverificação de selos em atualização |
| OPEN-DAT-020 | Sintaxe de variáveis nos `.docx` e fidelidade de preenchimento (H1) | Estrutura de `template_variables` e `parse_report` |
| OPEN-DAT-021 | Claims de nível de autenticação e reautenticação do Supabase Auth para registrar em `approvals.auth_context` | Conteúdo do contexto |
| OPEN-DAT-022 | Política para aprovar minuta com variáveis em branco (hoje: bloqueado) | `approvals_guard` |
| OPEN-DAT-023 | Franquia de WhatsApp por plano: a spec lista disparos como franquia mas não define quantidade | `billing.plans.whatsapp_messages_per_month` |
| OPEN-DAT-024 | Contagem automática de prazos processuais (feriados, suspensões) e integração com tribunais/DJEN: fora do modelo por decisão de produto; exige decisão jurídica | Se adotada, entra como **sugestão** (ADR-DAT-007), nunca como prazo confirmado |
| OPEN-DAT-025 | Fatos de mercado do benchmarking que embasam diferenciais (evidência de página pública de fornecedor, não verificada por terceiros) | Peso comercial, não técnico |

## Apêndice A. Dicionário de tabelas

Legenda de mutabilidade: **M** mutável (com `row_version`), **A** append-only/imutável (gatilho), **C** colunas protegidas (restante mutável), **G** global (sem `tenant_id`).

| Módulo | Tabelas |
|---|---|
| Tenancy e identidade | `tenants` M, `user_profiles` G, `memberships` M, `permissions` G, `default_role_permissions` G, `tenant_role_permissions`, `specialties` M, `support_access_grants`, `api_keys`, `onboarding_steps` |
| Clientes e consentimento | `clients` M, `client_contacts` M, `contact_channels`, `consent_events` A, `portal_identities`, `portal_links`, `parties` M |
| Casos | `cases` M, `proceedings` M, `case_members`, `case_parties`, `case_client_access`, `case_updates`, `case_stage_events` A, `case_responsible_history` A, `tenant_counters` |
| Fluxos e preparação | `workflow_templates`, `workflow_template_steps`, `checklist_template_items`, `case_workflow_steps` M, `case_readiness`, `case_readiness_history` A |
| Tarefas, agenda, prazos | `tasks` M, `task_comments`, `calendar_events` M, `calendar_event_attendees`, `internal_deadlines` M, `procedural_deadlines` M, `procedural_deadline_suggestions`, `deadline_reminders`, `notifications` |
| Documentos | `documents` M, `document_versions` C, `document_pages`, `document_page_texts` C, `document_chunks`, `document_classifications`, `document_processing_jobs`, `document_requests` M, `document_request_items` M |
| IA e extração | `ai_runs`, `extracted_facts` M, `citations` A, `case_summaries`, `case_summary_items` A |
| Modelos e minutas | `template_families` M, `template_versions` C, `template_variables`, `drafts` M, `draft_working_copies` M, `draft_versions` C, `draft_version_fields` A, `draft_version_references` A, `draft_version_artifacts` A, `draft_version_events` A, `review_findings` M |
| Governança | `approvals` A, `exports` A, `audit.events` A, `audit.seals` A |
| Comunicação | `whatsapp_accounts` M, `whatsapp_templates` M, `outbound_messages`, `message_status_events` A, `inbound_messages` |
| Financeiro | `fee_agreements` M, `receivables` M, `payments` A, `expenses` M, `time_entries` M |
| Indicadores | `kpi_snapshots`, views `v_agenda`, `v_workload_by_member`, `v_stage_dwell`, `consent_current`, função `kpi_overview` |
| Billing | `billing.plans` G, `plan_prices` G, `subscriptions` M, `subscription_addons`, `usage_events`, `usage_counters`, `invoices`, `invoice_lines`, `setup_orders` M |
| Integrações | `webhook_endpoints`, `webhook_deliveries` |
| Infra (`ops`) | `outbox_events`, `processed_events`, `dead_letters`, `idempotency_keys`, `webhook_inbox`, `rate_limit_windows` (UNLOGGED) |
