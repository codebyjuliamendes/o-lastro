# 11 — Tickets das Fases 0 a 3

RASCUNHO — pendente de aprovação da fundadora; derivado do doc 02 §7; sem datas de calendário

Escopo: Fases 0 a 3 (Fundação e provas; Núcleo operacional; Cliente, comunicação e aprovação de documentos; Triagem IA com fonte). Fases 4 a 7: `docs/fases/12_tickets_fases_4_7.md`.

Este documento deriva do doc 02 §7 (releases R0..R9), do catálogo de épicos (doc 02 §4), das histórias com critérios DADO/QUANDO/ENTÃO (doc 02 §5) e do mapa de fases 0-7 de CLAUDE.md §6 (P-ARQ-3, aceito provisoriamente por PEND-F-09). Em conflito prevalecem as regras invioláveis, os ADRs Aceitos e CLAUDE.md (CLAUDE.md §3); conflito entre docs vai a `docs/PENDENCIAS.md`.

## Convenções

- ID de ticket: `T<fase>-<nnn>`, sequencial por fase, estável e nunca reutilizado (ticket removido é aposentado). Dependências citam IDs de ticket.
- Critérios de aceite são copiados do doc 02 (cada linha cita a história de origem). Quando o doc 02 não traz DADO/QUANDO/ENTÃO, o ticket diz "critério ausente: VERIFICAR" e consta da seção "Lacunas e VERIFICAR". Nenhum critério foi inventado.
- Os "S-01..S-06" do doc 02 §7 R0 correspondem a SPK-01..SPK-12 do doc 03 §15 (S-01=SPK-01; S-02=SPK-02; S-03=SPK-03; S-04=SPK-04; S-06=SPK-05..08); S-05 não tem SPK equivalente.
- Endpoints: o doc 05 §11 não indexa endpoints por épico; a ligação usada vem do mapa de telas do doc 10 §5.2 (coluna Endpoints) e do módulo de cada ticket. Onde não há endpoint no catálogo, consta "VERIFICAR".
- Telas: SCR-xxx (doc 10 §5.2) mapeiam 1:1 TLA-xxx-nnn (doc 09 §11.3); componentes DSC-xxx (doc 10 §3.2) apontam CMP-xxx (doc 09). Todo ticket de tela/Figma está marcado "front: bloqueado até contrato+estados (§8.2)". As ondas W0..W9 estão no doc 10 §5.4.
- DoR (doc 08 §10.1; CLAUDE.md §10): cada ticket marca DOR-001..010 como atendido ou ausente. "Ausente" bloqueia o início do ticket até ser sanado. Extras de CLAUDE.md §10: ticket neste doc; sem PENDENCIA bloqueante aberta; tela só com contrato e estados (§8.2).
- DoD (doc 08 §10.2) vale para todo ticket e não é repetido: inclui evidência dos comandos da seção 7.5 de CLAUDE.md colada no PR e atualização de `docs/PROGRESS.md`. Migração: `backend-design:review-migration` e `backend-design:schema-reviewer`; tabela nova com `tenant_id`, RLS `ENABLE`+`FORCE`, política por operação e teste de isolamento na mesma migração (DOD-003).
- Tamanho: P, M ou G, relativo e sem estimativa de calendário. G viola DOR-010 e deve ser dividido antes de iniciar. Fatia vertical = contrato, migração com RLS e teste, módulo, eventos, testes, métricas (CLAUDE.md §6).
- Dados: somente sintéticos até ZDR confirmado, Portão A fechado e autorização escrita da fundadora (CLAUDE.md §9.2). Nada de "zero retenção" ou "aprovado pela OAB".
- Custo por unidade: onde há IA, OCR ou WhatsApp o campo traz "VERIFICAR/a medir"; nenhum valor foi assumido (CLAUDE.md §3.1, "premissas, não medidas").


## Fase 0 — Fundação e provas

- Origem (CLAUDE.md §6): R0: EP-01, EP-02 (base), EP-28 (base), EP-36, EP-20 (design de metering), EP-07 mínimo; SPK-01..12.
- Gate de saída (CLAUDE.md §6): Portão A fechado (SPK-03 ZDR, SPK-02 OCR/evidência, SPK-06 RLS, SPK-05 fila, SPK-09 trava/audit); MET-G-01 verde; suíte de isolamento no CI com controle negativo; ADRs D1-D5 Aceitos ou substituídos; Comandos definidos (seção 7).
- Spikes: SPK-01..SPK-12 (um ticket cada, T0-0xx). Portão A (bloqueia a Fase 1; sem ele não há dado real): SPK-03 (ZDR), SPK-02 (OCR/evidência), SPK-06 (RLS), SPK-05 (fila), SPK-09 (trava/audit). Portão B (bloqueia o módulo afetado): SPK-01 antes de templates/drafting/export; SPK-04 antes de comms inbound; SPK-11 antes de portal; SPK-08 antes de ligar WhatsApp; SPK-12 antes do primeiro deploy fora do local. SPK-07 e SPK-10 correm em paralelo e não bloqueiam. Spike S-05 (viabilidade de intimações) é do doc 02 §7 R0 e não tem SPK equivalente no doc 03 §15.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 0 (45 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T0-001 | Esqueleto do repositório e comandos locais (instalar, subir ambiente local, aplicar migrações do zero) | CLAUDE.md §7.5 | M | — |
| T0-002 | Comandos de verificação: typecheck, lint/formatação, testes unitários e de integração, verificação completa pré-PR | CLAUDE.md §7.5 | M | T0-001 |
| T0-003 | Escolha por ADR das ferramentas de CI (lint de fronteira de módulos, detector de quebra de OpenAPI, varredura de malware, análise de dependências e segredos) e da geração de tipos | PEND-13 do doc 03 §18 | M | T0-002 |
| T0-004 | Pipeline de CI com gates bloqueantes, CODEOWNERS e política de branch | ADR-025 | M | T0-002, T0-003 |
| T0-005 | Observabilidade base: logs JSON estruturados com tenant_id, correlação e proibição de conteúdo sensível | ADR-022 | M | T0-002 |
| T0-006 | Gerador de dados sintéticos multi-tenant com marcadores-isca e fixtures de isolamento | CLAUDE.md §9.2 | M | T0-002 |
| T0-007 | Migração base: schema app, papéis de runtime sem BYPASSRLS, contexto de tenant por transação (app.begin_request), app.touch_row, lint de migração | US-01-04 | M | T0-001 |
| T0-008 | Contrato OpenAPI v1 inicial (rotas de AUTH, TEN, MEM, AUD, OPS) e teste de contrato | CLAUDE.md §8.1 | M | T0-002 |
| T0-009 | Criar escritório (tenant) e convidar usuários com papéis | US-01-01 | M | T0-007, T0-008, T0-006 |
| T0-010 | Jurisdição/seccional (UF da OAB) como atributo do tenant e mapa de conformidade por UF | CLAUDE.md §2 | M | T0-009 |
| T0-011 | Matriz de permissões por papel com RBAC e atributos (PolicyService, guards) | US-01-02 | M | T0-009 |
| T0-012 | Mecanismo de link seguro do portal (emissão, resgate, expiração, limite de tentativas, escopo por cliente e caso) | US-01-03 | M | T0-011, T0-040 |
| T0-013 | Segundo fator para papéis privilegiados (aprovação bloqueada sem fator quando exigido) | US-01-05 | M | T0-011 |
| T0-014 | Suíte de isolamento A: teste de catálogo, concessões, matriz CRUD cruzada gerada do catálogo, funções e views | US-01-04 | M | T0-007, T0-006 |
| T0-015 | Suíte de isolamento B: controle negativo (mutation testing de segurança) e relatório de cobertura | US-01-04 | M | T0-014 |
| T0-016 | Suíte de isolamento C: harness de API (BOLA), Storage, filas/workers, Realtime e pool de conexões (cada tabela/rota nova entra na suíte) | US-01-04 | M | T0-014, T0-009 |
| T0-017 | Trilha de auditoria append-only com hash encadeado e âncora (audit_log) | US-02-02 | M | T0-007 |
| T0-018 | Verificação de integridade da cadeia de auditoria e selos | US-02-02 | M | T0-017 |
| T0-019 | Consulta à trilha de auditoria do tenant com controle de permissão | US-02-01 | P | T0-017, T0-011 |
| T0-020 | Fundação de filas: outbox transacional, envelope de job, idempotência, retry/backoff, DLQ e reaper (pgmq atrás de JobPublisher/Consumer) | US-07-05 | G | T0-007, T0-034 |
| T0-021 | Pipeline mínimo de documento para os spikes (upload direto, fila, worker isolado, estados explícitos) | doc 02 §7 R0 ("EP-07 pipeline mínimo para spikes") | M | T0-020, T0-006 |
| T0-022 | Porta LlmGateway tipada, double determinístico e registro de chamadas sem conteúdo (llm_calls) | ADR-004 | M | T0-007, T0-005 |
| T0-023 | Harness de avaliação de IA e golden sets sintéticos por tipo de documento e estrato | US-28-01 | M | T0-006, T0-022 |
| T0-024 | Gate de regressão: mudança de modelo/prompt/roteamento/OCR bloqueada se regredir no golden set (com custo reportado) | US-28-02 | P | T0-023, T0-004 |
| T0-025 | Desenho de metering e franquias (somente desenho; entrega em R3) | doc 02 §7 R0 ("EP-20 design de metering") | P | T0-005 |
| T0-026 | EXP-01: trials dos concorrentes com documentos plantados e relatório comparativo | US-36-01 | M | — |
| T0-027 | EXP-02/03/04 como spikes S-01..S-03 e registro de decisão por hipótese | US-36-02 | P | T0-030, T0-031, T0-032 |
| T0-028 | Entrevista-piloto em São Luís (EXP-07) e checagem de players locais | US-36-03 | P | — |
| T0-029 | Instrumentar MET-N/MET-I/MET-G desde o release em que cada uma é possível | US-36-04 | M | T0-005 |
| T0-030 | Spike SPK-01: fidelidade DOCX em OOXML e PDF sem Word (H1) | doc 02 §7 R0 S-01 | M | T0-006 |
| T0-031 | Spike SPK-02: OCR + extração com página e grounding em PDF nativo, escaneado e foto (H2) | doc 02 §7 R0 S-02 | M | T0-023, T0-021, T0-022 |
| T0-032 | Spike SPK-03: ZDR disponível, contratável e cobrindo os recursos usados (H3) | doc 02 §7 R0 S-03 | M | T0-022, T0-006 |
| T0-033 | Spike SPK-04: WhatsApp por mídia inbound com vínculo seguro e aprovação de templates (H4, H5); iniciar verificação de negócio na Meta | doc 02 §7 R0 S-04 | M | T0-006 |
| T0-034 | Spike SPK-05: pgmq sob carga, justiça entre tenants, retry/DLQ/reaper | doc 02 §7 R0 S-06 | M | T0-006 |
| T0-035 | Spike SPK-06: custo da RLS sob papel de runtime com claims por transação e pooling | doc 02 §7 R0 S-06 | M | T0-006 |
| T0-036 | Spike SPK-07: Broadcast privado com autorização por RLS | doc 02 §7 R0 S-06 | M | T0-006 |
| T0-037 | Spike SPK-08: Edge Function de ingress estável, idempotente e com verificação de assinatura | doc 02 §7 R0 S-06 | M | T0-006 |
| T0-038 | Spike SPK-09: trava de aprovação e audit encadeado sob tentativa deliberada de contorno | ADR-009 | M | T0-017, T0-007 |
| T0-039 | Spike SPK-10: varredura exata por caso e isolamento em consulta vetorial | ADR-024 | M | T0-006 |
| T0-040 | Spike SPK-11: link de portal resistente a prefetch, expiração/uso controlados e upload em rede móvel ruim | ADR-015 | M | T0-006 |
| T0-041 | Spike SPK-12: hospedagem de contêineres (região, egress, custo, operação) | ADR-021 | M | T0-001 |
| T0-042 | Spike S-05: viabilidade de captura de intimações/andamentos (sem SPK equivalente no doc 03 §15) | doc 02 §7 R0 S-05 | P | — |
| T0-043 | Fechamento do Portão A: notas de resultado dos spikes, status dos ADRs D1-D5 e registro em docs/adr | doc 03 §15.1 | P | T0-031, T0-032, T0-034, T0-035, T0-038, T0-015 |
| T0-044 | Design system no Figma, onda W0: tokens (3 modos) e componentes DSC-001..016, 020, 026, 032, 033, 045 (básico), 051 | doc 10 §5.4 (W0) | G | — |
| T0-045 | Telas W0: login, seletor de escritório, aceitar convite, step-up, perfil, páginas de sistema, usuários e permissões, auditoria básica | doc 10 §5.2/§5.4: SCR-001, SCR-002, SCR-003, SCR-004, SCR-007, SCR-009 | G | T0-044, T0-008, T0-009, T0-011, T0-019 |

### T0-001 — Esqueleto do repositório e comandos locais (instalar, subir ambiente local, aplicar migrações do zero)
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): CLAUDE.md §7.5; PEND-V-06; PEND-F-09
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem é a instrução de CLAUDE.md §7.5 (ticket de bootstrap) e PEND-V-06
  - Resultado esperado (CLAUDE.md §7.5): cada comando registrado com formato `| finalidade | comando exato | pré-requisitos | saída esperada | quem verificou |`, verificado rodando de verdade, informando onde roda (local/CI)
- Testes obrigatórios: QLT-TST-001; QLT-TST-003 (esqueleto); ENV-020 (lint de migração, definição do comando)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: gerenciador de pacotes, runner de testes e CLI (INDEFINIDOS); paridade do ambiente local (VER-013)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR de gerenciador de pacotes e geração de tipos (ID a atribuir; CLAUDE.md §7.3)); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-002 — Comandos de verificação: typecheck, lint/formatação, testes unitários e de integração, verificação completa pré-PR
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): CLAUDE.md §7.5; PEND-V-06
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-001
- Critérios de aceite:
  - critério ausente: VERIFICAR: origem CLAUDE.md §7.5; critério: comandos da tabela §7.5 marcados TODO passam a ter comando verificado
- Testes obrigatórios: QLT-TST-001; QLT-TST-003; QLT-TST-005 (definição do comando de contrato)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver T0-001); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-003 — Escolha por ADR das ferramentas de CI (lint de fronteira de módulos, detector de quebra de OpenAPI, varredura de malware, análise de dependências e segredos) e da geração de tipos
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): PEND-13 do doc 03 §18; ARQ-MOD-001; ARQ-MOD-005; ARQ-MOD-006; CLAUDE.md §7.3
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-002
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 03 §18 (PEND-13) lista as ferramentas como "sem nome definido"; critério de aceite não definido
- Testes obrigatórios: ARQ-CI-016 (egress e rotas); QLT-TST-062
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: nomes das ferramentas; compatibilidade com o ambiente Supabase local/CI (SEC-CI-016)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR novo a criar (ID a atribuir; doc 03 §18 PEND-13)); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-004 — Pipeline de CI com gates bloqueantes, CODEOWNERS e política de branch
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-025; ENV-010; ENV-011; doc 08 §3.1
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-002, T0-003
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem doc 08 §3 e CLAUDE.md §6 (gate: suíte de isolamento no CI com controle negativo)
- Testes obrigatórios: SEC-CI-017 (suíte rápida em todo PR; completa em merge e release); ENV-020..030
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-025; ADR-021); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-005 — Observabilidade base: logs JSON estruturados com tenant_id, correlação e proibição de conteúdo sensível
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-022; OBS-002; OBS-003; OBS-010; REQ-LGPD-001
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-002
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem ADR-022 e doc 08 §6
- Testes obrigatórios: QLT-ISO-012 (logs e métricas); CHK-IA-PRV-12 (marcador-isca ausente em logs)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-13 base); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-006 — Gerador de dados sintéticos multi-tenant com marcadores-isca e fixtures de isolamento
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): CLAUDE.md §9.2; CHK-IA-PRV-12; SEC-CI-000; EP-28 (base)
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-002
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem CLAUDE.md §9.2 (somente dados sintéticos; documento-isca) e SEC-CI-000 (>= 2 tenants com todos os papéis, tenant C vazio, dados canário)
- Testes obrigatórios: SEC-CI-000; CHK-IA-PRV-12; QLT-PRN-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-025); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-007 — Migração base: schema app, papéis de runtime sem BYPASSRLS, contexto de tenant por transação (app.begin_request), app.touch_row, lint de migração
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-04; ADR-003; ADR-007; ARQ-TEN-001..008; ENV-020..030; doc 04 §4/§6/§7
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-001
- Critérios de aceite:
  - Origem US-01-04: Como equipe de engenharia, quero testes automatizados de isolamento entre tenants no CI, para provar a RI-07.
    - DADO uma nova tabela de negócio sem política de isolamento, QUANDO o pipeline roda, ENTÃO o build falha. (copiado de US-01-04)
- Testes obrigatórios: ARQ-CI-001; ARQ-CI-003; ARQ-CI-008; ARQ-CI-009; SEC-CI-009; SEC-CI-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (schema app, papéis, funções base)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (schema app, papéis, funções base); ADR: ADR-003; ADR-007); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-008 — Contrato OpenAPI v1 inicial (rotas de AUTH, TEN, MEM, AUD, OPS) e teste de contrato
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): CLAUDE.md §8.1; PEND-F-09; doc 05 §11.1-11.3, §11.17, §11.24
- Módulos: transversal (sem MOD) | Regras RI tocadas: nenhuma
- Dependências: T0-002
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem CLAUDE.md §8.1 e PEND-F-09 (libera o contrato OpenAPI com a Fase 0)
  - Resultado esperado (CLAUDE.md §8.1): `contracts/openapi/v1.yaml` derivado do catálogo do doc 05 §11; mudança por PR próprio com aviso ao front
- Testes obrigatórios: QLT-TST-005; QLT-TST-020; SEC-CI-004 (BOLA gerado do OpenAPI)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-001..005; EP-TEN-001..006; EP-MEM-001..008; EP-AUD-001..006; EP-OPS-001..003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: método de login da equipe (senha/link) em doc 05 §4.2 e mecanismo de step-up (OPEN-API-004)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-020); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-009 — Criar escritório (tenant) e convidar usuários com papéis
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-01; REQ-TEN-001
- Módulos: MOD-01 identity-tenancy; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T0-007, T0-008, T0-006
- Critérios de aceite:
  - Origem US-01-01: Como PER-06, quero criar o escritório e convidar usuários com papéis, para iniciar a operação.
    - DADO um tenant novo, QUANDO o administrador convida um usuário com papel "Associado", ENTÃO o usuário só acessa dados do seu tenant e apenas o que o papel permite. (copiado de US-01-01)
    - DADO um convite expirado, QUANDO o convidado tenta entrar, ENTÃO o acesso é negado e o evento é auditado. (copiado de US-01-01)
- Testes obrigatórios: ARQ-CI-001; ARQ-CI-002; ARQ-CI-004; SEC-CI-003; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-001; EP-AUTH-002; EP-TEN-001; EP-TEN-002; EP-MEM-001; EP-MEM-002; EP-MEM-003; EP-MEM-006; EP-MEM-007
- Impacto de migração: sim (tenants, user_profiles, memberships; doc 04)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-001, SCR-002, SCR-003, SCR-007 (TLA nova, ver T0 front W0); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: usuário em mais de um tenant e troca de tenant na sessão (PEND-14 do doc 03; ARQ-TEN-009)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (tenants, user_profiles, memberships; doc 04); ADR: ADR-003; ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-010 — Jurisdição/seccional (UF da OAB) como atributo do tenant e mapa de conformidade por UF
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): CLAUDE.md §2; PEND-F-05; P-DAT-1
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-009
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem CLAUDE.md §2 (jurisdição é atributo do tenant; hoje `app.tenants` não tem o atributo; `oab_uf` existe só em `memberships`, doc 04 §6)
- Testes obrigatórios: ARQ-CI-001; SEC-CI-001; ENV-020..030 (expand/contract)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (expand/contract em tenants)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO por decisão da fundadora (PEND-F-05); registrar em PENDENCIAS; texto da Res. OAB-RJ 616/2026 por notícias: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (expand/contract em tenants); ADR: ADR-003 (a confirmar)); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-011 — Matriz de permissões por papel com RBAC e atributos (PolicyService, guards)
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-02
- Módulos: MOD-02 authz | Regras RI tocadas: RI-07; RI-01
- Dependências: T0-009
- Critérios de aceite:
  - Origem US-01-02: Como PER-06, quero uma matriz de permissões por papel (sócio, associado, estagiário, administrativo, gestor), para controlar quem vê, edita e aprova.
    - DADO que o papel "Estagiário" não possui permissão de aprovar, QUANDO ele tenta aprovar documento, ENTÃO a ação é negada no nível de serviço e registrada. (copiado de US-01-02)
    - DADO que o papel foi alterado, QUANDO o usuário atualiza a sessão, ENTÃO as novas permissões valem e a mudança consta na auditoria. (copiado de US-01-02)
- Testes obrigatórios: ARQ-CI-002; ARQ-CI-004; SEC-CI-004; QLT-GOV-001 (papel sem permissão de aprovar)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-005; EP-TEN-006; EP-MEM-003; EP-MEM-004; EP-MEM-005; EP-MEM-008
- Impacto de migração: sim (permissions, default_role_permissions, tenant_role_permissions)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-102 (TLA-ADM-002); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (permissions, default_role_permissions, tenant_role_permissions); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-012 — Mecanismo de link seguro do portal (emissão, resgate, expiração, limite de tentativas, escopo por cliente e caso)
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-03; REQ-UX-001; ARQ-SEC-002
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-011, T0-040
- Critérios de aceite:
  - Origem US-01-03: Como PER-05, quero acessar o portal por link seguro sem criar senha, para enviar documentos pelo celular.
    - DADO um link emitido para o cliente C do caso X, QUANDO C abre o link, ENTÃO vê somente o que foi autorizado para ele em X. (copiado de US-01-03)
    - DADO um link expirado ou usado além do limite de tentativas, QUANDO aberto, ENTÃO é bloqueado e o escritório é notificado. (copiado de US-01-03)
- Testes obrigatórios: SEC-CI-011; QLT-ISO-013; QLT-TST-038; QLT-TST-039
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-004; EP-AUTH-005
- Impacto de migração: sim (portal_identities, portal_links, case_client_access)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Somente o mecanismo (MOD-01); MOD-20 portal e telas na Fase 2. Código de uso único do portal: VERIFICAR (doc 10 §5.2 SCR-314)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (portal_identities, portal_links, case_client_access); ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (SPK-11 (Portão B: antes do módulo portal)); DOR-010 atendido
- Tamanho: M

### T0-013 — Segundo fator para papéis privilegiados (aprovação bloqueada sem fator quando exigido)
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-05; PEND-B04; PEND-05 do doc 03
- Módulos: MOD-01 identity-tenancy; MOD-02 authz | Regras RI tocadas: RI-01
- Dependências: T0-011
- Critérios de aceite:
  - Origem US-01-05: Como PER-06, quero autenticação reforçada (segundo fator) para papéis privilegiados, para reduzir risco de tomada de conta. *(VERIFICAR método suportado pelo provedor de autenticação; PEND-B04)*
    - DADO que o escritório exigiu segundo fator para aprovação, QUANDO o aprovador não o possui, ENTÃO a aprovação é bloqueada com orientação de configuração. (copiado de US-01-05)
- Testes obrigatórios: QLT-GOV-001; SEC-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-003 (mecanismo VERIFICAR, OPEN-API-004)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: método suportado pelo provedor de autenticação (PEND-B04); MFA e reautenticação no Supabase Auth (PEND-05 do doc 03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 ausente (impacto de migração VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-014 — Suíte de isolamento A: teste de catálogo, concessões, matriz CRUD cruzada gerada do catálogo, funções e views
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-04; REQ-TEN-001; ADR-025; SEC-CI-001; SEC-CI-002; SEC-CI-003; SEC-CI-005
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-007, T0-006
- Critérios de aceite:
  - Origem US-01-04: Como equipe de engenharia, quero testes automatizados de isolamento entre tenants no CI, para provar a RI-07.
    - DADO uma nova tabela de negócio sem política de isolamento, QUANDO o pipeline roda, ENTÃO o build falha. (copiado de US-01-04)
- Testes obrigatórios: ARQ-CI-001; ARQ-CI-002; ARQ-CI-003; ARQ-CI-008; ARQ-CI-009; SEC-CI-001; SEC-CI-002; SEC-CI-003; SEC-CI-005; QLT-ISO-001; QLT-ISO-002; QLT-ISO-003; QLT-ISO-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-003; ADR-025); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-015 — Suíte de isolamento B: controle negativo (mutation testing de segurança) e relatório de cobertura
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-04; SEC-CI-012; SEC-CI-015; SEC-CI-017
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-014
- Critérios de aceite:
  - Origem US-01-04: Como equipe de engenharia, quero testes automatizados de isolamento entre tenants no CI, para provar a RI-07.
    - DADO dois tenants A e B com dados em todas as tabelas de negócio, QUANDO usuário, cliente de portal, worker e busca vetorial de A tentam ler/escrever dados de B, ENTÃO todas as tentativas falham. (copiado de US-01-04)
- Testes obrigatórios: SEC-CI-012; SEC-CI-015; ARQ-CI-001..010 (cobertura)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-025); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-016 — Suíte de isolamento C: harness de API (BOLA), Storage, filas/workers, Realtime e pool de conexões (cada tabela/rota nova entra na suíte)
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso)
- Origem (US/REQ/BEY/outros): US-01-04; SEC-CI-004; SEC-CI-006; SEC-CI-008; SEC-CI-009; SEC-CI-010
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-014, T0-009
- Critérios de aceite:
  - Origem US-01-04: Como equipe de engenharia, quero testes automatizados de isolamento entre tenants no CI, para provar a RI-07.
    - DADO dois tenants A e B com dados em todas as tabelas de negócio, QUANDO usuário, cliente de portal, worker e busca vetorial de A tentam ler/escrever dados de B, ENTÃO todas as tentativas falham. (copiado de US-01-04)
- Testes obrigatórios: ARQ-CI-004; ARQ-CI-005; ARQ-CI-006; ARQ-CI-007; SEC-CI-004; SEC-CI-006; SEC-CI-008; SEC-CI-009; SEC-CI-010; QLT-ISO-005; QLT-ISO-006; QLT-ISO-007; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Parte da cobertura (vetorial, portal, exportação) só pode ser exercida quando os módulos existirem; cada ticket de tabela/rota entrega seu teste (DOD-003)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-025); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-017 — Trilha de auditoria append-only com hash encadeado e âncora (audit_log)
- Fase: 0 | Release de origem: R0 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-02; REQ-AUD-001; REQ-AUD-002; REQ-AUD-004; BEY-03
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T0-007
- Critérios de aceite:
  - Origem US-02-02: Como PER-08, quero garantia de que eventos não podem ser alterados, para sustentar valor probatório interno.
    - DADO um evento registrado, QUANDO qualquer usuário (inclusive administrador do tenant) tenta editá-lo ou apagá-lo, ENTÃO a operação é impossível e a tentativa é registrada. (copiado de US-02-02)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005; SEC-CI-013
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (audit_log, audit_chain_heads; doc 04 §9)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: definição verificável de "trilha imutável" e verificação por terceiros (PEND-B03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (audit_log, audit_chain_heads; doc 04 §9); ADR: ADR-010; ADR-026); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-018 — Verificação de integridade da cadeia de auditoria e selos
- Fase: 0 | Release de origem: R0 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-02; REQ-AUD-003; BEY-03; PEND-B03
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T0-017
- Critérios de aceite:
  - Origem US-02-02: Como PER-08, quero garantia de que eventos não podem ser alterados, para sustentar valor probatório interno.
    - DADO uma adulteração simulada em teste, QUANDO a verificação de integridade roda, ENTÃO a divergência é detectada e sinalizada (MET-G-06). (copiado de US-02-02)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005; QLT-ISO-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-003; EP-AUD-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: PEND-B03 (definição de "imutável")
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-019 — Consulta à trilha de auditoria do tenant com controle de permissão
- Fase: 0 | Release de origem: R0 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-01
- Módulos: MOD-03 audit; MOD-02 authz | Regras RI tocadas: RI-05
- Dependências: T0-017, T0-011
- Critérios de aceite:
  - Origem US-02-01: Como PER-01, quero consultar quem fez o quê e quando em um caso, para provar supervisão.
    - DADO um usuário sem permissão de auditoria, QUANDO tenta consultar, ENTÃO é negado. (copiado de US-02-01)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-001; EP-AUD-002
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-109 (TLA-ADM-009), W0 básica; DSC-045; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: A consulta por caso (critério 1 de US-02-01) é entregue na Fase 1 (depende de cases)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-020 — Fundação de filas: outbox transacional, envelope de job, idempotência, retry/backoff, DLQ e reaper (pgmq atrás de JobPublisher/Consumer)
- Fase: 0 | Release de origem: R0 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-05; ADR-005; ADR-008; ARQ-JOB-001..005; ARQ-DLQ-002
- Módulos: MOD-04 jobs | Regras RI tocadas: RI-05; RI-07
- Dependências: T0-007, T0-034
- Critérios de aceite:
  - Origem US-07-05: Como engenharia, quero fila de processamento por documento (OCR/extração) com status, retry e timeout, para resiliência (SPEC §4.1).
    - DADO falha transitória, QUANDO o worker falha, ENTÃO há retry com limite e o status é visível; após limite, vai a "falha — intervenção humana". (copiado de US-07-05)
- Testes obrigatórios: ARQ-CI-007; QLT-TST-009; QLT-IDP-001; QLT-IDP-004; QLT-IDP-005; QLT-IDP-006; QLT-IDP-007; QLT-IDP-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (job_runs, dead_jobs, idempotency_keys, outbox; doc 03 §3.1)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: contador de leituras, visibilidade, DLQ nativa e tamanho máximo de mensagem do pgmq (PEND-01 do doc 03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (job_runs, dead_jobs, idempotency_keys, outbox; doc 03 §3.1); ADR: ADR-005; ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir em outbox/idempotência e DLQ/reaper antes de iniciar)
- Tamanho: G

### T0-021 — Pipeline mínimo de documento para os spikes (upload direto, fila, worker isolado, estados explícitos)
- Fase: 0 | Release de origem: R0 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 ("EP-07 pipeline mínimo para spikes"); ADR-013; ADR-015; ARQ-WRK-001
- Módulos: MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-05; RI-07
- Dependências: T0-020, T0-006
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 §7 cita "EP-07 (pipeline mínimo para spikes)" sem história nem critério dedicados
- Testes obrigatórios: QLT-TST-006; QLT-TST-063; QLT-IDP-004; ARQ-CI-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (documents, document_versions, document_processing_jobs; doc 04)
- Efeitos externos e custo por unidade: nenhum (OCR/IA substituídos por double até SPK-02/03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: sim (documents, document_versions, document_processing_jobs; doc 04); ADR: ADR-013; ADR-015); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-022 — Porta LlmGateway tipada, double determinístico e registro de chamadas sem conteúdo (llm_calls)
- Fase: 0 | Release de origem: R0 | Épico: EP-28 (Qualidade e avaliação de IA (evals, FinOps de IA))
- Origem (US/REQ/BEY/outros): ADR-004; ADR-023; REQ-IA-PRV-002; ARQ-IA-004; ARQ-IA-009; P-IA-1
- Módulos: MOD-10 ai-gateway | Regras RI tocadas: RI-01; RI-02
- Dependências: T0-007, T0-005
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 cita apenas "harness de avaliação de IA" em R0; a porta LlmGateway deriva de ADR-004 e CLAUDE.md §3 (um provedor atrás de porta; modelo fixado; provedor sem ZDR vigente => PRECISA_HUMANO)
- Testes obrigatórios: QLT-TST-022; QLT-AI-033; QLT-AI-020; ARQ-CI-016; CHK-IA-PRV-11
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: sim (llm_calls, prompt_versions)
- Efeitos externos e custo por unidade: nenhum em CI (double); adaptador real somente após SPK-03 e PEND-F-01
- Pendências/VERIFICAR: BLOQUEADO para adaptador real: P-IA-1/PEND-F-01 (OpenRouter x ADR-004 opção D); dados sintéticos apenas
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: sim (llm_calls, prompt_versions); ADR: ADR-004; ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-023 — Harness de avaliação de IA e golden sets sintéticos por tipo de documento e estrato
- Fase: 0 | Release de origem: R0 | Épico: EP-28 (Qualidade e avaliação de IA (evals, FinOps de IA))
- Origem (US/REQ/BEY/outros): US-28-01; QLT-AI-001; QLT-AI-014; MET-G-07; MET-G-08
- Módulos: MOD-10 ai-gateway; MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T0-006, T0-022
- Critérios de aceite:
  - Origem US-28-01: Como PER-07, quero golden sets anonimizados por tipo de documento (nativo, escaneado, foto) com métricas de campo e de página, para medir H2 (MET-G-07/08).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-28-01)
- Testes obrigatórios: QLT-TST-010; QLT-AI-014; QLT-AI-013; QLT-AI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum em CI (double); custo por página medido em SPK-02
- Pendências/VERIFICAR: Limiares do baseline são PROPOSTA a calibrar (doc 08 §2.7); o US-28-01 não traz DADO/QUANDO/ENTÃO: ver acima
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011; ADR-013); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-07; MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-024 — Gate de regressão: mudança de modelo/prompt/roteamento/OCR bloqueada se regredir no golden set (com custo reportado)
- Fase: 0 | Release de origem: R0 | Épico: EP-28 (Qualidade e avaliação de IA (evals, FinOps de IA))
- Origem (US/REQ/BEY/outros): US-28-02; QLT-AI-030; QLT-AI-034; ENV-051
- Módulos: MOD-10 ai-gateway | Regras RI tocadas: RI-02
- Dependências: T0-023, T0-004
- Critérios de aceite:
  - Origem US-28-02: Como PER-07, quero que mudança de modelo/prompt seja bloqueada se regredir no golden set.
    - DADO regressão acima do limiar, QUANDO o pipeline roda, ENTÃO a promoção é barrada. (copiado de US-28-02)
- Testes obrigatórios: QLT-AI-030; QLT-AI-031; QLT-AI-034
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-004); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-07); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-025 — Desenho de metering e franquias (somente desenho; entrega em R3)
- Fase: 0 | Release de origem: R0 | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 ("EP-20 design de metering"); ADR-022; REQ-LGPD-001; MET-G-11
- Módulos: MOD-23 metering | Regras RI tocadas: nenhuma
- Dependências: T0-005
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não traz história para o desenho de metering em R0; critérios das histórias de metering (US-20-02, US-20-05) estão no ticket da Fase 3
- Testes obrigatórios: QLT-IDP-009 (contabilização de uso, aplicável na Fase 3)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não (desenho)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não (desenho); ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-11); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-026 — EXP-01: trials dos concorrentes com documentos plantados e relatório comparativo
- Fase: 0 | Release de origem: R0 | Épico: EP-36 (Descoberta e validação contínua (H1–H7))
- Origem (US/REQ/BEY/outros): US-36-01
- Módulos: — (descoberta; sem código) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - Origem US-36-01: Executar EXP-01 (trials dos concorrentes com documentos plantados) e registrar achados.
    - Aceite: relatório comparativo com grade única; HP-07 respondida. (copiado de US-36-01)
- Testes obrigatórios: n/a (atividade de descoberta; sem teste automatizado)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: trials de concorrentes com documentos plantados (VERIFICAR custo)
- Pendências/VERIFICAR: Dados sintéticos apenas nos documentos plantados (CLAUDE.md §9.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a: sem código); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-027 — EXP-02/03/04 como spikes S-01..S-03 e registro de decisão por hipótese
- Fase: 0 | Release de origem: R0 | Épico: EP-36 (Descoberta e validação contínua (H1–H7))
- Origem (US/REQ/BEY/outros): US-36-02; S-01..S-03 do doc 02 correspondem a SPK-01..SPK-03 do doc 03 §15
- Módulos: — (descoberta) | Regras RI tocadas: nenhuma
- Dependências: T0-030, T0-031, T0-032
- Critérios de aceite:
  - Origem US-36-02: Executar EXP-02/03/04 como spikes S-01..S-03 antes de R3/R4.
    - Aceite: decisão registrada por hipótese (continua/ajusta; nunca corta). (copiado de US-36-02)
- Testes obrigatórios: n/a
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a: sem código); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-028 — Entrevista-piloto em São Luís (EXP-07) e checagem de players locais
- Fase: 0 | Release de origem: R0 | Épico: EP-36 (Descoberta e validação contínua (H1–H7))
- Origem (US/REQ/BEY/outros): US-36-03
- Módulos: — (descoberta) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - Origem US-36-03: Entrevista-piloto em São Luís (EXP-07) e checagem de players locais.
    - Aceite: respostas a H7.1–H7.5, HP-05, HP-08, HP-09. (copiado de US-36-03)
- Testes obrigatórios: n/a
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a: sem código); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-029 — Instrumentar MET-N/MET-I/MET-G desde o release em que cada uma é possível
- Fase: 0 | Release de origem: R0 | Épico: EP-36 (Descoberta e validação contínua (H1–H7))
- Origem (US/REQ/BEY/outros): US-36-04
- Módulos: transversal (OBS) | Regras RI tocadas: nenhuma
- Dependências: T0-005
- Critérios de aceite:
  - Origem US-36-04: Instrumentar MET-N/MET-I/MET-G desde o release em que cada uma é possível.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-36-04)
- Testes obrigatórios: QLT-GOV-001..006 (métricas MET-G correspondentes)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: MET-G-13 depende de SLO a definir pelo Arquiteto (D5)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01..14); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-030 — Spike SPK-01: fidelidade DOCX em OOXML e PDF sem Word (H1)
- Fase: 0 | Release de origem: R0 (S-01) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-01; ADR-012; ADR-002; QLT-TST-050; QLT-TST-051
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-01): A injeção em OOXML preserva cabeçalho, rodapé, margens, estilos e numeração de modelos reais do escritório? O PDF via motor sem Word é aceitável?
  - Método (doc 03 §15): Reunir conjunto de modelos `.docx` reais anonimizados (de pelo menos o escritório-piloto, com variedade de origem/versão do Word); parametrizar; renderizar com dados sintéticos; comparar estrutura (diff de partes OOXML não tocadas) e aparência (render lado a lado); testar fontes ausentes
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Partes não tocadas **idênticas** no pacote; revisão visual por advogado sem divergência material em limiar a fixar; PDF aceito pelo piloto ou rotulado "referência"
  - Plano B se falhar (doc 03 §15): Reduzir modelo canônico (ADR-012 gatilho); exceção Python (ADR-002); renderização de PDF dedicada
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-TST-011; QLT-TST-050; QLT-TST-051; QLT-TST-052
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão B: antes de templates/drafting/export. Dados: modelos reais só anonimizados e com autorização escrita da fundadora (CLAUDE.md §9.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-031 — Spike SPK-02: OCR + extração com página e grounding em PDF nativo, escaneado e foto (H2)
- Fase: 0 | Release de origem: R0 (S-02) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-02; ADR-011; ADR-013; ADR-004; PEND-09 do doc 03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-023, T0-021, T0-022
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-02): OCR + extração entrega página correta e trecho *grounded* em PDF nativo, escaneado e foto de celular? Qual motor/provedor?
  - Método (doc 03 §15): Conjunto dourado anonimizado por tipo e qualidade; rodar candidatos de OCR e do provedor de IA; medir precisão de campo, página correta, *grounding*, **falsos grounded**, custo/página, latência
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): **0 falsos grounded**; precisão e página correta acima de limiares por classe a fixar; custo/página compatível com margem da franquia (PEND-12)
  - Plano B se falhar (doc 03 §15): Ajustar UX (reenvio/qualidade), trocar motor, restringir classes na Fase 1, correspondência aproximada
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-AI-012; QLT-AI-013; QLT-AI-014; ARQ-CI-015; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos) | custo: medir no spike
- Pendências/VERIFICAR: Portão A. Mede custo/página, latência e falsos grounded; só corpus sintético até ZDR confirmado
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (provedor de OCR/IA (VERIFICAR)); DOR-010 atendido
- Tamanho: M

### T0-032 — Spike SPK-03: ZDR disponível, contratável e cobrindo os recursos usados (H3)
- Fase: 0 | Release de origem: R0 (S-03) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-03; ADR-004; ARQ-IA-004; PEND-03 do doc 03; CHK-IA-PRV-12; PEND-F-01
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-022, T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-03): ZDR está **disponível, contratável e cobre** os recursos usados (entrada PDF/visão, saída estruturada, cache, lotes)?
  - Método (doc 03 §15): Revisão contratual/técnica do provedor candidato; teste com marcadores sintéticos únicos; checar região, suboperadores, termos de retenção por recurso; registrar evidências
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Evidência escrita do escopo ZDR cobrindo o fluxo; DPA aplicável; região documentada
  - Plano B se falhar (doc 03 §15): Provedor alternativo; restringir recursos; processamento reduzido; opção on-premise (ADR-004 gatilho)
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-AI-033; CHK-IA-PRV-12; SEC-AI-010
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos) | custo: medir no spike
- Pendências/VERIFICAR: Portão A. Depende de decisão da fundadora sobre P-IA-1 (OpenRouter; conflito com ADR-004 opção D); pesquisa pendência 9 (DPA, logging, triagem de 27/10/2026, parâmetro exato) e 10 (transferência internacional)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (provedor de IA, contrato/DPA e parecer jurídico (VERIFICAR)); DOR-010 atendido
- Tamanho: M

### T0-033 — Spike SPK-04: WhatsApp por mídia inbound com vínculo seguro e aprovação de templates (H4, H5); iniciar verificação de negócio na Meta
- Fase: 0 | Release de origem: R0 (S-04) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-04; ADR-017; PEND-10 do doc 01; RSK-10; PEND-04 do doc 03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-04): Cliente consegue enviar documento por WhatsApp e vincular com segurança? Quanto leva a aprovação de templates?
  - Método (doc 03 §15): Conta de teste; fluxo de mídia inbound; criar templates de lembrete e orientação; medir esforço e rejeições; testar janela e opt-out
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Fluxo de mídia funcional com vínculo seguro; templates aprovados em esforço aceitável (a fixar); sem envio fora de regra
  - Plano B se falhar (doc 03 §15): Portal-only na Fase 1; BSP (ADR-017 C)
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-TST-023; QLT-IDP-002; QLT-GOV-008
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos) | custo: medir no spike
- Pendências/VERIFICAR: Portão B: antes de comms inbound. Verificação de negócio e templates Meta têm prazo externo (DOR-009)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (plano: iniciar verificação de negócio e templates Meta cedo (RSK-10)); DOR-010 atendido
- Tamanho: M

### T0-034 — Spike SPK-05: pgmq sob carga, justiça entre tenants, retry/DLQ/reaper
- Fase: 0 | Release de origem: R0 (S-06) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-06; ADR-005; ADR-008; PEND-01 do doc 03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-05): `pgmq` sustenta carga, justiça entre tenants, retry/DLQ/reaper e coexistência com carga transacional?
  - Método (doc 03 §15): Carga sintética: lote de um tenant + tráfego de outros; matar workers no meio do passo; medir idade da mensagem, CPU/IO do banco, latência de consultas de usuário, duplicatas; testar `read_ct`/visibilidade/backoff (PEND-01)
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Sem perda; duplicatas absorvidas pela idempotência; DLQ funcional; tenant leve **não** degrada além do limiar com tenant pesado ativo; impacto em consulta de usuário dentro de limiar
  - Plano B se falhar (doc 03 §15): Tabela de jobs com `SKIP LOCKED` (ADR-005 D); filas extras; só depois Redis/serviço de fila
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-TST-009; QLT-TST-060; QLT-TST-061; QLT-IDP-001; QLT-IDP-004; QLT-IDP-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão A
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-035 — Spike SPK-06: custo da RLS sob papel de runtime com claims por transação e pooling
- Fase: 0 | Release de origem: R0 (S-06) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-06; ADR-003; ADR-007; PEND-02 do doc 03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-06): RLS sob papel de runtime com claims por transação tem custo aceitável? O contexto funciona com o *pooling* escolhido?
  - Método (doc 03 §15): Esquema representativo + volume sintético; consultas típicas (painel, workspace, listas); comparar com e sem `(select ...)` na política; testar `SET LOCAL ROLE` + claims; testar pooler
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Latência p95 das consultas-chave dentro de orçamento (a fixar); contexto de tenant nunca vaza entre requisições (teste de reuso de conexão)
  - Plano B se falhar (doc 03 §15): Simplificar políticas; denormalizar `tenant_id`; conexão direta; revisar D3
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: SEC-CI-009; QLT-TST-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão A
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-036 — Spike SPK-07: Broadcast privado com autorização por RLS
- Fase: 0 | Release de origem: R0 (S-06) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-06; ADR-014; ARQ-RT-006
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-07): Broadcast privado com autorização por RLS funciona, é seguro e escala para o uso do painel?
  - Método (doc 03 §15): Canais por tenant/caso/usuário; tentativa cross-tenant; carga de eventos; reconexão e *refetch*
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Cross-tenant negado; entrega suficiente com *refetch*; dentro dos limites do plano (PEND-02)
  - Plano B se falhar (doc 03 §15): Polling com ETag no painel
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: ARQ-CI-006; SEC-CI-010; QLT-TST-026
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Não bloqueia (corre em paralelo; doc 03 §15.1 item 3)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-037 — Spike SPK-08: Edge Function de ingress estável, idempotente e com verificação de assinatura
- Fase: 0 | Release de origem: R0 (S-06) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-06; ADR-001; ADR-017; PEND-10 do doc 03; ARQ-EDG-001
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-08): Edge Function de ingress é estável, idempotente e rápida? Verificação de assinatura funciona na plataforma?
  - Método (doc 03 §15): Simular rajada, duplicatas, falha do banco; medir latência; testar HMAC
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Resposta rápida; zero perda; duplicata descartada
  - Plano B se falhar (doc 03 §15): Mover ingress para NestJS (ADR-001 Opção A)
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: QLT-IDP-002; QLT-TST-023
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão B: antes de ligar WhatsApp
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-038 — Spike SPK-09: trava de aprovação e audit encadeado sob tentativa deliberada de contorno
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-009; ADR-010; ARQ-CI-011; ARQ-CI-012; ARQ-CI-013
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-017, T0-007
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-09): A trava e o audit encadeado resistem a tentativa deliberada de contorno? Quanto custa o *head* serializado?
  - Método (doc 03 §15): Teste adversarial: worker role tenta aprovar/alterar; `UPDATE/DELETE` em tabelas protegidas; corrida edição×aprovação; carga de escrita de audit por tenant
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): ARQ-CI-011..013 verdes; cadeia verificável; contenção do *head* dentro de limiar
  - Plano B se falhar (doc 03 §15): Cadeias por tipo; lotes; revisar função
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; ARQ-CI-013; QLT-GOV-001; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão A. Origem no doc 03 §15; o doc 02 §7 R0 não nomeia este spike (R0 cita DEC-B05: mecanismo da trava técnica, ADR obrigatório antes de R0 sair)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-039 — Spike SPK-10: varredura exata por caso e isolamento em consulta vetorial
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-024; ARQ-CI-010
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-10): Varredura exata por caso atende latência? Há risco de vazamento entre tenants em consulta vetorial?
  - Método (doc 03 §15): Casos sintéticos de tamanhos variados; embeddings duplicados entre tenants
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Latência dentro de limiar; ARQ-CI-010 verde
  - Plano B se falhar (doc 03 §15): Índice aproximado com validação de recall com filtros
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: ARQ-CI-010; SEC-CI-007; QLT-ISO-008
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Não bloqueia (corre em paralelo)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-040 — Spike SPK-11: link de portal resistente a prefetch, expiração/uso controlados e upload em rede móvel ruim
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-015; ADR-016; RSK-10; PEND-05 do doc 03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-006
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-11): Link de portal por WhatsApp resiste a *prefetch*, tem expiração/uso controlados e funciona em celular modesto? URLs assinadas e upload funcionam em rede móvel ruim?
  - Método (doc 03 §15): Gerar link pelo backend; simular pré-visualizador; testar expiração, tentativas, PIN; upload de foto grande em rede lenta; resumível
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Link não é consumido por *prefetch*; expiração respeitada; upload concluído em condições alvo
  - Plano B se falhar (doc 03 §15): Token opaco próprio (ADR-016 B); upload por partes
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: SEC-CI-011; QLT-TST-039; QLT-TST-064
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos)
- Pendências/VERIFICAR: Portão B: antes do módulo portal
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T0-041 — Spike SPK-12: hospedagem de contêineres (região, egress, custo, operação)
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): ADR-021; PEND-11 do doc 03; PEND-F-03
- Módulos: — (spike; sem MOD de produção) | Regras RI tocadas: nenhuma
- Dependências: T0-001
- Critérios de aceite:
  - Pergunta (doc 03 §15, SPK-12): Qual hospedagem de contêineres atende região, egress, custo e operação?
  - Método (doc 03 §15): Comparar candidatas com `api` + `worker-docs` reais; teste de egress restrito; deploy e rollback
  - Critério de aceite pré-registrado (doc 03 §15; limiares são PROPOSTA a calibrar): Atende critérios; custo dentro de limiar
  - Plano B se falhar (doc 03 §15): VM + Compose
  - Encerra com nota de resultado e ADR atualizado (doc 03 §15.1 item 4)
- Testes obrigatórios: CHK-IA-PRV-11
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: conforme spike (provedor/hospedagem de teste, dados sintéticos) | custo: medir no spike
- Pendências/VERIFICAR: Portão B: antes do primeiro deploy fora do local; depende de decisão da fundadora (P-ARQ-2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver §15 do doc 03); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (fornecedores de hospedagem (VERIFICAR)); DOR-010 atendido
- Tamanho: M

### T0-042 — Spike S-05: viabilidade de captura de intimações/andamentos (sem SPK equivalente no doc 03 §15)
- Fase: 0 | Release de origem: R0 (S-05) | Épico: —
- Origem (US/REQ/BEY/outros): doc 02 §7 R0 S-05; PEND-04 do doc 01; P-NEG-1; PEND-F-06
- Módulos: — (spike) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não traz critério de aceite para S-05 e o doc 03 §15 não tem SPK equivalente
- Testes obrigatórios: n/a
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: consulta a fornecedor/CNJ (VERIFICAR)
- Pendências/VERIFICAR: VERIFICAR: DataJud público é proibido para uso comercial (termos V1.2); DJEN sem API oficial lida para terceiros: consultar CNJ antes de integrar; termos de revenda do fornecedor privado
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a: sem código); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-043 — Fechamento do Portão A: notas de resultado dos spikes, status dos ADRs D1-D5 e registro em docs/adr
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): doc 03 §15.1; doc 02 §7 R0 (saída: ADRs D1-D5 propostos); PEND-F-02; PEND-F-09; DEC-B05
- Módulos: — (decisão) | Regras RI tocadas: nenhuma
- Dependências: T0-031, T0-032, T0-034, T0-035, T0-038, T0-015
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 §7 R0 fixa "ADRs D1-D5 propostos"; CLAUDE.md §6 exige "Aceitos ou substituídos" no gate; critério de aceite do ticket não definido
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; ARQ-CI-013; SEC-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Quem declara a fase concluída é a fundadora (CLAUDE.md §6)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-001; ADR-002; ADR-003; ADR-004; ADR-005); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T0-044 — Design system no Figma, onda W0: tokens (3 modos) e componentes DSC-001..016, 020, 026, 032, 033, 045 (básico), 051
- Fase: 0 | Release de origem: R0 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W0); CLAUDE.md §8.1 passo 2; DSC-001..016
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não cobre design; gate de saída do design em doc 10 §5.4 (direção visual escolhida; contraste medido nos 3 modos; átomos publicados com Code Connect; TeamShell aprovado)
- Testes obrigatórios: QLT-TST-014 (contraste e acessibilidade; CHK-201..203 do doc 10)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-001..016; DSC-020; DSC-026; DSC-032; DSC-033; DSC-045; DSC-051; CMP-024; CMP-020; CMP-022; CMP-023; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: BLOQUEADO: PEND-F-08 (chave Figma), PEND-V-07 (DEC-DS-003 tipografia e VER-DS-007 licença), PEND-V-08 (color/chart), DEC-DS-002 (direção visual)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por coleção/componente antes de iniciar)
- Tamanho: G

### T0-045 — Telas W0: login, seletor de escritório, aceitar convite, step-up, perfil, páginas de sistema, usuários e permissões, auditoria básica
- Fase: 0 | Release de origem: R0 | Épico: EP-01 (Fundação multi-tenant, identidade e controle de acesso); EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): doc 10 §5.2/§5.4: SCR-001, SCR-002, SCR-003, SCR-004, SCR-007, SCR-009, SCR-102, SCR-109
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T0-044, T0-008, T0-009, T0-011, T0-019
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história no doc 02 para as telas; requisitos de tela no doc 09; estados obrigatórios em doc 10 §4.2
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-001; EP-AUTH-002; EP-AUTH-003; EP-MEM-001..005; EP-MEM-006; EP-MEM-007; EP-MEM-008; EP-TEN-005; EP-TEN-006; EP-AUD-001..006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADM-002; TLA-ADM-009; SCR nova: 001, 002, 003, 004, 007, 009; DSC-045; DSC-051; desenhar PortalShell e SCR-301..305 para teste cedo (doc 10 §5.4); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Método de login da equipe (senha/link) VERIFICAR (doc 05 §4.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G


## Fase 1 — Núcleo operacional

- Origem (CLAUDE.md §6): R1: EP-03, EP-04, EP-05 (v1), EP-06 (internos + processuais manuais + agenda), EP-07, EP-19 (v0), EP-20 (admin), EP-29.
- Gate de saída (CLAUDE.md §6): MET-G-05 verde (prazo processual só humano); prazos segregados; documentos versionados; RLS+teste em todas as tabelas.
- Spikes: Nenhum spike novo. Precondição: Portão A fechado (T0). SPK-07 (Broadcast) é pré-requisito do ticket de tempo real; SPK-05 do ticket de filas já consumido na Fase 0.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 1 (33 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T1-001 | Cadastro de cliente PF/PJ e partes com contatos e canal preferido; alerta de duplicidade | US-03-01 | M | T0-007, T0-011 |
| T1-002 | Registro de consentimentos LGPD/WhatsApp com origem e data (somente acréscimo) | US-03-02 | P | T1-001, T0-017 |
| T1-003 | Carteira de clientes e histórico de atendimentos com filtros por responsável/especialidade | US-03-03 | P | T1-001, T1-004 |
| T1-004 | Criar caso com cliente, área jurídica, tipo de demanda e responsável | US-04-01 | M | T1-001, T0-011, T0-020 |
| T1-005 | Painel administrativo básico: casos sem advogado responsável | US-04-01 | P | T1-004 |
| T1-006 | Workspace do caso: casca com abas Visão geral, Documentos, Prazos e Histórico | US-04-02 | M | T1-004 |
| T1-007 | Distribuir e redistribuir casos entre advogados com auditoria | US-04-03 | M | T1-004, T1-009, T0-017 |
| T1-008 | Caso restrito (segredo de justiça/sensibilidade) com acesso por lista | US-04-05 | P | T1-004 |
| T1-009 | Central de tarefas por caso e por pessoa com alerta de atraso | US-05-01 | M | T1-004, T1-026 |
| T1-010 | Fluxos jurídicos configuráveis por especialidade (etapas, responsáveis, prazos internos, etapas que exigem aprovação) | US-05-02 | M | T1-004 |
| T1-011 | Prazos internos criados, lembrados e sinalizados como atrasados | US-06-01 | M | T1-004, T0-020, T1-026 |
| T1-012 | Cadastro humano de prazo processual (origem, data fatal, tipo, responsável) visível separado dos internos | US-06-02 | M | T1-004, T0-017 |
| T1-013 | Segregação por dados: criação por automação/IA/importação só como "sugerido, não confirmado" | US-06-02 | M | T1-012 |
| T1-014 | Baixa/cumprimento e reprogramação de prazo processual com justificativa e histórico | US-06-03 | P | T1-012 |
| T1-015 | Agenda consolidada (audiências, compromissos, prazos internos e processuais) com filtros | US-06-04 | M | T1-011, T1-012 |
| T1-016 | Alertas de vencimento sobre prazo processual confirmado e escalonamento ao sócio | US-06-06 | P | T1-012, T1-026 |
| T1-017 | Auxílio opcional de contagem de prazo com premissas e confirmação humana | US-06-07 | M | T1-012 |
| T1-018 | Upload de documentos ao caso com classificação de tipo, hash, versão e escopo por tenant/caso | US-07-01 | M | T1-004, T0-021 |
| T1-019 | Versões imutáveis de documentos e peças | US-07-02 | P | T1-018 |
| T1-020 | Acesso a arquivos por URL assinada de curta duração com checagem de permissão | US-07-03 | P | T1-018 |
| T1-021 | Verificação de segurança dos arquivos enviados (tipo real, tamanho, malware) | US-07-04 | M | T1-018, T0-003 |
| T1-022 | Status visível do processamento por documento, retry com limite e "falha: intervenção humana" | US-07-05 | M | T0-020, T1-018 |
| T1-023 | Honorários manuais: contrato, parcelas e recebimentos por caso (v0) | US-19-01 | M | T1-004, T0-017 |
| T1-024 | Salvaguarda regulatória: dados de honorários não alimentam cobrança da Plataforma | US-19-04 | P | T1-023 |
| T1-025 | Administração do tenant: dados do escritório, identidade visual e configurações com auditoria | US-20-01 | P | T0-009, T0-017 |
| T1-026 | Notificações no app/e-mail com preferências (alerta de prazo processual não pode ser totalmente desligado) | US-29-01 | M | T0-007, T0-011, T0-020 |
| T1-027 | Atualização em tempo real de status e indicadores por Broadcast privado como sinal de invalidação | US-29-02 | M | T1-026, T0-036 |
| T1-028 | Trilha de auditoria por caso (usuário/principal, ação, data/hora, objeto) | US-02-01 | P | T0-019, T1-004 |
| T1-029 | Relatório de auditoria do caso (base: eventos, versões aprovadas com hash, tentativas negadas de IA) | US-02-03 | P | T1-028 |
| T1-030 | Design system Figma, onda W1: DSC-007, 011, 023, 024, 028, 034, 040, 048; padrões PAG-001, PAG-002, PAG-009 | doc 10 §5.4 (W1) | M | T0-044 |
| T1-031 | Telas W1: clientes, casos, workspace (casca), distribuição, minha carteira, criar caso, dashboard básico | doc 10 §5.2: SCR-101, SCR-103, SCR-104, SCR-105, SCR-201, SCR-203, SCR | G | T1-030, T1-001, T1-004, T1-006, T1-007 |
| T1-032 | Telas W1: tarefas, prazos (duas listas segregadas), agenda e abas Prazos/Histórico | doc 10 §5.2: SCR-106, SCR-107, SCR-202, SCR-203.7, SCR-208 | M | T1-030, T1-009, T1-012, T1-015 |
| T1-033 | Telas W1: fluxos, configuração, notificações, plano, financeiro v0 e documentos (visualização simples) | doc 10 §5.2: SCR-005, SCR-006, SCR-110, SCR-115, SCR-117, SCR-151, SCR | G | T1-030, T1-010, T1-018, T1-023, T1-025, T1-026 |

### T1-001 — Cadastro de cliente PF/PJ e partes com contatos e canal preferido; alerta de duplicidade
- Fase: 1 | Release de origem: R1 | Épico: EP-03 (Clientes, partes e consentimentos)
- Origem (US/REQ/BEY/outros): US-03-01
- Módulos: MOD-05 clients | Regras RI tocadas: RI-07
- Dependências: T0-007, T0-011
- Critérios de aceite:
  - Origem US-03-01: Como PER-04, quero cadastrar cliente (PF/PJ) e partes, com contatos e canal preferido, para iniciar atendimento.
    - DADO dados mínimos válidos, QUANDO salvo o cliente, ENTÃO ele fica vinculado ao tenant e disponível para casos; duplicidade provável (documento/telefone) é alertada. (copiado de US-03-01)
- Testes obrigatórios: ARQ-CI-002; ARQ-CI-004; QLT-ISO-002; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CLI-001; EP-CLI-002; EP-CLI-003; EP-CLI-004; EP-CLI-005; EP-CLI-006; EP-CLI-007; EP-CLI-008; EP-CLI-009; EP-PAR-001..004
- Impacto de migração: sim (clients, client_contacts, contact_channels, parties)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-103 (TLA-ADM-003); SCR-252; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (clients, client_contacts, contact_channels, parties); ADR: ADR-003; ADR-007); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-002 — Registro de consentimentos LGPD/WhatsApp com origem e data (somente acréscimo)
- Fase: 1 | Release de origem: R1 | Épico: EP-03 (Clientes, partes e consentimentos)
- Origem (US/REQ/BEY/outros): US-03-02; REQ-LGPD-002
- Módulos: MOD-05 clients | Regras RI tocadas: RI-05; RI-07
- Dependências: T1-001, T0-017
- Critérios de aceite:
  - Origem US-03-02: Como PER-04, quero registrar consentimentos (LGPD/WhatsApp) com origem e data, para respeitar preferências.
    - DADO que o cliente fez opt-out de WhatsApp, QUANDO uma automação tenta enviar mensagem, ENTÃO o envio é bloqueado e registrado (REQ-LGPD-002). (copiado de US-03-02)
- Testes obrigatórios: ARQ-CI-012 (append-only); QLT-ISO-002; QLT-GOV-008
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CLI-010; EP-CLI-011; EP-WPP-011
- Impacto de migração: sim (consent_events)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: O bloqueio do envio ao opt-out (critério) só é verificável de ponta a ponta quando existir o gate de mensageria (Fase 2, MOD-19)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (consent_events); ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-003 — Carteira de clientes e histórico de atendimentos com filtros por responsável/especialidade
- Fase: 1 | Release de origem: R1 | Épico: EP-03 (Clientes, partes e consentimentos)
- Origem (US/REQ/BEY/outros): US-03-03
- Módulos: MOD-05 clients; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T1-001, T1-004
- Critérios de aceite:
  - Origem US-03-03: Como PER-06, quero visualizar a carteira de clientes e o histórico de atendimentos, para gestão centralizada.
    - DADO filtros por responsável/especialidade, QUANDO aplico, ENTÃO a lista reflete somente registros permitidos ao meu papel. (copiado de US-03-03)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CLI-001; EP-CLI-012
- Impacto de migração: sim (specialties; doc 04)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (specialties; doc 04); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-004 — Criar caso com cliente, área jurídica, tipo de demanda e responsável
- Fase: 1 | Release de origem: R1 | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-01
- Módulos: MOD-06 cases; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T1-001, T0-011, T0-020
- Critérios de aceite:
  - Origem US-04-01: Como PER-02, quero criar um caso com cliente, área jurídica, tipo de demanda e responsável, para centralizar a operação.
    - DADO um caso novo, QUANDO é criado, ENTÃO nasce com checklist do fluxo da especialidade (se existir) e evento de auditoria. (copiado de US-04-01)
- Testes obrigatórios: ARQ-CI-002; ARQ-CI-004; ARQ-CI-007; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-001; EP-CAS-002; EP-CAS-003; EP-CAS-004; EP-CAS-006; EP-CAS-007; EP-PAR-002
- Impacto de migração: sim (cases, case_members, case_parties, case_responsible_history, tenant_counters)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-251 (assistente Criar caso); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Checklist do fluxo da especialidade "se existir": ligação feita pelo ticket de fluxos (EP-05); classificação segue "não confirmada" (AUT-002)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (cases, case_members, case_parties, case_responsible_history, tenant_counters); ADR: ADR-003; ADR-018 (separação)); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-005 — Painel administrativo básico: casos sem advogado responsável
- Fase: 1 | Release de origem: R1 | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-01; US-17-03 (painel completo na Fase 5); doc 02 §7 R1 ("painel administrativo básico dentro de EP-04")
- Módulos: MOD-06 cases; MOD-22 insights | Regras RI tocadas: RI-07
- Dependências: T1-004
- Critérios de aceite:
  - Origem US-04-01: Como PER-02, quero criar um caso com cliente, área jurídica, tipo de demanda e responsável, para centralizar a operação.
    - DADO caso sem responsável, QUANDO salvo, ENTÃO aparece em "sem advogado responsável" no painel (US-17-03). (copiado de US-04-01)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-IND-003; EP-CAS-001
- Impacto de migração: não (leitura)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-101 (TLA-ADM-001), W1 básico; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: o doc 02 não detalha o conteúdo do "painel administrativo básico" além do critério de "sem advogado responsável"
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não (leitura); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-006 — Workspace do caso: casca com abas Visão geral, Documentos, Prazos e Histórico
- Fase: 1 | Release de origem: R1 | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-02; doc 10 §5.4 W1 (SCR-203 casca e abas 1, 2, 7, 9)
- Módulos: MOD-06 cases | Regras RI tocadas: RI-07; RI-04
- Dependências: T1-004
- Critérios de aceite:
  - Origem US-04-02: Como PER-02, quero um workspace do caso com abas: dados, documentos, linha do tempo, tarefas, solicitações, análises, minutas e aprovações, para não alternar ferramentas.
    - DADO um caso, QUANDO abro o workspace, ENTÃO vejo estado do Índice de Preparação, pendências e próximos prazos; o conteúdo de IA aparece sempre com origem (a partir de R3). (copiado de US-04-02)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-003; EP-CAS-013; EP-CAS-014; EP-CAS-015; EP-WFL-005
- Impacto de migração: não (leitura agregada)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-203, SCR-203.1, SCR-203.7, SCR-203.9 (TLA-ADV-003); DSC-024; DSC-023; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Estado do Índice de Preparação e conteúdo de IA com origem entram a partir de R2/R3 (nota do próprio critério); abas Solicitações, Análise, Resumo, Minutas e Comunicação em fases posteriores
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não (leitura agregada); ADR: ADR-006); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-007 — Distribuir e redistribuir casos entre advogados com auditoria
- Fase: 1 | Release de origem: R1 | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-03
- Módulos: MOD-06 cases; MOD-18 tasks; MOD-03 audit | Regras RI tocadas: RI-05; RI-07
- Dependências: T1-004, T1-009, T0-017
- Critérios de aceite:
  - Origem US-04-03: Como PER-06, quero distribuir e redistribuir casos entre advogados, para balancear carga.
    - DADO caso atribuído a A, QUANDO o gestor atribui a B, ENTÃO B ganha acesso, A perde (salvo política), tarefas abertas são realocadas por regra e tudo é auditado. (copiado de US-04-03)
- Testes obrigatórios: ARQ-CI-004; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-009; EP-CAS-010; EP-CAS-011; EP-CAS-001
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-105 (TLA-ADM-005); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-008 — Caso restrito (segredo de justiça/sensibilidade) com acesso por lista
- Fase: 1 | Release de origem: R1 | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-05; RSK-15
- Módulos: MOD-06 cases; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T1-004
- Critérios de aceite:
  - Origem US-04-05: Como PER-06, quero marcar segredo de justiça/sensibilidade e restringir acesso por caso, para proteger dados sensíveis (RSK-15).
    - DADO caso restrito, QUANDO usuário fora da lista tenta acessar, ENTÃO é negado e auditado. (copiado de US-04-05)
- Testes obrigatórios: ARQ-CI-004; SEC-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-012
- Impacto de migração: sim (case_client_access / visibilidade; doc 04)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (case_client_access / visibilidade; doc 04); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-009 — Central de tarefas por caso e por pessoa com alerta de atraso
- Fase: 1 | Release de origem: R1 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): US-05-01
- Módulos: MOD-18 tasks | Regras RI tocadas: RI-07
- Dependências: T1-004, T1-026
- Critérios de aceite:
  - Origem US-05-01: Como PER-03, quero uma central de tarefas por caso e por pessoa, para saber o que fazer.
    - DADO tarefa atribuída com prazo interno, QUANDO vence sem conclusão, ENTÃO alerta é emitido ao responsável e sinalizado no painel (SPEC §4.2). (copiado de US-05-01)
- Testes obrigatórios: ARQ-CI-004; QLT-IDP-010 (cron concorrente)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TSK-001; EP-TSK-002; EP-TSK-003; EP-TSK-004; EP-TSK-005; EP-TSK-006; EP-TSK-007; EP-TSK-008
- Impacto de migração: sim (tasks, task_comments)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-106 (TLA-ADM-006); SCR-202 (TLA-ADV-002); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (tasks, task_comments); ADR: ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-010 — Fluxos jurídicos configuráveis por especialidade (etapas, responsáveis, prazos internos, etapas que exigem aprovação)
- Fase: 1 | Release de origem: R1 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): US-05-02; REQ-GOV-007
- Módulos: MOD-07 flows; MOD-15 approvals | Regras RI tocadas: RI-01; RI-06
- Dependências: T1-004
- Critérios de aceite:
  - Origem US-05-02: Como PER-06, quero definir fluxos por especialidade (etapas, documentos obrigatórios, modelos vinculados, responsáveis padrão, prazos internos e etapas que exigem aprovação), para padronizar a operação (SPEC §5.2).
    - DADO fluxo "Trabalhista" com etapa "Revisão" que exige aprovação, QUANDO um caso trabalhista avança, ENTÃO a etapa só conclui com aprovação registrada. (copiado de US-05-02)
- Testes obrigatórios: QLT-GOV-001; QLT-GOV-006; ARQ-CI-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-WFL-001; EP-WFL-002; EP-WFL-003; EP-WFL-004; EP-WFL-005; EP-WFL-006; EP-WFL-007
- Impacto de migração: sim (workflow_templates, workflow_template_steps, checklist_template_items, case_workflow_steps)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-110 (TLA-ADM-010); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: A etapa que "só conclui com aprovação registrada" depende de a trava de aprovação existir (MOD-15; ADR-009). Documentos obrigatórios e checklists ligados ao caso: Fase 2
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (workflow_templates, workflow_template_steps, checklist_template_items, case_workflow_steps); ADR: ADR-009; ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-011 — Prazos internos criados, lembrados e sinalizados como atrasados
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-01; REQ-PRZ-001
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-004, T0-020, T1-026
- Critérios de aceite:
  - Origem US-06-01: Como PER-03, quero prazos internos (envio de documentos pelo cliente, revisões da equipe) criados e lembrados automaticamente, para não depender de memória.
    - DADO solicitação documental com prazo interno, QUANDO faltam N dias (configurável), ENTÃO o lembrete é disparado conforme regras de canal, horário e frequência. (copiado de US-06-01)
    - DADO prazo interno vencido, QUANDO a varredura diária roda, ENTÃO é sinalizado como atrasado ao responsável e ao painel. (copiado de US-06-01)
- Testes obrigatórios: ARQ-CI-014; QLT-TST-037; QLT-IDP-010; QLT-GOV-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-001; EP-DLN-002; EP-DLN-003; EP-DLN-011
- Impacto de migração: sim (internal_deadlines, deadline_reminders)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-107 (TLA-ADM-007); DSC-011; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: O critério 1 cita "solicitação documental com prazo interno" (EP-08, Fase 2): nesta fase o lembrete cobre prazos internos de tarefas e revisões; o vínculo com solicitações é entregue na Fase 2
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (internal_deadlines, deadline_reminders); ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-012 — Cadastro humano de prazo processual (origem, data fatal, tipo, responsável) visível separado dos internos
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-02; REQ-PRZ-001; REQ-PRZ-002
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-004, T0-017
- Critérios de aceite:
  - Origem US-06-02: Como PER-02, quero cadastrar um prazo processual com origem (intimação/decisão), data fatal, tipo e responsável, para controle jurídico.
    - DADO cadastro por humano, QUANDO salvo, ENTÃO fica "confirmado por [usuário, data]" e visível distintamente dos internos. (copiado de US-06-02)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-004; EP-DLN-005; EP-DLN-006; EP-DLN-007
- Impacto de migração: sim (procedural_deadlines; coluna date; CHECK confirmed_by)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-107; SCR-203.7 (TLA-ADV-003); SCR-208; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (procedural_deadlines; coluna date; CHECK confirmed_by); ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-013 — Segregação por dados: criação por automação/IA/importação só como "sugerido, não confirmado"
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-02; REQ-PRZ-002; BEY-14
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-012
- Critérios de aceite:
  - Origem US-06-02: Como PER-02, quero cadastrar um prazo processual com origem (intimação/decisão), data fatal, tipo e responsável, para controle jurídico.
    - DADO tentativa de criar prazo processual por automação/IA/importação, QUANDO ocorre, ENTÃO ele é criado apenas como "sugerido — não confirmado" e não aparece como confirmado em agenda e alertas (REQ-PRZ-002, MET-G-05). (copiado de US-06-02)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-008; EP-DLN-009; EP-DLN-010
- Impacto de migração: sim (procedural_deadline_suggestions)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: A geração de sugestão com citação por IA é a US-06-05 (Fase 3)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (procedural_deadline_suggestions); ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-014 — Baixa/cumprimento e reprogramação de prazo processual com justificativa e histórico
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-03
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04; RI-05
- Dependências: T1-012
- Critérios de aceite:
  - Origem US-06-03: Como PER-02, quero baixar/cumprir e reprogramar prazo processual com justificativa, para manter histórico fiel.
    - DADO prazo confirmado, QUANDO baixo, ENTÃO exige usuário humano, data e (opcional) referência à peça protocolada; histórico preservado. (copiado de US-06-03)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR: endpoint de baixa/reprogramação não consta em doc 05 §11.9 (apenas EP-DLN-006, EP-DLN-007)
- Impacto de migração: sim (histórico; VERIFICAR tabela em doc 04)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 ausente (tabela de histórico VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-015 — Agenda consolidada (audiências, compromissos, prazos internos e processuais) com filtros
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-04
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-011, T1-012
- Critérios de aceite:
  - Origem US-06-04: Como PER-04, quero uma agenda consolidada (audiências, compromissos, prazos internos e processuais), com filtro por tipo e responsável.
    - DADO prazo processual confirmado e audiência, QUANDO abro a semana, ENTÃO ambos aparecem com identificação visual e sem mistura com prazos internos. (copiado de US-06-04)
- Testes obrigatórios: QLT-TST-037; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-011; EP-DLN-001; EP-DLN-004; VERIFICAR: endpoint de audiências e compromissos (doc 05 não os lista)
- Impacto de migração: sim (calendar_events, calendar_event_attendees; doc 04)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-208 (TLA-ADV-008); DSC-048; DSC-011; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 atendido (migração: sim (calendar_events, calendar_event_attendees; doc 04); ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-016 — Alertas de vencimento sobre prazo processual confirmado e escalonamento ao sócio
- Fase: 1 | Release de origem: R1 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-06; REQ-PRZ-003; PEND-B10; AUT-011
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-012, T1-026
- Critérios de aceite:
  - Origem US-06-06: Como PER-01, quero alertas de vencimento sobre prazos processuais confirmados e escalonamento ao sócio, para reduzir risco (REQ-PRZ-003).
    - DADO prazo confirmado a vencer, QUANDO a janela de alerta chega, ENTÃO responsável e sócio são notificados; **nenhuma baixa automática**. (copiado de US-06-06)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-NOT-001
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: REQ-PRZ-003 é interpretação do PO a confirmar com a fundadora (PEND-B10)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-017 — Auxílio opcional de contagem de prazo com premissas e confirmação humana
- Fase: 1 | Release de origem: VERIFICAR (release não definido no doc 02 §7) | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-07; REQ-PRZ-004; PEND-13 do doc 01
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T1-012
- Critérios de aceite:
  - Origem US-06-07: Como PER-02, quero um auxílio de contagem opcional que exibe premissas e exige confirmação, para conferir manualmente (REQ-PRZ-004; **depende de PEND-13 do doc 01**).
    - DADO uso do auxílio, QUANDO calculo, ENTÃO o resultado mostra premissas, limites ("não considera X") e só vira prazo ao ser confirmado. (copiado de US-06-07)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: PEND-13 do doc 01 (regras de contagem; decisão de haver calculadora). O doc 02 §7 não aloca US-06-07 a release: alocada à Fase 1 por pertencer ao EP-06; VERIFICAR com a fundadora
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-018 — Upload de documentos ao caso com classificação de tipo, hash, versão e escopo por tenant/caso
- Fase: 1 | Release de origem: R1 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-01
- Módulos: MOD-08 documents | Regras RI tocadas: RI-05; RI-07
- Dependências: T1-004, T0-021
- Critérios de aceite:
  - Origem US-07-01: Como PER-03, quero enviar documentos ao caso (PDF, imagem), classificando tipo, para organizar.
    - DADO arquivo permitido, QUANDO enviado, ENTÃO é armazenado no escopo do tenant e do caso, com hash, versão e evento de auditoria. (copiado de US-07-01)
- Testes obrigatórios: ARQ-CI-005; SEC-CI-006; QLT-ISO-005; QLT-TST-040
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-001; EP-DOC-002; EP-DOC-003; EP-DOC-004; EP-DOC-005
- Impacto de migração: sim (documents, document_versions, document_pages)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-203.2 (TLA-ADV-003); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (documents, document_versions, document_pages); ADR: ADR-015); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-019 — Versões imutáveis de documentos e peças
- Fase: 1 | Release de origem: R1 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-02; REQ-AUD-004; REQ-RAS-003
- Módulos: MOD-08 documents | Regras RI tocadas: RI-05
- Dependências: T1-018
- Critérios de aceite:
  - Origem US-07-02: Como PER-02, quero versões imutáveis de documentos e peças, para auditar mudanças.
    - DADO substituição de documento, QUANDO salvo, ENTÃO nova versão é criada, a anterior permanece e as citações antigas continuam resolvendo (REQ-RAS-003). (copiado de US-07-02)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-006; EP-DOC-007
- Impacto de migração: não (restrição de imutabilidade sobre document_versions)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: "Citações antigas continuam resolvendo" só é verificável quando existir citação (Fase 3)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não (restrição de imutabilidade sobre document_versions); ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-020 — Acesso a arquivos por URL assinada de curta duração com checagem de permissão
- Fase: 1 | Release de origem: R1 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-03
- Módulos: MOD-08 documents; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T1-018
- Critérios de aceite:
  - Origem US-07-03: Como PER-02, quero acesso aos arquivos por link assinado de curta duração com checagem de permissão, para segurança.
    - DADO usuário sem permissão ou link expirado, QUANDO acessa, ENTÃO é negado. (copiado de US-07-03)
- Testes obrigatórios: ARQ-CI-005; SEC-CI-006; QLT-ISO-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-008
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: URL assinada não é revogável antes do vencimento (ADR-015); TTL curto
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-015); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-021 — Verificação de segurança dos arquivos enviados (tipo real, tamanho, malware)
- Fase: 1 | Release de origem: R1 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-04; REQ-IA-004; ARQ-SEC-003; RSK-11
- Módulos: MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-07
- Dependências: T1-018, T0-003
- Critérios de aceite:
  - Origem US-07-04: Como PER-06, quero verificação de segurança dos arquivos enviados (REQ-IA-004), para proteger o repositório.
    - DADO arquivo suspeito/inválido, QUANDO enviado, ENTÃO é bloqueado, o remetente é informado e o evento é auditado. (copiado de US-07-04)
- Testes obrigatórios: QLT-TST-063; QLT-TST-062; ARQ-CI-016
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-007
- Impacto de migração: não
- Efeitos externos e custo por unidade: varredura de malware (ferramenta VERIFICAR)
- Pendências/VERIFICAR: VERIFICAR: ferramenta de varredura (PEND-13 do doc 03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo por varredura a medir); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-013; ARQ-WRK-001); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (ferramenta de malware VERIFICAR, PEND-13 do doc 03); DOR-010 atendido
- Tamanho: M

### T1-022 — Status visível do processamento por documento, retry com limite e "falha: intervenção humana"
- Fase: 1 | Release de origem: R1 | Épico: EP-07 (Documentos: repositório, versões, storage e pipeline)
- Origem (US/REQ/BEY/outros): US-07-05
- Módulos: MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-05
- Dependências: T0-020, T1-018
- Critérios de aceite:
  - Origem US-07-05: Como engenharia, quero fila de processamento por documento (OCR/extração) com status, retry e timeout, para resiliência (SPEC §4.1).
    - DADO falha transitória, QUANDO o worker falha, ENTÃO há retry com limite e o status é visível; após limite, vai a "falha — intervenção humana". (copiado de US-07-05)
- Testes obrigatórios: QLT-TST-009; QLT-TST-040; QLT-IDP-004; QLT-IDP-006; QLT-IDP-007
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-007
- Impacto de migração: sim (estados em document_processing_jobs)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (estados em document_processing_jobs); ADR: ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-023 — Honorários manuais: contrato, parcelas e recebimentos por caso (v0)
- Fase: 1 | Release de origem: R1 | Épico: EP-19 (Financeiro e honorários)
- Origem (US/REQ/BEY/outros): US-19-01
- Módulos: VERIFICAR: financeiro não tem MOD no doc 03 §3.1 | Regras RI tocadas: RI-05; RI-07
- Dependências: T1-004, T0-017
- Critérios de aceite:
  - Origem US-19-01: (R1) Como PER-04, quero registrar contrato de honorários, parcelas e recebimentos manualmente por caso.
    - DADO contrato com 3 parcelas, QUANDO marco uma como paga, ENTÃO o saldo atualiza e há auditoria. (copiado de US-19-01)
- Testes obrigatórios: ARQ-CI-004; ARQ-CI-012 (lançamento imutável); QLT-ISO-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-FIN-001; EP-FIN-002; EP-FIN-003; EP-FIN-004; EP-FIN-005; EP-FIN-006
- Impacto de migração: sim (fee_agreements, receivables, payments; numeric(14,2))
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-253 (v0); SCR-151 (v0); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: módulo e fronteira do financeiro (doc 03 §3.1 não o lista)
- DoR: DOR-001 atendido; DOR-002 ausente (módulo sem MOD; testes mapeados parcialmente); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (fee_agreements, receivables, payments; numeric(14,2)); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-024 — Salvaguarda regulatória: dados de honorários não alimentam cobrança da Plataforma
- Fase: 1 | Release de origem: R1 | Épico: EP-19 (Financeiro e honorários)
- Origem (US/REQ/BEY/outros): US-19-04; PEND-03 do doc 01; Res. OAB-RJ 616/2026 (VERIFICAR texto)
- Módulos: VERIFICAR (ver T1 honorários) | Regras RI tocadas: nenhuma
- Dependências: T1-023
- Critérios de aceite:
  - Origem US-19-04: Como PER-01, quero que o produto **não** vincule remuneração da Plataforma a honorários ou resultado do caso (salvaguarda regulatória; PEND-03 do doc 01).
    - DADO cadastro de honorários, ENTÃO esses dados não alimentam cobrança da Plataforma. (copiado de US-19-04)
- Testes obrigatórios: VERIFICAR: nenhum teste mapeado no doc 02/08 (propor teste de ausência de dependência entre fee_agreements e metering/billing)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Texto da Res. OAB-RJ 616/2026 só por notícias: VERIFICAR
- DoR: DOR-001 atendido; DOR-002 ausente (teste a definir); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-025 — Administração do tenant: dados do escritório, identidade visual e configurações com auditoria
- Fase: 1 | Release de origem: R1 | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): US-20-01
- Módulos: MOD-01 identity-tenancy; MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T0-009, T0-017
- Critérios de aceite:
  - Origem US-20-01: Como PER-06, quero gerir dados do escritório, identidade visual e configurações.
    - DADO alteração, ENTÃO auditada. (copiado de US-20-01)
- Testes obrigatórios: ARQ-CI-012; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-001; EP-TEN-002; EP-TEN-003; EP-TEN-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-117 (TLA-ADM-017); SCR-115 (plano, W1); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-026 — Notificações no app/e-mail com preferências (alerta de prazo processual não pode ser totalmente desligado)
- Fase: 1 | Release de origem: R1 | Épico: EP-29 (Notificações e preferências)
- Origem (US/REQ/BEY/outros): US-29-01; REQ-PRZ-003
- Módulos: VERIFICAR: notificações sem MOD no doc 03 §3.1 | Regras RI tocadas: RI-04
- Dependências: T0-007, T0-011, T0-020
- Critérios de aceite:
  - Origem US-29-01: Como usuário, quero notificações no app/e-mail para tarefas, prazos, aprovações e atrasos com preferências.
    - DADO preferência desligada para tipo não crítico, ENTÃO respeitada; alertas de prazo processual **não** podem ser desligados totalmente (ao menos um canal). (copiado de US-29-01)
- Testes obrigatórios: ARQ-CI-004; QLT-TST-021; QLT-IDP-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-NOT-001; EP-NOT-002; EP-NOT-003; EP-NOT-004; EP-NOT-005
- Impacto de migração: sim (notifications)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-005; SCR-006; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: módulo dono das notificações
- DoR: DOR-001 atendido; DOR-002 ausente (módulo sem MOD); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (notifications); ADR: ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-027 — Atualização em tempo real de status e indicadores por Broadcast privado como sinal de invalidação
- Fase: 1 | Release de origem: R1 | Épico: EP-29 (Notificações e preferências)
- Origem (US/REQ/BEY/outros): US-29-02; ADR-014; ARQ-RT-006
- Módulos: VERIFICAR (transversal; ADR-014) | Regras RI tocadas: RI-07
- Dependências: T1-026, T0-036
- Critérios de aceite:
  - Origem US-29-02: Atualização em tempo real de status e indicadores nos painéis (SPEC §4.1).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-29-02)
- Testes obrigatórios: ARQ-CI-006; SEC-CI-010; QLT-TST-026; QLT-ISO-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum (canal Realtime, doc 05 §15.2)
- Impacto de migração: sim (políticas em realtime.messages)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-29-02 sem DADO/QUANDO/ENTÃO)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI-07 e testes mapeados); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (políticas em realtime.messages); ADR: ADR-014); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-028 — Trilha de auditoria por caso (usuário/principal, ação, data/hora, objeto)
- Fase: 1 | Release de origem: R0/R1 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-01
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T0-019, T1-004
- Critérios de aceite:
  - Origem US-02-01: Como PER-01, quero consultar quem fez o quê e quando em um caso, para provar supervisão.
    - DADO um caso com eventos de upload, extração, aprovação e exportação, QUANDO consulto a trilha, ENTÃO vejo usuário/principal (humano ou IA), ação, data/hora e referência ao objeto, em ordem. (copiado de US-02-01)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-203.9; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-029 — Relatório de auditoria do caso (base: eventos, versões aprovadas com hash, tentativas negadas de IA)
- Fase: 1 | Release de origem: R0 base (evolui R4/R6) | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-03; BEY-02
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05; RI-01
- Dependências: T1-028
- Critérios de aceite:
  - Origem US-02-03: Como PER-01, quero exportar um relatório de auditoria do caso e um relatório de conformidade técnica (trava de IA testada em CI), para apresentar a cliente ou fiscalização.
    - DADO um caso, QUANDO exporto o relatório, ENTÃO ele traz eventos, versões aprovadas (hash) e a lista de tentativas negadas de principal de IA; o próprio export é registrado. (copiado de US-02-03)
- Testes obrigatórios: ARQ-CI-011; QLT-GOV-001; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-005
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Versões aprovadas e exportações entram em R4 (Fase 4); verificação externa em R6 (Fase 5; PEND-B03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T1-030 — Design system Figma, onda W1: DSC-007, 011, 023, 024, 028, 034, 040, 048; padrões PAG-001, PAG-002, PAG-009
- Fase: 1 | Release de origem: R1 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W1)
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: T0-044
- Critérios de aceite:
  - critério ausente: VERIFICAR: gate de saída do design em doc 10 §5.4 (RI-4 provado no desenho, CHK-505; CaseHeader e DataTable estáveis; DEC-DS-006 "Caso" decidida)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-007; DSC-011; DSC-023; DSC-024; DSC-028; DSC-034; DSC-040; DSC-048; CMP-016; CMP-010; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: DEC-DS-006 pendente; PEND-V-11 (badges)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-031 — Telas W1: clientes, casos, workspace (casca), distribuição, minha carteira, criar caso, dashboard básico
- Fase: 1 | Release de origem: R1 | Épico: EP-03 (Clientes, partes e consentimentos); EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-101, SCR-103, SCR-104, SCR-105, SCR-201, SCR-203, SCR-251, SCR-252, SCR-008
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T1-030, T1-001, T1-004, T1-006, T1-007
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02; estados obrigatórios em doc 10 §4.2
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CLI-001..012; EP-CAS-001; EP-CAS-002; EP-CAS-003; EP-CAS-009..011; EP-CAS-013..015; EP-IND-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADM-001; TLA-ADM-003; TLA-ADM-004; TLA-ADM-005; TLA-ADV-001; TLA-ADV-003; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G

### T1-032 — Telas W1: tarefas, prazos (duas listas segregadas), agenda e abas Prazos/Histórico
- Fase: 1 | Release de origem: R1 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis); EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-106, SCR-107, SCR-202, SCR-203.7, SCR-208
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T1-030, T1-009, T1-012, T1-015
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02; regra RI-4 (selos distintos) em CLAUDE.md §8.2(d)
- Testes obrigatórios: QLT-TST-014; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TSK-001..008; EP-DLN-001..007; EP-DLN-011
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADM-006; TLA-ADM-007; TLA-ADV-002; TLA-ADV-008; DSC-011; DSC-048; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T1-033 — Telas W1: fluxos, configuração, notificações, plano, financeiro v0 e documentos (visualização simples)
- Fase: 1 | Release de origem: R1 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis); EP-07 (Documentos: repositório, versões, storage e pipeline); EP-19 (Financeiro e honorários); EP-20 (Administração do tenant, planos, billing e metering); EP-29 (Notificações e preferências)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-005, SCR-006, SCR-110, SCR-115, SCR-117, SCR-151, SCR-253, SCR-203.2, SCR-204
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T1-030, T1-010, T1-018, T1-023, T1-025, T1-026
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-WFL-001..004; EP-DOC-001..005; EP-DOC-007; EP-DOC-008; EP-FIN-001..009; EP-BIL-001; EP-NOT-001..005; EP-TEN-001..004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADM-010; TLA-ADM-015; TLA-ADM-017; TLA-ADV-004; telas novas 005, 006, 151, 253; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G


## Fase 2 — Cliente, comunicação, aprovação de documentos (piloto fechado)

- Origem (CLAUDE.md §6): R2: EP-08, EP-09, EP-15 (documentos), EP-17 (Índice v1), EP-21 (v1), EP-22 (termo de ciência), EP-05 (checklists).
- Gate de saída (CLAUDE.md §6): SPK-04 e SPK-11 fechados; solicitação ponta a ponta; portal mobile; WhatsApp oficial; Índice v1; H4/H5 avaliadas.
- Spikes: SPK-04 (WhatsApp, H4/H5) e SPK-11 (portal/prefetch) devem estar fechados; SPK-08 antes de ligar WhatsApp; SPK-12 antes do primeiro deploy fora do local.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 2 (33 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T2-001 | Checklists documentais do caso por fluxo/especialidade | doc 02 §7 R2 ("EP-05 (checklists)") | M | T1-010, T1-004 |
| T2-002 | Criar solicitação documental a partir do checklist com prazo interno e estado por item | US-08-01 | M | T2-001, T1-011, T1-018 |
| T2-003 | Lembrete de prazo interno de solicitação documental (varredura diária e escalonamento) | US-06-01 | P | T2-002, T1-011 |
| T2-004 | Orientação ao cliente em linguagem simples, revisada e aprovada pelo responsável antes do envio | US-08-02 | M | T2-002, T0-022 |
| T2-005 | Portal do cliente: abrir por link e ver pendências autorizadas (mobile, sem senha) | US-08-03 | M | T0-012, T2-002, T0-040 |
| T2-006 | Upload de foto/PDF pelo celular com verificação de segurança, vínculo ao item e fila de triagem | US-08-04 | M | T2-005, T1-021, T1-022 |
| T2-007 | Status de cada documento para o cliente e motivo de reenvio | US-08-05 | P | T2-006, T2-010 |
| T2-008 | Controle do advogado sobre quais atualizações do caso o cliente vê | US-08-06 | P | T2-005 |
| T2-009 | Ciência/consentimento de uso de IA no portal | US-08-07 | P | T2-005, T2-027 |
| T2-010 | Aprovação de documentos do cliente (aprovar ou solicitar nova versão com justificativa) com recálculo do Índice | US-15-02 | M | T1-019, T0-011, T0-017, T0-013 |
| T2-011 | Fila de aprovações de documentos recebidos | US-15-01 | P | T2-010 |
| T2-012 | Rejeição com motivo e histórico | US-15-07 | P | T2-010 |
| T2-013 | Política de aprovação configurável para documentos do cliente (níveis obrigatório/configurável) | US-15-05 (parcial | P | T2-010 |
| T2-014 | Aprovação rápida de baixo risco em lote com evento individual por item | US-15-06 | P | T2-010 |
| T2-015 | Índice de Preparação v1 por caso (determinístico, fórmula versionada, recálculo por evento) com nota de limites | US-17-01 | M | T1-004, T1-010, T2-010 |
| T2-016 | Explicação do Índice (etapas que faltam) | US-17-04 | P | T2-015 |
| T2-017 | Conectar conta oficial do escritório e submeter templates à Meta com estado visível | US-09-01 | M | T0-033, T0-037, T0-020 |
| T2-018 | Portão de mensageria: janela de horário, frequência máxima, consentimento e envio idempotente por worker | US-09-02 | M | T2-017, T1-002, T2-003 |
| T2-019 | Status de entrega e resposta via webhook (Edge Function de ingress, assinatura e deduplicação) | US-09-03 | M | T2-017, T0-037 |
| T2-020 | Opt-out por "parar" respeitado imediatamente em todos os fluxos | US-09-04 | P | T2-019, T1-002 |
| T2-021 | Recepção de documentos por WhatsApp com vínculo seguro e fila de remetente não identificado (condicionado a H4) | US-09-05 | M | T2-019, T1-021, T0-033 |
| T2-022 | Assistente do WhatsApp declara-se automatizado, não emite parecer e oferece atendimento humano | US-09-06 | P | T2-019 |
| T2-023 | Assistente de primeiro acesso (onboarding v1) com retomada e estado "pronto para go-live" | US-21-01 | M | T0-009, T2-017, T1-001, T1-004 |
| T2-024 | Console de implantação: roteiro dias 1-10 e 11-14, checklist por escritório, bloqueios e horas | US-21-02 | M | T2-023 |
| T2-025 | Roteiro de treinamento prático com registro de presença e adoção semanas 1-4 | US-21-05 | P | — |
| T2-026 | Política de uso de IA do escritório (finalidades, quem pode usar, revisão obrigatória) com bloqueio por papel | US-22-01 | P | T0-011, T0-009 |
| T2-027 | Termo de ciência de uso de IA ao cliente (documento em linguagem simples, consentimento arquivado, bloqueio por recusa) | US-22-02 | M | T1-002, T2-026 |
| T2-028 | Solicitação de titular (acesso/correção/eliminação): visão mínima de localização dos dados e registro da resposta | US-22-04 | M | T0-017, T1-001 |
| T2-029 | Modelos de ROPA/RIPD pré-preenchidos com provedores e fluxos reais | US-22-05 | P | — |
| T2-030 | Design system Figma, onda W2: DSC-022, 025, 029 (documento), 030, 031, 050, 052, 053, 054, 056, 057; teste de usabilidade do portal em 320 px | doc 10 §5.4 (W2) | M | T1-030 |
| T2-031 | Telas W2 do cliente (portal): entrada, pendências, detalhe, envio, comprovante, documentos, atualizações, contato, termos, ajuda, verificação | doc 10 §5.2: SCR-301..309, SCR-313, SCR-314 | G | T2-030, T2-005, T2-006, T2-007, T2-008, T2-009 |
| T2-032 | Telas W2 da equipe: solicitações, comunicação, aprovação de documentos, nova solicitação, não classificados, Índice v1, política de IA, integrações, templates, onboarding | doc 10 §5.2: SCR-203.3, SCR-203.8, SCR-205, SCR-209, SCR-210, SCR-212, | G | T2-030, T2-002, T2-010, T2-015, T2-017, T2-019, T2-023 |
| T2-033 | E2E parcial da Fase 2: solicitação, WhatsApp (template aprovado), link seguro, upload móvel e aprovação do documento | QLT-TST-031 | M | T2-002, T2-006, T2-018, T2-010 |

### T2-001 — Checklists documentais do caso por fluxo/especialidade
- Fase: 2 | Release de origem: R2 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): doc 02 §7 R2 ("EP-05 (checklists)"); US-04-01; US-08-01
- Módulos: MOD-07 flows; MOD-06 cases | Regras RI tocadas: RI-07
- Dependências: T1-010, T1-004
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 §7 cita "EP-05 (checklists)" em R2 sem história dedicada; critério parcial em US-04-01 ("nasce com checklist do fluxo da especialidade, se existir") e US-08-01
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-009; EP-WFL-005
- Impacto de migração: sim (checklist_template_items; case_workflow_steps; doc 04)
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (checklist_template_items; case_workflow_steps; doc 04); ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-002 — Criar solicitação documental a partir do checklist com prazo interno e estado por item
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-01
- Módulos: MOD-09 requests | Regras RI tocadas: RI-04; RI-07
- Dependências: T2-001, T1-011, T1-018
- Critérios de aceite:
  - Origem US-08-01: Como PER-03, quero criar uma solicitação documental a partir do checklist do caso com prazo interno, para organizar o que o cliente deve enviar.
    - DADO checklist de 5 itens, QUANDO crio a solicitação, ENTÃO cada item ganha estado (pendente/enviado/validado/reenvio) e prazo interno. (copiado de US-08-01)
- Testes obrigatórios: ARQ-CI-004; ARQ-CI-014; QLT-TST-031; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-001; EP-REQ-002; EP-REQ-003; EP-REQ-004; EP-REQ-005; EP-REQ-008; EP-REQ-009
- Impacto de migração: sim (document_requests, document_request_items)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-210 (TLA-ADV-010); SCR-203.3; DSC-053; DSC-022; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (document_requests, document_request_items); ADR: ADR-018; ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-02..04); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-003 — Lembrete de prazo interno de solicitação documental (varredura diária e escalonamento)
- Fase: 2 | Release de origem: R2 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-01; AUT-005
- Módulos: MOD-09 requests; MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T2-002, T1-011
- Critérios de aceite:
  - Origem US-06-01: Como PER-03, quero prazos internos (envio de documentos pelo cliente, revisões da equipe) criados e lembrados automaticamente, para não depender de memória.
    - DADO solicitação documental com prazo interno, QUANDO faltam N dias (configurável), ENTÃO o lembrete é disparado conforme regras de canal, horário e frequência. (copiado de US-06-01)
    - DADO prazo interno vencido, QUANDO a varredura diária roda, ENTÃO é sinalizado como atrasado ao responsável e ao painel. (copiado de US-06-01)
- Testes obrigatórios: ARQ-CI-014; QLT-IDP-010; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-004 — Orientação ao cliente em linguagem simples, revisada e aprovada pelo responsável antes do envio
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-02; REQ-IA-002; QLT-AI-018
- Módulos: MOD-09 requests; MOD-10 ai-gateway | Regras RI tocadas: RI-01
- Dependências: T2-002, T0-022
- Critérios de aceite:
  - Origem US-08-02: Como PER-03, quero que a IA redija orientação em linguagem simples para o cliente, que eu reviso, para clareza.
    - DADO texto gerado, QUANDO o responsável não o aprova, ENTÃO ele não é enviado (REQ-IA-002). (copiado de US-08-02)
- Testes obrigatórios: QLT-AI-018; QLT-GOV-001; QLT-TST-022
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA (texto): modo manual até ZDR; adaptador real após SPK-03 | custo: VERIFICAR: tokens por orientação (medir)
- Pendências/VERIFICAR: Até SPK-03 fechar, somente dados sintéticos (CLAUDE.md §9.2); sem aprovação humana o texto não é enviado
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo por orientação a medir; ZDR pendente); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-004; ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-005 — Portal do cliente: abrir por link e ver pendências autorizadas (mobile, sem senha)
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-03; REQ-UX-001
- Módulos: MOD-20 portal | Regras RI tocadas: RI-07
- Dependências: T0-012, T2-002, T0-040
- Critérios de aceite:
  - Origem US-08-03: Como PER-05, quero abrir o portal pelo link do WhatsApp/e-mail e ver minhas pendências, para saber o que enviar.
    - DADO link válido, QUANDO abro no celular, ENTÃO vejo apenas as solicitações autorizadas, com prazo e exemplos, sem criar senha. (copiado de US-08-03)
- Testes obrigatórios: SEC-CI-011; QLT-ISO-013; QLT-TST-038; QLT-TST-039; QLT-TST-064
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-004; EP-AUTH-005; EP-POR-001; EP-POR-002; EP-POR-003; EP-POR-004
- Impacto de migração: não (leitura via portas)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-301..303, SCR-313, SCR-314 (TLA-CLI-001..003, 013, 014); DSC-052; DSC-022; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não (leitura via portas); ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-02..04); DOR-009 atendido (SPK-11 (Portão B)); DOR-010 atendido
- Tamanho: M

### T2-006 — Upload de foto/PDF pelo celular com verificação de segurança, vínculo ao item e fila de triagem
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-04; REQ-IA-004
- Módulos: MOD-20 portal; MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-07
- Dependências: T2-005, T1-021, T1-022
- Critérios de aceite:
  - Origem US-08-04: Como PER-05, quero enviar foto ou PDF direto do celular, para resolver em minutos.
    - DADO upload concluído, QUANDO o arquivo passa na verificação de segurança, ENTÃO é vinculado automaticamente ao item e enfileirado para triagem (EP-10). (copiado de US-08-04)
- Testes obrigatórios: QLT-TST-031; QLT-TST-040; QLT-TST-064; QLT-TST-063; SEC-CI-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-005; EP-POR-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-304, SCR-305 (TLA-CLI-004, 005); DSC-050; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: O critério 2 (checagem de legibilidade) é de R3 e fica para a Fase 3 (ticket de legibilidade)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-015); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-02..04); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-007 — Status de cada documento para o cliente e motivo de reenvio
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-05
- Módulos: MOD-20 portal; MOD-08 documents | Regras RI tocadas: RI-07
- Dependências: T2-006, T2-010
- Critérios de aceite:
  - Origem US-08-05: Como PER-05, quero ver o status de cada documento (recebido, em análise, aceito, reenviar com motivo), para acompanhar.
    - DADO documento rejeitado pelo advogado, QUANDO justificativa é registrada, ENTÃO o cliente vê o motivo e a instrução de correção. (copiado de US-08-05)
- Testes obrigatórios: QLT-TST-033; QLT-TST-038
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-003; EP-POR-004; VERIFICAR: listagem de documentos enviados (doc 10 SCR-306)
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-306 (TLA-CLI-006); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 atendido (migração: não; ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-008 — Controle do advogado sobre quais atualizações do caso o cliente vê
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-06
- Módulos: MOD-20 portal; MOD-06 cases | Regras RI tocadas: RI-07
- Dependências: T2-005
- Critérios de aceite:
  - Origem US-08-06: Como PER-02, quero decidir quais atualizações do caso o cliente vê, para controlar a transparência.
    - DADO atualização não liberada, QUANDO o cliente consulta, ENTÃO ela não aparece. (copiado de US-08-06)
- Testes obrigatórios: QLT-TST-038; QLT-ISO-013
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-002; EP-POR-007
- Impacto de migração: sim (case_updates; doc 04)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-307 (TLA-CLI-007); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (case_updates; doc 04); ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-009 — Ciência/consentimento de uso de IA no portal
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente); EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-08-07; US-22-02; JRN-POR-005; REQ-IA-UX-004
- Módulos: MOD-20 portal; MOD-05 clients | Regras RI tocadas: RI-05
- Dependências: T2-005, T2-027
- Critérios de aceite:
  - Origem US-08-07: Como PER-05, quero registrar ciência/consentimento de uso de IA no portal (ligado a EP-22), para decidir com informação.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-08-07)
- Testes obrigatórios: QLT-GOV-007; QLT-TST-038
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-008
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-309 (TLA-CLI-009); DSC-006 (sem caixa pré-marcada); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: conteúdo do termo depende de PEND-06 do doc 03 (texto oficial da Recomendação OAB 01/2024; não citar entre aspas antes de conferir o PDF)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-010 — Aprovação de documentos do cliente (aprovar ou solicitar nova versão com justificativa) com recálculo do Índice
- Fase: 2 | Release de origem: R2 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-02; REQ-GOV-001; REQ-GOV-002; REQ-GOV-007
- Módulos: MOD-15 approvals; MOD-08 documents; MOD-21 readiness | Regras RI tocadas: RI-01; RI-05
- Dependências: T1-019, T0-011, T0-017, T0-013
- Critérios de aceite:
  - Origem US-15-02: Como PER-02, quero aprovar documento do cliente ou solicitar nova versão com justificativa, para fechar a validação.
    - DADO aprovação, QUANDO confirmo, ENTÃO o status atualiza e o Índice é recalculado (SPEC §4.2); se solicito reenvio, o cliente é notificado com instrução. (copiado de US-15-02)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; QLT-GOV-001; QLT-TST-036; QLT-TST-033
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-012; EP-DOC-013
- Impacto de migração: sim (approvals)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-205 (TLA-ADV-005); DSC-029 (documento); DSC-030; DSC-056; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (approvals); ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-011 — Fila de aprovações de documentos recebidos
- Fase: 2 | Release de origem: R2 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-01
- Módulos: MOD-15 approvals | Regras RI tocadas: RI-01
- Dependências: T2-010
- Critérios de aceite:
  - Origem US-15-01: Como PER-02, quero uma fila de aprovações (documentos recebidos e minutas), para tratar tudo em um lugar.
    - DADO itens pendentes, QUANDO abro a fila, ENTÃO vejo prioridade, caso, origem e idade; itens com revisor/triagem mostram achados. (copiado de US-15-01)
- Testes obrigatórios: QLT-GOV-001; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-012; EP-DOC-013; VERIFICAR: fila agregada (doc 10 §5.2 SCR-205)
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-205; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Itens de minuta e "achados do revisor/triagem" entram nas Fases 3-5
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint de fila agregada VERIFICAR); DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-012 — Rejeição com motivo e histórico
- Fase: 2 | Release de origem: R2 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-07
- Módulos: MOD-15 approvals; MOD-08 documents | Regras RI tocadas: RI-05
- Dependências: T2-010
- Critérios de aceite:
  - Origem US-15-07: Como PER-02, quero rejeitar com motivo e histórico, para registro (SPEC §3.3).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-15-07)
- Testes obrigatórios: QLT-TST-033; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-013
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Release de entrada de US-15-07 não explícito (EP-15: R2 documentos; R4 minutas); alocada a R2 para documentos: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-013 — Política de aprovação configurável para documentos do cliente (níveis obrigatório/configurável)
- Fase: 2 | Release de origem: R2 (documentos) | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-05 (parcial; quatro olhos na Fase 4); REQ-GOV-007; REQ-GOV-005; BEY-09
- Módulos: MOD-15 approvals; MOD-02 authz | Regras RI tocadas: RI-01
- Dependências: T2-010
- Critérios de aceite:
  - critério ausente: VERIFICAR: o critério do US-15-05 (quatro olhos) é BEY-09, release R4; para documentos do cliente em R2 o doc 02 só traz REQ-GOV-007 ("configurável para documentos do cliente") sem DADO/QUANDO/ENTÃO
- Testes obrigatórios: QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-003; EP-TEN-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Quatro olhos (critério do US-15-05) vai para a Fase 4
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-014 — Aprovação rápida de baixo risco em lote com evento individual por item
- Fase: 2 | Release de origem: VERIFICAR (US-15-06 sem release explícito) | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-06; PRN-06
- Módulos: MOD-15 approvals | Regras RI tocadas: RI-01; RI-05
- Dependências: T2-010
- Critérios de aceite:
  - Origem US-15-06: Como PER-02, quero aprovação rápida de baixo risco (atalhos, lote) sem perder rastreio, para evitar atrito (PRN-06).
    - DADO lote de documentos legíveis e conferidos, QUANDO aprovo em lote, ENTÃO cada item tem evento individual e a amostra conferida é registrada. (copiado de US-15-06)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-012
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: alocação à Fase 2 por ser aprovação de documentos; confirmar com a fundadora
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-12); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-015 — Índice de Preparação v1 por caso (determinístico, fórmula versionada, recálculo por evento) com nota de limites
- Fase: 2 | Release de origem: R2 | Épico: EP-17 (Equipe, indicadores e Índice de Preparação)
- Origem (US/REQ/BEY/outros): US-17-01; ADR-019; REQ-RAS-005; MSG-060
- Módulos: MOD-21 readiness | Regras RI tocadas: RI-06
- Dependências: T1-004, T1-010, T2-010
- Critérios de aceite:
  - Origem US-17-01: Como PER-06, quero o Índice de Preparação por caso (etapas internas concluídas), para saber prontidão antes do protocolo.
    - DADO etapas: documentos recebidos (concluído), analisados (concluído), análise jurídica (em andamento), minuta (não iniciada), revisão (não iniciada), QUANDO o Índice é calculado, ENTÃO exibe o percentual conforme a regra do escritório e **a nota de que não mede mérito, qualidade nem probabilidade de êxito** (SPEC). (copiado de US-17-01)
    - DADO documento validado ou etapa concluída, QUANDO ocorre, ENTÃO o Índice recalcula automaticamente. (copiado de US-17-01)
- Testes obrigatórios: QLT-GOV-006; ARQ-CI-004; QLT-TST-001 (fórmula)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-013; EP-AIX-011
- Impacto de migração: sim (case_readiness, case_readiness_history)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-108 (TLA-ADM-008, W2 v1); DSC-025; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: BLOQUEADO para fórmula definitiva: regra de cálculo (pesos, etapas opcionais e não aplicáveis) não definida (PEND-B06); a SPEC só dá o exemplo de 75%
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (case_readiness, case_readiness_history); ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-12); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-016 — Explicação do Índice (etapas que faltam)
- Fase: 2 | Release de origem: R2 | Épico: EP-17 (Equipe, indicadores e Índice de Preparação)
- Origem (US/REQ/BEY/outros): US-17-04
- Módulos: MOD-21 readiness | Regras RI tocadas: RI-06
- Dependências: T2-015
- Critérios de aceite:
  - Origem US-17-04: Como PER-01, quero explicação do Índice (quais etapas faltam), para agir.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-17-04)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-013
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-17-04 sem DADO/QUANDO/ENTÃO)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-017 — Conectar conta oficial do escritório e submeter templates à Meta com estado visível
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-01
- Módulos: MOD-19 comms; MOD-25 onboarding | Regras RI tocadas: RI-01
- Dependências: T0-033, T0-037, T0-020
- Critérios de aceite:
  - Origem US-09-01: Como PER-06, quero conectar a conta oficial do escritório e submeter templates, para iniciar a comunicação.
    - DADO conta conectada, QUANDO templates são submetidos, ENTÃO o status (pendente/aprovado/rejeitado) é visível e mensagens só usam templates aprovados. (copiado de US-09-01)
- Testes obrigatórios: QLT-TST-023; QLT-IDP-003; QLT-GOV-008
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-WPP-001; EP-WPP-002; EP-WPP-003; EP-WPP-004; EP-WPP-005; EP-WPP-006
- Impacto de migração: sim (whatsapp_accounts, whatsapp_templates)
- Efeitos externos e custo por unidade: WhatsApp Cloud API (Meta): cobrança por conversa/mensagem | custo: VERIFICAR: preço por categoria de template (PEND-04 do doc 03; PEND-10 do doc 01)
- Front/Figma: SCR-113; SCR-114 (TLA-ADM-013, 014); SCR-404; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: todo contrato de detalhe da Meta (doc 05 §12; OPEN-API-010..012)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (preço Meta VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: sim (whatsapp_accounts, whatsapp_templates); ADR: ADR-017); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-10); DOR-009 ausente (VERIFICAR: aprovação de templates e verificação de negócio na Meta (SPK-04; RSK-10)); DOR-010 atendido
- Tamanho: M

### T2-018 — Portão de mensageria: janela de horário, frequência máxima, consentimento e envio idempotente por worker
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-02; REQ-LGPD-002; ARQ-JOB-001
- Módulos: MOD-19 comms; MOD-05 clients | Regras RI tocadas: RI-01; RI-04
- Dependências: T2-017, T1-002, T2-003
- Critérios de aceite:
  - Origem US-09-02: Como PER-04, quero lembretes automáticos de documento pendente com link do portal, para não perseguir.
    - DADO prazo interno chegando e cliente com consentimento, QUANDO a automação roda, ENTÃO envia respeitando janela de horário e frequência máxima. (copiado de US-09-02)
    - DADO cliente sem consentimento ou em horário vedado, QUANDO a automação tenta, ENTÃO adia ou bloqueia e registra. (copiado de US-09-02)
- Testes obrigatórios: QLT-IDP-003; QLT-TST-023; QLT-GOV-008; QLT-TST-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-006; EP-WPP-008; EP-WPP-010; EP-WPP-011
- Impacto de migração: sim (outbound_messages; message_status_events)
- Efeitos externos e custo por unidade: WhatsApp Cloud API (Meta) | custo: VERIFICAR: preço por mensagem
- Pendências/VERIFICAR: Também fecha o critério do US-03-02 (envio bloqueado por opt-out)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (preço Meta VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: sim (outbound_messages; message_status_events); ADR: ADR-017; ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-10); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-019 — Status de entrega e resposta via webhook (Edge Function de ingress, assinatura e deduplicação)
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-03; ARQ-EDG-001
- Módulos: MOD-19 comms | Regras RI tocadas: RI-07
- Dependências: T2-017, T0-037
- Critérios de aceite:
  - Origem US-09-03: Como PER-04, quero ver status de entrega e resposta, para saber se chegou.
    - DADO webhook de status, QUANDO chega, ENTÃO o status é atualizado na solicitação. (copiado de US-09-03)
- Testes obrigatórios: QLT-IDP-002; QLT-TST-023; QLT-TST-021
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-WPP-007; EP-WPP-009; webhook de entrada (doc 05 §12.1)
- Impacto de migração: sim (inbound_messages; message_status_events)
- Efeitos externos e custo por unidade: WhatsApp Cloud API (Meta) | custo: sem custo adicional conhecido (VERIFICAR)
- Front/Figma: SCR-209 (TLA-ADV-009); DSC-031; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: sim (inbound_messages; message_status_events); ADR: ADR-017; ADR-001); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-10); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-020 — Opt-out por "parar" respeitado imediatamente em todos os fluxos
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-04; REQ-LGPD-002
- Módulos: MOD-19 comms; MOD-05 clients | Regras RI tocadas: RI-01
- Dependências: T2-019, T1-002
- Critérios de aceite:
  - Origem US-09-04: Como PER-05, quero responder "parar" para encerrar mensagens, para controle.
    - DADO opt-out, QUANDO recebido, ENTÃO é registrado e respeitado imediatamente em todos os fluxos. (copiado de US-09-04)
- Testes obrigatórios: QLT-GOV-008; QLT-IDP-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: WhatsApp Cloud API (Meta) | custo: sem custo adicional conhecido (VERIFICAR)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-017); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-10); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-021 — Recepção de documentos por WhatsApp com vínculo seguro e fila de remetente não identificado (condicionado a H4)
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-05; H4; ARQ-SEC-003
- Módulos: MOD-19 comms; MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-07
- Dependências: T2-019, T1-021, T0-033
- Critérios de aceite:
  - Origem US-09-05: Como PER-05, quero enviar documentos pelo WhatsApp e vê-los vinculados ao caso (**condicionado a H4**).
    - DADO documento recebido por WhatsApp, QUANDO o remetente é identificado e o item corresponde a uma solicitação aberta, ENTÃO o arquivo entra no repositório com a mesma verificação e triagem; remetente não identificado fica em fila para triagem humana. (copiado de US-09-05)
- Testes obrigatórios: QLT-TST-031; QLT-TST-063; QLT-IDP-002; ARQ-CI-007
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-007; EP-DOC-005; VERIFICAR: listagem de não classificados (doc 10 SCR-212)
- Impacto de migração: sim (inbound_messages)
- Efeitos externos e custo por unidade: WhatsApp Cloud API (Meta) | custo: sem custo adicional conhecido (VERIFICAR)
- Front/Figma: SCR-212 (TLA-ADV-012); DSC-054; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: CONDICIONADO a H4 (SPK-04); se refutada: portal-only na Fase 1 (plano B do SPK-04)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 ausente (endpoint de não classificados VERIFICAR); DOR-006 atendido (migração: sim (inbound_messages); ADR: ADR-017); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-10); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-022 — Assistente do WhatsApp declara-se automatizado, não emite parecer e oferece atendimento humano
- Fase: 2 | Release de origem: R2 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): US-09-06; REQ-IA-001; QLT-GOV-008
- Módulos: MOD-19 comms | Regras RI tocadas: RI-01
- Dependências: T2-019
- Critérios de aceite:
  - Origem US-09-06: Como PER-05, quero que o assistente se declare automatizado, não dê parecer e ofereça atendimento humano, para segurança (REQ-IA-001).
    - DADO pergunta sobre mérito ou êxito, QUANDO o assistente responde, ENTÃO recusa opinar, orienta contato humano e registra a conversa. (copiado de US-09-06)
- Testes obrigatórios: QLT-GOV-008; QLT-AI-018
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: WhatsApp Cloud API; IA (texto) se houver resposta automática: VERIFICAR | custo: VERIFICAR
- Pendências/VERIFICAR: VERIFICAR: se haverá resposta gerada por IA nesta fase ou apenas texto fixo de template; texto fixo vem do glossário do doc 09 §15.1
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-023 — Assistente de primeiro acesso (onboarding v1) com retomada e estado "pronto para go-live"
- Fase: 2 | Release de origem: R2 | Épico: EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-21-01
- Módulos: MOD-25 onboarding; MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T0-009, T2-017, T1-001, T1-004
- Critérios de aceite:
  - Origem US-21-01: Como PER-06, quero um assistente de primeiro acesso: identidade, especialidades, usuários, permissões, modelos .docx, WhatsApp, primeiro cliente e caso piloto (SPEC §5.1).
    - DADO etapa incompleta, QUANDO retomo, ENTÃO continuo de onde parei; (copiado de US-21-01)
    - DADO todas concluídas, ENTÃO o tenant fica "pronto para go-live". (copiado de US-21-01)
- Testes obrigatórios: QLT-TST-014; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-001; EP-TEN-002; EP-MEM-002; EP-WPP-002; EP-TPL-002; EP-CLI-002; EP-CAS-002
- Impacto de migração: sim (onboarding_steps)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-116 (TLA-ADM-016); DSC-057; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Etapa de modelos .docx depende de EP-13 (Fase 4); registrar como etapa "indisponível" até lá: VERIFICAR
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (onboarding_steps); ADR: ADR-006); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-024 — Console de implantação: roteiro dias 1-10 e 11-14, checklist por escritório, bloqueios e horas
- Fase: 2 | Release de origem: R2 | Épico: EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-21-02; BEY-11; MET-I-10
- Módulos: MOD-25 onboarding; MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T2-023
- Critérios de aceite:
  - Origem US-21-02: Como PER-07, quero console com roteiro (dias 1–10 e 11–14), checklist por escritório, responsáveis e horas registradas.
    - DADO escritório em implantação, QUANDO abro o console, ENTÃO vejo etapas, pendências, bloqueios (ex.: template Meta pendente) e horas acumuladas (MET-I-10). (copiado de US-21-02)
- Testes obrigatórios: ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-406 sem endpoint)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-406 (TLA-OPS-006); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 ausente (impacto de migração VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-10); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-025 — Roteiro de treinamento prático com registro de presença e adoção semanas 1-4
- Fase: 2 | Release de origem: R2 | Épico: EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-21-05
- Módulos: — (processo; VERIFICAR suporte em produto) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - Origem US-21-05: Como PER-07, quero roteiro de treinamento prático com casos reais e registro de presença/adoção da semana 1–4.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-21-05)
- Testes obrigatórios: n/a (VERIFICAR)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Release de entrada não explícito para US-21-05
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-026 — Política de uso de IA do escritório (finalidades, quem pode usar, revisão obrigatória) com bloqueio por papel
- Fase: 2 | Release de origem: R2 | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-01; PEND-06 do doc 03 (OAB 3.6 via resumo)
- Módulos: MOD-02 authz; MOD-01 identity-tenancy | Regras RI tocadas: RI-01
- Dependências: T0-011, T0-009
- Critérios de aceite:
  - Origem US-22-01: Como PER-08, quero configurar a política de uso de IA do escritório (finalidades permitidas, quem pode usar, revisão obrigatória), para formalizar supervisão (OAB 3.6 via resumo).
    - DADO política publicada, QUANDO um papel sem permissão tenta usar recurso de IA, ENTÃO é bloqueado. (copiado de US-22-01)
- Testes obrigatórios: QLT-GOV-007; QLT-GOV-001; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-003; EP-TEN-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-112 (TLA-ADM-012); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: conteúdo dos itens OAB depende de PEND-01 do doc 01 e PEND-06 do doc 03
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-023); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-027 — Termo de ciência de uso de IA ao cliente (documento em linguagem simples, consentimento arquivado, bloqueio por recusa)
- Fase: 2 | Release de origem: R2 | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-02; BEY-07; HP-04; REQ-IA-UX-004
- Módulos: MOD-05 clients; MOD-02 authz | Regras RI tocadas: RI-01; RI-05
- Dependências: T1-002, T2-026
- Critérios de aceite:
  - Origem US-22-02: Como PER-02, quero gerar e enviar ao cliente o documento de ciência de uso de IA em linguagem simples (finalidade, benefícios e limites, riscos, segurança, possibilidade de revisão humana) com registro do consentimento arquivado (OAB 4.2/4.3 via resumo; HP-04).
    - DADO cliente que recusou, QUANDO o caso usa recurso de IA, ENTÃO o recurso é bloqueado para aquele caso e a recusa fica registrada; (copiado de US-22-02)
    - DADO consentimento, ENTÃO o documento e a prova (data, canal, versão do texto) ficam disponíveis para auditoria. (copiado de US-22-02)
- Testes obrigatórios: QLT-GOV-007; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-003; EP-POR-008; EP-CLI-011
- Impacto de migração: sim (consent_events: tipo/versão do texto)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-112; SCR-309; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: texto do termo e glossário de limites (doc 09 §15.1); conferir Recomendação OAB 01/2024 no PDF oficial antes de citar
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (consent_events: tipo/versão do texto); ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-028 — Solicitação de titular (acesso/correção/eliminação): visão mínima de localização dos dados e registro da resposta
- Fase: 2 | Release de origem: R2 (mínimo; completo na Fase 5) | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-04; ADR-026; PEND-14 do doc 01
- Módulos: MOD-03 audit; MOD-05 clients | Regras RI tocadas: RI-05
- Dependências: T0-017, T1-001
- Critérios de aceite:
  - Origem US-22-04: Como PER-08, quero atender solicitação de titular (acesso, correção, eliminação onde cabível) com localização dos dados e prova.
    - DADO pedido, QUANDO executo, ENTÃO o sistema lista onde o titular aparece e registra a resposta; exceções de retenção são sinalizadas (PEND-14 do doc 01). (copiado de US-22-04)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-016; EP-CAS-017; VERIFICAR: fila de pedidos de titulares (doc 10 SCR-118)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-118 (TLA-ADM-018; W6, mínimo em W2); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: exceções de retenção (PEND-14 do doc 01); conflito audit imutável x eliminação LGPD (RSK-14)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (fila de pedidos VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-029 — Modelos de ROPA/RIPD pré-preenchidos com provedores e fluxos reais
- Fase: 2 | Release de origem: VERIFICAR (US-22-05 sem release explícito) | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-05; PEND-07 do doc 03
- Módulos: — (documentação; VERIFICAR suporte em produto) | Regras RI tocadas: nenhuma
- Dependências: nenhuma
- Critérios de aceite:
  - Origem US-22-05: Como PER-08, quero registros de tratamento e avaliação de risco (modelos de ROPA/RIPD) pré-preenchidos com provedores e fluxos reais (VERIFICAR requisitos com jurista).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-22-05)
- Testes obrigatórios: n/a (VERIFICAR)
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: requisitos com jurista/DPO (VERIFICAR); RIPD depende de transferência internacional no caminho de IA (PEND-07 do doc 03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T2-030 — Design system Figma, onda W2: DSC-022, 025, 029 (documento), 030, 031, 050, 052, 053, 054, 056, 057; teste de usabilidade do portal em 320 px
- Fase: 2 | Release de origem: R2 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W2); EXP-001; EXP-004; EXP-007; EXP-008
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: T1-030
- Critérios de aceite:
  - critério ausente: VERIFICAR: gate de saída do design em doc 10 §5.4 (teste de usabilidade do portal com leigos e em 320 px; ApprovalDialog testado; pronto para piloto fechado)
- Testes obrigatórios: QLT-TST-014; QLT-TST-064
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-022; DSC-025; DSC-029; DSC-030; DSC-031; DSC-050; DSC-052; DSC-053; DSC-054; DSC-056; DSC-057; CMP-009; CMP-012; CMP-013; CMP-017; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T2-031 — Telas W2 do cliente (portal): entrada, pendências, detalhe, envio, comprovante, documentos, atualizações, contato, termos, ajuda, verificação
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente); EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-301..309, SCR-313, SCR-314
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T2-030, T2-005, T2-006, T2-007, T2-008, T2-009
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-064; QLT-TST-039
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUTH-004; EP-POR-001..008
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-CLI-001..009; TLA-CLI-013; TLA-CLI-014; DSC-052; DSC-050; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G

### T2-032 — Telas W2 da equipe: solicitações, comunicação, aprovação de documentos, nova solicitação, não classificados, Índice v1, política de IA, integrações, templates, onboarding
- Fase: 2 | Release de origem: R2 | Épico: EP-08 (Solicitação documental e Portal do cliente); EP-09 (WhatsApp oficial); EP-15 (Aprovação, governança e exportação controlada); EP-17 (Equipe, indicadores e Índice de Preparação); EP-21 (Onboarding guiado e Console de implantação); EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-203.3, SCR-203.8, SCR-205, SCR-209, SCR-210, SCR-212, SCR-108, SCR-112, SCR-113, SCR-114, SCR-116, SCR-004, SCR-403, SCR-404, SCR-406
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T2-030, T2-002, T2-010, T2-015, T2-017, T2-019, T2-023
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-REQ-001..009; EP-WPP-001..011; EP-DOC-012; EP-DOC-013; EP-CAS-013; EP-TEN-003; EP-TEN-004; EP-OPS-001
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADV-005; TLA-ADV-009; TLA-ADV-010; TLA-ADV-012; TLA-ADM-008; TLA-ADM-012; TLA-ADM-013; TLA-ADM-014; TLA-ADM-016; TLA-OPS-003; TLA-OPS-004; TLA-OPS-006; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G

### T2-033 — E2E parcial da Fase 2: solicitação, WhatsApp (template aprovado), link seguro, upload móvel e aprovação do documento
- Fase: 2 | Release de origem: R2 | Épico: —
- Origem (US/REQ/BEY/outros): QLT-TST-031; QLT-TST-032; QLT-TST-033; QLT-TST-038; QLT-TST-039; QLT-TST-007
- Módulos: — (teste) | Regras RI tocadas: RI-04; RI-07
- Dependências: T2-002, T2-006, T2-018, T2-010
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; cenários E2E em doc 08 §2.3 (QLT-TST-031..041); a parte "OCR/extração/classificação" do QLT-TST-031 fica para a Fase 3
- Testes obrigatórios: QLT-TST-031; QLT-TST-032; QLT-TST-033; QLT-TST-038; QLT-TST-039
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M


## Fase 3 — Triagem IA com fonte

- Origem (CLAUDE.md §6): R3: EP-10, EP-11, EP-12, EP-20 (metering), EP-31, EP-06 (sugestão de prazo), EP-28 (contínuo).
- Gate de saída (CLAUDE.md §6): Nada "extraído" sem página; golden set com limiares aprovados; MET-G-04/07/08 verdes; modo sombra; ZDR efetivamente confirmado antes de dado real (seção 9).
- Spikes: SPK-02 e SPK-03 (Portão A) já fechados; SPK-10 (pgvector) antes do ticket de busca vetorial. Dado real somente após ZDR confirmado e autorização escrita da fundadora (CLAUDE.md §9.2).
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 3 (28 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T3-001 | Adaptador de provedor de IA atrás do LlmGateway com ZDR obrigatório, modelo fixado e provedor sem ZDR vigente => PRECISA_HUMANO | US-28-03 | M | T0-022, T0-032, T0-024 |
| T3-002 | Registro de custo de IA por caso e por tenant (ai_call_ledger sem conteúdo) | US-20-05 | M | T3-001, T3-003 |
| T3-003 | Metering de franquias (páginas OCR, disparos WhatsApp, usuários, processos, modelos) com alerta de limiar | US-20-02 | M | T0-025, T0-020 |
| T3-004 | Planos e franquias ajustáveis sem deploy, afetando apenas os tenants atribuídos | US-20-04 | P | T3-003 |
| T3-005 | Acesso de suporte com consentimento temporário, escopo definido e auditoria visível ao escritório | US-31-01 | M | T0-011, T0-017 |
| T3-006 | Painel de status de filas/OCR/IA/WhatsApp por tenant sem conteúdo de documentos | US-31-02 | P | T0-020, T0-005 |
| T3-007 | Uso de correções humanas para melhoria somente com base contratual e consentimento | US-28-04 | P | T3-001 |
| T3-008 | Leitura do documento (texto nativo primeiro, OCR sob porta OcrEngine) por página com método e qualidade | US-10-01 | M | T0-021, T0-031, T1-022, T3-001 |
| T3-009 | Checagem de legibilidade e orientação de reenvio ao cliente | US-08-04 | P | T3-008, T2-006 |
| T3-010 | Classificação sugerida de tipo documental e área/subárea/demanda com confiança, sempre sugerida até confirmação | US-10-02 | M | T3-008 |
| T3-011 | Extração de datas, valores, partes e qualificações com documento e página; dado sem página não persiste como extraído | US-10-03 | G | T3-008, T3-010 |
| T3-012 | Inconsistências entre arquivos e documentos potencialmente ausentes, com citação de ambos | US-10-04 | M | T3-011 |
| T3-013 | Política de dados enviados à IA (minimização, provedor, retenção) visível, com evento por chamada | US-10-05 | P | T3-001, T0-017 |
| T3-014 | Modo sombra: triagem em paralelo ao fluxo do advogado e comparação de resultados | US-10-06 | M | T3-011 |
| T3-015 | Detecção de duplicados e de documentos ausentes por tipo de demanda com orientação ao cliente | US-10-07 | M | T3-010, T2-002 |
| T3-016 | Busca vetorial por caso (pgvector, varredura exata) com isolamento por tenant e caso | REQ-TEN-002 | M | T3-008, T0-039 |
| T3-017 | Visualizador de evidência: clique no dado abre o documento na página citada e destaca a região | US-11-01 | M | T3-011 |
| T3-018 | Estado de conferência por dado (conferido por, corrigido por) com versão do dado preservada | US-11-02 | M | T3-017 |
| T3-019 | Proporção de dados conferidos exibida antes de aprovar uma peça | US-11-03 | P | T3-018 |
| T3-020 | Confiança e aviso de limites ao lado de cada dado extraído | US-11-04 | P | T3-017 |
| T3-021 | Resumo processual estruturado a partir do conjunto validado, cada item com documento e página | US-12-01 | M | T3-011, T3-018 |
| T3-022 | Linha do tempo cronológica com cada evento ancorado | US-12-02 | P | T3-021 |
| T3-023 | Exportação do dossiê para consulta interna (política de rascunho de IA x aprovado) | US-12-03 | P | T3-021 |
| T3-024 | Intimação anexada gera sugestão de prazo com citação documento+página, sem alerta de prazo confirmado | US-06-05 | M | T1-013, T3-011 |
| T3-025 | Registro de uso de IA por caso (quem, quando, finalidade, documento/páginas, modelo), consultável e exportável | US-22-03 | P | T3-013, T1-028 |
| T3-026 | Design system Figma, onda W3: DSC-010, 012, 021, 041, 042, 043, 044, 049; protótipo para H6 (EXP-005) | doc 10 §5.4 (W3) | M | T2-030 |
| T3-027 | Telas W3: abas Análise e Resumo, visualizador com visão de fonte, triagem citada, caixa de candidatos a prazo (sugestão), consumo, acesso de suporte, console de tenants | doc 10 §5.2: SCR-203.4, SCR-203.5, SCR-204, SCR-211, SCR-213, SCR-115, | G | T3-026, T3-017, T3-018, T3-021, T3-024, T3-003, T3-005 |
| T3-028 | E2E da Fase 3 e avaliação final: documento ilegível, OCR com retry, provedor de IA indisponível, golden set com limiares aprovados | QLT-TST-031 | M | T3-011, T3-018, T0-024 |

### T3-001 — Adaptador de provedor de IA atrás do LlmGateway com ZDR obrigatório, modelo fixado e provedor sem ZDR vigente => PRECISA_HUMANO
- Fase: 3 | Release de origem: R3 | Épico: EP-28 (Qualidade e avaliação de IA (evals, FinOps de IA))
- Origem (US/REQ/BEY/outros): US-28-03; REQ-IA-PRV-002; ADR-004; ARQ-IA-004; P-IA-1; PEND-F-01
- Módulos: MOD-10 ai-gateway | Regras RI tocadas: RI-01; RI-02
- Dependências: T0-022, T0-032, T0-024
- Critérios de aceite:
  - Origem US-28-03: Como PER-07, quero roteamento entre provedores/modelos por complexidade e política de ZDR, com FinOps de IA (custo por tarefa).
    - DADO provedor sem ZDR contratado, ENTÃO não recebe dados de escritórios (H3). (copiado de US-28-03)
- Testes obrigatórios: QLT-AI-033; QLT-AI-031; QLT-TST-022; CHK-IA-PRV-11; CHK-IA-PRV-12; ARQ-CI-016
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: provedor de IA (ZDR): tokens de entrada/saída | custo: a medir no SPK-02/SPK-03 (QLT-AI-034); sem valor assumido
- Pendências/VERIFICAR: BLOQUEADO: PEND-F-01 (OpenRouter x ADR-004 opção D) e SPK-03; NÃO confirmados: política padrão de logging, DPA, parâmetro exato, status da triagem de 27/10/2026, certificações. Roteamento por complexidade (critério do US-28-03) exige mais de um provedor: VERIFICAR
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo por tarefa a medir); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-004; ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-11); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-002 — Registro de custo de IA por caso e por tenant (ai_call_ledger sem conteúdo)
- Fase: 3 | Release de origem: R3 | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): US-20-05; BEY-17; MET-G-11; ADR-022
- Módulos: MOD-10 ai-gateway; MOD-23 metering | Regras RI tocadas: nenhuma
- Dependências: T3-001, T3-003
- Critérios de aceite:
  - Origem US-20-05: (R3) Como PER-07, quero custo de IA por caso/tenant (BEY-17) para margem (MET-G-11).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-20-05)
- Testes obrigatórios: QLT-IDP-009; QLT-AI-034
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-009; EP-AIX-010
- Impacto de migração: sim (ai_runs; usage_events)
- Efeitos externos e custo por unidade: nenhum (registro interno)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: sim (ai_runs; usage_events); ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-11); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-003 — Metering de franquias (páginas OCR, disparos WhatsApp, usuários, processos, modelos) com alerta de limiar
- Fase: 3 | Release de origem: R3 | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): US-20-02; REQ-LGPD-001; AUT-012; PEND-08 do doc 01
- Módulos: MOD-23 metering | Regras RI tocadas: nenhuma (nenhuma função que proteja prazo processual pode ser bloqueada)
- Dependências: T0-025, T0-020
- Critérios de aceite:
  - Origem US-20-02: (R3) Como PER-06, quero ver consumo de franquias (páginas OCR, disparos WhatsApp, usuários, processos, modelos).
    - DADO consumo próximo do limite, QUANDO atinge o limiar, ENTÃO alerta ao administrador; **nenhuma funcionalidade que proteja prazo processual é bloqueada** (PEND-08 do doc 01). (copiado de US-20-02)
- Testes obrigatórios: QLT-IDP-009; QLT-TST-021; QLT-IDP-001; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-BIL-001; EP-BIL-002
- Impacto de migração: sim (usage_events, usage_rollups, plan_entitlements)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-115 (consumo; W3); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: política ao exceder a franquia (bloquear x cobrar; PEND-12 do doc 03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (usage_events, usage_rollups, plan_entitlements); ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-14); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-004 — Planos e franquias ajustáveis sem deploy, afetando apenas os tenants atribuídos
- Fase: 3 | Release de origem: VERIFICAR (US-20-04 sem release explícito) | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): US-20-04; PLN-01; PLN-05; H7
- Módulos: MOD-23 metering | Regras RI tocadas: nenhuma
- Dependências: T3-003
- Critérios de aceite:
  - Origem US-20-04: Como PER-07, quero criar/ajustar planos e franquias (PLN-01..05) sem deploy, para testar H7.
    - DADO novo plano, ENTÃO só afeta tenants atribuídos. (copiado de US-20-04)
- Testes obrigatórios: QLT-ISO-002; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-BIL-001
- Impacto de migração: sim (plan_entitlements)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Alocada à Fase 3 junto ao metering (MOD-23): VERIFICAR com a fundadora; EP-20 admin é R1 e billing é R6
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (plan_entitlements); ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-005 — Acesso de suporte com consentimento temporário, escopo definido e auditoria visível ao escritório
- Fase: 3 | Release de origem: R3 | Épico: EP-31 (Back-office do fornecedor (suporte consentido))
- Origem (US/REQ/BEY/outros): US-31-01; REQ-LGPD-003; ADR-010
- Módulos: MOD-03 audit; MOD-02 authz | Regras RI tocadas: RI-05; RI-07
- Dependências: T0-011, T0-017
- Critérios de aceite:
  - Origem US-31-01: Como PER-07, quero acessar um tenant para suporte **somente** com consentimento temporário do escritório, escopo definido e auditoria visível ao escritório (REQ-LGPD-003).
    - DADO acesso sem consentimento, ENTÃO negado. (copiado de US-31-01)
- Testes obrigatórios: ARQ-CI-012; QLT-ISO-014; SEC-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-SUP-001; EP-SUP-002; EP-SUP-003; EP-SUP-004; EP-SUP-005
- Impacto de migração: sim (support_access_grants)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-154; SCR-401; SCR-402 (TLA-OPS-001, 002); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (support_access_grants); ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-006 — Painel de status de filas/OCR/IA/WhatsApp por tenant sem conteúdo de documentos
- Fase: 3 | Release de origem: R3 | Épico: EP-31 (Back-office do fornecedor (suporte consentido))
- Origem (US/REQ/BEY/outros): US-31-02
- Módulos: MOD-04 jobs | Regras RI tocadas: RI-07
- Dependências: T0-020, T0-005
- Critérios de aceite:
  - Origem US-31-02: Painel de status de filas/OCR/IA/WhatsApp por tenant para suporte proativo (sem conteúdo dos documentos).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-31-02)
- Testes obrigatórios: QLT-ISO-012; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-OPS-001; VERIFICAR: filas por tenant (doc 10 SCR-403)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-403 (TLA-OPS-003); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-31-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint de filas por tenant VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-007 — Uso de correções humanas para melhoria somente com base contratual e consentimento
- Fase: 3 | Release de origem: R3 (contínuo) | Épico: EP-28 (Qualidade e avaliação de IA (evals, FinOps de IA))
- Origem (US/REQ/BEY/outros): US-28-04; PEND-06 do doc 01; QLT-AI-032
- Módulos: MOD-10 ai-gateway; MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-001
- Critérios de aceite:
  - Origem US-28-04: Uso de correções humanas para melhoria somente com base contratual e consentimento (PEND-06 do doc 01).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-28-04)
- Testes obrigatórios: QLT-AI-032; QLT-ISO-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: base contratual e consentimento (PEND-06 do doc 01)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-004); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-008 — Leitura do documento (texto nativo primeiro, OCR sob porta OcrEngine) por página com método e qualidade
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-01; REQ-RAS-001; REQ-RAS-005; ADR-013; QLT-AI-012
- Módulos: MOD-11 extraction; MOD-08 documents; MOD-04 jobs | Regras RI tocadas: RI-02
- Dependências: T0-021, T0-031, T1-022, T3-001
- Critérios de aceite:
  - Origem US-10-01: Como PER-02, quero que o documento recebido seja lido (texto nativo ou OCR) com verificação de legibilidade, para saber se é utilizável.
    - DADO PDF nativo e foto de celular, QUANDO processados, ENTÃO ambos geram texto por página com indicação de método e qualidade; baixa qualidade gera aviso, não dado "confiável". (copiado de US-10-01)
- Testes obrigatórios: QLT-AI-012; QLT-TST-006; QLT-TST-024; QLT-TST-032; QLT-IDP-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-007; EP-DOC-009; EP-DOC-010; EP-DOC-011
- Impacto de migração: sim (document_page_texts)
- Efeitos externos e custo por unidade: OCR (motor a definir em SPK-02) e/ou IA de visão | custo: VERIFICAR: custo por página (SPK-02; PEND-09 do doc 03)
- Front/Figma: SCR-204 (TLA-ADV-004); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo por página a medir em SPK-02); DOR-005 atendido; DOR-006 atendido (migração: sim (document_page_texts); ADR: ADR-013); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-009 — Checagem de legibilidade e orientação de reenvio ao cliente
- Fase: 3 | Release de origem: R3 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-04
- Módulos: MOD-20 portal; MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-008, T2-006
- Critérios de aceite:
  - Origem US-08-04: Como PER-05, quero enviar foto ou PDF direto do celular, para resolver em minutos.
    - DADO arquivo ilegível, QUANDO a checagem de legibilidade falha (R3), ENTÃO o cliente recebe orientação de reenvio. (copiado de US-08-04)
- Testes obrigatórios: QLT-TST-032; QLT-AI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: OCR (ver T3 leitura) | custo: ver T3 leitura
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-013); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-I-05..07); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-010 — Classificação sugerida de tipo documental e área/subárea/demanda com confiança, sempre sugerida até confirmação
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-02; REQ-RAS-005; REQ-GOV-001; ADR-023
- Módulos: MOD-11 extraction; MOD-06 cases | Regras RI tocadas: RI-01
- Dependências: T3-008
- Critérios de aceite:
  - Origem US-10-02: Como PER-02, quero classificação sugerida do tipo documental e da área/subárea/demanda com nível de confiança, para acelerar.
    - DADO sugestão, QUANDO o advogado não confirma, ENTÃO a classificação permanece "sugerida" e não altera o fluxo (RI-01). (copiado de US-10-02)
- Testes obrigatórios: QLT-AI-010; QLT-AI-011; QLT-GOV-001; QLT-AI-020
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-006; EP-CAS-007; EP-DOC-005
- Impacto de migração: sim (document_classifications; case_classifications)
- Efeitos externos e custo por unidade: IA (classificação) | custo: VERIFICAR: tokens por documento (medir)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: sim (document_classifications; case_classifications); ADR: ADR-011; ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-I-05..07); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-011 — Extração de datas, valores, partes e qualificações com documento e página; dado sem página não persiste como extraído
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-03; REQ-RAS-001; ADR-011; ARQ-CI-015
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-008, T3-010
- Critérios de aceite:
  - Origem US-10-03: Como PER-02, quero extração de datas, valores, partes e qualificações **com documento e página**, para auditar.
    - DADO documento de 12 páginas com valor na página 7, QUANDO a extração conclui, ENTÃO o valor cita documento e página 7 (REQ-RAS-001). (copiado de US-10-03)
    - DADO dado sem página identificável, QUANDO a extração conclui, ENTÃO o dado **não** é persistido como extraído (MET-G-04). (copiado de US-10-03)
- Testes obrigatórios: ARQ-CI-015; QLT-GOV-002; QLT-AI-013; QLT-AI-014; QLT-TST-040
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-001; EP-AIX-002; EP-AIX-003; EP-AIX-009; EP-AIX-010
- Impacto de migração: sim (extracted_facts, citations; NOT NULL em documento+página)
- Efeitos externos e custo por unidade: IA (extração estruturada) | custo: VERIFICAR: tokens por página (medir em SPK-02)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: sim (extracted_facts, citations; NOT NULL em documento+página); ADR: ADR-011); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-04; MET-G-07; MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir em persistência com evidência, orquestração de extração e verificação de grounding)
- Tamanho: G

### T3-012 — Inconsistências entre arquivos e documentos potencialmente ausentes, com citação de ambos
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-04
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-011
- Critérios de aceite:
  - Origem US-10-04: Como PER-02, quero que a triagem sinalize inconsistências entre arquivos e documentos potencialmente ausentes, para decidir cobrança ao cliente.
    - DADO nomes diferentes para a mesma parte em dois documentos, QUANDO analiso, ENTÃO a divergência cita ambos (documento+página) e fica pendente de decisão humana. (copiado de US-10-04)
- Testes obrigatórios: QLT-AI-016 (equivalente de divergências plantadas, VERIFICAR para triagem); QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-002; EP-AIX-003
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: IA | custo: VERIFICAR
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-013 — Política de dados enviados à IA (minimização, provedor, retenção) visível, com evento por chamada
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-05; REQ-LGPD-001; REQ-AUD-002; H3
- Módulos: MOD-10 ai-gateway; MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T3-001, T0-017
- Critérios de aceite:
  - Origem US-10-05: Como PER-06, quero política de dados enviados à IA (minimização, provedor, retenção) visível e auditada, para transparência (REQ-LGPD-001).
    - DADO chamada de IA, QUANDO ocorre, ENTÃO o evento registra finalidade, documento/páginas, modelo e resultado, sem permitir retenção ou treino não contratado (H3). (copiado de US-10-05)
- Testes obrigatórios: QLT-AI-033; QLT-ISO-012; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-009; EP-AUD-001
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-004; ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-014 — Modo sombra: triagem em paralelo ao fluxo do advogado e comparação de resultados
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-06; BEY-18; EXP-06
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-01; RI-02
- Dependências: T3-011
- Critérios de aceite:
  - Origem US-10-06: Como PER-02, quero um modo sombra em que a triagem roda em paralelo ao meu fluxo e compara resultados, para avaliar confiança (BEY-18; EXP-06).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-10-06)
- Testes obrigatórios: QLT-AI-032; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: IA (duplicação de custo em modo sombra) | custo: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-I-05..07); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-015 — Detecção de duplicados e de documentos ausentes por tipo de demanda com orientação ao cliente
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração))
- Origem (US/REQ/BEY/outros): US-10-07; BEY-20
- Módulos: MOD-11 extraction; MOD-09 requests | Regras RI tocadas: RI-02
- Dependências: T3-010, T2-002
- Critérios de aceite:
  - Origem US-10-07: Como PER-02, quero detecção de duplicados e de documentos ausentes por tipo de demanda com orientação ao cliente (BEY-20).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-10-07)
- Testes obrigatórios: QLT-AI-010; QLT-TST-032
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: IA | custo: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-016 — Busca vetorial por caso (pgvector, varredura exata) com isolamento por tenant e caso
- Fase: 3 | Release de origem: R3 | Épico: —
- Origem (US/REQ/BEY/outros): REQ-TEN-002; ADR-024; MOD-11 (doc_chunks); EP-DOC-014; SPK-10
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-07
- Dependências: T3-008, T0-039
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não traz história de busca vetorial; origem REQ-TEN-002 ("busca semântica sempre filtrada por tenant e processo") e ADR-024
- Testes obrigatórios: ARQ-CI-010; SEC-CI-007; QLT-ISO-008; QLT-ISO-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-014 (VERIFICAR dimensão e índice, doc 05)
- Impacto de migração: sim (document_chunks)
- Efeitos externos e custo por unidade: embeddings (IA) | custo: VERIFICAR: custo de embedding por página
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (endpoint VERIFICAR); DOR-006 atendido (migração: sim (document_chunks); ADR: ADR-024); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-017 — Visualizador de evidência: clique no dado abre o documento na página citada e destaca a região
- Fase: 3 | Release de origem: R3 | Épico: EP-11 (Visualizador de evidência e conferência)
- Origem (US/REQ/BEY/outros): US-11-01; REQ-RAS-002; BEY-01
- Módulos: MOD-11 extraction; MOD-08 documents | Regras RI tocadas: RI-02
- Dependências: T3-011
- Critérios de aceite:
  - Origem US-11-01: Como PER-02, quero clicar em qualquer dado extraído e abrir o documento na página citada, para conferir em segundos.
    - DADO dado com citação, QUANDO clico, ENTÃO o documento abre na página; quando houver região, ela é destacada. (copiado de US-11-01)
- Testes obrigatórios: QLT-GOV-002; QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DOC-007; EP-DOC-008; EP-DOC-009; EP-DOC-010; EP-AIX-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-204 (TLA-ADV-004); DSC-042; DSC-043; DSC-012; CMP-001; CMP-002; CMP-003; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-018 — Estado de conferência por dado (conferido por, corrigido por) com versão do dado preservada
- Fase: 3 | Release de origem: R3 | Épico: EP-11 (Visualizador de evidência e conferência)
- Origem (US/REQ/BEY/outros): US-11-02; REQ-RAS-004; BEY-01
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02; RI-05
- Dependências: T3-017
- Critérios de aceite:
  - Origem US-11-02: Como PER-02, quero marcar cada dado como conferido ou corrigi-lo, para registrar minha verificação.
    - DADO dado conferido por mim, QUANDO volto, ENTÃO vejo "conferido por [eu, data]"; correção gera nova versão do dado, com a anterior preservada. (copiado de US-11-02)
- Testes obrigatórios: QLT-GOV-002; QLT-GOV-005; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-004; EP-AIX-005
- Impacto de migração: sim (revisão de fato, preserva original)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-213 (TLA-ADV-013); DSC-021; DSC-044; DSC-009; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (revisão de fato, preserva original); ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-019 — Proporção de dados conferidos exibida antes de aprovar uma peça
- Fase: 3 | Release de origem: R3 (parte em R4 na minuta) | Épico: EP-11 (Visualizador de evidência e conferência)
- Origem (US/REQ/BEY/outros): US-11-03
- Módulos: MOD-11 extraction; MOD-15 approvals | Regras RI tocadas: RI-02
- Dependências: T3-018
- Critérios de aceite:
  - Origem US-11-03: Como PER-01, quero ver a proporção de dados conferidos antes de aprovar uma peça, para decidir.
    - DADO minuta com 20 dados, 12 conferidos, QUANDO abro a aprovação, ENTÃO vejo 12/20 e os não conferidos listados. (copiado de US-11-03)
- Testes obrigatórios: QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-002
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: A integração ao diálogo de aprovação de minuta é entregue na Fase 4
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-020 — Confiança e aviso de limites ao lado de cada dado extraído
- Fase: 3 | Release de origem: R3 | Épico: EP-11 (Visualizador de evidência e conferência)
- Origem (US/REQ/BEY/outros): US-11-04; PRN-09; REQ-RAS-005; BEY-16; MSG-061
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-017
- Critérios de aceite:
  - Origem US-11-04: Como PER-02, quero ver a confiança e o aviso de limites ao lado de cada dado, para não confiar cegamente (PRN-09).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-11-04)
- Testes obrigatórios: QLT-GOV-002; QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-002; EP-AIX-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-010; DSC-026; CMP-005; CMP-022; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-11-04). Texto de limites vem do glossário do doc 09 §15.1
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-021 — Resumo processual estruturado a partir do conjunto validado, cada item com documento e página
- Fase: 3 | Release de origem: R3 | Épico: EP-12 (Resumo processual e dossiê com linha do tempo)
- Origem (US/REQ/BEY/outros): US-12-01; REQ-RAS-001
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-011, T3-018
- Critérios de aceite:
  - Origem US-12-01: Como PER-02, quero um resumo estruturado (fatos, partes, pedidos, inventário, linha do tempo, pendências) a partir do conjunto documental validado (D.3).
    - DADO documentos validados, QUANDO gero o resumo, ENTÃO cada item cita documento+página e itens sem fonte não aparecem como fato. (copiado de US-12-01)
    - DADO documentos ainda não validados, QUANDO gero o resumo, ENTÃO o resumo marca o que depende deles (a SPEC usa o conjunto **validado**). (copiado de US-12-01)
- Testes obrigatórios: QLT-AI-015; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR: resumo processual (doc 10 §5.2 SCR-203.5)
- Impacto de migração: sim (case_summaries, case_summary_items)
- Efeitos externos e custo por unidade: IA (resumo) | custo: VERIFICAR: tokens por resumo (medir)
- Front/Figma: SCR-203.5; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (endpoint do resumo VERIFICAR); DOR-006 atendido (migração: sim (case_summaries, case_summary_items); ADR: ADR-011); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-022 — Linha do tempo cronológica com cada evento ancorado
- Fase: 3 | Release de origem: R3 | Épico: EP-12 (Resumo processual e dossiê com linha do tempo)
- Origem (US/REQ/BEY/outros): US-12-02; BEY-21
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-021
- Critérios de aceite:
  - Origem US-12-02: Como PER-02, quero linha do tempo cronológica com cada evento ancorado (BEY-21).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-12-02)
- Testes obrigatórios: QLT-AI-015; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-014
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA | custo: VERIFICAR
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-12-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-023 — Exportação do dossiê para consulta interna (política de rascunho de IA x aprovado)
- Fase: 3 | Release de origem: R3 | Épico: EP-12 (Resumo processual e dossiê com linha do tempo)
- Origem (US/REQ/BEY/outros): US-12-03; PEND-B05; RI-03
- Módulos: MOD-11 extraction; MOD-16 export | Regras RI tocadas: RI-03
- Dependências: T3-021
- Critérios de aceite:
  - Origem US-12-03: Como PER-02, quero exportar o dossiê para consulta interna, com a mesma regra de exportação (RI-03 aplica-se a peças; dossiê exporta com marca de "rascunho de IA não aprovado" ou após aprovação, conforme política — **decisão PEND-B05**).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-12-03)
- Testes obrigatórios: ARQ-CI-013; QLT-GOV-003
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: decisão da fundadora (PEND-B05)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-024 — Intimação anexada gera sugestão de prazo com citação documento+página, sem alerta de prazo confirmado
- Fase: 3 | Release de origem: R3 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): US-06-05; BEY-14; REQ-PRZ-002
- Módulos: MOD-17 deadlines; MOD-11 extraction | Regras RI tocadas: RI-04; RI-02
- Dependências: T1-013, T3-011
- Critérios de aceite:
  - Origem US-06-05: (R3) Como PER-02, quero que uma intimação anexada gere **sugestão** de prazo com a página de origem, para acelerar o cadastro, **sempre confirmada por humano** (BEY-14).
    - DADO intimação processada, QUANDO a IA identifica possível prazo, ENTÃO cria sugestão com citação documento+página e nenhum alerta de prazo confirmado. (copiado de US-06-05)
- Testes obrigatórios: ARQ-CI-014; ARQ-CI-015; QLT-GOV-004; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-008; EP-DLN-009; EP-DLN-010
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA (extração de prazo) | custo: ver T3 extração
- Front/Figma: SCR-211 (TLA-ADV-011; W3 sugestão); DSC-049; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: PEND-12 do doc 03: decisão de produto sobre permitir sugestões de IA para prazos processuais
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-018); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-025 — Registro de uso de IA por caso (quem, quando, finalidade, documento/páginas, modelo), consultável e exportável
- Fase: 3 | Release de origem: R3 (EP-22 evolui R3) | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-03; REQ-AUD-002; BEY-08
- Módulos: MOD-03 audit; MOD-10 ai-gateway | Regras RI tocadas: RI-05
- Dependências: T3-013, T1-028
- Critérios de aceite:
  - Origem US-22-03: Como PER-08, quero registro de uso de IA por caso (quem, quando, finalidade, documento/páginas, modelo), consultável e exportável.
    - DADO caso, QUANDO consulto, ENTÃO vejo cada chamada e o responsável humano. (copiado de US-22-03)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-007; QLT-ISO-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-009; EP-AIX-010; EP-AUD-005
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T3-026 — Design system Figma, onda W3: DSC-010, 012, 021, 041, 042, 043, 044, 049; protótipo para H6 (EXP-005)
- Fase: 3 | Release de origem: R3 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W3)
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: T2-030
- Critérios de aceite:
  - critério ausente: VERIFICAR: gate de saída do design em doc 10 §5.4 (EXP-005/H6 com protótipo; REQ-FNT-001..020 verificados; ConfidenceBadge testado contra mal-leitura)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-010; DSC-012; DSC-021; DSC-041; DSC-042; DSC-043; DSC-044; DSC-049; CMP-001; CMP-002; CMP-003; CMP-005; CMP-007; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T3-027 — Telas W3: abas Análise e Resumo, visualizador com visão de fonte, triagem citada, caixa de candidatos a prazo (sugestão), consumo, acesso de suporte, console de tenants
- Fase: 3 | Release de origem: R3 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração)); EP-11 (Visualizador de evidência e conferência); EP-12 (Resumo processual e dossiê com linha do tempo); EP-06 (Prazos (internos/processuais) e agenda); EP-20 (Administração do tenant, planos, billing e metering); EP-31 (Back-office do fornecedor (suporte consentido))
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-203.4, SCR-203.5, SCR-204, SCR-211, SCR-213, SCR-115, SCR-154, SCR-401, SCR-402
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T3-026, T3-017, T3-018, T3-021, T3-024, T3-003, T3-005
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-001..005; EP-DOC-007..010; EP-DLN-005; EP-DLN-007..010; EP-BIL-001; EP-BIL-002; EP-SUP-001..005
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADV-004; TLA-ADV-011; TLA-ADV-013; TLA-OPS-001; TLA-OPS-002; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G

### T3-028 — E2E da Fase 3 e avaliação final: documento ilegível, OCR com retry, provedor de IA indisponível, golden set com limiares aprovados
- Fase: 3 | Release de origem: R3 | Épico: —
- Origem (US/REQ/BEY/outros): QLT-TST-031; QLT-TST-032; QLT-TST-040; QLT-TST-041; QLT-AI-030
- Módulos: — (teste) | Regras RI tocadas: RI-02
- Dependências: T3-011, T3-018, T0-024
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; cenários em doc 08 §2.3; limiares do golden set são PROPOSTA a calibrar no piloto (doc 08 §2.7)
- Testes obrigatórios: QLT-TST-031; QLT-TST-032; QLT-TST-040; QLT-TST-041; QLT-AI-014; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M


## Lacunas e VERIFICAR

### Tickets com critério ausente (o doc 02 não fornece DADO/QUANDO/ENTÃO; nada foi inventado)

T0-001, T0-002, T0-003, T0-004, T0-005, T0-006, T0-008, T0-010, T0-021, T0-022, T0-023, T0-025, T0-029, T0-042, T0-043, T0-044, T0-045, T1-027, T1-030, T1-031, T1-032, T1-033, T2-001, T2-009, T2-012, T2-013, T2-016, T2-025, T2-029, T2-030, T2-031, T2-032, T2-033, T3-002, T3-006, T3-007, T3-014, T3-015, T3-016, T3-020, T3-022, T3-023, T3-026, T3-027, T3-028

### Tickets sem história de origem no doc 02 (origem em CLAUDE.md, docs 03/05/08/10 ou decisão derivada; revisar escopo com a fundadora)

T0-001, T0-002, T0-003, T0-004, T0-005, T0-006, T0-008, T0-010, T0-022, T0-038, T0-039, T0-040, T0-041, T0-044, T0-045, T1-030, T1-031, T1-032, T1-033, T2-013, T2-030, T2-031, T2-032, T2-033, T3-016, T3-026, T3-027, T3-028

### Tickets com endpoint sem correspondência no catálogo do doc 05 §11 (VERIFICAR)

T0-013, T1-014, T1-015, T1-017, T2-007, T2-011, T2-021, T2-024, T2-028, T3-006, T3-014, T3-015, T3-016, T3-021, T3-023

### Tickets sem MOD correspondente no doc 03 §3.1 (VERIFICAR)

T1-023, T1-024, T1-026, T1-027, T2-025, T2-029

### Tickets de tamanho G (DOR-010 ausente: dividir antes de iniciar)

T0-020, T0-044, T0-045, T1-031, T1-033, T2-031, T2-032, T3-011, T3-027

### Tickets bloqueados por pendência ou decisão

T0-010, T0-013, T0-022, T0-044, T1-016, T1-017, T2-015, T2-029, T3-001, T3-007, T3-023

### Demais lacunas (manual)

1. Origem do mapa de fases: P-ARQ-3 (PEND-F-04), aceito provisoriamente por PEND-F-09. Este documento e o 12 são RASCUNHO até a fundadora aprovar (PEND-V-01).
2. Os docs 02 e 03 usam numeração distinta de spikes (S-01..S-06 x SPK-01..SPK-12). SPK-09, SPK-10, SPK-11 e SPK-12 não são nomeados no doc 02 §7 R0 (origem no doc 03 §15); S-05 (intimações) não tem SPK. A equivalência usada está nas Convenções.
3. O prompt de origem remetia ondas e DSC ao doc 10 §7/§8; no arquivo, as ondas W0..W9 estão em §5.4, o inventário DSC em §3.2 e o mapa de telas em §5.2 (§7 e §8 tratam de fluxo Figma e handoff). Foram usadas as seções corretas.
4. Os tickets T0 de bootstrap, ferramentas de CI, pipeline de CI, observabilidade, gerador sintético, contrato OpenAPI, migração base, LlmGateway, busca vetorial, checklists, E2E e Figma/telas não têm história no doc 02; derivam de CLAUDE.md, docs 03, 05, 08 e 10. Escopo a confirmar com a fundadora.
5. EP-01 inteiro está em R0 no doc 02, mas US-01-03 (link do portal) depende de SPK-11 e do portal (EP-08, R2): alocada à Fase 0 apenas como mecanismo MOD-01; portal e telas na Fase 2. Confirmar.
6. US-02-01 e US-02-03 (trilha e relatório "do caso") dependem de casos (R1): divididas em trilha do tenant (Fase 0) e por caso/relatório (Fase 1). A evolução de EP-02 em R4/R6 está no doc 12.
7. US-06-01 cita solicitação documental (EP-08, R2): lembrete de prazo interno de tarefas na Fase 1; vínculo com solicitações na Fase 2.
8. Histórias sem release explícito alocadas por inferência (confirmar): US-06-07 (Fase 1, bloqueada), US-15-06 e US-15-07 (Fase 2), US-20-04 (Fase 3), US-21-05 e US-22-05 (Fase 2), US-22-04 (mínimo Fase 2; completo Fase 5), US-05-03 (Fase 5), US-31-03 (Fase 5).
9. Evoluções citadas no doc 02 §4/§7 sem história: EP-03 e EP-29 em R2; EP-04 em R3/R4 (abas); EP-10/EP-12 em R5; EP-09 em R7; EP-13 em R8. Constam como ticket de escopo ausente no doc 12 quando a fase é a 4-7; para EP-03 e EP-29 em R2 não há ticket (VERIFICAR).
10. Módulos sem MOD no doc 03 §3.1: financeiro (EP-19), notificações (EP-29), portabilidade (EP-32), assinatura (EP-26) e tempo real. Definir dono antes de planejar.
11. Endpoints ausentes do catálogo (doc 05 §11): baixa/reprogramação de prazo processual, audiências e compromissos, resumo processual, fila agregada de aprovações, listagem de não classificados, listagem de documentos enviados pelo cliente, teste de fidelidade de modelo, importação de carteira, exportação de relatórios, portabilidade, solicitações de titulares, captura de tribunais, tradução de andamentos, assinatura, pesquisa jurídica, MCP.
12. Método de login da equipe (senha/link) e step-up (OPEN-API-004), MFA (PEND-B04; PEND-05 do doc 03), código de uso único do portal.
13. Numeração duplicada: PEND-13 existe no doc 01 (contagem de prazos) e no doc 03 §18 (ferramentas de CI); PEND-04 e PEND-12 idem. Os tickets qualificam "do doc 01" ou "do doc 03".
14. Dados do doc 04: nomes de tabela citados nas migrações são os de `create table app.*` do doc 04; confirmar no momento de cada migração (alguns nomes do doc 03 §3.1 diferem, ex.: audit_log, outbox, llm_calls, usage_events).
15. Sem dados de custo por unidade (tokens/página, minutas/caso, mensagens, preço Meta): medir no SPK-02/03/04 e em avaliação (QLT-AI-034); nenhum valor foi assumido.
16. Decisões da fundadora que bloqueiam tickets: PEND-F-01 (provedor de IA), PEND-F-03 (hospedagem), PEND-F-05 (jurisdição em tenants), PEND-F-06 (captura), PEND-F-08 (Figma); PEND-V-07/V-08 (tokens); PEND-B03/B04/B05/B06/B10 e PEND-13 do doc 01.
17. Texto regulatório: Recomendação OAB 01/2024 conhecida por paráfrase; Res. OAB-RJ 616/2026 por notícias; conferir fontes antes de qualquer citação literal (CLAUDE.md §9.1).

