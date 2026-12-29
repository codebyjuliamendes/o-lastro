# Integração front ↔ back em desenvolvimento local

Dados 100% sintéticos. Nada disto vale para staging ou produção.

## Subir

```bash
scripts/dev-api.sh                 # Postgres (docker lastro-dev-api-pg, 127.0.0.1:54334) + migrações + seed + API em :3000 (primeiro plano)
cd web && npx vite --port 5181     # front; chama /api/* e o Vite repassa para a API com o token de dev
scripts/dev-api.sh token           # JWT de dev (1h) para curl direto em :3000
scripts/dev-api.sh down            # para o contêiner (Ctrl+C para a API)
docker rm -f lastro-dev-api-pg     # zera o banco (o próximo `up` migra e semeia de novo)
```

- `.dev/` (fora do git) guarda o par ES256 (`jwk-private.json`, `jwks.json`), `secrets.env` (PII_*, PORTAL_LINK_SECRET, AUTH_ISSUER/AUDIENCE) e `seed.json` (tenantId, userId, caseIds).
- O seed (`tools/dev-seed.ts`) é idempotente: se o tenant de dev já existe, não insere nada. Cria 1 escritório, 1 advogada (owner), 3 clientes, 3 casos, 4 documentos com páginas e texto, 6 fatos propostos com citação documento+página (RI-2; 1 já confirmado), 1 minuta com uma versão e prazos interno e processual.
- API roda com `NODE_ENV=development`, `STORAGE_DRIVER=double` (Storage em memória: URL de download e upload não guardam arquivo entre reinícios) e login `lastro_dev_api` (membro só de `app_backend`).
- Proxy (`web/build/dev-api-proxy.ts`): só em `vite serve`; `/api/x` → `http://localhost:3000/x` (mude com `LASTRO_API_URL`), injeta `Authorization: Bearer` cunhado no servidor do Vite e renovado 5 min antes de expirar. Sem `.dev/`, não injeta nada (a API devolve 401). O `vite build` não monta proxy nem token.

## Convenções que o front precisa seguir

- Base: `/api/v1/...`. Erros em `application/problem+json` (`type`, `title`, `status`, `code`, `requestId`, `retryable`).
- Listas: `{ data: [...], page: { nextCursor, hasMore } }`; paginar com `?limit=&cursor=`.
- Todo POST que muda estado exige `Idempotency-Key` (8+ caracteres, único por intenção).
- Atualizações com concorrência (PATCH, revisão de fato, confirmação de prazo, submit-review) exigem `If-Match` com o `ETag` lido no GET (ex.: `W/"1"`).
- Tenant nunca vai no caminho nem no corpo: vem do token.

## Rotas principais

Formatos resumidos de `contracts/openapi/v1.yaml` (schemas em `contracts/openapi/components/schemas.yaml`). ✅ = chamada provada pelo proxy em 28/12 com o seed.

| Área | Método e rota | Corpo | Resposta (resumo) |
|---|---|---|---|
| Clientes | `GET /v1/clients` ✅ | – | `ClientPage`: `{id, kind, name, legalName, documentKind, documentLast4, responsibleId, archivedAt, rowVersion}` |
| Clientes | `POST /v1/clients` | `ClientCreate` | 201 `Client` + ETag |
| Clientes | `GET /v1/clients/{clientId}` · `PATCH` (If-Match) | `ClientUpdate` | `Client` |
| Casos | `GET /v1/cases` ✅ | filtros `filter[stage\|status\|responsibleId\|area\|readinessMin]` | `CasePage`: `{id, clientId, code, title, status, stage, responsibleId, visibility, claimValue, openedAt, rowVersion}` |
| Casos | `POST /v1/cases` | `CaseCreate` | 201 `Case` |
| Casos | `GET /v1/cases/{caseId}` | – | `CaseDetail` (caso + classificação + índice + pendências) |
| Índice | `GET /v1/cases/{caseId}/readiness` ✅ | – | `ReadinessReport`: `{caseId, pct, formulaVersion, stepsCounted, stepsCompleted, computedAt, missingItems[{part, completed, counted}]}` |
| Documentos | `GET /v1/cases/{caseId}/documents` ✅ | – | `DocumentPage`: `{id, caseId, title, docType, origin, currentVersionId, visibleToClient, legalHold}` |
| Documentos | `POST /v1/cases/{caseId}/documents/uploads` → `POST /v1/documents/uploads/{uploadId}/complete` | `UploadInitRequest` / – | URL assinada; depois 201 `DocumentVersion` |
| Documentos | `GET /v1/document-versions/{versionId}` | – | `DocumentVersion` (hash, varredura, OCR) |
| Páginas | `GET /v1/document-versions/{versionId}/pages` ✅ | – | `DocumentPagePage`: `{id, pageNo, legibilityScore, currentRevision}` (sem texto) |
| Páginas | `GET /v1/document-versions/{versionId}/pages/{pageNo}` | – | `DocumentPageText` (texto + confiança) |
| Documentos | `POST /v1/document-versions/{versionId}/download-url` | – | `DownloadUrl` (com Storage double não há arquivo real) |
| Fatos | `GET /v1/cases/{caseId}/facts` ✅ | – | `FactPage`: `{id, factType, label, valueText, valueNumeric, valueDate, confidence, status: proposed\|confirmed\|rejected…, reviewedBy, citations[{quote, pageNo, documentVersionId, charStart, charEnd}]}` |
| Fatos | `GET /v1/facts/{factId}` | – | `Fact` + ETag |
| Fatos: confirmar / rejeitar | `POST /v1/facts/{factId}/review` ✅ (If-Match + Idempotency-Key) | `{decision: "confirmed"\|"rejected", reason?}` | `Fact` |
| Fatos: corrigir | `PATCH /v1/facts/{factId}` (If-Match) | `FactCorrection` | `Fact` (gera revisão, preserva original) |
| Minutas | `GET /v1/cases/{caseId}/drafts` ✅ · `POST` | `DraftCreate` | `DraftPage`: `{id, caseId, title, templateVersionId, currentApprovedVersionId}` |
| Minutas | `GET /v1/drafts/{draftId}` · `GET/POST /v1/drafts/{draftId}/versions` | `DraftVersionCreate` | `DraftDetail` / `DraftVersion` |
| Minutas | `GET /v1/draft-versions/{versionId}` · `PATCH` (If-Match) | `DraftVersionPatch` | `DraftVersion` (conteúdo em blocos, citações, hash, `reviewState`) + ETag |
| Aprovação | `POST /v1/draft-versions/{versionId}/submit-review` (If-Match) | `SubmitReviewRequest` | `DraftVersion` |
| Aprovação | `POST /v1/draft-versions/{versionId}/approve` · `/reject` · `/request-changes` | `ApprovalDecisionRequest` | 201 `Approval` |
| Exportação | `POST /v1/drafts/{draftId}/exports` · `GET` | `ExportCreate` | `Export` (só a última versão aprovada, hash idêntico, RI-3) |
| Exportação | `POST /v1/exports/{exportId}/download-url` | – | `DownloadUrl` |
| Prazos | `GET /v1/deadlines/upcoming` ✅ | – | `UpcomingDeadlinePage`: `{id, type: internal\|procedural, caseId, title, dueAt, isFatal, status}` |
| Prazos | `GET/POST /v1/cases/{caseId}/procedural-deadlines` ✅ · `POST /v1/procedural-deadlines/{id}/confirm` (If-Match) | `ProceduralDeadlineCreate` | `ProceduralDeadline` (sempre confirmado por pessoa, RI-4) |
| Prazos | `GET/POST /v1/cases/{caseId}/internal-deadlines` | `InternalDeadlineCreate` | `InternalDeadline` |
| Prazos | `GET /v1/cases/{caseId}/procedural-deadline-suggestions` · `POST …/{id}/accept` | `SuggestionAcceptRequest` | sugestão vira prazo NÃO confirmado |

## Limites conhecidos

- `GET /v1/me` responde 404 com o seed (perfil ainda não resolvido para esse usuário); o front não deve depender dele por ora.
- Storage é double em memória: upload/download funcionam só enquanto a API está de pé; o seed não grava arquivo de documento, só páginas e texto.
- Sem worker rodando: extração/OCR/geração de minuta enfileiram, mas não processam (o seed já traz fatos e texto prontos).
