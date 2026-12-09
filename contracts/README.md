# contracts/ — contrato-primeiro (API e eventos)

Fonte da verdade: `docs/produto/05_api_eventos.md` (catálogo §11/§12, eventos §14); nomes de enums e colunas: `docs/produto/04_modelo_de_dados.md`. A partir daqui o contrato é a fonte; mudança por PR próprio com teste de contrato (QLT-TST-005) e aviso ao front (CLAUDE.md §8.1).

## Como foi gerado

Geração única por script (parse das tabelas do doc 05 e 04), depois verificada. O script gerador não é versionado: **editar os YAML à mão a partir de agora**. `tools/check_contract.py` é o verificador versionado.

- OpenAPI 3.1, ponto de entrada `openapi/v1.yaml` (caminhos completos `/v1/...`, como no doc 05; `/internal/v1/...` nas duas operações de suporte). `paths` aponta por `$ref` para `openapi/paths/<módulo>.yaml`; schemas, parâmetros, cabeçalhos e respostas de erro em `openapi/components/`.
- `operationId` = ID do catálogo (`EP-CAS-003`). Extensões: `x-module`, `x-permission`, `x-roles`, `x-flags` (S,H,U,I,A), `x-case-scope`, `x-human-decision`, `x-actor-types`, `x-step-up`, `x-idempotent`, `x-async`, `x-ri`, `x-status: verificar` + `x-gap`.
- `x-ri` é **derivado** (flags H/A, módulo e texto do doc 05); RI-7 vale para toda operação autenticada e fica em `info.x-ri-global`, não por operação.
- Enums = enums do banco (ADR-API-002). DTOs de recurso = projeção das colunas do doc 04 (`x-dto-source`), sem `tenant_id`, segredos, cifras/HMAC, caminhos de storage. Nomes `*_membership_id` viram `*Id` (ex.: `responsibleId`, `assigneeId`, como no doc 05). Numéricos do banco viram string decimal.
- Webhook de saída descrito em `webhooks.domainEvent` (envelope de `events/`). Webhooks do WhatsApp de entrada = EP-WHK-001/002.
- `events/`: `envelope.schema.json` + um JSON Schema 2020-12 por evento (`<eventType>.v1.schema.json`) + `index.json`. Envelope em camelCase como no doc 05 §14.1 (`eventId`, `tenantId`, `occurredAt`, `eventVersion`); as colunas do outbox é que são snake_case.

## Mapa módulo → arquivo

| Módulo | Descrição | Arquivo | Operações |
|---|---|---|---|
| AUTH | Sessão e autenticação | `openapi/paths/auth.yaml` | 5 |
| TEN | Escritório (tenant) e configuração | `openapi/paths/ten.yaml` | 6 |
| MEM | Membros e papéis | `openapi/paths/mem.yaml` | 8 |
| CLI | Clientes | `openapi/paths/cli.yaml` | 12 |
| CAS | Casos | `openapi/paths/cas.yaml` | 17 |
| PAR | Partes do caso | `openapi/paths/par.yaml` | 4 |
| WFL | Fluxos de trabalho (spec 4.1) | `openapi/paths/wfl.yaml` | 7 |
| TSK | Tarefas | `openapi/paths/tsk.yaml` | 8 |
| DLN | Prazos internos e processuais | `openapi/paths/dln.yaml` | 11 |
| DOC | Documentos, versões e páginas | `openapi/paths/doc.yaml` | 14 |
| REQ | Solicitações documentais | `openapi/paths/req.yaml` | 9 |
| POR | Portal do cliente | `openapi/paths/por.yaml` | 8 |
| AIX | Extrações e análises de IA | `openapi/paths/aix.yaml` | 11 |
| TPL | Templates e cláusulas | `openapi/paths/tpl.yaml` | 9 |
| DRF | Minutas e versões | `openapi/paths/drf.yaml` | 14 |
| APR | Aprovações e exportação | `openapi/paths/apr.yaml` | 7 |
| AUD | Auditoria | `openapi/paths/aud.yaml` | 6 |
| NOT | Notificações | `openapi/paths/not.yaml` | 5 |
| WPP | WhatsApp, mensagens e templates | `openapi/paths/wpp.yaml` | 11 |
| FIN | Financeiro e honorários | `openapi/paths/fin.yaml` | 9 |
| IND | Indicadores | `openapi/paths/ind.yaml` | 4 |
| BIL | Plano, franquia e cobrança | `openapi/paths/bil.yaml` | 5 |
| INT | Integrações: chaves de API e webhooks de saída | `openapi/paths/int.yaml` | 11 |
| OPS | Operações e saúde | `openapi/paths/ops.yaml` | 3 |
| SUP | Suporte da plataforma | `openapi/paths/sup.yaml` | 5 |
| WHK | Webhooks do WhatsApp (entrada) | `openapi/paths/whk.yaml` | 2 |

Total: 211 operações (209 do §11 + 2 EP-WHK do §12) e 69 eventos.

## Validação

```
npx --yes @redocly/cli@2.87.0 lint contracts/openapi/v1.yaml --config contracts/openapi/redocly.yaml
python3 contracts/tools/check_contract.py
```

O segundo confere: YAML/JSON parseiam, todos os `$ref` resolvem, `operationId` único, cobertura 100% dos EP-xxx e EVT-xxx do doc 05, esquemas de evento válidos e um evento de exemplo contra o envelope (com controle negativo). O lint do Redocly emite 2 avisos `no-unused-components` em `events/envelope.schema.json` (`$defs` usados pelos eventos); é esperado.

## Divergências e decisões abertas (doc 05 x doc 04 x regras)

1. EP-SUP-004/005 levam `tenantId` no caminho, contra REQ-API-007; autenticação da equipe da plataforma não definida (esquema `platformStaff` é placeholder).
2. EP-AUTH-002 (switch-tenant): doc não diz como indicar o destino sem tenant em corpo/caminho/cabeçalho; modelado `membershipId`.
3. `428 precondition_required` está em REQ-API-008 mas não no catálogo ERR-001..036; incluído em `ProblemCode`.
4. `kind` de cliente: doc 05 EVT-005 usa `person`/`company`; doc 04 usa `individual`/`company`. API usa o do banco; o evento mantém o literal do doc 05.
5. `area` (filtros, EVT-008) não tem coluna: no 04 é `specialty_id`.
6. DRF-004 diz que a versão "nasce `ai_draft`", valor que não existe em `app.review_state` (04).
7. Fee kind `contingency` (04) x cautela "sem cobrança por resultado" (OAB-RJ 616/2026, OPEN-DAT).
8. EP-MEM-006 leva o token do convite no caminho (vaza em log de acesso; REQ-API-013 só trata PII).
9. Matriz de escopos de chave de API não existe; `apiKey` foi aceita em todas as operações não-H de equipe (único critério do doc: nunca H nem /internal).
10. Ambiguidades de forma: partyId (`parties` x `case_parties`), edição de versão (`draft_working_copies` é por minuta), 201 x 202 em EP-APR-005 e EP-CAS-016, DELETE modelado como 204.
11. Não definidos no doc 05 e não modelados: campos `sort` por endpoint (só `x-sort` em EP-CAS-001), `include=total`, valores de `Operation.type`, catálogo de `aggregate.type` por evento, `actor.kind` fechado. Nomes de filtros são inferidos das descrições do catálogo.
12. If-Match foi aplicado a PATCH/PUT/DELETE e ações POST sobre recurso cuja tabela tem `row_version` (heurística; revisar).
13. Tipos dos campos de `payload` dos eventos são inferidos pelo nome do campo (IDs=uuid, `*At`=date-time, etc.); `decision`, `change`, `proposedBy`, `errorClass`, `reasonCode`, `resolution`, `kind` (EVT-039), `fromPlan/toPlan`, `docType`, `area` ficaram `string` (lacuna).
14. Parte das descrições dos schemas foi escrita sem acentos.
15. DEP-DS-005 (doc 10): endpoint agregado da fila de aprovações e de "não classificados" **não existe** no catálogo do doc 05; não foi inventado (ver pendências).

## Endpoints com lacuna (`x-status: verificar`) — 92 de 211

- `EP-AIX-001` POST `/v1/cases/{caseId}/extractions`: Escopo da extracao (documentos) nao definido. DTO inferido/incompleto: ExtractionRequest.
- `EP-AIX-005` POST `/v1/facts/{factId}/review`: DTO inferido/incompleto: FactReviewRequest.
- `EP-AIX-007` POST `/v1/cases/{caseId}/reviews`: DTO inferido/incompleto: ReviewRequest.
- `EP-AIX-008` POST `/v1/findings/{findingId}/resolve`: DTO inferido/incompleto: FindingResolveRequest.
- `EP-AIX-011` GET `/v1/cases/{caseId}/readiness-recompute`: Formato inferido; GET com efeito de calculo sem persistir. DTO inferido/incompleto: ReadinessPreview.
- `EP-APR-001` POST `/v1/draft-versions/{versionId}/approve`: DTO inferido/incompleto: ApprovalDecisionRequest.
- `EP-APR-002` POST `/v1/draft-versions/{versionId}/reject`: DTO inferido/incompleto: ApprovalDecisionRequest.
- `EP-APR-003` POST `/v1/draft-versions/{versionId}/request-changes`: DTO inferido/incompleto: ApprovalDecisionRequest.
- `EP-APR-005` POST `/v1/drafts/{draftId}/exports`: Sincrono (201) x assincrono nao definido; modelado 201 (flag A ausente).
- `EP-AUD-001` GET `/v1/audit/events`: Nomes dos filtros de ator/recurso/acao inferidos da descricao.
- `EP-AUD-004` POST `/v1/audit/verify`: Parametros e formato do resultado nao definidos. DTO inferido/incompleto: AuditVerifyRequest.
- `EP-AUD-005` POST `/v1/audit/exports`: Parametros e formato do relatorio nao definidos. DTO inferido/incompleto: AuditExportRequest.
- `EP-AUD-006` GET `/v1/cases/{caseId}/audit`: Janela obrigatoria (REQ-API-056) aplicada por analogia ao caso; doc 05 nao confirma.
- `EP-AUTH-001` GET `/v1/session`: DTO inferido/incompleto: Session.
- `EP-AUTH-002` POST `/v1/session/switch-tenant`: Alvo da troca nao definido: REQ-API-007 proibe tenant em corpo/caminho/cabecalho e o doc 05 nao diz como indicar o destino. DTO inferido/incompleto: SwitchTenantRequest, SwitchTenantResponse.
- `EP-AUTH-003` POST `/v1/session/step-up`: Mecanismo de reautenticacao recente VERIFICAR (OPEN-API-004); corpo e resposta nao definidos. DTO inferido/incompleto: StepUpRequest.
- `EP-AUTH-004` POST `/v1/portal/links/redeem`: Criacao da sessao do contato a partir do link VERIFICAR (OPEN-API-003); formato da resposta nao definido. Falha sempre 404 link_invalid. DTO inferido/incompleto: PortalSession.
- `EP-BIL-001` GET `/v1/billing/plan`: DTO inferido/incompleto: BillingPlan.
- `EP-BIL-002` GET `/v1/billing/usage`: DTO inferido/incompleto: BillingUsage.
- `EP-BIL-004` POST `/v1/billing/plan/change`: Provedor de cobranca VERIFICAR (OPEN-API-012); resposta nao definida. DTO inferido/incompleto: PlanChangeRequest, BillingChangeResult.
- `EP-BIL-005` POST `/v1/billing/addons`: Provedor de cobranca VERIFICAR (OPEN-API-012); resposta nao definida. DTO inferido/incompleto: AddonPurchaseRequest, BillingChangeResult.
- `EP-CAS-001` GET `/v1/cases`: Filtro `area` do doc 05 nao tem coluna equivalente (04: specialty_id).
- `EP-CAS-003` GET `/v1/cases/{caseId}`: DTO inferido/incompleto: CaseDetail.
- `EP-CAS-006` PUT `/v1/cases/{caseId}/classification`: Corpo da classificacao inferido (tipo de acao, area). DTO inferido/incompleto: ClassificationPut, CaseDetail.
- `EP-CAS-007` POST `/v1/cases/{caseId}/classification/confirm`: Corpo da confirmacao nao definido. DTO inferido/incompleto: ClassificationConfirmRequest, CaseDetail.
- `EP-CAS-010` PUT `/v1/cases/{caseId}/members/{memberId}`: Corpo inferido (acesso e marca de responsavel). DTO inferido/incompleto: CaseMemberPut.
- `EP-CAS-013` GET `/v1/cases/{caseId}/readiness`: Formato dos itens que faltam nao definido. DTO inferido/incompleto: ReadinessReport.
- `EP-CAS-014` GET `/v1/cases/{caseId}/timeline`: Formato da linha do tempo nao definido. DTO inferido/incompleto: TimelineEntry.
- `EP-CAS-015` GET `/v1/cases/{caseId}/summary`: Formato do painel nao definido. DTO inferido/incompleto: CaseSummaryPanel.
- `EP-CAS-016` POST `/v1/cases/{caseId}/purge`: Campos do corpo (confirmacao, motivo, referencia de autorizacao) inferidos; resposta (sincrona 204 x assincrona 202) nao definida: modelado 202. DTO inferido/incompleto: PurgeRequest.
- `EP-CAS-017` POST `/v1/cases/{caseId}/legal-hold`: Corpo inferido ("aplica ou retira"). DTO inferido/incompleto: LegalHoldRequest.
- `EP-CLI-001` GET `/v1/clients`: Valores de filter[status] de cliente nao definidos (04 so tem archived_at).
- `EP-CLI-002` POST `/v1/clients`: Nome do campo do documento (CPF/CNPJ) em corpo nao definido; enum de `kind`: doc 05 EVT-005 diz person/company, 04 diz individual/company.
- `EP-CLI-003` POST `/v1/clients/search`: Nomes dos campos de busca inferidos; paginacao no POST de busca nao definida. DTO inferido/incompleto: ClientSearchRequest.
- `EP-DLN-010` POST `/v1/procedural-deadline-suggestions/{id}/dismiss`: DTO inferido/incompleto: SuggestionDismissRequest.
- `EP-DLN-011` GET `/v1/deadlines/upcoming`: Formato e janela da agenda nao definidos. DTO inferido/incompleto: UpcomingDeadline.
- `EP-DOC-002` POST `/v1/cases/{caseId}/documents/uploads`: URL assinada de upload do Storage VERIFICAR (OPEN-API-007); limites de tipo/tamanho a definir.
- `EP-DOC-003` POST `/v1/documents/uploads/{uploadId}/complete`: Corpo de resposta (documento e/ou versao) nao detalhado; modelado DocumentVersion.
- `EP-DOC-005` PATCH `/v1/documents/{documentId}`: Rotulos nao tem coluna no 04. DTO inferido/incompleto: DocumentUpdate.
- `EP-DOC-012` POST `/v1/document-versions/{versionId}/validate`: Corpo da validacao nao definido. DTO inferido/incompleto: DocumentValidateRequest.
- `EP-DOC-013` POST `/v1/document-versions/{versionId}/reject`: DTO inferido/incompleto: ReasonRequest.
- `EP-DOC-014` GET `/v1/cases/{caseId}/document-search`: Formato do resultado e parametros de busca semantica nao definidos; indice vetorial VERIFICAR (OPEN-API-020). DTO inferido/incompleto: DocumentSearchHit.
- `EP-DRF-004` POST `/v1/drafts/{draftId}/generate`: DTO inferido/incompleto: DraftGenerateRequest.
- `EP-DRF-007` POST `/v1/drafts/{draftId}/versions`: DTO inferido/incompleto: DraftVersionCreate.
- `EP-DRF-008` PATCH `/v1/draft-versions/{versionId}`: Edicao "por versao nao selada" x draft_working_copies (por minuta) no 04. DTO inferido/incompleto: DraftVersionPatch.
- `EP-DRF-009` GET `/v1/draft-versions/{versionId}/diff/{otherVersionId}`: Formato do diff nao definido. DTO inferido/incompleto: DraftVersionDiff.
- `EP-DRF-010` POST `/v1/draft-versions/{versionId}/seal`: Corpo nao definido. DTO inferido/incompleto: DraftSealRequest.
- `EP-DRF-011` POST `/v1/draft-versions/{versionId}/submit-review`: DTO inferido/incompleto: SubmitReviewRequest.
- `EP-DRF-014` PUT `/v1/draft-versions/{versionId}/variables/{name}`: DTO inferido/incompleto: DraftVariableValue.
- `EP-FIN-005` POST `/v1/fee-agreements/{id}/installments`: Parametros de geracao e formato de resposta (lista de parcelas) nao definidos. DTO inferido/incompleto: InstallmentsGenerateRequest.
- `EP-FIN-007` GET `/v1/finance/receivables`: Nomes dos filtros de vencimento inferidos.
- `EP-FIN-008` GET `/v1/finance/summary`: Parametros de periodo e formato nao definidos. DTO inferido/incompleto: FinanceSummary.
- `EP-IND-001` GET `/v1/indicators`: Formato nao definido. DTO inferido/incompleto: IndicatorCatalogItem.
- `EP-IND-002` GET `/v1/indicators/{code}`: Janela/granularidade: nomes e valores nao definidos. DTO inferido/incompleto: IndicatorSeries.
- `EP-IND-003` GET `/v1/dashboards/overview`: Formato nao definido. DTO inferido/incompleto: Dashboard.
- `EP-IND-004` GET `/v1/dashboards/productivity`: Formato nao definido. DTO inferido/incompleto: Dashboard.
- `EP-INT-009` POST `/v1/webhook-endpoints/{id}/test`: Resultado do teste nao definido. DTO inferido/incompleto: WebhookTestResult.
- `EP-INT-011` POST `/v1/webhook-deliveries/{deliveryId}/redeliver`: DTO inferido/incompleto: RedeliverRequest.
- `EP-MEM-002` POST `/v1/members/invitations`: Corpo do convite inferido (email nao e coluna de memberships). DTO inferido/incompleto: MemberInvite.
- `EP-MEM-006` POST `/v1/members/invitations/{token}/accept`: Token do convite em segmento de caminho (vaza em log de acesso); corpo do aceite nao definido. DTO inferido/incompleto: MemberInvitationAccept.
- `EP-NOT-004` GET `/v1/notification-preferences`: Sem DTO. DTO inferido/incompleto: NotificationPreferences.
- `EP-NOT-005` PUT `/v1/notification-preferences`: Sem DTO. DTO inferido/incompleto: NotificationPreferences, NotificationPreferences.
- `EP-OPS-002` GET `/v1/health`: Formato nao definido. DTO inferido/incompleto: Health.
- `EP-OPS-003` GET `/v1/ready`: Formato nao definido; apenas rede interna. DTO inferido/incompleto: Health.
- `EP-POR-001` GET `/v1/portal/cases`: DTO inferido/incompleto: PortalCase.
- `EP-POR-002` GET `/v1/portal/cases/{caseId}`: DTO inferido/incompleto: PortalCase.
- `EP-POR-007` GET `/v1/portal/messages`: Formato nao definido. DTO inferido/incompleto: PortalMessage.
- `EP-REQ-007` POST `/v1/document-requests/{requestId}/items/{itemId}/link-document`: DTO inferido/incompleto: LinkDocumentRequest.
- `EP-REQ-009` GET `/v1/request-templates`: Formato e filtro por tipo de acao nao definidos. DTO inferido/incompleto: RequestTemplate.
- `EP-SUP-002` POST `/v1/support/grants`: Escopo da concessao nao definido.
- `EP-SUP-004` GET `/internal/v1/tenants/{tenantId}/diagnostics`: tenantId no caminho contraria REQ-API-007 (tenant derivado do token); autenticacao da equipe da plataforma nao definida. DTO inferido/incompleto: Diagnostics.
- `EP-SUP-005` POST `/internal/v1/tenants/{tenantId}/suspend`: tenantId no caminho contraria REQ-API-007; autenticacao da equipe da plataforma e corpo nao definidos. DTO inferido/incompleto: SuspendRequest.
- `EP-TEN-005` GET `/v1/permissions`: Formato da matriz efetiva inferido; doc 05 so descreve em prosa. DTO inferido/incompleto: PermissionMatrix.
- `EP-TEN-006` PUT `/v1/permissions/roles/{role}`: Corpo e resposta inferidos; doc 05 so diz "substitui a matriz de um papel". DTO inferido/incompleto: RolePermissionsReplace, PermissionMatrix.
- `EP-TPL-001` GET `/v1/templates`: Biblioteca global (templates fora do tenant) sem tabela/escopo definido no 04.
- `EP-TPL-004` POST `/v1/templates/{templateId}/versions`: Origem do arquivo da versao nao definida. DTO inferido/incompleto: TemplateVersionCreate.
- `EP-TPL-007` GET `/v1/clauses`: Sem DTO no doc 05 nem tabela no 04. DTO inferido/incompleto: Clause.
- `EP-TPL-008` POST `/v1/clauses`: Sem DTO no doc 05 nem tabela no 04. DTO inferido/incompleto: ClauseWrite, Clause.
- `EP-TPL-009` PATCH `/v1/clauses/{clauseId}`: Sem DTO no doc 05 nem tabela no 04. DTO inferido/incompleto: ClauseWrite, Clause.
- `EP-TSK-001` GET `/v1/tasks`: Parametro para ampliar escopo com task.read_all nao definido.
- `EP-WFL-002` POST `/v1/workflows`: Regras de transicao sem formato definido. DTO inferido/incompleto: WorkflowCreate.
- `EP-WFL-003` PATCH `/v1/workflows/{workflowId}`: Corpo nao definido. DTO inferido/incompleto: WorkflowUpdate.
- `EP-WFL-004` POST `/v1/workflows/{workflowId}/publish`: DTO inferido/incompleto: SubmitReviewRequest.
- `EP-WFL-006` POST `/v1/cases/{caseId}/workflow/steps/{stepId}/approve`: DTO inferido/incompleto: SubmitReviewRequest.
- `EP-WFL-007` POST `/v1/cases/{caseId}/workflow/steps/{stepId}/reject`: DTO inferido/incompleto: ReasonRequest.
- `EP-WHK-001` GET `/v1/webhooks/whatsapp`: Contrato da Meta VERIFICAR (OPEN-API-010).
- `EP-WHK-002` POST `/v1/webhooks/whatsapp`: Contrato da Meta VERIFICAR (OPEN-API-010). DTO inferido/incompleto: WhatsappInboundNotification.
- `EP-WPP-002` POST `/v1/whatsapp/accounts`: Onboarding e credenciais VERIFICAR (OPEN-API-010). DTO inferido/incompleto: WhatsappAccountCreate.
- `EP-WPP-005` POST `/v1/message-templates`: Submissao/aprovacao pelo provedor VERIFICAR (OPEN-API-011).
- `EP-WPP-006` POST `/v1/message-templates/{id}/sync`: DTO inferido/incompleto: SyncRequest.
- `EP-WPP-010` POST `/v1/messages/{messageId}/retry`: DTO inferido/incompleto: MessageRetryRequest.
- `EP-WPP-011` GET `/v1/clients/{clientId}/messaging-status`: DTO inferido/incompleto: MessagingStatus.
