# 05 — API REST e Catálogo de Eventos

**Plataforma de Gestão Jurídica Inteligente com IA — SaaS multi-tenant**
Documento do Engenheiro de Dados/Backend. Par de `04_modelo_de_dados.md` (tabelas, RLS, travas); leia antes `00_BRIEF_COMPARTILHADO.md`.

| Item | Valor |
|---|---|
| Estado | Proposta técnica para revisão do Arquiteto (D1–D5) |
| Escopo | Convenções REST, autenticação e autorização, idempotência, paginação, erros, catálogo de endpoints por módulo, eventos de domínio e *outbox*, webhooks do WhatsApp (entrada) e webhooks de saída, limite de taxa |
| Fora do escopo deste documento | Contrato do provedor de IA (D4), desenho de telas, textos dos templates do WhatsApp |
| Convenção de IDs | `REQ-API-nnn` requisito, `ADR-API-nnn` decisão, `EP-<MÓDULO>-nnn` endpoint, `ERR-nnn` código de erro, `EVT-nnn` evento, `AUT-nnn` automação (spec 4.2), `OPEN-API-nnn` pendência de verificação |
| Regra sobre terceiros | Nada aqui afirma comportamento de API de terceiros sem fonte. Tudo que depende da Meta Cloud API, do Supabase (Auth, Storage, Realtime, Queues) ou de provedores de IA vem marcado `VERIFICAR` e listado na seção 16 |

## 1. Premissas e fronteiras (D1)

| Componente | Papel na API | Premissa sobre D1 |
|---|---|---|
| NestJS (`/v1`) | Única porta de escrita de negócio: valida token, aplica RBAC e escopo de caso, abre transação com `app.begin_request`, chama o banco | Se o Arquiteto mover endpoints para Edge Functions, o contrato HTTP abaixo não muda |
| Edge Function de webhook | Recebe `POST /v1/webhooks/whatsapp`, valida assinatura, grava em `ops.webhook_inbox` e responde rápido | Pode ser o próprio NestJS se o Arquiteto preferir (seção 12) |
| Workers | Consomem eventos do *outbox*, executam OCR, IA, renderização e envio; escrevem só o que o pipeline produz (privilégios em `04`, seção 7.3) | Linguagem de worker é indiferente ao contrato |
| Banco | Isolamento por tenant, escopo de caso e travas das regras invioláveis | Defesa em profundidade: o NestJS nega primeiro; o banco nega de novo |

## 2. Convenções REST

| ID | Convenção |
|---|---|
| REQ-API-001 | Base `/v1`, HTTPS obrigatório. Mudança incompatível cria `/v2`; mudanças aditivas (campo novo, endpoint novo, valor novo de enum documentado como extensível) não mudam a versão |
| REQ-API-002 | JSON UTF-8 (`application/json`); erros em `application/problem+json` (seção 7). `PATCH` usa JSON Merge Patch (RFC 7396) com `application/merge-patch+json` |
| REQ-API-003 | Recursos no plural e em minúsculas com hífen (`/document-requests`); IDs são UUID; no máximo dois níveis de aninhamento (`/cases/{caseId}/documents`); ações que não são CRUD são sub-recursos `POST` com verbo (`/draft-versions/{id}/approve`) |
| REQ-API-004 | Campos JSON em `camelCase`; enumerações em `snake_case` minúsculo, iguais às do banco (ADR-API-002) |
| REQ-API-005 | Instantes em ISO 8601 com fuso (`timestamptz` do banco, exibidos em UTC com `Z`); datas de calendário (`dueDate` de prazo processual) em `YYYY-MM-DD`, sem fuso |
| REQ-API-006 | Valores monetários como **string decimal** (`"12500.00"`), nunca número de ponto flutuante |
| REQ-API-007 | O tenant **nunca** vem do caminho, do corpo ou de cabeçalho: é derivado do token. Trocar de tenant usa `POST /v1/session/switch-tenant` |
| REQ-API-008 | Todo recurso mutável expõe `rowVersion` e `ETag` (`W/"<rowVersion>"`); `PATCH`/`PUT`/ações sobre recurso existente exigem `If-Match`; sem ele, `428 precondition_required`; divergente, `412 precondition_failed` |
| REQ-API-009 | Todo pedido aceita e devolve `X-Request-Id` (gera se ausente); o mesmo valor entra em `app.request_id` e em `audit.events.request_id` |
| REQ-API-010 | Resposta de criação: `201` + `Location` + corpo do recurso. Ação assíncrona: `202` + `Location: /v1/operations/{id}` (seção 9) |
| REQ-API-011 | Seleção de campos `?fields=a,b` e expansão `?include=client,responsible` somente de relações documentadas por endpoint; sem expansão ilimitada |
| REQ-API-012 | Filtros por `?filter[campo]=valor` (múltiplos valores separados por vírgula), busca textual `?q=`, ordenação `?sort=-createdAt,id` apenas nos campos listados por endpoint |
| REQ-API-013 | Nenhum endpoint retorna dado de PII em URL (CPF, e-mail e telefone só em corpo ou no corpo de busca `POST /…/search`) para não vazar em logs de acesso |
| REQ-API-014 | Descontinuação anuncia-se com cabeçalho `Sunset` (RFC 8594) e, se adotado, `Deprecation` (VERIFICAR o estágio do padrão, OPEN-API-014), com no mínimo um ciclo de versão de aviso |

## 3. Decisões de projeto da API (ADR)

| ID | Decisão | Motivo |
|---|---|---|
| ADR-API-001 | Token único por requisição (`Authorization: Bearer`), validado no NestJS; o contexto vai ao banco por `app.begin_request` | Mesmo modelo de identidade para o NestJS e para o RLS (04, seção 7.1) |
| ADR-API-002 | Enumerações da API = enumerações do banco; mapeamento 1:1 gerado a partir do catálogo | Evita tradução e divergência |
| ADR-API-003 | Endpoints de decisão humana (`H`) rejeitam chave de API, IA, sistema e cliente **antes** do banco (`403 actor_not_allowed`) e o banco rejeita de novo | Trava técnica da regra 1 em duas camadas |
| ADR-API-004 | O portal do cliente usa sessão de Supabase Auth do contato (`portal_identities`); o resgate do link de WhatsApp é um endpoint próprio que valida o `portal_links` e inicia a sessão | Spec 7.1 cita Magic Links temporários; o mecanismo exato de criar a sessão no servidor é VERIFICAR (OPEN-API-003) |
| ADR-API-005 | Aprovação e exportação exigem *step-up* (reautenticação recente) | O registro de aprovação deve provar presença do profissional; o nível exigido é configurável por tenant |
| ADR-API-006 | Idempotência por `Idempotency-Key` persistida no banco (`ops.idempotency_keys`) | Sem dependência de cache externo (a spec não lista Redis) |
| ADR-API-007 | Paginação por cursor (*keyset*) com ordenação estável; sem `OFFSET` | Desempenho e consistência sob inserções |
| ADR-API-008 | Limites de taxa por classe de endpoint e por chave de identidade, com contadores no banco ou na memória do processo (OPEN-API-009) | A stack não lista cache distribuído |
| ADR-API-009 | Eventos de domínio saem exclusivamente pelo *outbox* transacional; o webhook de saída reaproveita o mesmo envelope | Uma fonte de verdade de eventos |
| ADR-API-010 | Download de documento é sempre por URL assinada de curta duração, emitida depois de checar permissão e escopo e registrada na auditoria | Sigilo profissional e rastreio de acesso |
| ADR-API-011 | Operações de IA são sempre assíncronas (`202`) e retornam um recurso `operation` | Latência e retentativas |
| ADR-API-012 | O cliente do portal só chama a API `/v1/portal/*`; nenhuma rota de equipe aceita sessão de cliente | Separação de superfícies |

## 4. Autenticação

### 4.1 Tipos de credencial

| Credencial | Quem usa | Como chega | Resulta em `actor_type` / `actor_kind` |
|---|---|---|---|
| Sessão de equipe | Advogados, colaboradores, financeiro, administradores | `Authorization: Bearer <JWT do Supabase Auth>` | `user` / `staff` |
| Sessão do portal | Contato do cliente | `Authorization: Bearer <JWT do Supabase Auth do contato>` | `client` / `client` |
| Chave de API | Integrações do escritório | `Authorization: Bearer <chave>`; guardamos só o hash (`api_keys.key_hash`) | `integration` / `staff` (escopos limitados) |
| Serviço interno | Workers e Cron chamando a API interna, se houver | Credencial de serviço, rede privada | `system` ou `ai` / `system` |
| Assinatura de webhook | Meta, para `/v1/webhooks/whatsapp` | Cabeçalho de assinatura sobre o corpo bruto | Sem identidade de usuário; tenant resolvido por `phone_number_id` |

### 4.2 Fluxos

**Equipe.** O front autentica com Supabase Auth (senha ou link, conforme o produto). O NestJS valida a assinatura e a validade do token (VERIFICAR como obter as chaves públicas do projeto, OPEN-API-001), lê `app_metadata.tenant_id`, `membership_id`, `member_role` e `actor_kind` (injetados por *hook* de claims, OPEN-API-002) e **revalida** no banco que a `membership` está `active` antes de decisões. Troca de escritório: `POST /v1/session/switch-tenant` devolve instrução de renovar o token com o novo tenant.

**Portal do cliente.** O cliente recebe pelo WhatsApp um link com token de uso limitado. O front chama `POST /v1/portal/links/redeem` com o token. O backend procura o hash em `portal_links`, verifica validade, usos, bloqueio e revogação, incrementa `used_count` e, em falha, `failed_attempts` (com `locked_until`). Em sucesso inicia a sessão do contato (ADR-API-004). Resposta de falha é sempre genérica (`404 link_invalid`) para não revelar se o link existiu.

**Step-up para decisões.** Endpoints marcados `H` + `S-UP` exigem autenticação recente. Se o token não comprova reautenticação dentro da janela do tenant (padrão proposto: 15 minutos, a calibrar), a API responde `401` com `code: step_up_required` e `WWW-Authenticate: Bearer error="insufficient_user_authentication"`. O cliente refaz a autenticação e repete com a mesma `Idempotency-Key`. Quais claims comprovam o nível e o instante da autenticação é VERIFICAR (OPEN-API-004). O contexto resultante grava-se em `approvals.auth_context`.

**Chaves de API.** Criadas em `POST /v1/api-keys` (permissão `apikey.manage`); o segredo é exibido uma única vez. Cada chave tem escopos (`scopes[]`), expiração e revogação. Chaves **nunca** acessam endpoints `H` nem `/internal`.

### 4.3 Requisitos

| ID | Requisito |
|---|---|
| REQ-API-020 | Token inválido, expirado ou de tenant suspenso: `401 unauthenticated` ou `403 tenant_suspended`, sem corpo detalhado |
| REQ-API-021 | O NestJS valida a assinatura do token localmente (sem chamada de rede por requisição) |
| REQ-API-022 | Sessão do portal só acessa `/v1/portal/*`; sessão de equipe não acessa `/v1/portal/*` |
| REQ-API-023 | Falhas de autenticação e negações de permissão geram `audit.log` (`login.failed`, `permission.denied`) com IP e `X-Request-Id` |
| REQ-API-024 | O resgate de link do portal é limitado por IP e por link, com resposta indistinguível entre link inexistente, expirado e bloqueado |

## 5. Autorização

### 5.1 Modelo em três camadas

1. **Papel e permissão (RBAC).** Cada endpoint declara uma permissão `recurso.ação` (catálogo em `app.permissions`). O papel do membro (`owner`, `admin`, `lawyer`, `paralegal`, `finance`, `viewer`) mapeia para permissões pela matriz padrão, sobrescrita por tenant em `tenant_role_permissions`. Piso técnico: `draft.approve`, `procedural_deadline.confirm` e `document.validate` jamais podem ser concedidas a `paralegal`, `finance` ou `viewer` (CHECK no banco; a API devolve `422 permission_floor_violation`).
2. **Escopo de caso.** Endpoints marcados `S` exigem acesso ao caso. A API consulta o escopo e o banco aplica de novo: `owner` e `admin` veem tudo; os demais veem casos `team`, casos em que são responsáveis e casos em que são membros ativos; o cliente só os autorizados em `case_client_access`.
3. **Tipo de ator.** Endpoints `H` (decisão humana) aceitam apenas `actor_type = user`.

### 5.2 Ordem de avaliação e códigos

| Passo | Falha → resposta |
|---|---|
| Autenticar | `401 unauthenticated` |
| Tenant ativo | `403 tenant_suspended` |
| Tipo de ator permitido pelo endpoint | `403 actor_not_allowed` |
| Permissão do papel | `403 permission_denied` |
| Existência e escopo do recurso | `404 not_found` (não revela existência de caso fora do escopo) |
| *Step-up* (endpoints `S-UP`) | `401 step_up_required` |
| Estado do recurso e invariantes | `409`/`422` conforme seção 7 |

### 5.3 Catálogo de permissões e matriz padrão

A matriz é a das sementes da migração 0011 (`04`, seção 6.11). Quem a muda por tenant é `permission.manage`.

| Permissão | Papéis padrão |
|---|---|
| `tenant.manage` | owner, admin |
| `member.read` | owner, admin, lawyer, paralegal, finance, viewer |
| `member.manage`, `permission.manage` | owner, admin |
| `client.read` | owner, admin, lawyer, paralegal, finance, viewer |
| `client.write` | owner, admin, lawyer, paralegal |
| `case.read` | owner, admin, lawyer, paralegal, finance, viewer |
| `case.create`, `case.update` | owner, admin, lawyer, paralegal |
| `case.assign` | owner, admin, lawyer |
| `case.classification.confirm`, `case.mark_filed` | owner, lawyer |
| `case.purge` | owner |
| `party.write`, `task.write`, `deadline.internal.write`, `request.write`, `ai.run`, `draft.create`, `draft.edit`, `message.send`, `consent.write`, `document.upload`, `document.download` | owner, admin, lawyer, paralegal |
| `task.read_all`, `finding.resolve` | owner, admin, lawyer |
| `procedural_deadline.write` | owner, admin, lawyer |
| `procedural_deadline.confirm`, `document.validate`, `fact.review`, `draft.approve`, `export.create`, `workflow.step.approve` | owner, lawyer |
| `document.read` | owner, admin, lawyer, paralegal, viewer |
| `template.manage`, `template.homologate`, `workflow.manage`, `whatsapp.manage`, `webhook.manage`, `apikey.manage`, `support.grant`, `billing.manage`, `audit.read` | owner, admin |
| `indicator.read` | owner, admin, lawyer, viewer |
| `finance.read`, `finance.write` | owner, admin, finance |
| `billing.read` | owner, admin, finance |

Observação: o papel `admin` não recebe, por padrão, as permissões de decisão profissional (aprovar, validar, confirmar prazo, exportar), coerente com "o advogado executa e valida". O escritório pode concedê-las ao `admin` por matriz, nunca a `paralegal`, `finance` ou `viewer`.

### 5.4 Requisitos

| ID | Requisito |
|---|---|
| REQ-API-030 | Nenhuma decisão de autorização depende de campo enviado pelo cliente (papel, tenant, membership vêm do token e do banco) |
| REQ-API-031 | Endpoints `H` rejeitam `integration`, `ai`, `system` e `client` antes de qualquer acesso a dados (ADR-API-003) |
| REQ-API-032 | Recurso fora do escopo de caso responde `404`, não `403` |
| REQ-API-033 | Leitura de documento e download geram `audit.log` (`document.view`, `document.download`) |
| REQ-API-034 | `owner` é o único papel com `case.purge`; a operação exige corpo de confirmação, motivo e referência de autorização e é `H` |
| REQ-API-035 | Alteração da matriz de permissões gera evento `permission.changed` e auditoria |

## 6. Idempotência (ADR-API-006)

| ID | Regra |
|---|---|
| REQ-API-040 | `Idempotency-Key` (8 a 128 caracteres, UUID recomendado) é **obrigatório** em endpoints marcados `I` (criação com efeito externo, envio de mensagem, decisão, exportação, purge, resgate) e opcional nos demais `POST`. Ausente onde obrigatório: `400 idempotency_key_required` |
| REQ-API-041 | A chave é única por `(tenant, key)`. O servidor guarda `scope` (método + rota normalizada) e o hash SHA-256 do corpo canônico |
| REQ-API-042 | Mesma chave e mesmo pedido: repete a resposta original com `Idempotency-Replayed: true`, inclusive em erro de negócio já concluído |
| REQ-API-043 | Mesma chave com pedido diferente (hash ou escopo): `422 idempotency_key_reused` |
| REQ-API-044 | Mesma chave com o primeiro pedido ainda em execução: `409 idempotency_in_progress` com `Retry-After` |
| REQ-API-045 | Registro nasce `in_progress` com `locked_until`; vira `completed` com `response_status` e `response_body` na mesma transação do efeito; expira em 24 h (padrão proposto) |
| REQ-API-046 | Falha transitória (5xx, timeout antes do commit) não consome a chave: o registro é liberado ou expira por `locked_until` |
| REQ-API-047 | Efeitos externos (envio de WhatsApp, chamada ao provedor de IA) usam chave derivada determinística (`outbound_messages.idempotency_key`, `ai_runs.idempotency_key`, `document_processing_jobs.idempotency_key`), de modo que o reprocesso do worker não duplica |
| REQ-API-048 | Webhooks de entrada deduplicam por `(provider, dedupe_key)` em `ops.webhook_inbox`; consumidores de evento deduplicam por `(consumer, event_id)` em `ops.processed_events` |
| REQ-API-049 | O endpoint de resgate de link do portal é idempotente apenas dentro da mesma sessão; cada resgate efetivo consome um uso de `portal_links` |

Observação de concorrência: duas decisões simultâneas sobre a mesma versão de minuta resultam em uma aprovação e uma resposta `409` (índice único `approvals_one_approved_per_draft_version` e estado `in_review`), mesmo com chaves diferentes. Não foi testada sob concorrência real (ver `04`, seção 14.2).

## 7. Paginação, filtros e ordenação

| ID | Regra |
|---|---|
| REQ-API-050 | Listagens usam cursor opaco: `?limit=25&cursor=<token>`. `limit` padrão 25, máximo 100 (valores iniciais propostos) |
| REQ-API-051 | Resposta: `{ "data": [...], "page": { "nextCursor": "<token>|null", "hasMore": true } }` |
| REQ-API-052 | A ordenação é fixa por endpoint, sempre com desempate por `id` (ex.: `-createdAt,id`); o cursor codifica a chave da última linha. `sort` só aceita os campos documentados |
| REQ-API-053 | Contagem total **não** é devolvida por padrão (custo); `?include=total` está disponível em listagens marcadas e pode ser aproximada |
| REQ-API-054 | Cursor inválido ou de outra ordenação: `400 invalid_cursor` |
| REQ-API-055 | Filtros usam colunas indexadas (`04`, seção 11); filtro não suportado: `400 invalid_filter` |
| REQ-API-056 | Listas de auditoria e de eventos usam janela de tempo obrigatória (`filter[from]`, `filter[to]`) para respeitar a partição mensal |

Exemplo:

```http
GET /v1/cases?filter[status]=active&filter[responsibleId]=<uuid>&filter[readinessMin]=50&sort=-openedAt,id&limit=25
```

```json
{
  "data": [
    { "id": "<uuid>", "code": "<código do caso>", "title": "…", "stage": "awaiting_documents",
      "readiness": { "pct": "50.00", "formulaVersion": 1 }, "rowVersion": 7 }
  ],
  "page": { "nextCursor": "<token opaco>", "hasMore": true }
}
```

## 8. Erros

### 8.1 Formato (RFC 9457, `application/problem+json`)

```json
{
  "type": "https://<domínio-da-api>/problems/validation_failed",
  "title": "Os dados enviados não passaram na validação",
  "status": 422,
  "code": "validation_failed",
  "detail": "2 campos inválidos",
  "instance": "/v1/cases/<uuid>/documents",
  "requestId": "<X-Request-Id>",
  "retryable": false,
  "errors": [
    { "pointer": "/title", "code": "required", "message": "Informe o título" },
    { "pointer": "/docType", "code": "invalid_value", "message": "Tipo documental desconhecido" }
  ]
}
```

| Campo | Regra |
|---|---|
| `type` | URI estável por `code` (documentação pública do erro) |
| `code` | Identificador estável em `snake_case`, base da lógica do cliente (nunca o `title`) |
| `requestId` | Igual a `X-Request-Id`; presente em todo erro |
| `retryable` | Indica se repetir o mesmo pedido pode funcionar |
| `errors[]` | Só em validação; `pointer` é JSON Pointer (RFC 6901) |
| Segurança | Mensagens não expõem SQL, nomes de constraint, stack, existência de recurso fora do escopo, nem se um link do portal existiu |

REQ-API-060: toda resposta de erro segue o formato acima. REQ-API-061: o NestJS traduz erros do banco por `SQLSTATE` e mensagem estruturada conforme a seção 8.3, nunca devolvendo o texto bruto.

### 8.2 Catálogo de códigos

| ID | HTTP | `code` | Significado | Retentar? |
|---|---|---|---|---|
| ERR-001 | 400 | `invalid_request` | Corpo ou parâmetro malformado | Não |
| ERR-002 | 400 | `invalid_cursor` | Cursor inválido | Não |
| ERR-003 | 400 | `invalid_filter` | Filtro ou ordenação não suportados | Não |
| ERR-004 | 400 | `idempotency_key_required` | `Idempotency-Key` ausente em endpoint `I` | Não |
| ERR-005 | 401 | `unauthenticated` | Token ausente, inválido ou expirado | Após renovar |
| ERR-006 | 401 | `step_up_required` | Reautenticação recente necessária | Após reautenticar |
| ERR-007 | 403 | `permission_denied` | Papel sem a permissão do endpoint | Não |
| ERR-008 | 403 | `actor_not_allowed` | Ator não humano ou de outro tipo em endpoint `H` | Não |
| ERR-009 | 403 | `tenant_suspended` | Escritório suspenso ou cancelado | Não |
| ERR-010 | 403 | `approval_requires_oab` | Aprovação de minuta exige inscrição OAB registrada na membership | Não |
| ERR-011 | 404 | `not_found` | Inexistente ou fora do escopo | Não |
| ERR-012 | 404 | `link_invalid` | Link do portal inválido, expirado, bloqueado ou revogado (indistinguíveis) | Não |
| ERR-013 | 409 | `conflict` | Violação de unicidade ou duplicidade | Não |
| ERR-014 | 409 | `invalid_state` | Transição de estado inválida (ex.: versão não está em revisão) | Não |
| ERR-015 | 409 | `immutable_resource` | Tentativa de alterar recurso imutável (versão, aprovação, auditoria) | Não |
| ERR-016 | 409 | `idempotency_in_progress` | Primeiro pedido com a mesma chave ainda em execução | Sim, com `Retry-After` |
| ERR-017 | 409 | `not_latest_approved` | Exportação de versão que não é a última aprovada | Não |
| ERR-018 | 409 | `legal_hold` | Operação bloqueada por guarda legal | Não |
| ERR-019 | 412 | `precondition_failed` | `If-Match` diverge do `rowVersion` | Após reler |
| ERR-020 | 413 | `payload_too_large` | Corpo ou arquivo acima do limite | Não |
| ERR-021 | 415 | `unsupported_media_type` | Tipo de conteúdo não aceito | Não |
| ERR-022 | 422 | `validation_failed` | Campos inválidos (ver `errors[]`) | Não |
| ERR-023 | 422 | `idempotency_key_reused` | Mesma chave com pedido diferente | Não |
| ERR-024 | 422 | `citation_required` | Fato, item ou achado sem documento e página, ou trecho que não confere com a página | Não |
| ERR-025 | 422 | `approval_hash_mismatch` | Hash do conteúdo ou dos artefatos diverge do selado | Após reler |
| ERR-026 | 422 | `unfilled_variables` | Versão com variáveis não preenchidas não pode ser aprovada | Após nova versão |
| ERR-027 | 422 | `critical_findings_open` | Achados críticos do revisor em aberto (política do tenant) | Após tratar |
| ERR-028 | 422 | `permission_floor_violation` | Tentativa de conceder permissão de decisão a papel não habilitado | Não |
| ERR-029 | 422 | `messaging_blocked` | Portão de mensageria recusou (`reason`: `no_consent`, `opted_out`, `quiet_hours`, `frequency_cap`, `template_not_approved`, `account_not_connected`, `no_channel`) | Depende do `reason` |
| ERR-030 | 422 | `upload_invalid` | Arquivo ausente, tamanho ou hash divergente, tipo não permitido, ou varredura de malware positiva | Não |
| ERR-031 | 422 | `classification_unconfirmed` | Ação exige classificação do caso confirmada por advogado | Após confirmar |
| ERR-032 | 402 | `quota_exceeded` | Franquia do plano esgotada (OCR, IA ou mensagens); inclui `metric` e `resetAt` | Após novo período ou pacote |
| ERR-033 | 429 | `rate_limited` | Limite de taxa excedido; `Retry-After` | Sim |
| ERR-034 | 500 | `internal_error` | Falha inesperada | Sim, com recuo |
| ERR-035 | 503 | `ai_unavailable` | Provedor de IA indisponível ou sem atestado de retenção zero | Sim, com recuo |
| ERR-036 | 503 | `service_unavailable` | Dependência indisponível ou manutenção | Sim, com recuo |

### 8.3 Tradução de erros do banco

| `SQLSTATE` / origem | Mensagem estruturada | `code` da API |
|---|---|---|
| `P0403` | `ação reservada a usuário humano` | `actor_not_allowed` |
| `P0403` | `papel ... sem permissão ...` | `permission_denied` |
| `P0403` | `aprovação de minuta exige inscrição OAB` | `approval_requires_oab` |
| `55000` | `... é imutável` | `immutable_resource` |
| `55000` | `versão não está em revisão`, `transição inválida` | `invalid_state` |
| `23514` | `citação inválida` / `sem citação` | `citation_required` |
| `23514` | `hash do conteúdo difere` / `artefatos ... divergente` | `approval_hash_mismatch` |
| `23514` | `variável(is) não preenchida(s)` | `unfilled_variables` |
| `23514` | `achado(s) crítico(s) em aberto` | `critical_findings_open` |
| `23514` | `envio bloqueado pelo portão de mensageria: <reason>` | `messaging_blocked` |
| `23505` | Violação de unicidade | `conflict` |
| `42501` | RLS ou privilégio negado | `not_found` (para leitura) ou `permission_denied` |
| `23503` | FK composta | `validation_failed` (referência inválida ou de outro tenant) |

O NestJS não deve depender do texto da mensagem em produção: a evolução recomendada é o banco emitir `DETAIL` com código estável (ex.: `ERR=approval_hash_mismatch`). Isso exige alterar as `raise exception` do `04`; fica como melhoria (OPEN-API-013).

## 9. Operações assíncronas

Ações pesadas ou dependentes de IA retornam `202 Accepted` e um recurso de operação.

```http
POST /v1/cases/{caseId}/extractions            -> 202, Location: /v1/operations/{operationId}
GET  /v1/operations/{operationId}
```

```json
{
  "id": "<uuid>", "type": "extraction", "status": "running",
  "progress": { "stage": "ocr", "done": 12, "total": 40 },
  "resource": { "type": "case", "id": "<uuid>" },
  "result": null,
  "error": null,
  "links": { "events": "<canal Realtime>" }
}
```

| Status | Significado |
|---|---|
| `queued`, `running` | Em fila ou executando |
| `succeeded` | Concluída; `result` aponta recursos criados |
| `failed` | Falhou; `error` segue o formato de erro |
| `canceled` | Cancelada |

REQ-API-070: o estado da operação é derivado de `document_processing_jobs`, `ai_runs` e `draft_version_events`, não de tabela própria; `operationId` é o `id` do registro raiz (job, run ou versão). REQ-API-071: mudanças de status são publicadas em Realtime (VERIFICAR autorização por tenant, OPEN-API-006), e o cliente deve poder consultar por polling com `Retry-After`.

## 10. Upload e download de arquivos

### 10.1 Upload em duas fases (ADR-API-010)

1. `POST /v1/cases/{caseId}/documents/uploads` com `{ fileName, mimeType, sizeBytes, sha256, requestItemId? }`. O servidor valida tipo e tamanho, checa franquia e devolve `{ uploadId, signedUploadUrl, expiresAt }`. O caminho do objeto é `/{tenantId}/{caseId}/{uploadId}/{nome seguro}`. VERIFICAR o recurso de URL assinada de upload do Supabase Storage (OPEN-API-007).
2. O cliente envia o arquivo direto ao Storage.
3. `POST /v1/documents/uploads/{uploadId}/complete`: o servidor confirma a existência do objeto, tamanho e SHA-256, cria `documents` e `document_versions` (`scan_status = pending`), publica `document_version.uploaded` e responde `201`. Divergência: `422 upload_invalid`.

O portal usa o mesmo fluxo em `/v1/portal/requests/{requestId}/items/{itemId}/uploads` e `/v1/portal/uploads/{uploadId}/complete`, com sessão de cliente e autorização `can_upload`.

Limites de tipo e tamanho são configuração por plano (valores a definir; a spec não os fixa). A varredura de malware precisa de ferramenta (OPEN-API-008) e bloqueia o pipeline enquanto `scan_status = pending`.

### 10.2 Download

`POST /v1/document-versions/{versionId}/download-url` (permissão `document.download`, escopo de caso) devolve `{ url, expiresAt }` de curta duração e registra `document.download` na auditoria. Exportação de minuta usa `POST /v1/drafts/{draftId}/exports` (seção 11, módulo APR), que só entrega artefato aprovado.

## 11. Catálogo de endpoints

Legenda de **Flags**: `S` escopo de caso (404 fora do escopo); `H` decisão humana (apenas `actor_type = user`, ADR-API-003); `U` exige *step-up* (ERR-006); `I` `Idempotency-Key` obrigatório (REQ-API-040); `A` assíncrono (`202` + operação, seção 9). Papéis marcados "qualquer membro ativo" dependem apenas de sessão válida e, quando `S`, do escopo. Os papéis listados vêm da matriz padrão (5.3); o tenant pode ajustá-la, observado o piso técnico. Todos os caminhos são relativos a `https://<domínio-da-api>`. Endpoints com `@staff` aceitam sessão de equipe; `/v1/portal/*` aceita só sessão do portal.

Regras transversais do catálogo: REQ-API-080: a API não expõe `DELETE` físico de recurso de negócio; exclusão é lógica ou, para casos, o expurgo legal `purge`. REQ-API-081: nenhum endpoint altera ou remove registros de auditoria, aprovações, versões seladas, consentimentos ou lançamentos financeiros. REQ-API-082: nenhum endpoint de protocolo em tribunal existe (regra 1; `mark-filed` apenas registra ato do advogado).

### 11.1 AUTH — Sessão e autenticação

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-AUTH-001 | GET | `/v1/session` | qualquer membro ativo | — | — | Contexto da sessão: usuário, tenant, papel, permissões efetivas, plano |
| EP-AUTH-002 | POST | `/v1/session/switch-tenant` | qualquer membro ativo | — | I | Troca de escritório para usuário com mais de uma membership; instrui a renovar o token |
| EP-AUTH-003 | POST | `/v1/session/step-up` | qualquer membro ativo | — | — | Registra reautenticação recente (mecanismo VERIFICAR, OPEN-API-004) |
| EP-AUTH-004 | POST | `/v1/portal/links/redeem` | sem sessão (assinatura/token) | — | I | Resgata o link temporário do portal e inicia a sessão do contato |
| EP-AUTH-005 | POST | `/v1/portal/session/logout` | contato do portal | — | — | Encerra a sessão do portal |

### 11.2 TEN — Escritório (tenant) e configuração

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-TEN-001 | GET | `/v1/tenant` | qualquer membro ativo | — | — | Dados do escritório e configurações |
| EP-TEN-002 | PATCH | `/v1/tenant` | owner, admin | `tenant.manage` | — | Atualiza nome, fuso, política de horário silencioso, janela de step-up, retenção configurável |
| EP-TEN-003 | GET | `/v1/tenant/settings` | owner, admin | `tenant.manage` | — | Configurações avançadas (políticas de achados críticos, canal padrão) |
| EP-TEN-004 | PATCH | `/v1/tenant/settings` | owner, admin | `tenant.manage` | — | Altera configurações; mudança gera auditoria |
| EP-TEN-005 | GET | `/v1/permissions` | owner, admin | `permission.manage` | — | Catálogo de permissões e matriz efetiva por papel |
| EP-TEN-006 | PUT | `/v1/permissions/roles/{role}` | owner, admin | `permission.manage` | — | Substitui a matriz de um papel (piso técnico validado, ERR-028) |

### 11.3 MEM — Membros e papéis

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-MEM-001 | GET | `/v1/members` | owner, admin, lawyer, paralegal, finance, viewer | `member.read` | — | Lista membros (filtros: papel, status) |
| EP-MEM-002 | POST | `/v1/members/invitations` | owner, admin | `member.manage` | I | Convida membro com papel; o papel `owner` só é concedido por `owner` |
| EP-MEM-003 | GET | `/v1/members/{memberId}` | owner, admin, lawyer, paralegal, finance, viewer | `member.read` | — | Detalha membro |
| EP-MEM-004 | PATCH | `/v1/members/{memberId}` | owner, admin | `member.manage` | — | Altera papel, status, número OAB e UF (necessários para aprovar) |
| EP-MEM-005 | DELETE | `/v1/members/{memberId}` | owner, admin | `member.manage` | — | Desativa membro (sem apagar autoria histórica) |
| EP-MEM-006 | POST | `/v1/members/invitations/{token}/accept` | sem sessão (assinatura/token) | — | I | Aceita convite e cria a membership |
| EP-MEM-007 | GET | `/v1/me` | qualquer membro ativo | — | — | Perfil do usuário |
| EP-MEM-008 | PATCH | `/v1/me` | o próprio usuário | — | — | Atualiza dados próprios |

### 11.4 CLI — Clientes

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-CLI-001 | GET | `/v1/clients` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Lista clientes (filtros: status, tipo, responsável; busca `q`) |
| EP-CLI-002 | POST | `/v1/clients` | owner, admin, lawyer, paralegal | `client.write` | I | Cria cliente (PF/PJ); gera `client.created` (AUT-001) |
| EP-CLI-003 | POST | `/v1/clients/search` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Busca por CPF/CNPJ/e-mail/telefone no corpo (REQ-API-013) |
| EP-CLI-004 | GET | `/v1/clients/{clientId}` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Detalha cliente |
| EP-CLI-005 | PATCH | `/v1/clients/{clientId}` | owner, admin, lawyer, paralegal | `client.write` | — | Atualiza dados |
| EP-CLI-006 | DELETE | `/v1/clients/{clientId}` | owner, admin, lawyer, paralegal | `client.write` | — | Arquiva cliente (sem exclusão física; exclusão só pelo purge do caso) |
| EP-CLI-007 | GET | `/v1/clients/{clientId}/contacts` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Lista contatos |
| EP-CLI-008 | POST | `/v1/clients/{clientId}/contacts` | owner, admin, lawyer, paralegal | `client.write` | — | Adiciona contato (WhatsApp, e-mail) |
| EP-CLI-009 | PATCH | `/v1/clients/{clientId}/contacts/{contactId}` | owner, admin, lawyer, paralegal | `client.write` | — | Atualiza contato |
| EP-CLI-010 | GET | `/v1/clients/{clientId}/consents` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Histórico de consentimentos (somente acréscimo) |
| EP-CLI-011 | POST | `/v1/clients/{clientId}/consents` | owner, admin, lawyer, paralegal | `consent.write` | I | Registra consentimento ou revogação (nunca altera registro anterior) |
| EP-CLI-012 | GET | `/v1/clients/{clientId}/cases` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | — | Casos do cliente visíveis ao usuário |

### 11.5 CAS — Casos

Escopo de caso (`S`) vale para todo recurso sob `/cases/{caseId}`.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-CAS-001 | GET | `/v1/cases` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | — | Lista casos no escopo do usuário (filtros: etapa, status, responsável, área, preparação) |
| EP-CAS-002 | POST | `/v1/cases` | owner, admin, lawyer, paralegal | `case.create` | I | Cria caso; gera `case.created` (AUT-002); o criador entra como membro |
| EP-CAS-003 | GET | `/v1/cases/{caseId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Detalha caso, classificação, índice de preparação e pendências |
| EP-CAS-004 | PATCH | `/v1/cases/{caseId}` | owner, admin, lawyer, paralegal | `case.update` | S | Atualiza dados do caso |
| EP-CAS-005 | POST | `/v1/cases/{caseId}/stage-transitions` | owner, admin, lawyer, paralegal | `case.update` | S,I | Transição de etapa do fluxo (regras em `workflow`); algumas exigem decisão humana |
| EP-CAS-006 | PUT | `/v1/cases/{caseId}/classification` | owner, admin, lawyer, paralegal | `case.update` | S | Propõe ou altera classificação (tipo de ação, área); permanece não confirmada |
| EP-CAS-007 | POST | `/v1/cases/{caseId}/classification/confirm` | owner, lawyer | `case.classification.confirm` | S,H,I | Advogado confirma a classificação |
| EP-CAS-008 | POST | `/v1/cases/{caseId}/mark-filed` | owner, lawyer | `case.mark_filed` | S,H,U,I | Registra que o advogado protocolou fora da plataforma (sem integração de protocolo, regra 1) |
| EP-CAS-009 | GET | `/v1/cases/{caseId}/members` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Equipe do caso |
| EP-CAS-010 | PUT | `/v1/cases/{caseId}/members/{memberId}` | owner, admin, lawyer | `case.assign` | S | Inclui ou altera membro do caso e responsável |
| EP-CAS-011 | DELETE | `/v1/cases/{caseId}/members/{memberId}` | owner, admin, lawyer | `case.assign` | S | Remove membro do caso |
| EP-CAS-012 | PATCH | `/v1/cases/{caseId}/visibility` | owner, admin, lawyer | `case.assign` | S | Define visibilidade `team` ou `restricted` |
| EP-CAS-013 | GET | `/v1/cases/{caseId}/readiness` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Índice de Preparação com a fórmula versionada e itens que faltam |
| EP-CAS-014 | GET | `/v1/cases/{caseId}/timeline` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Linha do tempo do caso (eventos de negócio, sem PII bruta) |
| EP-CAS-015 | GET | `/v1/cases/{caseId}/summary` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Painel do caso: pendências, prazos, documentos, minutas |
| EP-CAS-016 | POST | `/v1/cases/{caseId}/purge` | owner | `case.purge` | S,H,U,I | Expurgo legal do caso (confirmação, motivo, referência); bloqueado por `legal_hold` |
| EP-CAS-017 | POST | `/v1/cases/{caseId}/legal-hold` | owner | `case.purge` | S,H | Aplica ou retira guarda legal |

### 11.6 PAR — Partes do caso

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-PAR-001 | GET | `/v1/cases/{caseId}/parties` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Lista partes |
| EP-PAR-002 | POST | `/v1/cases/{caseId}/parties` | owner, admin, lawyer, paralegal | `party.write` | S | Cria parte (autor, réu, terceiro, testemunha) |
| EP-PAR-003 | PATCH | `/v1/cases/{caseId}/parties/{partyId}` | owner, admin, lawyer, paralegal | `party.write` | S | Atualiza parte |
| EP-PAR-004 | DELETE | `/v1/cases/{caseId}/parties/{partyId}` | owner, admin, lawyer, paralegal | `party.write` | S | Remove parte (apenas lógica) |

### 11.7 WFL — Fluxos de trabalho (spec 4.1)

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-WFL-001 | GET | `/v1/workflows` | qualquer membro ativo | — | — | Lista definições de fluxo do tenant |
| EP-WFL-002 | POST | `/v1/workflows` | owner, admin | `workflow.manage` | — | Cria definição de fluxo (etapas, regras de transição) |
| EP-WFL-003 | PATCH | `/v1/workflows/{workflowId}` | owner, admin | `workflow.manage` | — | Atualiza definição (gera nova versão) |
| EP-WFL-004 | POST | `/v1/workflows/{workflowId}/publish` | owner, admin | `workflow.manage` | I | Publica versão da definição |
| EP-WFL-005 | GET | `/v1/cases/{caseId}/workflow` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Estado do fluxo no caso |
| EP-WFL-006 | POST | `/v1/cases/{caseId}/workflow/steps/{stepId}/approve` | owner, lawyer | `workflow.step.approve` | S,H,U,I | Aprovação humana de etapa que exige validação do advogado |
| EP-WFL-007 | POST | `/v1/cases/{caseId}/workflow/steps/{stepId}/reject` | owner, lawyer | `workflow.step.approve` | S,H,I | Rejeita etapa com motivo |

### 11.8 TSK — Tarefas

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-TSK-001 | GET | `/v1/tasks` | qualquer membro ativo | — | — | Minhas tarefas; `task.read_all` amplia o escopo ao tenant dentro dos casos acessíveis |
| EP-TSK-002 | GET | `/v1/cases/{caseId}/tasks` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Tarefas do caso |
| EP-TSK-003 | POST | `/v1/cases/{caseId}/tasks` | owner, admin, lawyer, paralegal | `task.write` | S,I | Cria tarefa (responsável, prazo interno, prioridade) |
| EP-TSK-004 | GET | `/v1/tasks/{taskId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Detalha tarefa (escopo do caso) |
| EP-TSK-005 | PATCH | `/v1/tasks/{taskId}` | owner, admin, lawyer, paralegal | `task.write` | S | Atualiza tarefa |
| EP-TSK-006 | POST | `/v1/tasks/{taskId}/complete` | owner, admin, lawyer, paralegal | `task.write` | S,I | Conclui tarefa |
| EP-TSK-007 | POST | `/v1/tasks/{taskId}/reopen` | owner, admin, lawyer, paralegal | `task.write` | S | Reabre tarefa |
| EP-TSK-008 | DELETE | `/v1/tasks/{taskId}` | owner, admin, lawyer, paralegal | `task.write` | S | Cancela tarefa (lógico) |

### 11.9 DLN — Prazos internos e processuais

Prazo interno e prazo processual são recursos distintos; a IA só cria sugestão (`procedural_deadline_suggestions`).

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-DLN-001 | GET | `/v1/cases/{caseId}/internal-deadlines` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Prazos internos |
| EP-DLN-002 | POST | `/v1/cases/{caseId}/internal-deadlines` | owner, admin, lawyer, paralegal | `deadline.internal.write` | S,I | Cria prazo interno |
| EP-DLN-003 | PATCH | `/v1/internal-deadlines/{id}` | owner, admin, lawyer, paralegal | `deadline.internal.write` | S | Atualiza prazo interno |
| EP-DLN-004 | GET | `/v1/cases/{caseId}/procedural-deadlines` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Prazos processuais confirmados |
| EP-DLN-005 | POST | `/v1/cases/{caseId}/procedural-deadlines` | owner, admin, lawyer | `procedural_deadline.write` | S,H,I | Cria prazo processual (humano; ator `ai` é recusado no banco) |
| EP-DLN-006 | PATCH | `/v1/procedural-deadlines/{id}` | owner, admin, lawyer | `procedural_deadline.write` | S,H | Atualiza prazo processual não confirmado |
| EP-DLN-007 | POST | `/v1/procedural-deadlines/{id}/confirm` | owner, lawyer | `procedural_deadline.confirm` | S,H,U,I | Advogado confirma o prazo processual |
| EP-DLN-008 | GET | `/v1/cases/{caseId}/procedural-deadline-suggestions` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Sugestões geradas pela IA, com citação |
| EP-DLN-009 | POST | `/v1/procedural-deadline-suggestions/{id}/accept` | owner, admin, lawyer | `procedural_deadline.write` | S,H,I | Converte sugestão em prazo processual não confirmado |
| EP-DLN-010 | POST | `/v1/procedural-deadline-suggestions/{id}/dismiss` | owner, admin, lawyer | `procedural_deadline.write` | S,H | Descarta sugestão com motivo |
| EP-DLN-011 | GET | `/v1/deadlines/upcoming` | qualquer membro ativo | — | — | Agenda de prazos dos casos acessíveis ao usuário |

### 11.10 DOC — Documentos, versões e páginas

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-DOC-001 | GET | `/v1/cases/{caseId}/documents` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Lista documentos do caso |
| EP-DOC-002 | POST | `/v1/cases/{caseId}/documents/uploads` | owner, admin, lawyer, paralegal | `document.upload` | S,I | Fase 1 do upload: URL assinada (seção 10) |
| EP-DOC-003 | POST | `/v1/documents/uploads/{uploadId}/complete` | owner, admin, lawyer, paralegal | `document.upload` | S,I | Fase 2: confirma, cria documento e versão |
| EP-DOC-004 | GET | `/v1/documents/{documentId}` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Detalha documento e versões |
| EP-DOC-005 | PATCH | `/v1/documents/{documentId}` | owner, admin, lawyer, paralegal | `document.upload` | S | Atualiza metadados (tipo documental, rótulos) |
| EP-DOC-006 | POST | `/v1/documents/{documentId}/versions/uploads` | owner, admin, lawyer, paralegal | `document.upload` | S,I | Nova versão de um documento existente (cria nova versão, nunca sobrescreve) |
| EP-DOC-007 | GET | `/v1/document-versions/{versionId}` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Metadados da versão, hash, status de varredura e de OCR |
| EP-DOC-008 | POST | `/v1/document-versions/{versionId}/download-url` | owner, admin, lawyer, paralegal | `document.download` | S,I | URL assinada de curta duração; auditada |
| EP-DOC-009 | GET | `/v1/document-versions/{versionId}/pages` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Páginas e estado de OCR (sem texto completo por padrão) |
| EP-DOC-010 | GET | `/v1/document-versions/{versionId}/pages/{pageNo}` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Texto da página com confiança do OCR; base das citações |
| EP-DOC-011 | POST | `/v1/document-versions/{versionId}/reprocess` | owner, admin, lawyer, paralegal | `ai.run` | S,I,A | Reprocessa OCR e classificação; consome franquia |
| EP-DOC-012 | POST | `/v1/document-versions/{versionId}/validate` | owner, lawyer | `document.validate` | S,H,U,I | Advogado valida o documento (regra 1) |
| EP-DOC-013 | POST | `/v1/document-versions/{versionId}/reject` | owner, lawyer | `document.validate` | S,H,I | Rejeita o documento com motivo; gera `document.rejected` (AUT-004) |
| EP-DOC-014 | GET | `/v1/cases/{caseId}/document-search` | owner, admin, lawyer, paralegal, viewer | `document.read` | S | Busca textual e semântica dentro do caso (VERIFICAR dimensão e índice vetorial, OPEN-DAT) |

### 11.11 REQ — Solicitações documentais

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-REQ-001 | GET | `/v1/cases/{caseId}/document-requests` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Lista solicitações do caso |
| EP-REQ-002 | POST | `/v1/cases/{caseId}/document-requests` | owner, admin, lawyer, paralegal | `request.write` | S,I | Cria solicitação com itens e prazo |
| EP-REQ-003 | PATCH | `/v1/document-requests/{requestId}` | owner, admin, lawyer, paralegal | `request.write` | S | Atualiza solicitação |
| EP-REQ-004 | POST | `/v1/document-requests/{requestId}/items` | owner, admin, lawyer, paralegal | `request.write` | S | Adiciona item |
| EP-REQ-005 | PATCH | `/v1/document-requests/{requestId}/items/{itemId}` | owner, admin, lawyer, paralegal | `request.write` | S | Atualiza item |
| EP-REQ-006 | POST | `/v1/document-requests/{requestId}/send` | owner, admin, lawyer, paralegal | `message.send` | S,I | Envia ao cliente pelo canal (portão de mensageria, ERR-029) |
| EP-REQ-007 | POST | `/v1/document-requests/{requestId}/items/{itemId}/link-document` | owner, admin, lawyer, paralegal | `request.write` | S | Vincula documento recebido ao item |
| EP-REQ-008 | POST | `/v1/document-requests/{requestId}/cancel` | owner, admin, lawyer, paralegal | `request.write` | S | Cancela solicitação |
| EP-REQ-009 | GET | `/v1/request-templates` | owner, admin, lawyer, paralegal | `request.write` | — | Modelos de solicitação por tipo de ação |

### 11.12 POR — Portal do cliente

Superfície exclusiva de sessão `client`. Só enxerga casos de `case_client_access`.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-POR-001 | GET | `/v1/portal/cases` | contato do portal | — | — | Casos autorizados ao cliente |
| EP-POR-002 | GET | `/v1/portal/cases/{caseId}` | contato do portal | — | — | Resumo permitido ao cliente (etapa, pendências); sem anotações internas |
| EP-POR-003 | GET | `/v1/portal/requests` | contato do portal | — | — | Solicitações pendentes |
| EP-POR-004 | GET | `/v1/portal/requests/{requestId}` | contato do portal | — | — | Itens da solicitação |
| EP-POR-005 | POST | `/v1/portal/requests/{requestId}/items/{itemId}/uploads` | contato do portal | — | I | Fase 1 do upload do cliente (exige `can_upload`) |
| EP-POR-006 | POST | `/v1/portal/uploads/{uploadId}/complete` | contato do portal | — | I | Fase 2; gera `document_version.uploaded` (AUT-003) |
| EP-POR-007 | GET | `/v1/portal/messages` | contato do portal | — | — | Mensagens visíveis ao cliente |
| EP-POR-008 | POST | `/v1/portal/consents` | contato do portal | — | I | Cliente registra ou revoga consentimento |

### 11.13 AIX — Extrações e análises de IA

Todo resultado de IA carrega citação documento + página (REQ-DAT, ADR-DAT). A IA não aprova, não assina e não protocola.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-AIX-001 | POST | `/v1/cases/{caseId}/extractions` | owner, admin, lawyer, paralegal | `ai.run` | S,I,A | Dispara extração de fatos, partes, datas e pedidos a partir dos documentos |
| EP-AIX-002 | GET | `/v1/cases/{caseId}/facts` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Fatos extraídos, com citações e estado de revisão |
| EP-AIX-003 | GET | `/v1/facts/{factId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Fato com citações (documento, página, trecho) |
| EP-AIX-004 | PATCH | `/v1/facts/{factId}` | owner, lawyer | `fact.review` | S,H | Corrige valor do fato (gera revisão, preserva original) |
| EP-AIX-005 | POST | `/v1/facts/{factId}/review` | owner, lawyer | `fact.review` | S,H,I | Advogado aceita ou rejeita o fato |
| EP-AIX-006 | GET | `/v1/cases/{caseId}/findings` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Achados do revisor (inconsistências, lacunas) |
| EP-AIX-007 | POST | `/v1/cases/{caseId}/reviews` | owner, admin, lawyer, paralegal | `ai.run` | S,I,A | Dispara revisão crítica de uma minuta ou do caso |
| EP-AIX-008 | POST | `/v1/findings/{findingId}/resolve` | owner, admin, lawyer | `finding.resolve` | S,H,I | Resolve ou dispensa achado com justificativa |
| EP-AIX-009 | GET | `/v1/ai-runs/{runId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Execução de IA: modelo, versão do prompt, consumo, estado (sem conteúdo bruto) |
| EP-AIX-010 | GET | `/v1/cases/{caseId}/ai-runs` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Execuções de IA do caso |
| EP-AIX-011 | GET | `/v1/cases/{caseId}/readiness-recompute` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Recalcula e devolve o índice sem persistir (pré-visualização) |

### 11.14 TPL — Templates e cláusulas

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-TPL-001 | GET | `/v1/templates` | qualquer membro ativo | — | — | Templates do tenant e da biblioteca; filtros por tipo e status |
| EP-TPL-002 | POST | `/v1/templates` | owner, admin | `template.manage` | I | Cria template (rascunho) |
| EP-TPL-003 | GET | `/v1/templates/{templateId}` | qualquer membro ativo | — | — | Detalha template e versões |
| EP-TPL-004 | POST | `/v1/templates/{templateId}/versions` | owner, admin | `template.manage` | I | Nova versão do template (imutável após selada) |
| EP-TPL-005 | POST | `/v1/template-versions/{versionId}/homologate` | owner, admin | `template.homologate` | H,U,I | Homologa a versão para uso (decisão humana) |
| EP-TPL-006 | POST | `/v1/template-versions/{versionId}/retire` | owner, admin | `template.manage` | — | Aposenta versão |
| EP-TPL-007 | GET | `/v1/clauses` | qualquer membro ativo | — | — | Biblioteca de cláusulas |
| EP-TPL-008 | POST | `/v1/clauses` | owner, admin | `template.manage` | — | Cria cláusula |
| EP-TPL-009 | PATCH | `/v1/clauses/{clauseId}` | owner, admin | `template.manage` | — | Atualiza cláusula (gera nova versão) |

### 11.15 DRF — Minutas e versões

Versão selada é imutável. Aprovar, rejeitar e exportar estão no módulo APR.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-DRF-001 | GET | `/v1/cases/{caseId}/drafts` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Lista minutas do caso |
| EP-DRF-002 | POST | `/v1/cases/{caseId}/drafts` | owner, admin, lawyer, paralegal | `draft.create` | S,I | Cria minuta (a partir de template ou em branco) |
| EP-DRF-003 | GET | `/v1/drafts/{draftId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Detalha minuta e versões |
| EP-DRF-004 | POST | `/v1/drafts/{draftId}/generate` | owner, admin, lawyer, paralegal | `ai.run` | S,I,A | Gera versão por IA a partir de template, fatos e citações; a versão nasce `ai_draft` |
| EP-DRF-005 | GET | `/v1/drafts/{draftId}/versions` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Lista versões |
| EP-DRF-006 | GET | `/v1/draft-versions/{versionId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Conteúdo, variáveis, citações, hash e estado |
| EP-DRF-007 | POST | `/v1/drafts/{draftId}/versions` | owner, admin, lawyer, paralegal | `draft.edit` | S,I | Cria nova versão humana (edição); nunca altera versão selada |
| EP-DRF-008 | PATCH | `/v1/draft-versions/{versionId}` | owner, admin, lawyer, paralegal | `draft.edit` | S | Edita versão ainda não selada (rascunho) |
| EP-DRF-009 | GET | `/v1/draft-versions/{versionId}/diff/{otherVersionId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Comparação entre versões |
| EP-DRF-010 | POST | `/v1/draft-versions/{versionId}/seal` | owner, admin, lawyer, paralegal | `draft.edit` | S,I,A | Sela a versão: congela conteúdo, renderiza docx/pdf e grava hashes |
| EP-DRF-011 | POST | `/v1/draft-versions/{versionId}/submit-review` | owner, admin, lawyer, paralegal | `draft.edit` | S,I | Envia versão selada para revisão do advogado |
| EP-DRF-012 | GET | `/v1/draft-versions/{versionId}/citations` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Citações da versão |
| EP-DRF-013 | GET | `/v1/draft-versions/{versionId}/variables` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Variáveis e preenchimento |
| EP-DRF-014 | PUT | `/v1/draft-versions/{versionId}/variables/{name}` | owner, admin, lawyer, paralegal | `draft.edit` | S | Preenche variável (valor humano) |

### 11.16 APR — Aprovações e exportação

Decisões humanas, step-up e idempotência obrigatórios (ADR-API-003, ADR-API-005). `approvals` é somente de acréscimo.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-APR-001 | POST | `/v1/draft-versions/{versionId}/approve` | owner, lawyer | `draft.approve` | S,H,U,I | Aprova a versão selada; exige OAB na membership, achados críticos tratados, hash conferido |
| EP-APR-002 | POST | `/v1/draft-versions/{versionId}/reject` | owner, lawyer | `draft.approve` | S,H,U,I | Rejeita com motivo |
| EP-APR-003 | POST | `/v1/draft-versions/{versionId}/request-changes` | owner, lawyer | `draft.approve` | S,H,I | Solicita alterações, devolvendo o rascunho |
| EP-APR-004 | GET | `/v1/draft-versions/{versionId}/approvals` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Histórico de decisões (somente leitura) |
| EP-APR-005 | POST | `/v1/drafts/{draftId}/exports` | owner, lawyer | `export.create` | S,H,U,I | Exporta a última versão aprovada, com hash idêntico ao aprovado (ERR-017, ERR-025) |
| EP-APR-006 | GET | `/v1/drafts/{draftId}/exports` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Exportações realizadas |
| EP-APR-007 | POST | `/v1/exports/{exportId}/download-url` | owner, lawyer | `export.create` | S,H,I | URL assinada do artefato exportado; auditada |

### 11.17 AUD — Auditoria

Trilha imutável; a própria leitura é auditada.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-AUD-001 | GET | `/v1/audit/events` | owner, admin | `audit.read` | — | Eventos por janela de tempo obrigatória; filtros por ator, recurso, ação |
| EP-AUD-002 | GET | `/v1/audit/events/{eventId}` | owner, admin | `audit.read` | — | Evento com linha e hash |
| EP-AUD-003 | GET | `/v1/audit/seals` | owner, admin | `audit.read` | — | Selos encadeados |
| EP-AUD-004 | POST | `/v1/audit/verify` | owner, admin | `audit.read` | A,I | Verifica a cadeia do tenant (`audit.verify_tenant`); devolve operação |
| EP-AUD-005 | POST | `/v1/audit/exports` | owner, admin | `audit.read` | A,I | Gera relatório de auditoria para o escritório |
| EP-AUD-006 | GET | `/v1/cases/{caseId}/audit` | owner, admin | `audit.read` | S | Trilha de um caso |

### 11.18 NOT — Notificações

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-NOT-001 | GET | `/v1/notifications` | o próprio usuário | — | — | Notificações do usuário |
| EP-NOT-002 | POST | `/v1/notifications/{id}/read` | o próprio usuário | — | — | Marca como lida |
| EP-NOT-003 | POST | `/v1/notifications/read-all` | o próprio usuário | — | — | Marca todas como lidas |
| EP-NOT-004 | GET | `/v1/notification-preferences` | o próprio usuário | — | — | Preferências por tipo e canal |
| EP-NOT-005 | PUT | `/v1/notification-preferences` | o próprio usuário | — | — | Atualiza preferências |

### 11.19 WPP — WhatsApp, mensagens e templates

Todo envio passa pelo portão de mensageria no banco (consentimento, horário silencioso, limite de frequência, template aprovado). Detalhes da Meta são VERIFICAR (seção 12).

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-WPP-001 | GET | `/v1/whatsapp/accounts` | owner, admin | `whatsapp.manage` | — | Contas conectadas e estado |
| EP-WPP-002 | POST | `/v1/whatsapp/accounts` | owner, admin | `whatsapp.manage` | I | Registra conta (credenciais guardadas cifradas; VERIFICAR fluxo de onboarding, OPEN-API-010) |
| EP-WPP-003 | DELETE | `/v1/whatsapp/accounts/{accountId}` | owner, admin | `whatsapp.manage` | — | Desconecta conta |
| EP-WPP-004 | GET | `/v1/message-templates` | owner, admin | `whatsapp.manage` | — | Templates de mensagem e estado de aprovação |
| EP-WPP-005 | POST | `/v1/message-templates` | owner, admin | `whatsapp.manage` | I | Cria template e o submete à aprovação do provedor (VERIFICAR, OPEN-API-011) |
| EP-WPP-006 | POST | `/v1/message-templates/{id}/sync` | owner, admin | `whatsapp.manage` | A | Sincroniza estado de aprovação com o provedor |
| EP-WPP-007 | GET | `/v1/cases/{caseId}/messages` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Conversa do caso (conteúdo conforme escopo) |
| EP-WPP-008 | POST | `/v1/cases/{caseId}/messages` | owner, admin, lawyer, paralegal | `message.send` | S,I | Envia mensagem de template; portão aplica regras; resposta `202` com `messageId` |
| EP-WPP-009 | GET | `/v1/messages/{messageId}` | owner, admin, lawyer, paralegal, finance, viewer | `case.read` | S | Mensagem e linha do tempo de status (enviada, entregue, lida, falha) |
| EP-WPP-010 | POST | `/v1/messages/{messageId}/retry` | owner, admin, lawyer, paralegal | `message.send` | S,I | Reenvia mensagem com falha elegível |
| EP-WPP-011 | GET | `/v1/clients/{clientId}/messaging-status` | owner, admin, lawyer, paralegal, finance, viewer | `client.read` | — | Estado de consentimento, opt-out e janela de atendimento |

### 11.20 FIN — Financeiro e honorários

Visibilidade restrita a `finance.read`.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-FIN-001 | GET | `/v1/cases/{caseId}/fee-agreements` | owner, admin, finance | `finance.read` | S | Contratos de honorários do caso |
| EP-FIN-002 | POST | `/v1/cases/{caseId}/fee-agreements` | owner, admin, finance | `finance.write` | S,I | Cria contrato de honorários (valores como string decimal) |
| EP-FIN-003 | PATCH | `/v1/fee-agreements/{id}` | owner, admin, finance | `finance.write` | S | Atualiza contrato |
| EP-FIN-004 | GET | `/v1/cases/{caseId}/installments` | owner, admin, finance | `finance.read` | S | Parcelas |
| EP-FIN-005 | POST | `/v1/fee-agreements/{id}/installments` | owner, admin, finance | `finance.write` | S,I | Gera parcelas |
| EP-FIN-006 | POST | `/v1/installments/{id}/payments` | owner, admin, finance | `finance.write` | S,I | Registra pagamento recebido (lançamento imutável; estorno por novo lançamento) |
| EP-FIN-007 | GET | `/v1/finance/receivables` | owner, admin, finance | `finance.read` | — | Contas a receber (filtros: vencimento, cliente, situação) |
| EP-FIN-008 | GET | `/v1/finance/summary` | owner, admin, finance | `finance.read` | — | Totais por período |
| EP-FIN-009 | POST | `/v1/finance/entries` | owner, admin, finance | `finance.write` | I | Lançamento financeiro avulso (despesa, custas) |

### 11.21 IND — Indicadores

Indicadores são calculados a partir de visões do banco, sem PII (04, seção 15).

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-IND-001 | GET | `/v1/indicators` | owner, admin, lawyer, viewer | `indicator.read` | — | Catálogo de indicadores |
| EP-IND-002 | GET | `/v1/indicators/{code}` | owner, admin, lawyer, viewer | `indicator.read` | — | Série do indicador (janela e granularidade) |
| EP-IND-003 | GET | `/v1/dashboards/overview` | owner, admin, lawyer, viewer | `indicator.read` | — | Painel geral do escritório |
| EP-IND-004 | GET | `/v1/dashboards/productivity` | owner, admin, lawyer, viewer | `indicator.read` | — | Produtividade por membro (somente para `owner`, `admin`, `lawyer`) |

### 11.22 BIL — Plano, franquia e cobrança

Preço fixo por plano; sem cobrança por resultado (cautela OAB-RJ 616/2026, OPEN-DAT).

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-BIL-001 | GET | `/v1/billing/plan` | owner, admin, finance | `billing.read` | — | Plano vigente |
| EP-BIL-002 | GET | `/v1/billing/usage` | owner, admin, finance | `billing.read` | — | Consumo da franquia por métrica (`billing.quota_for`) |
| EP-BIL-003 | GET | `/v1/billing/invoices` | owner, admin, finance | `billing.read` | — | Faturas |
| EP-BIL-004 | POST | `/v1/billing/plan/change` | owner, admin | `billing.manage` | I | Solicita mudança de plano (provedor de cobrança VERIFICAR, OPEN-API-012) |
| EP-BIL-005 | POST | `/v1/billing/addons` | owner, admin | `billing.manage` | I | Compra pacote adicional de franquia |

### 11.23 INT — Integrações: chaves de API e webhooks de saída

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-INT-001 | GET | `/v1/api-keys` | owner, admin | `apikey.manage` | — | Lista chaves (sem segredo) |
| EP-INT-002 | POST | `/v1/api-keys` | owner, admin | `apikey.manage` | H,I | Cria chave com escopos e expiração; segredo exibido uma vez |
| EP-INT-003 | DELETE | `/v1/api-keys/{keyId}` | owner, admin | `apikey.manage` | — | Revoga chave |
| EP-INT-004 | GET | `/v1/webhook-endpoints` | owner, admin | `webhook.manage` | — | Endpoints de webhook de saída |
| EP-INT-005 | POST | `/v1/webhook-endpoints` | owner, admin | `webhook.manage` | I | Cadastra endpoint, tipos de evento e segredo de assinatura |
| EP-INT-006 | PATCH | `/v1/webhook-endpoints/{id}` | owner, admin | `webhook.manage` | — | Atualiza endpoint |
| EP-INT-007 | DELETE | `/v1/webhook-endpoints/{id}` | owner, admin | `webhook.manage` | — | Remove endpoint |
| EP-INT-008 | POST | `/v1/webhook-endpoints/{id}/rotate-secret` | owner, admin | `webhook.manage` | I | Rotaciona segredo (janela de convivência dos dois segredos) |
| EP-INT-009 | POST | `/v1/webhook-endpoints/{id}/test` | owner, admin | `webhook.manage` | — | Envia evento de teste |
| EP-INT-010 | GET | `/v1/webhook-endpoints/{id}/deliveries` | owner, admin | `webhook.manage` | — | Entregas e tentativas |
| EP-INT-011 | POST | `/v1/webhook-deliveries/{deliveryId}/redeliver` | owner, admin | `webhook.manage` | I | Reenvia entrega |

### 11.24 OPS — Operações e saúde

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-OPS-001 | GET | `/v1/operations/{operationId}` | qualquer membro ativo | — | — | Estado de operação assíncrona (seção 9); escopo conforme o recurso raiz |
| EP-OPS-002 | GET | `/v1/health` | sem sessão (assinatura/token) | — | — | Vivacidade; sem dados do tenant |
| EP-OPS-003 | GET | `/v1/ready` | sem sessão (assinatura/token) | — | — | Prontidão (dependências), apenas rede interna |

### 11.25 SUP — Suporte da plataforma

Acesso da equipe da plataforma exige concessão do escritório e é sempre auditado.

| ID | Método | Caminho | Papéis padrão | Permissão | Flags | Descrição |
|---|---|---|---|---|---|---|
| EP-SUP-001 | GET | `/v1/support/grants` | owner, admin | `support.grant` | — | Concessões de acesso de suporte |
| EP-SUP-002 | POST | `/v1/support/grants` | owner, admin | `support.grant` | H,I | Concede acesso temporário e escopo ao suporte |
| EP-SUP-003 | DELETE | `/v1/support/grants/{grantId}` | owner, admin | `support.grant` | — | Revoga concessão |
| EP-SUP-004 | GET | `/internal/v1/tenants/{tenantId}/diagnostics` | equipe da plataforma | — | — | Diagnóstico sem conteúdo de caso; exige concessão ativa; auditado |
| EP-SUP-005 | POST | `/internal/v1/tenants/{tenantId}/suspend` | equipe da plataforma | — | I | Suspende tenant (operação de cobrança ou segurança) |

## 12. Webhooks do WhatsApp (entrada)

Premissa: provedor é a API de nuvem da Meta; **todo detalhe de contrato abaixo é VERIFICAR** na documentação vigente antes de implementar (OPEN-API-010 a OPEN-API-012). O que é decisão nossa está marcado como tal.

### 12.1 Endpoints

| ID | Método | Caminho | Descrição |
|---|---|---|---|
| EP-WHK-001 | GET | `/v1/webhooks/whatsapp` | Verificação de assinatura de inscrição: responde ao desafio com `hub.mode`, `hub.verify_token` e `hub.challenge` (VERIFICAR nomes e comportamento exatos) |
| EP-WHK-002 | POST | `/v1/webhooks/whatsapp` | Recebe notificações de mensagens e de status |

### 12.2 Processamento

| ID | Requisito |
|---|---|
| REQ-API-090 | Validar a assinatura do corpo **bruto** (HMAC com o segredo do aplicativo; cabeçalho `X-Hub-Signature-256` conforme a documentação, VERIFICAR) com comparação em tempo constante, antes de qualquer parse. Falha: `401` sem corpo e registro de `webhook.signature_invalid` |
| REQ-API-091 | Gravar o evento bruto em `ops.webhook_inbox` com `dedupe_key` derivada do identificador do provedor (VERIFICAR qual campo é estável) e responder `200` imediatamente; processamento é assíncrono por worker (`ops.claim_outbox`/consumidor), nunca dentro da requisição |
| REQ-API-092 | O tenant é resolvido por `ops.resolve_whatsapp_account(phone_number_id)`; número desconhecido: registrar e descartar com `200` (evita nova tentativa infinita) |
| REQ-API-093 | Notificações de status (enviada, entregue, lida, falha) atualizam `message_status_events` de forma monotônica (um status anterior não sobrescreve um posterior); o conjunto de status e os códigos de erro são VERIFICAR |
| REQ-API-094 | Mensagem recebida de contato conhecido cria `inbound_messages`; mídia recebida é baixada por worker e entra no fluxo de documentos como `document_version` com `scan_status = pending`, ficando sujeita à validação humana (nunca marca documento como validado) |
| REQ-API-095 | Palavras de descadastro (lista configurável por tenant) geram `consents` de revogação e `messaging.opt_out`; a lista inicial é decisão de produto, não da Meta |
| REQ-API-096 | Mensagem de contato desconhecido não cria cliente nem caso; vira item de triagem para a equipe (`inbox_unmatched`), sem resposta automática de conteúdo jurídico |
| REQ-API-097 | Resposta automática de IA ao cliente é proibida; qualquer resposta é template aprovado ou mensagem de equipe (regra 1 e portão de mensageria) |
| REQ-API-098 | Janela de atendimento de 24 h, categorias de template e limites de envio da Meta: VERIFICAR; o produto só envia fora da janela com template aprovado |
| REQ-API-099 | O segredo do aplicativo e os tokens de conta ficam em cofre de segredos, não em tabela em claro (VERIFICAR mecanismo do Supabase, OPEN-API-001); nunca em logs |

Retentativas do provedor, ordem de entrega e política de falha do endpoint (por exemplo, desativação após falhas) são VERIFICAR; por isso o desenho assume **entrega ao-menos-uma-vez e fora de ordem**, sustentado por dedupe e por atualização monotônica.

## 13. Webhooks de saída (para o escritório)

Mesmo envelope dos eventos de domínio (seção 14.1), entregue por HTTPS aos endpoints cadastrados (`app.webhook_endpoints`), com tentativas registradas em `app.webhook_deliveries`.

| ID | Requisito |
|---|---|
| REQ-API-100 | Assinatura própria: cabeçalhos `X-Webhook-Id`, `X-Webhook-Timestamp` e `X-Webhook-Signature` = HMAC-SHA-256 sobre `timestamp + "." + corpo bruto` com o segredo do endpoint. O receptor rejeita timestamp fora de tolerância (valor proposto: 5 minutos, a calibrar). Esquema definido por nós; não copia o de terceiros |
| REQ-API-101 | Rotação de segredo com janela em que ambos valem; `rotate-secret` devolve o novo segredo uma única vez |
| REQ-API-102 | Resposta `2xx` em até o tempo limite (valor proposto: 10 s) confirma a entrega; qualquer outro resultado agenda nova tentativa com recuo exponencial e jitter, até o máximo de tentativas do tenant (valores a calibrar); esgotado, a entrega fica `failed` e o endpoint pode ser desativado automaticamente e notificado |
| REQ-API-103 | Cada entrega carrega `eventId` estável; o receptor deve deduplicar (entrega ao-menos-uma-vez) |
| REQ-API-104 | Proteção contra SSRF: somente HTTPS; resolução de DNS validada contra faixas privadas, de *loopback* e de metadados de nuvem, repetida a cada tentativa; sem seguir redirecionamentos; porta restrita; limite de tamanho de resposta lido |
| REQ-API-105 | Payload fino e sem PII: IDs, tipo, estado e instantes; o conteúdo é obtido por `GET` autenticado (chave de API com escopo de leitura) |
| REQ-API-106 | Endpoints `H` nunca são acionáveis por resposta de webhook; webhook é só notificação |
| REQ-API-107 | A ordem de entrega não é garantida entre eventos; o receptor usa `occurredAt` e `aggregate.version` |

## 14. Eventos de domínio e *outbox*

### 14.1 Envelope

```json
{
  "eventId": "<uuid>",
  "eventType": "draft_version.approved",
  "eventVersion": 1,
  "tenantId": "<uuid>",
  "occurredAt": "<ISO 8601 com fuso>",
  "aggregate": { "type": "draft_version", "id": "<uuid>", "version": 4 },
  "actor": { "type": "user", "id": "<uuid>", "kind": "staff" },
  "correlationId": "<X-Request-Id da origem>",
  "causationId": "<eventId que causou este, ou null>",
  "payload": { }
}
```

| ID | Requisito |
|---|---|
| REQ-API-110 | Eventos são gravados por `ops.emit_event` **na mesma transação** da mudança de estado (outbox transacional); `eventType` obedece a `^[a-z_]+(\.[a-z_]+)+$` (CHECK no banco, ver `04`) |
| REQ-API-111 | Consumidores reivindicam eventos com `ops.claim_outbox` (reserva com expiração), processam e registram em `ops.processed_events (consumer, event_id)`; entrega ao-menos-uma-vez, handlers idempotentes |
| REQ-API-112 | Mudança incompatível de payload incrementa `eventVersion`; durante a transição emitem-se as duas versões. Campo novo opcional não muda a versão |
| REQ-API-113 | Payload nunca contém PII nem texto de documento: somente IDs, enumerações, contadores e hashes. Citações viajam como IDs |
| REQ-API-114 | `actor.type` distingue `user`, `client`, `ai`, `system`, `integration`; handlers de decisão só aceitam `user` |
| REQ-API-115 | Falhas de handler vão para nova tentativa com recuo; esgotadas, o evento vai a *dead letter* (`ops.outbox.status = dead`) com alerta; a retomada é manual e auditada |
| REQ-API-116 | Retenção do outbox processado: configurável, curta; o registro durável é a auditoria, não o outbox (ver `04`, seção 13) |

### 14.2 Catálogo de eventos

Campos de `payload` abaixo são **além** do envelope; todos os IDs são UUID. O agregado e o ator seguem o envelope.

| ID | `eventType` | Emitido quando | Campos de `payload` |
|---|---|---|---|
| EVT-001 | `tenant.updated` | Configuração do escritório muda | `changedKeys[]` |
| EVT-002 | `member.invited` | Convite criado | `memberId`, `role` |
| EVT-003 | `member.role_changed` | Papel ou status muda | `memberId`, `fromRole`, `toRole` |
| EVT-004 | `permission.changed` | Matriz de permissões muda | `role`, `added[]`, `removed[]` |
| EVT-005 | `client.created` | Cliente criado | `clientId`, `kind` (`person`/`company`) |
| EVT-006 | `client.updated` | Dados do cliente mudam | `clientId`, `changedFields[]` (nomes, sem valores) |
| EVT-007 | `consent.recorded` | Consentimento ou revogação registrado | `clientId`, `channel`, `purpose`, `granted` |
| EVT-008 | `case.created` | Caso criado | `caseId`, `clientId`, `area`, `responsibleId` |
| EVT-009 | `case.stage_changed` | Etapa do fluxo muda | `caseId`, `fromStage`, `toStage` |
| EVT-010 | `case.assigned` | Responsável ou equipe muda | `caseId`, `memberId`, `change` |
| EVT-011 | `case.classification_proposed` | Classificação proposta (IA ou pessoa) | `caseId`, `classificationId`, `proposedBy` |
| EVT-012 | `case.classification_confirmed` | Advogado confirma classificação | `caseId`, `classificationId` |
| EVT-013 | `case.readiness_changed` | Índice de Preparação recalculado com mudança | `caseId`, `fromPct`, `toPct`, `formulaVersion` |
| EVT-014 | `case.marked_filed` | Advogado registra protocolo feito fora da plataforma | `caseId`, `filedOn` (data) |
| EVT-015 | `case.inactive` | Caso sem movimentação além do limite (rotina) | `caseId`, `daysInactive` |
| EVT-016 | `case.purged` | Expurgo legal concluído | `caseId`, `purgeId` (sem conteúdo) |
| EVT-017 | `task.created` | Tarefa criada | `taskId`, `caseId`, `assigneeId`, `dueAt` |
| EVT-018 | `task.completed` | Tarefa concluída | `taskId`, `caseId` |
| EVT-019 | `task.overdue` | Tarefa vence sem conclusão (rotina) | `taskId`, `caseId`, `assigneeId` |
| EVT-020 | `internal_deadline.due_soon` | Prazo interno se aproxima (rotina) | `deadlineId`, `caseId`, `dueAt` |
| EVT-021 | `procedural_deadline.suggested` | IA sugere prazo processual | `suggestionId`, `caseId`, `citationIds[]` |
| EVT-022 | `procedural_deadline.created` | Prazo processual criado por pessoa | `deadlineId`, `caseId`, `dueDate` |
| EVT-023 | `procedural_deadline.confirmed` | Advogado confirma prazo | `deadlineId`, `caseId`, `dueDate` |
| EVT-024 | `procedural_deadline.due_soon` | Prazo processual se aproxima (rotina) | `deadlineId`, `caseId`, `dueDate`, `daysLeft` |
| EVT-025 | `document_request.created` | Solicitação criada | `requestId`, `caseId`, `itemCount` |
| EVT-026 | `document_request.sent` | Solicitação enviada ao cliente | `requestId`, `caseId`, `messageId` |
| EVT-027 | `document_request.reminder_due` | Lembrete de pendência vence (rotina) | `requestId`, `caseId`, `pendingItems` |
| EVT-028 | `document_request.completed` | Todos os itens atendidos e validados | `requestId`, `caseId` |
| EVT-029 | `document_version.uploaded` | Upload concluído (equipe ou portal) | `documentId`, `versionId`, `caseId`, `source`, `requestItemId` |
| EVT-030 | `document_version.scanned` | Varredura concluída | `versionId`, `scanStatus` |
| EVT-031 | `document_version.processed` | OCR e classificação concluídos | `versionId`, `pageCount`, `docType`, `lowConfidencePages` |
| EVT-032 | `document_version.processing_failed` | Falha de OCR ou de pipeline | `versionId`, `stage`, `retryable` |
| EVT-033 | `document_version.validated` | Advogado valida documento | `versionId`, `caseId` |
| EVT-034 | `document_version.rejected` | Advogado rejeita documento | `versionId`, `caseId`, `reasonCode` |
| EVT-035 | `extraction.completed` | Extração de fatos concluída | `runId`, `caseId`, `factCount` |
| EVT-036 | `fact.reviewed` | Advogado aceita ou rejeita fato | `factId`, `caseId`, `decision` |
| EVT-037 | `review.completed` | Revisão crítica concluída | `runId`, `caseId`, `findingCounts` |
| EVT-038 | `finding.resolved` | Achado resolvido ou dispensado | `findingId`, `caseId`, `resolution` |
| EVT-039 | `ai_run.failed` | Execução de IA falha | `runId`, `caseId`, `kind`, `retryable` |
| EVT-040 | `template.homologated` | Versão de template homologada | `templateId`, `versionId` |
| EVT-041 | `draft.created` | Minuta criada | `draftId`, `caseId`, `templateVersionId` |
| EVT-042 | `draft_version.generated` | Versão gerada pela IA | `versionId`, `draftId`, `caseId`, `runId` |
| EVT-043 | `draft_version.sealed` | Versão selada (hash e artefatos gerados) | `versionId`, `draftId`, `contentHash` |
| EVT-044 | `draft_version.submitted_for_review` | Enviada ao advogado | `versionId`, `draftId`, `caseId` |
| EVT-045 | `draft_version.approved` | Advogado aprova | `versionId`, `draftId`, `approvalId`, `contentHash` |
| EVT-046 | `draft_version.rejected` | Advogado rejeita | `versionId`, `draftId`, `approvalId` |
| EVT-047 | `draft_version.changes_requested` | Advogado solicita alterações | `versionId`, `draftId`, `approvalId` |
| EVT-048 | `draft.exported` | Última versão aprovada exportada | `exportId`, `draftId`, `versionId`, `artifactHash` |
| EVT-049 | `message.queued` | Mensagem aceita pelo portão | `messageId`, `caseId`, `channel` |
| EVT-050 | `message.blocked` | Portão recusou | `messageId`, `reason` |
| EVT-051 | `message.sent` | Aceita pelo provedor | `messageId` |
| EVT-052 | `message.delivered` | Entrega confirmada | `messageId` |
| EVT-053 | `message.read` | Leitura confirmada | `messageId` |
| EVT-054 | `message.failed` | Falha de envio | `messageId`, `errorClass`, `retryable` |
| EVT-055 | `message.received` | Mensagem recebida do contato | `inboundId`, `clientId`, `hasMedia` |
| EVT-056 | `messaging.opt_out` | Contato pediu descadastro | `clientId`, `channel` |
| EVT-057 | `fee_agreement.created` | Contrato de honorários criado | `agreementId`, `caseId` |
| EVT-058 | `installment.overdue` | Parcela vence sem pagamento (rotina) | `installmentId`, `caseId` |
| EVT-059 | `payment.recorded` | Pagamento lançado | `paymentId`, `installmentId` |
| EVT-060 | `quota.threshold_reached` | Consumo atinge limiar da franquia | `metric`, `percent` |
| EVT-061 | `quota.exceeded` | Franquia esgotada | `metric`, `resetAt` |
| EVT-062 | `plan.changed` | Plano muda | `fromPlan`, `toPlan` |
| EVT-063 | `api_key.created` | Chave criada | `keyId`, `scopes[]` |
| EVT-064 | `api_key.revoked` | Chave revogada | `keyId` |
| EVT-065 | `support_grant.created` | Acesso de suporte concedido | `grantId`, `expiresAt` |
| EVT-066 | `audit.seal_created` | Selo da cadeia de auditoria criado | `sealId`, `fromSeq`, `toSeq` |
| EVT-067 | `audit.verification_failed` | Verificação detecta quebra de cadeia | `verificationId`, `firstBadSeq` |
| EVT-068 | `portal_link.redeemed` | Link do portal resgatado | `linkId`, `clientId` |
| EVT-069 | `portal_link.locked` | Link bloqueado por tentativas | `linkId` |

Exemplo de `draft_version.approved`:

```json
{
  "eventId": "<uuid>", "eventType": "draft_version.approved", "eventVersion": 1,
  "tenantId": "<uuid>", "occurredAt": "<ISO 8601>",
  "aggregate": { "type": "draft_version", "id": "<uuid>", "version": 4 },
  "actor": { "type": "user", "id": "<uuid>", "kind": "staff" },
  "correlationId": "<id>", "causationId": null,
  "payload": { "versionId": "<uuid>", "draftId": "<uuid>", "approvalId": "<uuid>", "contentHash": "<sha256 hex>" }
}
```

### 14.3 Automações da spec 4.2 (eventos → consumidores)

| ID | Gatilho (spec 4.2) | Evento | Consumidor e ação | Restrições |
|---|---|---|---|---|
| AUT-001 | Cliente cadastrado | EVT-005 `client.created` | Cria pasta de solicitações padrão e, se houver consentimento, enfileira boas-vindas por template | Portão de mensageria; sem consentimento não envia |
| AUT-002 | Caso criado | EVT-008 `case.created` | Instancia fluxo, tarefas padrão, solicitações documentais do tipo de ação e calcula preparação inicial | Classificação segue `não confirmada` |
| AUT-003 | Documento enviado | EVT-029 `document_version.uploaded` | Varredura, OCR, classificação documental e recálculo de preparação | Nunca valida o documento (H4) |
| AUT-004 | Documento rejeitado | EVT-034 `document_version.rejected` | Reabre item da solicitação e enfileira pedido de novo envio ao cliente com o motivo | Mensagem por template aprovado |
| AUT-005 | Lembrete vence | EVT-027 `document_request.reminder_due` | Envia lembrete ao cliente | Horário silencioso e limite de frequência do portão |
| AUT-006 | Documento validado | EVT-033 `document_version.validated` | Atualiza item, preparação e dispara extração quando aplicável | Extração consome franquia (ERR-032) |
| AUT-007 | Minuta gerada e selada pela IA | EVT-043 `draft_version.sealed` | Notifica o advogado responsável para revisão e roda revisor crítico | Não aprova nada |
| AUT-008 | Minuta aprovada | EVT-045 `draft_version.approved` | Notifica equipe, libera exportação, avança etapa se a regra do fluxo permitir | Avanço exige regra e permissão do aprovador |
| AUT-009 | Tarefa vencida | EVT-019 `task.overdue` | Notifica responsável e gestor | Sem mensagem ao cliente |
| AUT-010 | Caso sem movimentação | EVT-015 `case.inactive` | Notifica responsável com resumo das pendências | — |
| AUT-011 | Prazo processual próximo | EVT-024 `procedural_deadline.due_soon` | Alerta escalonado ao responsável e ao advogado | Prazo não confirmado é sinalizado como tal |
| AUT-012 | Cota se aproxima do limite | EVT-060 `quota.threshold_reached` | Notifica administradores | — |

Rotinas que geram eventos de tempo (`task.overdue`, `case.inactive`, `*.due_soon`, `reminder_due`, `installment.overdue`) rodam como tarefas agendadas no banco ou no worker; o mecanismo (por exemplo `pg_cron`) é VERIFICAR e foi inserido nas rotinas de `04`, seção 13.

## 15. Limite de taxa, tempo real e observabilidade

### 15.1 Limite de taxa

| ID | Requisito |
|---|---|
| REQ-API-120 | Limites por classe de endpoint e por chave de identidade, avaliados antes da lógica de negócio. Chaves: usuário (`membership`), chave de API, IP (rotas públicas), tenant (teto agregado) |
| REQ-API-121 | Resposta `429 rate_limited` com `Retry-After` em segundos. Cabeçalhos informativos de limite: o formato padronizado do IETF está em evolução, portanto adotar nomes próprios documentados (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`) até verificar o estado do padrão (OPEN-API-014) |
| REQ-API-122 | Armazenamento dos contadores: a stack não prevê cache distribuído; opção A, contador em memória por instância com limite dividido (aproximado); opção B, tabela `UNLOGGED ops.rate_limit_windows` com janela deslizante aproximada. A escolha depende do número de instâncias (OPEN-API-009) |
| REQ-API-123 | Falhas do armazenamento de limite **não** bloqueiam o tráfego (falha aberta), exceto nas rotas públicas e de autenticação (falha fechada) |
| REQ-API-124 | Limites de IA e de mensageria são também **franquia** (`billing.consume`), independentes do limite de taxa: `402 quota_exceeded` versus `429 rate_limited` |

Valores iniciais propostos (todos **a calibrar** com carga real; não são promessa comercial):

| Classe | Exemplos | Limite proposto por chave | Chave |
|---|---|---|---|
| Leitura | `GET` de listas e recursos | 600 por minuto | membership / chave de API |
| Escrita | `POST/PATCH/DELETE` comuns | 120 por minuto | membership / chave de API |
| Decisão humana (`H`) | aprovar, validar, confirmar | 30 por minuto | membership |
| IA e processamento (`A`) | extração, geração, revisão | 20 por minuto | membership; também por caso |
| Upload | fase 1 e 2 | 60 por minuto | membership |
| Mensageria | envio e reenvio | 60 por minuto | tenant (e franquia) |
| Resgate de link do portal | `/portal/links/redeem` | 10 por minuto | IP e por link |
| Webhook de entrada | `/webhooks/whatsapp` | sem limite por IP do provedor; teto por tenant | tenant (VERIFICAR faixas de IP do provedor) |
| Autenticação | `session/step-up`, convites | 10 por minuto | IP e usuário |

### 15.2 Tempo real (Realtime)

| ID | Requisito |
|---|---|
| REQ-API-130 | Canais por tenant, nunca por recurso global: `tenant:{tenantId}:operations`, `tenant:{tenantId}:case:{caseId}` e `user:{userId}:notifications` |
| REQ-API-131 | A mensagem de tempo real é só um sinal (`eventType`, IDs, versão); o cliente busca o recurso pela API |
| REQ-API-132 | A autorização do canal usa o mesmo RLS (`app.can_access_case`) e claims de `app_metadata`; o desenho exato (Realtime com RLS, canais privados) é VERIFICAR (OPEN-API-006) |
| REQ-API-133 | A ausência de Realtime não pode quebrar o produto: polling com `Retry-After` é o *fallback* oficial |

### 15.3 Observabilidade

| ID | Requisito |
|---|---|
| REQ-API-140 | Log estruturado por requisição: `requestId`, `tenantId`, `membershipId`, rota normalizada, status, latência, `idempotencyKey` (hash), sem corpo nem PII |
| REQ-API-141 | Métricas por rota: taxa, erro, latência p50/p95/p99; por fila: profundidade do outbox, idade do evento mais antigo, itens `dead`; por worker: duração de OCR e IA |
| REQ-API-142 | Rastreamento distribuído propaga `correlationId` do pedido ao evento e ao worker; a ferramenta é decisão do Arquiteto (D1) |
| REQ-API-143 | Alertas mínimos: `audit.verification_failed`, backlog do outbox acima do limiar, taxa de `403`/`401` anômala por tenant, falha de assinatura de webhook, fila de entrega de webhook de saída |
| REQ-API-144 | Dados sensíveis (token, segredo, CPF, conteúdo de documento) são mascarados em log e em erro de terceiros |

## 16. Pendências de verificação

Nada abaixo foi presumido como fato; cada item bloqueia ou condiciona o ponto indicado.

| ID | Pendência (VERIFICAR) | Impacto | Onde |
|---|---|---|---|
| OPEN-API-001 | Como o NestJS obtém e valida localmente as chaves públicas do JWT do Supabase Auth; onde guardar segredos (cofre) | Autenticação e segredos de webhook | 4.2, 12.2 |
| OPEN-API-002 | Mecanismo de injeção de `tenant_id`, `membership_id`, `member_role` e `actor_kind` em `app_metadata` (hook de claims) e de renovação quando a membership muda | Contexto de RLS no Realtime e PostgREST | 4.2; `04` OPEN-DAT |
| OPEN-API-003 | Como criar sessão do Supabase Auth para o contato do portal a partir de link temporário gerado pelo servidor (Magic Link ou emissão própria) | Portal do cliente | 3 (ADR-API-004), 4.2 |
| OPEN-API-004 | Claims que comprovam reautenticação recente e nível de autenticação (para *step-up*); suporte a MFA e a atributo de instante de autenticação | Aprovação, exportação, purge | 4.2 |
| OPEN-API-005 | Pooling e modo de transação com `app.begin_request` (GUC local por transação) no conector usado | Contexto por requisição | `04` OPEN-DAT |
| OPEN-API-006 | Autorização de canais do Realtime por tenant e caso com RLS; canais privados | Tempo real | 15.2 |
| OPEN-API-007 | Recurso de upload por URL assinada do Storage, política de caminho por tenant, limites de tamanho, e expiração de URL de download | Upload e download | 10 |
| OPEN-API-008 | Ferramenta de varredura de malware e política de arquivos suspeitos | Pipeline de documentos | 10.1 |
| OPEN-API-009 | Armazenamento dos contadores de limite de taxa (memória, tabela `UNLOGGED` ou serviço externo) conforme nº de instâncias | Rate limit | 15.1 |
| OPEN-API-010 | Contrato do webhook da Meta: verificação, cabeçalho de assinatura, formato do payload, ordem e retentativas, identificadores estáveis para dedupe, onboarding de conta | Webhooks de entrada, contas | 12 |
| OPEN-API-011 | Categorias e aprovação de templates, janela de 24 h, limites de envio por conta, códigos de erro e estados de status | Portão de mensageria e templates | 12, WPP |
| OPEN-API-012 | Provedor de cobrança (assinatura, fatura, mudança de plano) e seus webhooks | Módulo BIL | 11 (BIL) |
| OPEN-API-013 | Emissão de código de erro estável pelo banco (`DETAIL`) em vez de depender do texto da mensagem; revisar as `raise exception` do `04` | Tradução de erros | 8.3 |
| OPEN-API-014 | Estado atual dos padrões de cabeçalhos `RateLimit` (IETF) e `Deprecation`; se adotar, trocar os cabeçalhos próprios | Convenções | 2, 15.1 |
| OPEN-API-015 | Mecanismo de agendamento (`pg_cron` ou equivalente no Supabase) e filas (Supabase Queues ou *outbox* próprio) | Eventos de tempo e workers | 14.3 |
| OPEN-API-016 | Política regulatória sobre mensagens automáticas a clientes e sobre prazos exibidos como sugestão (OAB 01/2024; OAB-RJ 616/2026) | Mensageria, preço fixo, prazos | 12.2; `04` OPEN-DAT |
| OPEN-API-017 | Contratos de retenção zero e DPA com provedores de IA; condição para liberar `ai_unavailable` (ERR-035) | Operações de IA | 8.2, 9 |
| OPEN-API-018 | Valores de limites (taxa, tamanho de arquivo, tempo limite de webhook, janela de step-up, retenção de idempotência) calibrados por teste de carga | Todos os valores "propostos" | 6, 7, 13, 15.1 |
| OPEN-API-019 | Faixas de IP e política de origem do provedor WhatsApp para a lista de permissão opcional do endpoint de entrada | Segurança de webhook | 12 |
| OPEN-API-020 | Comportamento da IA/OCR e da busca semântica (dimensão do vetor, índice) conforme `04` | `document-search` | 11 (DOC) |
