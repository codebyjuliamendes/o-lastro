# CLAUDE.md — Plataforma de Gestão Jurídica com IA (arquivo-mestre)

Leia este arquivo inteiro antes de qualquer tarefa. Detalhe vive nos docs referenciados (seção 4). Em conflito: regras invioláveis (seção 2) > ADR Aceito > este arquivo > docs 01-10 > pesquisa. Conflito entre docs: não escolher sozinho; registrar em `docs/PENDENCIAS.md` (seção 9).

## 1. Identidade e missão

- Produto: SaaS multi-tenant de gestão jurídica com IA para escritórios de advocacia do Brasil. Nasce em São Luís/MA e Nordeste; é NACIONAL.
- Missão: tirar o advogado do trabalho documental repetitivo sem tirar dele a decisão. A IA propõe e cita a fonte; o humano confere, aprova e assume.
- Diferenciais, em ordem: (1) governança com aprovação humana registrada; (2) rastreabilidade por página + revisor assistivo; (3) implantação assistida; (4) Índice de Preparação / gestão de equipe; (5) minuta no .docx do escritório.
- Ciclo central: solicitação documental -> upload (portal/WhatsApp) -> OCR/extração com documento+página -> validação humana -> minuta -> revisão -> aprovação formal -> exportação da versão aprovada.
- Licença de software com preço fixo. Implantação e serviço jurídico em contratos separados (Res. OAB-RJ 616/2026 presume irregular preço único software+serviço, success fee e gestão de carteira por terceiro; texto só por notícias: VERIFICAR).
- Preço-alvo >= R$ 1.000/mês (hipótese H7, sem dado público de disposição a pagar).
- Escopo: produto COMPLETO. Nada é cortado; muda só a ORDEM (fases, seção 6).
- Ordem: backend primeiro; front em paralelo no Figma, contrato-primeiro (seção 8).
- Fundadora: Júlia (decide; nunca assumir por ela). Equipe pequena: preferir tecnologia chata (agente `backend-design:boring-tech-advisor`).

## 2. REGRAS INVIOLÁVEIS

Cada regra tem trava técnica E teste bloqueante em CI. Prompt, política ou botão escondido no front NÃO contam como controle. Código que enfraquece qualquer regra: não escrever; parar e perguntar.

| # | Regra | Trava técnica (onde está definida) | Prova |
|---|---|---|---|
| RI-1 | IA nunca aprova, assina nem protocola | Atores de IA são `actor_type='ai'` com papel de banco `ai_worker` SEM acesso a `approvals`, exportação, prazos processuais, assinatura, protocolo; LLM sem ferramentas de efeito (só `ler`/`propor`); `approvals` é a ÚNICA porta ao estado `approved`; sem certificado ICP-Brasil no sistema (doc 06 §10, ADR-009, ADR-023) | ARQ-CI-011/013/016; QLT-GOV |
| RI-2 | Todo dado extraído cita documento + página | `fact_evidence` NOT NULL; verificação de grounding; `fact_id` na minuta; sem página = não persiste como fato (ADR-011) | ARQ-CI-015; harness SPK-02 |
| RI-3 | Exportação só da ÚLTIMA versão aprovada, idêntica a ela | Snapshot selado + hash; download condicionado; versão editada após aprovação invalida a aprovação (ADR-009, doc 03 §9) | ARQ-CI-013 |
| RI-4 | Prazo processual sempre confirmado por humano | Dados segregados (interno x processual), CHECK, cron sem privilégio sobre processual; captura gera só CANDIDATO a prazo (ADR-018) | ARQ-CI-014 |
| RI-5 | Auditoria e versões imutáveis | Append-only por privilégio + trigger + hash encadeado + âncora; correção = novo registro (ADR-010, ADR-026) | ARQ-CI-012 |
| RI-6 | Índice de Preparação Processual por caso | Cálculo determinístico, fórmula versionada, sem IA, sem juízo de mérito (ADR-019) | Testes de fórmula/recálculo |
| RI-7 | Isolamento por tenant provado em CI | `tenant_id` + RLS `ENABLE`+`FORCE` em toda tabela; FKs compostas; sem `BYPASSRLS`; suíte gerada do catálogo + controle negativo (ADR-003, ADR-025, doc 07 SEC-CI-001..017) | ARQ-CI-001..010; SEC-CI-012 |

Regras complementares (também invioláveis):
- **Nunca prometer "zero retenção"** nem "aprovado/chancelado pela OAB" (em código, UI, texto, contrato, marketing). TAC da Res. CFOAB 16/2026 não é aprovação. Texto de limites de IA vem do glossário do doc 09 §15.1.
- ZDR é "controles configurados + evidência", nunca garantia absoluta. Provedor sem ZDR `aprovado` e vigente: tarefa vira `PRECISA_HUMANO`, não cai em outro provedor (REQ-IA-PRV-002).
- **Jurisdição/seccional é atributo do tenant** (UF da seccional da OAB do escritório), não constante no código. Regras por UF (ex.: Res. OAB-RJ 616/2026 vale só ao RJ) vivem em mapa de conformidade por UF, dado/configuração. Hoje `app.tenants` NÃO tem o atributo (`oab_uf` existe só em `memberships`, doc 04 §6): criar via migração expand/contract; registrar em PENDENCIAS.
- Tenant NUNCA vem de caminho, corpo ou cabeçalho: derivado do token no servidor (REQ-API-007).
- Dado real de cliente: proibido em teste, staging, log, prompt de depuração (seção 9).
- `service_role` proibida em código de front e sem escopo; Data API não expõe schema de negócio (ADR-007).
- Logs/telemetria sem conteúdo de documento, prompt/resposta completos, CPF ou telefone em claro (OBS-003).

## 3. Stack e decisões vigentes

Status dos ADRs em `03_arquitetura_adrs.md` §14: TODOS "Proposto" até aprovação da fundadora e conclusão dos spikes (seção 6). Trabalhar conforme o ADR; se o spike refutar, parar e abrir ADR novo. Ao aceitar: atualizar status no doc e em `docs/adr/`.

| Camada | Decisão vigente | Referência | Status |
|---|---|---|---|
| Front | Next.js + TypeScript, Tailwind + shadcn/ui; sem regra de negócio | ADR-006 | Proposto (stack da spec) |
| Back | NestJS, monólito modular, módulos MOD-01..25 com fronteiras por porta `*.port.ts` | ADR-006, doc 03 §3 | Proposto |
| Banco | Supabase Postgres, RLS por `tenant_id`, SQL explícito com transação por requisição e contexto de tenant (`app.begin_request`) | ADR-003, ADR-007, doc 04 | Proposto |
| Fronteiras (D1) | NestJS = TODA regra e autorização; workers = trabalho pesado; no máximo 1 Edge Function de ingress (sem regra); cron só enfileira | ADR-001, ARQ-EDG-001..004 | Proposto |
| Worker (D2) | Node/TypeScript único; exceção: 1 serviço Python isolado, só se SPK-01/02 reprovar em Node, via novo ADR | ADR-002 | Proposto |
| RLS + app (D3) | RLS para isolamento (inclusive para o backend) + autorização fina na aplicação + invariantes em SQL | ADR-003 | Proposto |
| IA (D4) | Porta `LlmGateway` tipada, UM provedor em produção, adaptador alternativo testado; modelo fixado (sem alias móvel); `ai_call_ledger` sem conteúdo | ADR-004, doc 06 §9 | Proposto |
| Filas (D5) | Supabase Queues (`pgmq`) atrás de `JobPublisher/Consumer`; outbox transacional; DLQ de aplicação; idempotência obrigatória | ADR-005, ADR-008 | Proposto |
| Tempo real | Broadcast privado como sinal de invalidação + refetch; portal sem Realtime na Fase 1 | ADR-014, ARQ-RT-006 | Proposto |
| Storage | Bucket privado único, chave por tenant/caso, upload direto, download por URL assinada emitida pela API | ADR-015 | Proposto |
| Identidade | Supabase Auth (equipe e cliente); portal por link com mitigação de prefetch | ADR-016 | Proposto |
| WhatsApp | Meta Cloud API; ingress na Edge Function; envio por worker idempotente; conta por tenant | ADR-017 | Proposto |
| Documentos | Modelo canônico de minuta em blocos; DOCX/PDF a partir do modelo do escritório | ADR-012 | Proposto |
| OCR/extração | Texto nativo primeiro; OCR sob porta `OcrEngine`; extração com evidência | ADR-013 | Proposto |
| Busca vetorial | `pgvector` escopado por caso, varredura exata inicial | ADR-024 | Proposto |
| Hospedagem | PaaS de contêineres (alvo) ou VM+Compose; fornecedor/região via SPK-12 | ADR-021 | Proposto |
| API | REST `/v1`, `problem+json` (RFC 9457), `If-Match`/ETag, Idempotency-Key | doc 05 | Proposto |

### 3.1 PROPOSTAS pendentes de aprovação da fundadora (NÃO tratar como decididas)

- **P-IA-1 Provedor único via OpenRouter (a fundadora pagaria).** Pesquisa: ZDR por conta/guardrail/requisição e opt-out de treino confirmados na documentação lida. NÃO confirmados: política padrão de logging, DPA, parâmetro exato da requisição, status da atualização de triagem de 27/10/2026, certificações. CONFLITO a resolver em ADR: ADR-004 rejeitou "gateway/agregador de terceiros" (opção D: intermediário extra recebendo dado sigiloso). Implementar SEMPRE atrás de `LlmGateway`; adaptador OpenRouter só com ZDR obrigatório; Plano B: chave direta (Anthropic/Google) para dados sensíveis. Até a pendência fechar: dados sintéticos apenas.
- **P-ARQ-1** Aceitar ADR-001..005 (D1-D5) como estão.
- **P-ARQ-2** Hospedagem (SPK-12) e região.
- **P-ARQ-3** Mapa de fases 0-7 da seção 6 (derivado de R0-R9 do doc 02 e F0-F4 do doc 09; docs 11/12 prevalecem após aprovação).
- **P-DAT-1** Coluna de jurisdição/seccional em `tenants` + mapa de conformidade por UF.
- **P-NEG-1** Captura de processos: fornecedor privado com termos de revenda lidos; DataJud público é proibido para uso comercial (termos V1.2); DJEN sem API oficial lida para terceiros: consultar CNJ antes de integrar. Fases de captura: manual + candidatos a prazo -> DJEN/fornecedor -> andamentos via fornecedor.
- **P-NEG-2** Margem do plano de R$ 1.000 cai de ~74% para ~54-70% com captura via fornecedor (tabela Judit, fonte do fornecedor): medir, não assumir; plano com franquia de processos e excedente por bloco é recomendação da pesquisa, não decisão.

Medir custo por unidade (tokens/página, minutas/caso, mensagens) desde o primeiro spike: são premissas, não medidas.

## 4. Mapa de documentos: quando ler

Origem atual: `/home/claude/docs_produto/` e `/home/claude/reports/`. Destino no repo: `docs/produto/`, `docs/pesquisa/`, `docs/fases/`. Docs são grandes: usar `grep -n '^## '` e ler por seção, nunca inteiros.

| Doc | Conteúdo | Ler quando |
|---|---|---|
| 01 `01_visao_estrategia_produto.md` | Visão, personas, JTBD, posicionamento, planos/preço (H7), GTM, métricas MET-G/MET-I, hipóteses, riscos, DIF/PAR | Escrever spec de feature; texto de produto; dúvida de "para quem/por quê"; métricas e guarda-corpos "0" |
| 02 `02_epicos_roadmap_backlog.md` | REQ transversais, épicos EP-01..36, histórias US com DADO/QUANDO/ENTÃO, releases R0..R9, dependências, BEY | Antes de planejar qualquer entrega; critério de aceite; dependência entre épicos |
| 03 `03_arquitetura_adrs.md` | C4, módulos MOD-01..25, fronteiras D1, filas/outbox, multi-tenancy, governança §9, ADR-001..026, spikes SPK-01..12 §15, riscos | Qualquer decisão estrutural; criar/alterar módulo; fila, worker, Edge Function; spikes e portões |
| 04 `04_modelo_de_dados.md` (~300 KB) | Convenções do esquema §4, ER, DDL ordenado §6, RLS §7, travas §8, auditoria §9, migrações seguras §12, testes §14, dicionário (apêndice A) | Criar/alterar tabela, RLS, migração, índice, trigger. Ler SÓ a seção/tabela tocada (`grep -n 'create table app.<nome>'`) |
| 05 `05_api_eventos.md` | Convenções REST §2, auth/authz, idempotência, erros §8, operações assíncronas, catálogo EP-xxx-nnn §11, webhooks, eventos/outbox §14 | Criar endpoint/DTO/evento; gerar OpenAPI; contrato para o front |
| 06 `06_pipeline_ia.md` | Ingestão, extração com citação, triagem, revisor, minuta, RAG, provedores/ZDR §9, travas §10, prompt injection §11, golden sets/go-no-go §12, custos, HITL §15 | Qualquer chamada de IA; OCR; extração; avaliação; custo por página |
| 07 `07_seguranca_lgpd_oab.md` | Classificação de dados, STRIDE, segredos, criptografia, retenção, sigilo, LGPD, auditoria, OAB §14, SEC-CI §17, pentest | Mudança de superfície de ataque; dado pessoal; retenção; texto jurídico/OAB; testes de isolamento |
| 08 `08_qualidade_devops.md` | Pirâmide de testes QLT-*, CI/CD, ambientes ENV-*, migrações ENV-020..030, observabilidade OBS-*, SLOs, runbooks, DoR/DoD §10, custos, readiness | Escrever teste; pipeline; log/métrica; DoR/DoD; runbook; release |
| 09 `09_integracoes_portal_ux.md` | WhatsApp, e-mail, assinatura, calendário, tribunais, billing, portal §10, mapa de telas por papel §11, fluxos FLX §12, design system/tokens/CMP §13, estados §14, textos MSG §15, visão de fonte §16, acessibilidade §17 | Integração externa; qualquer tela; copy; design system; Figma |
| 10 Design system e Figma (`10_design_system_figma.md`) | Tokens, componentes, mapa de telas SCR-xxx, fluxo Figma→código | Antes de desenhar ou implementar qualquer tela |
| 00 Documento Mestre (`00_DOCUMENTO_MESTRE.pdf`) | Síntese executiva: contexto nacional, preço, OpenRouter, tribunais, OAB, nome/marca | Visão consolidada e decisões da fundadora; em divergência com 01-12, vale o mais recente e registrar a divergência |
| 11 `docs/fases/11_tickets_fases_0_3.md` | Tickets das Fases 0-3 (a criar) | Início de qualquer trabalho nas Fases 0-3 |
| 12 `docs/fases/12_tickets_fases_4_7.md` | Tickets das Fases 4-7 (a criar) | Início de qualquer trabalho nas Fases 4-7 |
| Pesquisa A `Preço custo OAB tribunais LegalTech.md` | Preço, custo, margem, OpenRouter, OAB, tribunais, mercado, pendências numeradas | Preço/planos; custo de IA/captura; texto regulatório; escolha de fornecedor de tribunais |
| Pesquisa B `Benchmarking software jurídico Brasil.md` | Concorrentes, paridade, evidência de marketing | Decidir paridade/"além"; comparativo; nunca afirmar "concorrente não tem" (não encontrado != não existe) |

Regra de citação: ao implementar, referenciar IDs (REQ-/ADR-/MOD-/EP-/US-/SEC-/QLT-/EP-xxx-nnn do doc 05) no PR e no código de teste. Sem ID estável = sem rastreabilidade = pedir/criar o ID no doc de origem.

## 5. Método de trabalho

Fluxo obrigatório por item: **spec -> plano -> testes -> implementação -> verificação**. Não pular etapa; não implementar sem ticket (docs 11/12) e DoR atendida (seção 10).

1. **Spec.** Ticket de `docs/fases/*` + IDs de origem. Faltou critério? `product-management:write-spec`. Ambíguo/criativo: `superpowers:brainstorming` (curto; não repetir perguntas respondidas aqui).
2. **Plano.** `superpowers:writing-plans`. Antes de codar: `backend-design:think-before-coding`. Plano lista: regras RI tocadas, tabelas/migrações, endpoints, eventos, testes, flags, custo por unidade.
3. **Testes primeiro.** `superpowers:test-driven-development`; `backend-design:testing-with-discernment`. Regras invioláveis: teste vermelho antes (RLS, trava, citação).
4. **Implementação.** Diff mínimo, uma fatia vertical. Isolar em worktree: `superpowers:using-git-worktrees`.
5. **Verificação.** `superpowers:verification-before-completion`: rodar os comandos reais (seção 7), colar a saída, só então declarar pronto. Nunca "deve funcionar".
6. **Revisão.** `superpowers:requesting-code-review` e agentes (abaixo). Receber crítica com `superpowers:receiving-code-review`.
7. **Registro.** Atualizar `docs/PROGRESS.md` (seção 11).

### 5.1 Skills por situação (usar os nomes exatos; se não existir na sessão: `SearchSkills`/`ListSkills`, nunca inventar)

| Situação | Skill |
|---|---|
| Desenhar módulo/serviço/fila | `backend-design:design`; `backend-design:think-before-coding`; `backend-design:boring-by-default` |
| Auditar backend existente | `backend-design:audit` |
| Modelagem, migração | `backend-design:data-modeling-discipline`; `backend-design:migration-safety`; `backend-design:review-migration` (toda migração) |
| Consulta lenta / N+1 | `backend-design:explain-this-query`; `backend-design:hunt-n-plus-one`; `backend-design:query-discipline` |
| Autenticação/autorização | `backend-design:auth-and-authorization` |
| Erros, idempotência, efeitos colaterais | `backend-design:error-handling-as-design`; `backend-design:idempotency-and-side-effects` |
| Segurança de todo diff | `backend-design:security-discipline` |
| Logs/métricas/traços | `backend-design:observability-by-default` |
| Desempenho/escala | `backend-design:performance-and-scaling` |
| Bug | `superpowers:systematic-debugging`; `backend-design:debugging-discipline` |
| Supabase (qualquer tarefa) | `supabase:supabase` ANTES; `supabase:supabase-postgres-best-practices` para SQL/índices/RLS |
| Modelo de ameaças | `claude-security:threat-model` (VERIFICAR: não consta na lista da sessão; alternativa disponível `claude-security:attack-surface-analysis`) |
| Contrato/teste de API, mock, doc, monitor | `postman:api-engineer` (entrada), `postman:api-testing`, `postman:api-documentation`, `postman:api-mocking`, `postman:ci-integration`, `postman:collection-schema-v3` |
| Pipeline de IA, ZDR, avaliação | `ai-integration-architect:ai-integration-architect` (obrigatória ao desenhar/alterar o `LlmGateway`, prompts, extração) |
| Spec de feature | `product-management:write-spec` |
| UI/estética | `frontend-design:frontend-design` (+ tokens do doc 09 §13) |
| Figma | `figma:figma-use`, `figma:figma-generate-library`, `figma:figma-generate-design`, `figma:figma-design-to-code`, `figma:figma-code-connect` (seção 8) |
| Paralelismo | `superpowers:dispatching-parallel-agents`; `superpowers:subagent-driven-development` |
| Executar plano | `superpowers:executing-plans` |
| Fechar branch | `superpowers:finishing-a-development-branch` |
| Antes de PR | `code-review:code-review` ou `engineering:code-review` |

### 5.2 Agentes (revisão independente; contexto limpo)

| Agente | Acionar quando | Entrega |
|---|---|---|
| `backend-design:schema-reviewer` | TODA migração/DDL/RLS/índice/trigger, antes do merge | Achados bloqueantes x sugestões |
| `security-reviewer` | Mudança em authn/authz, RLS, Storage, URL assinada, webhook, portal, IA/prompt, governança (RI-1/3/4/5) | Achados por severidade; mapeia a SEC-THR |
| `incident-thinker` | Desenho de fila/outbox/retry/DLQ, runbook, qualquer modo de falha novo, pós-incidente | Cenários de falha, sinais, mitigação |
| `backend-design:boring-tech-advisor` | Antes de adicionar dependência, serviço, runtime, Edge Function nova, ferramenta | Opção chata equivalente; custo operacional |

Achado crítico/alto de agente = bloqueia o merge até resolver ou virar pendência com dono.

### 5.3 Quando usar subagentes em paralelo

- USAR: (a) revisões independentes do mesmo PR (`schema-reviewer` + `security-reviewer` + `incident-thinker`); (b) módulos sem tabelas ou arquivos em comum (ex.: `clients` e `templates`), cada um em worktree própria; (c) pesquisa/leitura de seções de docs distintos; (d) geração de testes por rota/tabela a partir de catálogo; (e) telas Figma independentes por papel.
- NÃO usar: migrações (numeração e ordem serial; um autor por vez); mesmo arquivo; trabalho que depende do resultado do outro; decisão que precisa da fundadora.
- Cada subagente recebe: IDs do ticket, arquivos permitidos, critério de pronto, proibição de tocar fora do escopo, e devolve diff + saída dos comandos de verificação. O principal integra e roda a suíte completa.

## 6. Fases 0-7, gates e ordem de construção

Sem datas: só ordem e critério de saída. NÃO avançar de fase com gate aberto. Mapa PROPOSTA (P-ARQ-3; origem R0-R9 no doc 02 §7 e F0-F4 no doc 09 §9.2; docs 11/12 prevalecem):

| Fase | Foco | Releases/épicos de origem | Critério de saída (gate) |
|---|---|---|---|
| 0 | Fundação e provas | R0: EP-01, EP-02 (base), EP-28 (base), EP-36, EP-20 (design de metering), EP-07 mínimo; SPK-01..12 | Portão A fechado (SPK-03 ZDR, SPK-02 OCR/evidência, SPK-06 RLS, SPK-05 fila, SPK-09 trava/audit); MET-G-01 verde; suíte de isolamento no CI com controle negativo; ADRs D1-D5 Aceitos ou substituídos; Comandos definidos (seção 7) |
| 1 | Núcleo operacional | R1: EP-03,04,05(v1),06 (internos + processuais manuais + agenda),07,19(v0),20(admin),29 | MET-G-05 verde (prazo processual só humano); prazos segregados; documentos versionados; RLS+teste em todas as tabelas |
| 2 | Cliente, comunicação, aprovação de documentos (piloto fechado) | R2: EP-08,09,15 (documentos),17 (Índice v1),21 (v1),22 (termo de ciência) | SPK-04 e SPK-11 fechados; solicitação ponta a ponta; portal mobile; WhatsApp oficial; Índice v1; H4/H5 avaliadas |
| 3 | Triagem IA com fonte | R3: EP-10,11,12,20 (metering),31,06 (sugestão de prazo), EP-28 contínuo | Nada "extraído" sem página; golden set com limiares aprovados; MET-G-04/07/08 verdes; modo sombra; ZDR efetivamente confirmado antes de dado real (seção 9) |
| 4 | Minutas e governança completa (venda assistida) | R4: EP-13,14,15 (minutas, exportação),02 (exportações),21 (v2),11 (na minuta); SPK-01 antes de `templates/drafting/export` | Ciclo documento -> dado com fonte -> minuta -> aprovação -> exportação só aprovada; MET-G-02/03/09 verdes; E2E do vertical slice (QLT-TST-007) |
| 5 | Gestão, revisão, financeiro, portabilidade | R5 + R6: EP-16,17 (completo),18,05 (v2),19 (completo),20 (billing),32,33,30,22 (painel) | Índice completo; revisor assistivo com decisão registrada; honorários só após parecer (VER-044); exportação de portabilidade |
| 6 | Tribunais, intimações, andamentos | R7: EP-23,24,08 (histórico),09 (evolução),06 (integração) | Consulta ao CNJ respondida; termos de revenda do fornecedor lidos; candidato a prazo SEMPRE confirmado por humano; custo repassado por faixa |
| 7 | Pesquisa, assinatura, playbooks, plataforma aberta e escala | R8 + R9: EP-25,26,34,13 (evolução),16 (evolução),27,35,21 (self-service) | Pesquisa só com fonte oficial verificável (MOD-24, ADR próprio); assinatura via provedor com parecer; API pública com chave escopada por tenant |

Ordem de construção do backend dentro de cada fase (cada passo com seus testes, nunca depois):
1. Contrato (OpenAPI + esquema de evento) das rotas do ticket (seção 8).
2. Migração com RLS e teste de isolamento (seção 7).
3. Módulo NestJS (porta, serviço, repositório, guards) e autorização na aplicação.
4. Eventos via outbox na mesma transação; consumidores idempotentes.
5. Worker/IA atrás de porta, com double determinístico em CI.
6. E2E da fatia, métricas/logs/runbook.
Ordem de módulos na base: MOD-01 identity-tenancy, MOD-02 authz, MOD-03 audit, MOD-04 jobs -> clients/cases/flows/documents -> requests/comms/portal -> ai-gateway/extraction -> templates/drafting/review/approvals/export -> deadlines/tasks/readiness/insights/metering.

Como consultar tickets: abrir `docs/fases/11_tickets_fases_0_3.md` (Fases 0-3) ou `12_tickets_fases_4_7.md` (Fases 4-7); localizar o ticket pelo ID (`grep -n '<ID>'`), ler campos de dependência, IDs de origem, critérios de aceite e DoR. Ticket ausente, ambíguo ou com dependência aberta: parar, registrar em `docs/PENDENCIAS.md`, perguntar. Se os arquivos 11/12 ainda não existirem: não improvisar backlog; usar o doc 02 §7 e perguntar. Ao concluir, marcar o ticket em `docs/PROGRESS.md` com evidência.

Gate de fase: antes de abrir a fase seguinte, rodar checklist (todos os testes bloqueantes verdes, `PENDENCIAS` bloqueantes da fase resolvidas ou aceitas por escrito pela fundadora, ADRs afetados Aceitos, runbooks, PROGRESS atualizado). Quem declara a fase concluída é a fundadora.

## 7. Padrões de código e dados

### 7.1 Banco e migrações (doc 04 §4 e §12; doc 08 ENV-020..030)
- `snake_case`, tabelas no plural, FK `<entidade>_id`, índice `<tabela>_<coluna>_idx`; `id uuid default gen_random_uuid()`; `unique (tenant_id, id)` em todo pai; FKs compostas `(tenant_id, x_id)`.
- `timestamptz` sempre; `clock_timestamp()` em carimbo de decisão/auditoria; `date` para prazo processual; dinheiro `numeric(14,2)` (nunca float); `row_version` + `app.touch_row()` (ETag).
- Exclusão lógica; `DELETE` físico só em tabela efêmera. `jsonb` só para semiestruturado.
- Tabela nova na MESMA migração: `tenant_id NOT NULL`, RLS `ENABLE`+`FORCE`, política nomeada por operação, grants mínimos, FKs com índice, trigger de auditoria se dado crítico. Teste de isolamento da tabela junto (DOD-003).
- Migração: forward-only; `set lock_timeout='3s'; set statement_timeout='60s'`; expandir -> migrar (lotes) -> contrair em release posterior; `create index concurrently` em arquivo separado; constraint nova `not valid` + `validate`; `SECURITY DEFINER` com `set search_path` e `revoke execute ... from public`; valor de enum em migração própria antes do código.
- Toda migração: `backend-design:review-migration` + `backend-design:schema-reviewer`; roda do zero E sobre banco migrado com o mesmo esquema final.
- Nunca alterar migração já aplicada fora de local. Nunca editar colunas imutáveis (`document_versions.sha256` etc.): nova versão.

### 7.2 API e eventos (doc 05)
- Base `/v1`; recursos plural com hífen; JSON `camelCase`; enums `snake_case` iguais ao banco; instantes ISO 8601 com `Z`; dinheiro string decimal; sem PII na URL.
- Mutáveis: `rowVersion`/`ETag`; `If-Match` obrigatório (428/412). Criação 201 + `Location`; assíncrono 202 + `/v1/operations/{id}`. `X-Request-Id` ecoado em log e auditoria.
- Erros: `application/problem+json` com `code`, `requestId`, `retryable`, `errors[].pointer`; 404 idêntico para objeto de outro tenant (sem vazar existência).
- **Idempotência**: `Idempotency-Key` nas mutações de efeito externo/financeiro; consumidor de fila idempotente por `event_id`/chave de negócio; reprocessar nunca duplica efeito (`backend-design:idempotency-and-side-effects`).
- **Outbox**: evento publicado na mesma transação da mudança de estado (ARQ-MOD-004); nunca chamar provedor externo dentro da transação de negócio; webhook de saída e WhatsApp saem de worker com retry/backoff/DLQ.
- Contrato versionado (ADR-020): mudança aditiva não muda versão; quebra = `/v2`; N e N-1 do esquema toleradas por API e workers.

### 7.3 Código
- TypeScript estrito; sem `any` implícito nem `as` para escapar de validação; DTOs validados na borda; tipos de domínio gerados/derivados do contrato (OpenAPI) e do esquema do banco (geração de tipos: ferramenta definida na Fase 0 via ADR; nunca editar arquivo gerado).
- Tipos fortes para IDs (branded types), estados (união discriminada/enum do banco) e dinheiro.
- Módulo só acessa as próprias tabelas; resto por porta `*.port.ts` ou evento (ARQ-MOD-001). Sem `@supabase/*` para dado de negócio (ARQ-MOD-005). Chamada a provedor externo só em `ai-gateway`, `comms`, `extraction` (ARQ-MOD-006).
- Erros tipados e mapeados a `problem+json`; nada de `catch` silencioso; falha de IA = estado `PRECISA_HUMANO`, não fallback inventado.
- Logs JSON estruturados com `tenant_id` (ausência é erro), `request_id`/`trace_id`, `job_id`, `actor_type`/`actor_id`, ids opacos; sem conteúdo sensível (OBS-002/003/010/011).
- Sem segredo em código, `.env` versionado, fixture ou log. Segredos em cofre/IaC; rotação fora de migração; chave de produção nunca em staging/local.
- Feature flag com dono e plano de rollback; flag nunca desliga RI-1..7.
- Config de IA (mapa tarefa->modelo, prompts) versionada; atualização de modelo passa pelo CI de avaliação (QLT-AI-030).

### 7.4 Convenções de nome (adotadas por este arquivo; não vêm dos docs, ajustar via ADR se a fundadora discordar)
- Arquivos TS em `kebab-case`; portas `*.port.ts`; testes `*.spec.ts` ao lado do código; testes de banco/isolamento em `tests/db/` e `tests/isolation/`.
- Migrações `NNNN_descricao_snake.sql` numeradas e sequenciais (doc 04 §6); um autor por vez.
- Branch: `feat|fix|chore|docs|test/<ticket-id>-slug`; trunk-based, branch curta, PR obrigatório; `main` sempre implantável (ENV-010); CODEOWNERS em RLS, migrações, governança, IA, exportação, esquema de eventos (ENV-011).
- Commit: Conventional Commits em português, escopo = módulo, IDs no corpo. Ex.: `feat(approvals): bloqueia aprovação por ator ai` + corpo `Refs: US-15-02, REQ-IA-TRV-002, ADR-009`. Um commit = uma mudança lógica; sem refatoração fora de escopo.
- PR: template com tickets, regras RI tocadas, testes, migração (sim/não + checklist doc 04 §12.4), custo por unidade, flag, risco/rollback.

### 7.5 Comandos — TODO da Fase 0 (NÃO inventar)

> Nenhum comando de build/test/lint existe ainda. Qualquer comando abaixo marcado `TODO` está INDEFINIDO. **Defina e registre aqui na Fase 0** (ticket de bootstrap), cada um verificado rodando de verdade; só então usar. Até lá, não escrever comandos de memória nem supor gerenciador de pacotes, runner de testes ou CLI.

| Finalidade | Comando | Notas esperadas |
|---|---|---|
| Instalar dependências | `npm install` | Node 22 + npm 10 (ADR-027); lockfile versionado; local/CI |
| Subir ambiente local (Postgres/Supabase local, fila, doubles) | `npm run db:up` (`db:down` para parar) | Postgres 16 nativo em `.local/` (docker sem daemon); shim `db/local/supabase_shim.sql`; Supabase real NÃO coberto (VER-013 aberto); local |
| Aplicar migrações do zero | `npm run db:reset` (recria o banco e migra); sobre banco existente: `npm run db:migrate` | `db:up` antes; re-migrar = 0 aplicadas; migração alterada/ausente é recusada (`tests/db/migrate.spec.ts`); local/CI |
| Lint de migração (ENV-020) | `npm run lint:migrations` (estático) e `npm run lint:catalog` (esquema no banco) | `lint:catalog` exige `db:up` + migrado; reprova 24 casos ruins em `tests/unit/lint-migrations.spec.ts`; `lint:catalog` inclui DAT-FK-001 (FK sem ON DELETE explícito; CASCADE proibido em auditoria/tenants); arquivo `-- migrate:no-transaction` roda um comando por vez; local/CI |
| Lint de fronteira de módulos | `npm run lint:boundaries` | `dependency-cruiser`; ARQ-MOD-001/005/006, ARQ-CI-010; regras testadas em `tests/unit/boundaries.spec.ts`; local/CI |
| Typecheck | `npm run typecheck` | `tsc --noEmit`; local/CI |
| Lint / formatação | `npm run lint` (verifica) / `npm run format` (aplica) | eslint + prettier só em `src tools tests` (não toca `docs/`, `contracts/`); local/CI |
| Testes unitários | `npm run test:unit` | sem banco; local/CI |
| Testes de integração com banco real | `npm run test:integration` (API+jobs) e `npm run test:db` (esquema, RLS, auditoria, outbox) | `db:up` antes; banco efêmero por arquivo; concorrência 1; local/CI |
| Suíte de isolamento de tenant (rápida: catálogo + CRUD cruzado) | `npm run test:isolation` (roda matriz + controle negativo juntos; separação rápida/completa NÃO feita) | `db:up` antes; SEC-CI-001/003; local/CI |
| Suíte de isolamento completa + controle negativo | `npm run test:isolation` | idem; controle negativo = 7 mutações (SEC-CI-012) + 20 mutações do catálogo em `test:db`; local/CI |
| Testes de governança (RI-1,4,5; parte existente na Fase 0) | `npm run test:governance` | `db:up` antes; rotas negadas por padrão, ator ai/system/integration/client sem permissão, catálogo (worker sem escrita fora da allowlist, trilha sem UPDATE/DELETE/TRUNCATE, gatilhos ENABLE ALWAYS) com 7 controles negativos; 6 itens `todo` bloqueados por tabelas da Fase 1+ (PEND-V-57: approvals, exportação, prazos, fact_evidence); local/CI |
| Testes de contrato (rotas implementadas x OpenAPI) | `npm run test:contract` | `db:up` e `python3` com PyYAML; 6 rotas GET (session, tenant, members, members/{id}, audit/events, audit/seals); status/mídia/404 idêntico exigidos; divergências conhecidas congeladas em `tests/contract/known-divergences.json` (PEND-V-58); local/CI |
| Lint do contrato OpenAPI | `npx --yes @redocly/cli@2.87.0 lint contracts/openapi/v1.yaml --config contracts/openapi/redocly.yaml` | rede para baixar o CLI na 1ª vez; saída esperada: "valid", exit 0 (2 avisos conhecidos); verificado 2026-12-08; local/CI |
| Integridade do contrato (211 EP, 69 eventos, refs) | `python3 contracts/tools/check_contract.py` | `python3` com PyYAML; saída esperada: `OK`, exit 0; verificado 2026-12-08; local/CI |
| Avaliação de IA (golden sets) | `TODO` | só corpus sintético até ZDR |
| E2E do vertical slice | `TODO` | QLT-TST-007 |
| Gerar OpenAPI / tipos | `TODO` | seção 8 |
| Geração de tipos do banco | `TODO` | |
| Verificação completa pré-PR | `npm run verify` | `db:up` antes; agrega lint, typecheck, lint:migrations, lint:catalog, lint:boundaries, test:unit, test:db, test:integration, test:isolation, test:governance, test:contract (NÃO inclui os 2 comandos de contrato acima: rodar à parte); local |

Formato de registro: `| finalidade | `comando exato` | pré-requisitos | saída esperada | quem verificou |`. Cada comando registrado informa onde roda (local/CI).

## 8. Front no Figma em paralelo ao back

Princípio: o front começa cedo, mas NUNCA adivinha o back. O contrato é a fronteira.

### 8.1 Ordem
1. **Contrato primeiro.** Gerar `contracts/openapi/v1.yaml` a partir do catálogo do doc 05 §11 (EP-xxx-nnn, DTOs, erros §8, paginação §7, eventos §14). Revisão com `postman:api-engineer`/`postman:collection-schema-v3`; mock com `postman:api-mocking` para o front desenvolver sem back. Contrato muda por PR próprio, com teste de contrato (QLT-TST-005) e aviso ao front. Fonte da verdade = contrato versionado, não o código.
2. **Design system e tokens no Figma ANTES das telas.** Tokens do doc 09 §13.1-13.2 (nomes shadcn/ui: `--background`, `--foreground`, `--primary`, ... TKN-xxx, contraste medido) e componentes CMP-001..016 (chip de citação, painel de fonte, selo de estado/confiança/origem/prazo, diálogo de aprovação, banner de versão, uploader móvel, etc.) com TODOS os estados obrigatórios. Skill `figma:figma-generate-library`.
3. **Telas por papel**, nesta ordem de risco: (a) fluxo crítico FLX-001 (solicitação -> upload -> triagem citada -> validação -> minuta -> aprovação -> exportação); (b) visão de fonte (§16) e diálogo de aprovação; (c) portal do cliente (mobile-first, §10); (d) administração, advogado, apoio (§11.3 TLA-xxx). Papéis: PAP-ADM, PAP-ADV, PAP-APO, PAP-CLI, PAP-OPS (§11.2; PAP-OPS não vê conteúdo de cliente). Cada tela referencia o ID TLA-* e os endpoints EP-* que consome.
4. **Estados** vazio/erro/carregando (doc 09 §14) e textos MSG-* (§15; glossário §15.1 = fonte única de rótulos) em toda tela. Acessibilidade WCAG (§17).
5. **Code Connect** mapeando cada componente Figma ao componente shadcn/ui do repo.
6. **Implementação** (`figma:figma-design-to-code`) só de tela com contrato aprovado.

### 8.2 Regra de bloqueio (não negociável)
NÃO implementar tela em código se faltar: (a) contrato de API aprovado e presente no OpenAPI para todas as chamadas da tela; (b) estados vazio, erro e carregando desenhados e com texto MSG-*; (c) tokens/componentes usados já existem no design system; (d) regra RI aplicável representada (ex.: aprovação só por humano; prazo INTERNO x PROCESSUAL com selos distintos; chip de citação em todo dado extraído). Faltou: registrar em `PENDENCIAS`, completar o design/contrato, depois implementar. Botão escondido no front nunca substitui trava de servidor.
Front sem regra de negócio (ADR-006): só apresentação, chamada à API e validação de UX; estado e permissão vêm do servidor.

### 8.3 Como o Claude Code usa o MCP do Figma
- Antes de tudo: `create_session` com a `fileKey` e a tarefa; reutilizar o `sessionId`. Arquivo novo: `create_new_file` e depois `create_session`. Chave do arquivo/time/plano do Figma: PEND-F-08 (não inventar).
- Escrever no Figma: carregar `figma:figma-use` ANTES de qualquer `use_figma` (obrigatório). Design system a partir de tokens/código: `figma:figma-generate-library`. Tela/página do app para o Figma: `figma:figma-generate-design`.
- Ler do Figma: carregar `figma:figma-design-to-code` ANTES de `get_design_context`; saída é REFERÊNCIA a adaptar ao projeto (reusar componentes e tokens existentes), não código final. Complementos: `get_screenshot`, `get_metadata`, `get_variable_defs`.
- Code Connect: `figma:figma-code-connect`; ferramentas `get_code_connect_map`, `add_code_connect_map`, `get_code_connect_suggestions`. VERIFICAR se o plano do Figma da fundadora habilita Code Connect.
- Se for preciso corrigir ou contornar o que uma ferramenta Figma devolveu: `send_feedback` antes de seguir.
- URL: `figma.com/design/:fileKey/:name?node-id=A-B` -> `nodeId` `A:B`; branch usa a `branchKey` como `fileKey`.
- Dados nos mocks do Figma: sintéticos, sem nome/CPF/processo reais.
- Cada tela/componente pronto: registrar no `PROGRESS` com link do node, ID TLA/CMP, endpoints EP-* e status de Code Connect.

## 9. Itens VERIFICAR, dados sintéticos e ZDR

### 9.1 Tratamento de VERIFICAR (sempre)
1. PARAR a parte que depende do item. Não assumir valor, API, flag, pacote, limite, preço, lei ou prazo.
2. Registrar em `docs/PENDENCIAS.md` (ID, origem no doc, o que bloqueia, como verificar, dono).
3. Perguntar à fundadora se a decisão é dela; se é verificação técnica, rodar o spike/leitura de documentação oficial e anotar a fonte.
4. Seguir só no que não depende. Se precisar de placeholder, marcá-lo `TODO(PEND-xx)` no código e não deixar chegar a `main` sem pendência registrada (DOD-014).
5. "Não encontrado" != "não existe" (benchmarking). Ressalvas de fonte preservadas: Recomendação OAB 01/2024 lida por paráfrase; Res. OAB-RJ 616/2026 por notícias; DataJud/DJEN/Domicílio sem página oficial lida; nº de escritórios por UF sem fonte pública. Inconsistências abertas: ADVBOX Elite R$ 1.800 vs R$ 1.750; escritórios-alvo no MA 328 vs 349 (não consolidar).
6. Nunca citar a Recomendação 01/2024 entre aspas ou "item X.Y" como literal antes de conferir o PDF oficial.

### 9.2 Dados
- **Somente dados sintéticos** em local, preview, staging, CI, golden sets, prompts, mocks Figma e fixtures, até: (a) ZDR do provedor efetivamente confirmado (CHK-IA-PRV-01..12; SPK-03; pesquisa pendência 9: DPA, política de logging, status da triagem de 27/10/2026, parâmetro exato), (b) parecer sobre LGPD/transferência internacional (pesquisa pendência 10), (c) Portão A fechado, (d) autorização escrita da fundadora.
- **Nenhum dado real de cliente em testes**, nunca; nem anonimizado de forma reversível. Documentos de escritório-piloto para SPK-01/02 só anonimizados e com autorização por escrito.
- Gerador de dados sintéticos com marcadores únicos (documento-isca) para provar ausência de vazamento em logs e provedores (CHK-IA-PRV-12).
- Egress de worker restrito a hosts autorizados; teste de CI falha se alcança host fora da lista (CHK-IA-PRV-11).
- Importação/migração de cliente real ocorre só em produção, sob o tenant do cliente (ENV-008).

## 10. Definition of Ready / Done (doc 08 §10)

**DoR** (sem isso não inicia): DOR-001 ID estável + critério DADO/QUANDO/ENTÃO; 002 regras RI tocadas e testes QLT-GOV/ISO mapeados; 003 dados, sensibilidade, LGPD/sigilo, dúvida jurídica como VERIFICAR; 004 efeitos externos (IA/OCR/WhatsApp) e custo por unidade; 005 contratos afetados e compatibilidade; 006 impacto de migração (expand/contract) e ADR D1-D5 citado; 007 dados de teste sintéticos e golden set; 008 sinais de observabilidade; 009 dependências externas (ex.: template Meta) com plano; 010 fatia vertical pequena. Extras deste projeto: ticket em docs/11 ou 12; sem PENDENCIA bloqueante aberta; tela só com contrato + estados (seção 8.2).

**DoD** (só então "feito"): DOD-001 aceite demonstrado em preview/staging; 002 testes verdes, nenhum em quarentena em área de RI; 003 QLT-ISO/GOV atualizados, tabela nova com `tenant_id`+RLS+política testadas; 004 migração passou no lint (ENV-020..030); 005 IA: avaliação sem regressão, custo medido, citação válida; 006 logs/métricas/traços, sem PII; 007 runbook se há novo modo de falha; 008 varreduras sem alta/crítica; revisão de ameaça se muda superfície; 009 ledger de uso grava evento faturável; 010 OpenAPI/esquema de evento/catálogo de templates atualizados; 011 flag com dono e plano de rollback; 012 revisão por pares/CODEOWNERS e aprovação humana do release; 013 acessibilidade e mobile quando toca portal; 014 sem VERIFICAR sem dono. Extras: evidência dos comandos da seção 7.5 colada no PR; PROGRESS atualizado; Figma/Code Connect atualizados quando há UI.

## 11. Registro de progresso

- `docs/PROGRESS.md`: log por fase/ticket (status, evidência, decisões, desvios). Atualizar ao fim de TODA sessão de trabalho e ao concluir ticket. Formato no próprio arquivo.
- `docs/PENDENCIAS.md`: decisões da fundadora (PEND-F-nn), itens VERIFICAR (PEND-V-nn) e riscos. Lista inicial já criada. Nunca apagar: mudar status e registrar decisão.
- `docs/adr/`: ADRs novos ou alterados (um arquivo por ADR); espelhar status no doc 03.
- `docs/README.md`: índice. Manter links vivos.
- Ao encerrar sessão: 1) PROGRESS atualizado; 2) PENDENCIAS com perguntas novas; 3) próximo passo exato (ticket + primeira ação) em "Próximo passo".

## 12. Preferências da fundadora (Júlia)

- Respostas de chat em PT-BR TELEGRÁFICO: curtas, sem preâmbulo, sem recapitular, sem elogio. Resultado, caminho de arquivo, dúvida.
- NÃO alucinar APIs, pacotes, flags, versões, limites, preços, leis. Incerto: "VERIFICAR: <o quê>" e verificar na fonte oficial/documentação antes de usar.
- Premissa falha na tarefa: sinalizar em 1 linha e seguir com a alternativa mais segura (ou perguntar se a decisão é dela).
- Diffs mínimos. Código limpo e idiomático. SEM refatorar fora do escopo do ticket; achou algo fora de escopo: anotar em `PENDENCIAS`/PROGRESS, não corrigir.
- Documentos formais (specs, ADRs, contratos, textos jurídicos/regulatórios, README de produto): PT-BR FORMAL, denso, IDs estáveis, sem datas de calendário de entrega (use fases), sem emojis.
- Comentários de código e mensagens de commit: PT-BR; identificadores em inglês técnico conforme esquema (tabelas/colunas do doc 04 já definem).
- Não criar documentação nova sem ticket; preferir atualizar o doc de origem.
- Perguntar só o que não está aqui nem nos docs; agrupar perguntas em uma lista numerada única.
- Perfil: estudante de computação (UFMA) com forte experiência em front/design e IA (n8n, RAG, MCP). Explicar escolhas de backend em 1-2 linhas quando não óbvias; nunca simplificar a ponto de omitir risco.
