# Integração do app da equipe com o backend (fonte HTTP)

Código: `web/src/app/domain/http/` — `api.ts` (cliente fetch tipado), `mapeadores.ts` (API → AppState por fatia),
`sincronia.ts` (hidratação e tradução de gravações), `fonte-http.ts` (adaptador da porta `StateSource`),
`iniciar.ts` (seleção) e `Conexao.tsx` (telas de carregando/falha). Testes: `web/tests/http-fonte.test.ts`.

## Como ligar

1. Suba o NestJS em `localhost:3000` e o proxy do Vite (`/api` → `localhost:3000`, com o token injetado pelo proxy;
   o front não guarda credencial).
2. Em `web/`: `VITE_DATA_SOURCE=api npm run dev` (ou `.env.local` com `VITE_DATA_SOURCE=api`).
3. Sem a variável (padrão), tudo continua em localStorage: demonstração e testes inalterados.

Com `api`: o `main.tsx` instala o adaptador HTTP **antes** de importar os stores, mostra "Carregando dados do
escritório…", lê tudo e só então monta o `AppShell`. Se o backend não responder (ou devolver 401/403), aparece
"Servidor indisponível" com o motivo e o botão "Tentar de novo" — nunca dado inventado no lugar.

## Como funciona

- **Leitura** (síncrona para os stores): cache hidratado antes do primeiro render. Hidratação lê
  `GET /v1/session`, `/v1/clients`, `/v1/cases`, `/v1/members` (opcional: exige `member.read`) e, por caso,
  documentos (+ detalhe com versões + texto das páginas), fatos, minutas (+ versões), prazos internos e processuais.
- **Gravação**: as telas continuam chamando as regras puras; o adaptador compara o estado antes/depois e traduz só as
  transições abaixo. Fila serial; depois de cada lote, **invalidação + refetch** (ADR-014): o servidor tem a palavra
  final. Recusa (403, 409/412, 422…) vira aviso "Não gravou no servidor - …" e o estado volta ao do servidor.
- POST leva `Idempotency-Key`; PATCH/confirmações levam `If-Match: W/"rowVersion"` guardado no meta da hidratação.

## Mapa ação → endpoint

| Ação na tela (regra) | Endpoint |
|---|---|
| Conferir fato (`confirmFact`) | `POST /v1/facts/{id}/review` `{decision:"confirmed"}` + If-Match (EP-AIX-005) |
| Rejeitar fato (`rejectFact`) | `POST /v1/facts/{id}/review` `{decision:"rejected"}` + If-Match (EP-AIX-005) |
| Corrigir fato (`correctFact`, `correctFactWithSource`) | `PATCH /v1/facts/{id}` merge-patch `{valueText}` + If-Match (EP-AIX-004) |
| Validar documento (`validateDocument` aprovado) | `POST /v1/document-versions/{versãoCorrente}/validate` (EP-DOC-012) |
| Pedir reenvio (`validateDocument` rejeitado) | `POST /v1/document-versions/{versãoCorrente}/reject` `{reason}` (EP-DOC-013) |
| Enviar minuta para revisão (`submitForReview`) | `POST /v1/draft-versions/{id}/submit-review` (DRF-011) |
| Aprovar minuta (`approveDraft`) | `POST /v1/draft-versions/{id}/approve` `{contentHash}` com o hash **do servidor** (APR-001; RI-1/RI-3) |
| Rejeitar minuta (`rejectDraft`) | `POST /v1/draft-versions/{id}/reject` `{reason}` (APR-002) |
| Criar prazo interno (`addInternalDeadline`) | `POST /v1/cases/{id}/internal-deadlines` (EP-DLN-002) |
| Prazo processual novo criado pela equipe | `POST /v1/cases/{id}/procedural-deadlines` (EP-DLN-005; nasce pendente) |
| Confirmar candidato a prazo (`decideDeadline` confirm) | `POST /v1/procedural-deadlines/{id}/confirm` + If-Match (EP-DLN-007; RI-4) |

## O que fica só local (lacunas)

- **Configuração e catálogo**: tipos de caso (modelos, checklist, etapas), especialidades e políticas do escritório
  vêm da seed; o caso da API é casado com o modelo pela `specialtyId` (ou o primeiro). `GET /v1/tenant/settings`
  e workflows não foram mapeados.
- **Pedidos de documento** (`requests`): módulo `requests` existe na API, mas não foi mapeado; pedidos da seed somem
  (apontam casos inexistentes).
- **Trilha de auditoria** exibida é a local (RI-5 real está no servidor; `audit` da API não foi lida).
- **Exportação** (`exportDraft`): fica local; APR-005/007 (exportar e URL assinada) não ligados.
- **Gerar minuta, extração/IA, criar caso, receber documento, enviar pedido**: ficam locais (DRF-002/004, EP-AIX-001,
  EP-CAS-002, EP-DOC-002/003 com upload direto ainda não ligados). Itens criados assim não têm id do servidor e
  somem no próximo refetch.
- **Descartar candidato / ajustar data de candidato** (`decideDeadline` discard, `adjustCandidateDeadline`): sem
  tradução (EP-DLN-006 PATCH não mapeado); o refetch desfaz.
- **Sugestões de prazo da IA** (EP-DLN-008..010): não lidas (não têm data; só `hintText`).
- **Índice de Preparação (RI-6)**: o servidor manda `readiness` no caso (guardado em `meta.readiness`), mas a tela
  ainda mostra o cálculo local.
- **Clientes**: e-mail/telefone vêm de contatos (EP-CLI-007), não lidos; CPF só os 4 últimos dígitos (mascarado).
- **Fato**: histórico de revisões e origem humana não vêm da API (`history: []`, `origin: 'ai'`); a linha citada é
  achada procurando o trecho no texto da página.
- **Minuta rejeitada**: o motivo está nas aprovações (APR-004), não lido; a tela mostra texto genérico.
- **Troca de usuário** (seletor de perfil da demonstração) só muda a tela; quem age no servidor é o dono do token.
- **"Restaurar demonstração"** em modo api só reinicia o estado local até o próximo refetch; não apaga nada no servidor.
- Áreas com fatia própria (comunicação, financeiro, privacidade…) continuam em localStorage.
