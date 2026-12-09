# 12 — Tickets das Fases 4 a 7

RASCUNHO — pendente de aprovação da fundadora; derivado do doc 02 §7; sem datas de calendário

Escopo: Fases 4 a 7 (Minutas e governança completa; Gestão, revisão, financeiro e portabilidade; Tribunais, intimações e andamentos; Pesquisa, assinatura, playbooks, plataforma aberta e escala). Fases 0 a 3: `docs/fases/11_tickets_fases_0_3.md`. Dependências podem citar tickets T0..T3.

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


## Fase 4 — Minutas e governança completa (venda assistida)

- Origem (CLAUDE.md §6): R4: EP-13, EP-14, EP-15 (minutas, exportação), EP-02 (exportações), EP-21 (v2), EP-11 (na minuta); SPK-01 antes de templates/drafting/export.
- Gate de saída (CLAUDE.md §6): Ciclo documento -> dado com fonte -> minuta -> aprovação -> exportação só aprovada; MET-G-02/03/09 verdes; E2E do vertical slice (QLT-TST-007).
- Spikes: SPK-01 (fidelidade DOCX/PDF) fechado antes de templates, drafting e export.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 4 (21 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T4-001 | Cadastro de modelos .docx com campos variáveis, versão imutável e lista validada de variáveis | US-13-01 | M | T0-030, T0-011, T1-018 |
| T4-002 | Teste de fidelidade do modelo antes do go-live (cabeçalho, rodapé, margens, estilos, numeração) | US-13-02 | M | T4-001 |
| T4-003 | Homologação de modelos pelo escritório; modelo não homologado não gera peça | US-13-03 | P | T4-001 |
| T4-004 | Limites de modelos por plano sem apagar os existentes | US-13-04 | P | T4-001, T3-003 |
| T4-005 | Escolher modelo homologado e gerar minuta com dados com fonte; tarefa de revisão e proveniência | US-14-01 | G | T4-003, T3-018, T3-001 |
| T4-006 | Editor jurídico integrado, ajustes pontuais por IA e comparação de versões com autoria humano x IA | US-14-02 | M | T4-005 |
| T4-007 | Rejeitar minuta e pedir nova geração com novos parâmetros | US-14-03 | P | T4-005 |
| T4-008 | Origem de cada fato na minuta (clique para a fonte) | US-14-04 | P | T4-005, T3-017 |
| T4-009 | IA sem botões de aprovar/assinar/protocolar; geração automática termina em "em revisão" | US-14-05 | P | T4-005, T4-010 |
| T4-010 | Aprovação de minuta registrando usuário, data/hora e versão selada (id e hash); IA que tenta aprovar falha e é registrada | US-15-03 | G | T4-005, T2-010, T0-017 |
| T4-011 | Exportação .pdf e .docx somente da última versão aprovada, com referência verificável; negada se não aprovada ou editada após aprovação | US-15-04 | G | T4-010, T0-030 |
| T4-012 | Política de aprovação configurável: níveis, quatro olhos e quem aprova o quê | US-15-05 | P | T4-010, T2-013 |
| T4-013 | Fila de aprovações de minutas (prioridade, caso, origem, idade e achados) | US-15-01 | P | T4-010, T2-011 |
| T4-014 | Rejeição de minuta com motivo e histórico | US-15-07 | P | T4-010 |
| T4-015 | Registro manual de protocolo externo (número, data, comprovante) fechando o ciclo sem a Plataforma protocolar | US-04-04 | P | T4-011 |
| T4-016 | Relatório de auditoria e de conformidade técnica incluindo exportações (evolução do US-02-03) | US-02-03 | P | T1-029, T4-011 |
| T4-017 | Conversão de modelos em lote com relatório de fidelidade | US-21-03 | M | T4-002, T2-023 |
| T4-018 | Importação de carteira ativa (planilha/exportação) com validação, relatório de rejeições e lote desfazível | US-21-04 | M | T2-023, T1-001, T1-004 |
| T4-019 | Design system Figma, onda W4: DSC-027, 029 (minuta), 047, casca do editor; recibo com hash e banner de versão | doc 10 §5.4 (W4) | M | T3-026 |
| T4-020 | Telas W4: aba Minutas, fila de aprovações (minutas), editor e comparador, modelos (consulta e administração), exportações, auditoria (exportação e verificação) | doc 10 §5.2: SCR-203.6, SCR-205, SCR-206, SCR-207, SCR-111, SCR-215, S | G | T4-019, T4-001, T4-006, T4-010, T4-011, T4-016 |
| T4-021 | E2E do vertical slice completo (QLT-TST-007): solicitação, triagem citada, minuta, revisão, aprovação e exportação só da aprovada | QLT-TST-007 | M | T4-011, T4-009, T3-011 |

### T4-001 — Cadastro de modelos .docx com campos variáveis, versão imutável e lista validada de variáveis
- Fase: 4 | Release de origem: R4 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento)
- Origem (US/REQ/BEY/outros): US-13-01; ADR-012; QLT-TST-050
- Módulos: MOD-13 templates | Regras RI tocadas: RI-03; RI-05
- Dependências: T0-030, T0-011, T1-018
- Critérios de aceite:
  - Origem US-13-01: Como PER-06, quero cadastrar modelos .docx com campos variáveis vinculados a área e tipo de demanda, com versão, para reutilizar.
    - DADO modelo com cabeçalho, rodapé e estilos, QUANDO é cadastrado, ENTÃO os campos variáveis são listados, validados e versionados. (copiado de US-13-01)
- Testes obrigatórios: QLT-TST-011; QLT-TST-025; QLT-TST-050; QLT-TST-051; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TPL-001; EP-TPL-002; EP-TPL-003; EP-TPL-004; EP-TPL-006
- Impacto de migração: sim (template_families, template_versions, template_variables)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-111 (TLA-ADM-011); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (template_families, template_versions, template_variables); ADR: ADR-012); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-09); DOR-009 atendido (SPK-01 fechado (Portão B: antes de templates/drafting/export)); DOR-010 atendido
- Tamanho: M

### T4-002 — Teste de fidelidade do modelo antes do go-live (cabeçalho, rodapé, margens, estilos, numeração)
- Fase: 4 | Release de origem: R4 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento)
- Origem (US/REQ/BEY/outros): US-13-02; BEY-10; QLT-TST-051; QLT-TST-052
- Módulos: MOD-13 templates | Regras RI tocadas: RI-03
- Dependências: T4-001
- Critérios de aceite:
  - Origem US-13-02: Como PER-07, quero um teste de fidelidade do modelo antes do go-live (BEY-10), para garantir qualidade.
    - DADO modelo e dados de exemplo, QUANDO executo o teste, ENTÃO o relatório compara saída com original (cabeçalho, rodapé, margens, estilos, numeração) e lista divergências. (copiado de US-13-02)
- Testes obrigatórios: QLT-TST-011; QLT-TST-051; QLT-TST-052
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR: endpoint do teste de fidelidade (doc 05 §11.14 não o lista)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: motor de renderização PDF e fontes licenciadas (VER-009; PEND-08 do doc 03)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-09); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T4-003 — Homologação de modelos pelo escritório; modelo não homologado não gera peça
- Fase: 4 | Release de origem: R4 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento)
- Origem (US/REQ/BEY/outros): US-13-03; REQ-GOV-001
- Módulos: MOD-13 templates; MOD-02 authz | Regras RI tocadas: RI-01; RI-03
- Dependências: T4-001
- Critérios de aceite:
  - Origem US-13-03: Como PER-06, quero homologar modelos (aprovação do modelo pelo escritório), para que apenas modelos aprovados gerem peças.
    - DADO modelo não homologado, QUANDO um advogado tenta usá-lo, ENTÃO é bloqueado. (copiado de US-13-03)
- Testes obrigatórios: QLT-GOV-001; ARQ-CI-011; QLT-TST-025
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TPL-005; EP-TPL-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-111; SCR-207 (TLA-ADV-007); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009; ADR-012); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-004 — Limites de modelos por plano sem apagar os existentes
- Fase: 4 | Release de origem: R4 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento)
- Origem (US/REQ/BEY/outros): US-13-04; PLN-01; PLN-03; US-20-02
- Módulos: MOD-13 templates; MOD-23 metering | Regras RI tocadas: nenhuma
- Dependências: T4-001, T3-003
- Critérios de aceite:
  - Origem US-13-04: Como PER-06, quero limites de modelos conforme plano (PLN-01..03) sem apagar os existentes, para governar franquia (EP-20).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-13-04)
- Testes obrigatórios: QLT-IDP-009; QLT-ISO-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-BIL-001; EP-BIL-002
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-13-04)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-022); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-005 — Escolher modelo homologado e gerar minuta com dados com fonte; tarefa de revisão e proveniência
- Fase: 4 | Release de origem: R4 | Épico: EP-14 (Geração de minutas e editor jurídico com versões)
- Origem (US/REQ/BEY/outros): US-14-01; REQ-IA-003; REQ-RAS-001; ADR-012
- Módulos: MOD-14 drafting; MOD-13 templates; MOD-11 extraction; MOD-18 tasks | Regras RI tocadas: RI-01; RI-02; RI-03
- Dependências: T4-003, T3-018, T3-001
- Critérios de aceite:
  - Origem US-14-01: Como PER-02, quero escolher modelo homologado e gerar minuta com dados do caso (com fonte) e diretrizes minhas, para partir do modelo do escritório.
    - DADO caso com dados validados, QUANDO gero, ENTÃO variáveis são preenchidas somente com dados autorizados e com fonte; dados sem fonte ficam em branco destacados. (copiado de US-14-01)
    - DADO geração concluída, QUANDO termina, ENTÃO cria tarefa de revisão vinculada ao responsável (SPEC §4.2) e registra proveniência (REQ-IA-003). (copiado de US-14-01)
- Testes obrigatórios: QLT-AI-017; QLT-TST-034; QLT-GOV-001; QLT-GOV-002; ARQ-CI-015
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-001; EP-DRF-002; EP-DRF-003; EP-DRF-004; EP-DRF-006; EP-DRF-012; EP-DRF-013
- Impacto de migração: sim (drafts, draft_working_copies, draft_versions, draft_version_fields, draft_version_references)
- Efeitos externos e custo por unidade: IA (geração de minuta) e renderização DOCX | custo: VERIFICAR: tokens por minuta (medir)
- Front/Figma: SCR-203.6 (TLA-ADV-003); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: sim (drafts, draft_working_copies, draft_versions, draft_version_fields, draft_version_references); ADR: ADR-012; ADR-009); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-09); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir em estrutura de blocos, preenchimento com fonte e geração por IA)
- Tamanho: G

### T4-006 — Editor jurídico integrado, ajustes pontuais por IA e comparação de versões com autoria humano x IA
- Fase: 4 | Release de origem: R4 | Épico: EP-14 (Geração de minutas e editor jurídico com versões)
- Origem (US/REQ/BEY/outros): US-14-02; BEY-22
- Módulos: MOD-14 drafting | Regras RI tocadas: RI-01; RI-05
- Dependências: T4-005
- Critérios de aceite:
  - Origem US-14-02: Como PER-02, quero editar no editor integrado, pedir ajustes pontuais à IA e comparar versões, para refinar.
    - DADO duas versões, QUANDO comparo, ENTÃO vejo diferenças e autoria humano x IA por trecho (BEY-22). (copiado de US-14-02)
- Testes obrigatórios: QLT-TST-034; QLT-AI-017; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-005; EP-DRF-007; EP-DRF-008; EP-DRF-009; EP-DRF-014
- Impacto de migração: sim (draft_version_events)
- Efeitos externos e custo por unidade: IA (ajustes pontuais) | custo: VERIFICAR: tokens por ajuste (medir)
- Front/Figma: SCR-206 (TLA-ADV-006); DSC-047; CMP-015; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: sim (draft_version_events); ADR: ADR-012); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T4-007 — Rejeitar minuta e pedir nova geração com novos parâmetros
- Fase: 4 | Release de origem: R4 | Épico: EP-14 (Geração de minutas e editor jurídico com versões)
- Origem (US/REQ/BEY/outros): US-14-03
- Módulos: MOD-14 drafting | Regras RI tocadas: RI-01
- Dependências: T4-005
- Critérios de aceite:
  - Origem US-14-03: Como PER-02, quero rejeitar a minuta e pedir nova geração com novos parâmetros, para controle (SPEC §3.3).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-14-03)
- Testes obrigatórios: QLT-TST-034; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-004; EP-APR-002; EP-APR-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA | custo: ver T4 geração
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-14-03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-012); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-008 — Origem de cada fato na minuta (clique para a fonte)
- Fase: 4 | Release de origem: R4 | Épico: EP-14 (Geração de minutas e editor jurídico com versões); EP-11 (Visualizador de evidência e conferência)
- Origem (US/REQ/BEY/outros): US-14-04; REQ-RAS-002
- Módulos: MOD-14 drafting; MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T4-005, T3-017
- Critérios de aceite:
  - Origem US-14-04: Como PER-02, quero ver, na minuta, de onde veio cada fato (clique para a fonte), para conferência.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-14-04)
- Testes obrigatórios: QLT-GOV-002; ARQ-CI-015
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-012; EP-AIX-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-012; CMP-001; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-14-04)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-009 — IA sem botões de aprovar/assinar/protocolar; geração automática termina em "em revisão"
- Fase: 4 | Release de origem: R4 | Épico: EP-14 (Geração de minutas e editor jurídico com versões)
- Origem (US/REQ/BEY/outros): US-14-05; REQ-GOV-001; ADR-009; ADR-023
- Módulos: MOD-14 drafting; MOD-15 approvals | Regras RI tocadas: RI-01
- Dependências: T4-005, T4-010
- Critérios de aceite:
  - Origem US-14-05: Como PER-02, quero que a IA **não** tenha botões de aprovar, assinar ou protocolar, e que nenhum fluxo automatizado o faça (RI-01).
    - DADO uma geração automática, QUANDO conclui, ENTÃO o estado é "em revisão" e nunca "aprovada". (copiado de US-14-05)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-016; QLT-GOV-001; QLT-TST-036
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-004; EP-DRF-010
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009; ADR-023); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-010 — Aprovação de minuta registrando usuário, data/hora e versão selada (id e hash); IA que tenta aprovar falha e é registrada
- Fase: 4 | Release de origem: R4 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-03; REQ-GOV-001; REQ-GOV-002; PEND-B01
- Módulos: MOD-15 approvals; MOD-14 drafting; MOD-03 audit | Regras RI tocadas: RI-01; RI-03; RI-05
- Dependências: T4-005, T2-010, T0-017
- Critérios de aceite:
  - Origem US-15-03: Como PER-02, quero aprovar minuta registrando usuário, data/hora e versão, para liberar exportação.
    - DADO minuta em revisão, QUANDO aprovo, ENTÃO a versão exata é selada (id e hash) e o evento é imutável (REQ-GOV-002). (copiado de US-15-03)
    - DADO que a IA tenta aprovar por API/serviço, QUANDO ocorre, ENTÃO falha e é registrada (REQ-GOV-001, MET-G-03). (copiado de US-15-03)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; ARQ-CI-013; QLT-GOV-001; QLT-GOV-003; QLT-TST-036; QLT-TST-035
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-010; EP-DRF-011; EP-APR-001; EP-APR-002; EP-APR-003; EP-APR-004
- Impacto de migração: sim (approvals; estados de draft_versions)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-205 (minutas; TLA-ADV-005); DSC-029; DSC-030; CMP-009; CMP-021; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: definição operacional de "idêntico" entre versão aprovada e arquivo exportado (PEND-B01)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (approvals; estados de draft_versions); ADR: ADR-009; ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir em selagem da versão e aprovação)
- Tamanho: G

### T4-011 — Exportação .pdf e .docx somente da última versão aprovada, com referência verificável; negada se não aprovada ou editada após aprovação
- Fase: 4 | Release de origem: R4 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-04; REQ-GOV-003; REQ-GOV-004; PEND-B01; RI-03
- Módulos: MOD-16 export; MOD-15 approvals | Regras RI tocadas: RI-03; RI-05
- Dependências: T4-010, T0-030
- Critérios de aceite:
  - Origem US-15-04: Como PER-02, quero exportar .pdf e .docx somente da versão aprovada, para uso externo.
    - DADO versão aprovada V3, QUANDO exporto, ENTÃO o arquivo corresponde a V3 e carrega referência a ela (REQ-GOV-003). (copiado de US-15-04)
    - DADO minuta não aprovada ou editada após a aprovação, QUANDO tento exportar, ENTÃO a exportação é negada (MET-G-02). (copiado de US-15-04)
- Testes obrigatórios: ARQ-CI-013; QLT-GOV-003; QLT-ISO-015; QLT-TST-053; QLT-TST-035; QLT-TST-034
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-APR-005; EP-APR-006; EP-APR-007
- Impacto de migração: sim (exports, draft_version_artifacts)
- Efeitos externos e custo por unidade: renderização DOCX/PDF (worker) | custo: VERIFICAR: custo de renderização
- Front/Figma: SCR-215 (TLA-ADV-015); DSC-027; CMP-011; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: BLOQUEADO para definição de "idêntico": PEND-B01 (hash do conteúdo canônico x do arquivo; PDF e .docx renderizados)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 atendido (migração: sim (exports, draft_version_artifacts); ADR: ADR-009; ADR-012); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-02); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir em snapshot selado, render e concessão de download)
- Tamanho: G

### T4-012 — Política de aprovação configurável: níveis, quatro olhos e quem aprova o quê
- Fase: 4 | Release de origem: R4 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-05; REQ-GOV-005; REQ-GOV-007; BEY-09
- Módulos: MOD-15 approvals; MOD-02 authz | Regras RI tocadas: RI-01
- Dependências: T4-010, T2-013
- Critérios de aceite:
  - Origem US-15-05: Como PER-01, quero política de aprovação configurável (níveis, quatro olhos, quem pode aprovar o quê), para adequar ao escritório (REQ-GOV-005/007).
    - DADO "quatro olhos" ativo, QUANDO o editor tenta aprovar a própria minuta, ENTÃO a ação é negada. (copiado de US-15-05)
- Testes obrigatórios: QLT-GOV-001; ARQ-CI-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TEN-003; EP-TEN-004; EP-APR-001
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-013 — Fila de aprovações de minutas (prioridade, caso, origem, idade e achados)
- Fase: 4 | Release de origem: R4 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-01
- Módulos: MOD-15 approvals | Regras RI tocadas: RI-01
- Dependências: T4-010, T2-011
- Critérios de aceite:
  - Origem US-15-01: Como PER-02, quero uma fila de aprovações (documentos recebidos e minutas), para tratar tudo em um lugar.
    - DADO itens pendentes, QUANDO abro a fila, ENTÃO vejo prioridade, caso, origem e idade; itens com revisor/triagem mostram achados. (copiado de US-15-01)
- Testes obrigatórios: QLT-GOV-001; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-APR-001..004; VERIFICAR: fila agregada (doc 10 SCR-205)
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-205; DSC-056; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (fila agregada VERIFICAR); DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-014 — Rejeição de minuta com motivo e histórico
- Fase: 4 | Release de origem: R4 | Épico: EP-15 (Aprovação, governança e exportação controlada)
- Origem (US/REQ/BEY/outros): US-15-07
- Módulos: MOD-15 approvals | Regras RI tocadas: RI-05
- Dependências: T4-010
- Critérios de aceite:
  - Origem US-15-07: Como PER-02, quero rejeitar com motivo e histórico, para registro (SPEC §3.3).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-15-07)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-APR-002; EP-APR-003; EP-APR-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-15-07)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-015 — Registro manual de protocolo externo (número, data, comprovante) fechando o ciclo sem a Plataforma protocolar
- Fase: 4 | Release de origem: R4 (EP-04 evolui) | Épico: EP-04 (Casos/processos e workspace único)
- Origem (US/REQ/BEY/outros): US-04-04; REQ-GOV-006; PEND-B02
- Módulos: MOD-06 cases; MOD-08 documents | Regras RI tocadas: RI-01
- Dependências: T4-011
- Critérios de aceite:
  - Origem US-04-04: Como PER-02, quero registrar que uma peça foi protocolada externamente (número, data, comprovante), para fechar o ciclo sem a Plataforma protocolar (REQ-GOV-006).
    - DADO minuta aprovada e exportada, QUANDO registro o protocolo, ENTÃO o estado do caso muda e o comprovante é arquivado com versão imutável. (copiado de US-04-04)
- Testes obrigatórios: ARQ-CI-016; QLT-GOV-001; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-008
- Impacto de migração: sim (case_stage_events; comprovante em document_versions)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: A Plataforma não protocola: nenhuma rota de protocolo (ARQ-CI-016); peticionamento integrado depende de ADR e parecer (PEND-B02)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (case_stage_events; comprovante em document_versions); ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-016 — Relatório de auditoria e de conformidade técnica incluindo exportações (evolução do US-02-03)
- Fase: 4 | Release de origem: R4 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): US-02-03; BEY-02
- Módulos: MOD-03 audit; MOD-16 export | Regras RI tocadas: RI-05; RI-01
- Dependências: T1-029, T4-011
- Critérios de aceite:
  - Origem US-02-03: Como PER-01, quero exportar um relatório de auditoria do caso e um relatório de conformidade técnica (trava de IA testada em CI), para apresentar a cliente ou fiscalização.
    - DADO um caso, QUANDO exporto o relatório, ENTÃO ele traz eventos, versões aprovadas (hash) e a lista de tentativas negadas de principal de IA; o próprio export é registrado. (copiado de US-02-03)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-012; QLT-GOV-001; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-005; EP-AUD-006; EP-APR-006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-109 (exportação e verificação; W4); SCR-215; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-010); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T4-017 — Conversão de modelos em lote com relatório de fidelidade
- Fase: 4 | Release de origem: R4 | Épico: EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-21-03; QLT-TST-052
- Módulos: MOD-25 onboarding; MOD-13 templates | Regras RI tocadas: RI-03
- Dependências: T4-002, T2-023
- Critérios de aceite:
  - Origem US-21-03: (R4) Como PER-07, quero converter modelos em lote com relatório de fidelidade (liga a EP-13).
    - DADO 30 modelos, QUANDO converto, ENTÃO cada um tem status e divergências. (copiado de US-21-03)
- Testes obrigatórios: QLT-TST-011; QLT-TST-052
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-116 (v2); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-09); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T4-018 — Importação de carteira ativa (planilha/exportação) com validação, relatório de rejeições e lote desfazível
- Fase: 4 | Release de origem: R4 | Épico: EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-21-04; PAR-14; ENV-008
- Módulos: MOD-25 onboarding; MOD-05 clients; MOD-06 cases | Regras RI tocadas: RI-07
- Dependências: T2-023, T1-001, T1-004
- Critérios de aceite:
  - Origem US-21-04: (R4) Como PER-07, quero importar carteira ativa (planilha/exportação de outro sistema) com validação e relatório de rejeições (PAR-14; reclamações de importação em concorrentes [T, títulos]).
    - DADO arquivo com erros, QUANDO importo, ENTÃO linhas válidas entram, inválidas vão a relatório, nada é sobrescrito sem confirmação, e o lote é desfazível enquanto sem edição posterior. (copiado de US-21-04)
- Testes obrigatórios: QLT-TST-003; ARQ-CI-004; QLT-IDP-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Importação real só em produção sob o tenant do cliente (ENV-008); dados sintéticos em teste
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T4-019 — Design system Figma, onda W4: DSC-027, 029 (minuta), 047, casca do editor; recibo com hash e banner de versão
- Fase: 4 | Release de origem: R4 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W4)
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: T3-026
- Critérios de aceite:
  - critério ausente: VERIFICAR: gate de saída do design em doc 10 §5.4 (recibo com hash e banner de versão; fidelidade do .docx no editor; EXP-007 concluído)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-027; DSC-029; DSC-047; CMP-009; CMP-011; CMP-015; CMP-021; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T4-020 — Telas W4: aba Minutas, fila de aprovações (minutas), editor e comparador, modelos (consulta e administração), exportações, auditoria (exportação e verificação)
- Fase: 4 | Release de origem: R4 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento); EP-14 (Geração de minutas e editor jurídico com versões); EP-15 (Aprovação, governança e exportação controlada); EP-02 (Auditoria imutável e prova de integridade); EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-203.6, SCR-205, SCR-206, SCR-207, SCR-111, SCR-215, SCR-109, SCR-116
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T4-019, T4-001, T4-006, T4-010, T4-011, T4-016
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DRF-001..014; EP-APR-001..007; EP-TPL-001..006; EP-AUD-001..006
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADV-005; TLA-ADV-006; TLA-ADV-007; TLA-ADV-015; TLA-ADM-009; TLA-ADM-011; TLA-ADM-016; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G

### T4-021 — E2E do vertical slice completo (QLT-TST-007): solicitação, triagem citada, minuta, revisão, aprovação e exportação só da aprovada
- Fase: 4 | Release de origem: R4 | Épico: —
- Origem (US/REQ/BEY/outros): QLT-TST-007; QLT-TST-031; QLT-TST-034; QLT-TST-035; QLT-TST-036
- Módulos: — (teste) | Regras RI tocadas: RI-01; RI-02; RI-03; RI-05
- Dependências: T4-011, T4-009, T3-011
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; saída de R4: ciclo completo documento -> dado com fonte -> minuta -> aprovação -> exportação (doc 02 §7)
- Testes obrigatórios: QLT-TST-007; QLT-TST-034; QLT-TST-035; QLT-TST-036; QLT-GOV-001; QLT-GOV-002; QLT-GOV-003; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-02; MET-G-03; MET-G-09); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M


## Fase 5 — Gestão, revisão, financeiro, portabilidade

- Origem (CLAUDE.md §6): R5 + R6: EP-16, EP-17 (completo), EP-18, EP-05 (v2), EP-19 (completo), EP-20 (billing), EP-32, EP-33, EP-30, EP-22 (painel).
- Gate de saída (CLAUDE.md §6): Índice completo; revisor assistivo com decisão registrada; honorários só após parecer (VER-044); exportação de portabilidade.
- Spikes: Nenhum spike no doc 03 §15 para esta fase.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 5 (29 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T5-001 | Revisor assistivo: divergências com anexos e campos vazios, com link para trecho da minuta e documento+página | US-16-01 | M | T4-005, T3-018 |
| T5-002 | Estado de cada achado (aceito/descartado com justificativa) | US-16-02 | P | T5-001 |
| T5-003 | Resultado do revisor no registro de aprovação sem bloquear nem substituir a decisão humana | US-16-03 | P | T5-002, T4-010 |
| T5-004 | Evolução de EP-10 e EP-12 em R5 (escopo não detalhado no doc 02) | doc 02 §7 R5 ("EP-10 (evolução), EP-12 (evolução)") | P | T3-011, T3-021 |
| T5-005 | Tempo médio de permanência por etapa para achar gargalos | US-05-04 | P | T1-010 |
| T5-006 | IA sugere fluxo e checklist ao classificar o caso, com confirmação obrigatória do advogado | US-05-03 | P | T3-010, T1-010 |
| T5-007 | Checklists documentais que aprendem com o escritório | BEY-19 | M | T5-006 |
| T5-008 | Configurar pesos e etapas do Índice por fluxo | US-17-02 | M | T2-015, T1-010 |
| T5-009 | Indicadores administrativos com filtros combinados respeitando o papel (processos ativos, sem responsável, atrasos, minutas aguardando, volume por advogado, tempo entre etapas) | US-17-03 | M | T1-005, T1-009, T5-005, T2-015 |
| T5-010 | Transparência dos indicadores: descrição do que é medido, sem avaliação individual de qualidade | US-17-05 | P | T5-009 |
| T5-011 | Dashboard geral por papel (sócio: consolidado; associado: minha carteira) | US-18-01 | M | T5-009 |
| T5-012 | Relatórios exportáveis (produtividade, gargalos, solicitações, aprovações) com exportação auditada | US-18-02 | M | T5-011 |
| T5-013 | Relatórios financeiros e de rentabilidade | US-18-03 | P | T5-014 |
| T5-014 | Cobrança por Pix/boleto via provedor com conciliação e alerta de falha | US-19-02 | M | T1-023 |
| T5-015 | Despesas, comissões/repasses e inadimplência por cliente com lembrete sujeito a consentimento e aprovação | US-19-03 | M | T5-014, T2-018 |
| T5-016 | Assinatura, faturas, troca de plano e pacotes adicionais sem apagar dados | US-20-03 | M | T3-003, T3-004 |
| T5-017 | Exportação total do tenant em formato aberto documentado com integridade verificável (portabilidade) | US-32-01 | G | T0-018, T1-019, T4-011 |
| T5-018 | Cancelamento sem fricção com data de encerramento de cobrança e período de exportação | US-32-02 | P | T5-016, T5-017 |
| T5-019 | Políticas de retenção e eliminação por categoria com certificação de eliminação | US-32-03 | M | T2-028 |
| T5-020 | Briefing semanal da carteira (pronto, parado, atrasado, em risco), rastreável ao caso e sem juízo de mérito | US-33-01 | M | T5-009, T2-015 |
| T5-021 | Radar de gargalos e sugestão de redistribuição a ser decidida por humano | US-33-02 | M | T5-020, T1-007 |
| T5-022 | PWA do advogado: carteira, prazos, aprovações e citações no celular com mesma autenticação e painel de conferência | US-30-01 | M | T4-010, T3-018 |
| T5-023 | Notificações push de prazos e aprovações | US-30-02 | P | T5-022, T1-026 |
| T5-024 | Painel de conformidade da política de IA (cobertura de termo, uso fora da política, conferência de fontes) | US-22-06 | M | T3-025, T2-027 |
| T5-025 | Solicitações de titulares: fila e execução completas (evolução do mínimo da Fase 2) | US-22-04 | M | T2-028, T5-019 |
| T5-026 | Verificação externa do log de auditoria (âncora externa) | doc 02 §7 R6 ("EP-02 (verificação externa)") | M | T0-018 |
| T5-027 | Console de incidentes e comunicação de indisponibilidade | US-31-03 | P | T3-006 |
| T5-028 | Design system Figma, ondas W5 e W6: DSC-035, 046, 055; variante Mobile do TeamShell e DataTable em cartões; paleta de gráficos validada | doc 10 §5.4 (W5, W6) | M | T4-019 |
| T5-029 | Telas W5/W6: revisor assistivo, Índice e dashboard completos, financeiro, portabilidade, carteira, billing, privacidade, cobranças do cliente, faturamento da plataforma | doc 10 §5.2: SCR-214, SCR-108, SCR-101, SCR-151, SCR-253, SCR-153, SCR | G | T5-028, T5-001, T5-009, T5-014, T5-017, T5-020, T5-016 |

### T5-001 — Revisor assistivo: divergências com anexos e campos vazios, com link para trecho da minuta e documento+página
- Fase: 5 | Release de origem: R5 | Épico: EP-16 (Revisor jurídico assistivo)
- Origem (US/REQ/BEY/outros): US-16-01; BEY-04; BEY-16; REQ-RAS-001
- Módulos: MOD-12 review | Regras RI tocadas: RI-01; RI-02
- Dependências: T4-005, T3-018
- Critérios de aceite:
  - Origem US-16-01: Como PER-02, quero rodar o revisor antes de aprovar, para reduzir erros.
    - DADO minuta com valor diferente do contrato anexo, QUANDO o revisor roda, ENTÃO aponta divergência com links para trecho da minuta e documento+página. (copiado de US-16-01)
    - DADO campo variável vazio, QUANDO roda, ENTÃO aponta o campo. (copiado de US-16-01)
- Testes obrigatórios: QLT-AI-016; QLT-GOV-001; QLT-GOV-002; QLT-AI-020
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-006; EP-AIX-007
- Impacto de migração: sim (review_findings)
- Efeitos externos e custo por unidade: IA (revisão crítica) | custo: VERIFICAR: tokens por revisão (medir)
- Front/Figma: SCR-214 (TLA-ADV-014); DSC-046; DSC-035; CMP-018; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: sim (review_findings); ADR: ADR-023; ADR-011); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-002 — Estado de cada achado (aceito/descartado com justificativa)
- Fase: 5 | Release de origem: R5 | Épico: EP-16 (Revisor jurídico assistivo)
- Origem (US/REQ/BEY/outros): US-16-02
- Módulos: MOD-12 review | Regras RI tocadas: RI-05
- Dependências: T5-001
- Critérios de aceite:
  - Origem US-16-02: Como PER-02, quero que cada achado tenha estado (aceito/descartado com justificativa), para registro.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-16-02)
- Testes obrigatórios: QLT-GOV-005; QLT-AI-016
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-008
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-16-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-011); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-003 — Resultado do revisor no registro de aprovação sem bloquear nem substituir a decisão humana
- Fase: 5 | Release de origem: R5 | Épico: EP-16 (Revisor jurídico assistivo)
- Origem (US/REQ/BEY/outros): US-16-03; REQ-GOV-002
- Módulos: MOD-12 review; MOD-15 approvals | Regras RI tocadas: RI-01; RI-05
- Dependências: T5-002, T4-010
- Critérios de aceite:
  - Origem US-16-03: Como PER-01, quero que o resultado do revisor conste no registro de aprovação, **sem bloquear nem substituir a decisão humana**, para evidenciar supervisão.
    - DADO revisor com achados abertos, QUANDO o advogado aprova, ENTÃO o registro guarda achados e decisões; a aprovação não depende do revisor. (copiado de US-16-03)
- Testes obrigatórios: QLT-GOV-001; QLT-GOV-005; QLT-GOV-007
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-APR-001; EP-APR-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Atenção: EP-APR-001 exige que achados críticos estejam tratados conforme política (doc 05 §11.16); conferir com US-16-03 ("a aprovação não depende do revisor"): VERIFICAR conflito
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-009); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-004 — Evolução de EP-10 e EP-12 em R5 (escopo não detalhado no doc 02)
- Fase: 5 | Release de origem: R5 | Épico: EP-10 (Triagem IA com fonte (OCR, classificação, extração)); EP-12 (Resumo processual e dossiê com linha do tempo)
- Origem (US/REQ/BEY/outros): doc 02 §7 R5 ("EP-10 (evolução), EP-12 (evolução)")
- Módulos: MOD-11 extraction | Regras RI tocadas: RI-02
- Dependências: T3-011, T3-021
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 §7 cita evolução de EP-10 e EP-12 em R5 sem história nem critério
- Testes obrigatórios: QLT-AI-013; QLT-AI-015
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: escopo a definir com a fundadora (candidatos nas histórias sem release explícito do doc 02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-005 — Tempo médio de permanência por etapa para achar gargalos
- Fase: 5 | Release de origem: R5 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): US-05-04
- Módulos: MOD-07 flows; MOD-22 insights | Regras RI tocadas: RI-06
- Dependências: T1-010
- Critérios de aceite:
  - Origem US-05-04: (R5) Como PER-06, quero medir o tempo médio de permanência por etapa, para achar gargalos (alimenta EP-17).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-05-04)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-IND-001; EP-IND-002
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-05-04)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-006 — IA sugere fluxo e checklist ao classificar o caso, com confirmação obrigatória do advogado
- Fase: 5 | Release de origem: VERIFICAR (US-05-03 sem release explícito) | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): US-05-03; REQ-GOV-001
- Módulos: MOD-07 flows; MOD-11 extraction | Regras RI tocadas: RI-01
- Dependências: T3-010, T1-010
- Critérios de aceite:
  - Origem US-05-03: Como PER-02, quero que a IA sugira o fluxo e checklist ao classificar o caso (D.1), para ganhar tempo, **com confirmação obrigatória do advogado**.
    - DADO sugestão com confiança X, QUANDO o advogado não confirma, ENTÃO o fluxo não é aplicado (RI-01). (copiado de US-05-03)
- Testes obrigatórios: QLT-GOV-001; QLT-AI-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-006; EP-CAS-007
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA (reuso da classificação) | custo: ver T3 classificação
- Pendências/VERIFICAR: Alocada à Fase 5 (EP-05 v2) por depender da classificação da Fase 3: VERIFICAR com a fundadora
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-023); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-007 — Checklists documentais que aprendem com o escritório
- Fase: 5 | Release de origem: R5 | Épico: EP-05 (Tarefas e fluxos jurídicos configuráveis)
- Origem (US/REQ/BEY/outros): BEY-19
- Módulos: MOD-07 flows; MOD-11 extraction | Regras RI tocadas: RI-06
- Dependências: T5-006
- Critérios de aceite:
  - critério ausente: VERIFICAR: BEY-19 não traz critério no doc 02 §10 ("Não encontrado" em concorrentes; release R5)
- Testes obrigatórios: QLT-AI-010
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: IA | custo: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-008 — Configurar pesos e etapas do Índice por fluxo
- Fase: 5 | Release de origem: R5 | Épico: EP-17 (Equipe, indicadores e Índice de Preparação)
- Origem (US/REQ/BEY/outros): US-17-02
- Módulos: MOD-21 readiness; MOD-07 flows | Regras RI tocadas: RI-06
- Dependências: T2-015, T1-010
- Critérios de aceite:
  - Origem US-17-02: Como PER-06, quero configurar pesos/etapas do índice por fluxo, para refletir o escritório. *(Regra de cálculo da SPEC não definida: PEND-B06.)*
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-17-02)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: sim (fórmula versionada; VERIFICAR)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: regra de cálculo (PEND-B06)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 atendido (migração: sim (fórmula versionada; VERIFICAR); ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-009 — Indicadores administrativos com filtros combinados respeitando o papel (processos ativos, sem responsável, atrasos, minutas aguardando, volume por advogado, tempo entre etapas)
- Fase: 5 | Release de origem: R5 | Épico: EP-17 (Equipe, indicadores e Índice de Preparação)
- Origem (US/REQ/BEY/outros): US-17-03
- Módulos: MOD-22 insights | Regras RI tocadas: RI-06; RI-07
- Dependências: T1-005, T1-009, T5-005, T2-015
- Critérios de aceite:
  - Origem US-17-03: Como PER-06, quero indicadores: processos ativos/novos, sem responsável, aguardando documentos, em análise, minutas aguardando aprovação, tarefas atrasadas por responsável, solicitações próximas do vencimento, volume por advogado e tempo médio entre etapas (SPEC Módulo A), com filtros por status, advogado, especialidade, cliente e nível de preparação.
    - DADO filtros combinados, QUANDO aplico, ENTÃO números e lista batem com os registros permitidos ao meu papel. (copiado de US-17-03)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-002; QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-IND-001; EP-IND-002; EP-IND-003; EP-IND-004; EP-CAS-013
- Impacto de migração: sim (kpi_snapshots; views security_invoker)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-108 (completo); SCR-101 (completo); DSC-055; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (kpi_snapshots; views security_invoker); ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-12); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-010 — Transparência dos indicadores: descrição do que é medido, sem avaliação individual de qualidade
- Fase: 5 | Release de origem: R5 | Épico: EP-17 (Equipe, indicadores e Índice de Preparação)
- Origem (US/REQ/BEY/outros): US-17-05
- Módulos: MOD-22 insights | Regras RI tocadas: RI-06
- Dependências: T5-009
- Critérios de aceite:
  - Origem US-17-05: Como PER-06, quero que indicadores nunca sejam tratados como avaliação individual de qualidade sem transparência (RSK de vigilância), com descrição do que é medido, para a equipe saber.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-17-05)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-IND-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-17-05); DEC-DS-007 (política de exibição individual) pendente
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-011 — Dashboard geral por papel (sócio: consolidado; associado: minha carteira)
- Fase: 5 | Release de origem: R5 | Épico: EP-18 (Relatórios e dashboards de gestão)
- Origem (US/REQ/BEY/outros): US-18-01
- Módulos: MOD-22 insights | Regras RI tocadas: RI-07
- Dependências: T5-009
- Critérios de aceite:
  - Origem US-18-01: Como PER-01, quero dashboard geral com carteiras, alertas prioritários e status.
    - DADO papel de sócio, QUANDO abro, ENTÃO vejo consolidado do tenant em tempo quase real; (copiado de US-18-01)
    - DADO papel de associado, ENTÃO só minha carteira. (copiado de US-18-01)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-IND-003; EP-IND-004
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-101 (TLA-ADM-001); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-019); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-012 — Relatórios exportáveis (produtividade, gargalos, solicitações, aprovações) com exportação auditada
- Fase: 5 | Release de origem: R5 | Épico: EP-18 (Relatórios e dashboards de gestão)
- Origem (US/REQ/BEY/outros): US-18-02
- Módulos: MOD-22 insights; MOD-03 audit | Regras RI tocadas: RI-05; RI-07
- Dependências: T5-011
- Critérios de aceite:
  - Origem US-18-02: Como PER-06, quero relatórios exportáveis (produtividade, gargalos, solicitações, aprovações).
    - DADO relatório exportado, QUANDO gerado, ENTÃO a exportação é auditada e respeita permissões. (copiado de US-18-02)
- Testes obrigatórios: ARQ-CI-012; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR: exportação de relatórios (doc 05 §11.21 não a lista)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-013 — Relatórios financeiros e de rentabilidade
- Fase: 5 | Release de origem: R6 | Épico: EP-18 (Relatórios e dashboards de gestão)
- Origem (US/REQ/BEY/outros): US-18-03
- Módulos: VERIFICAR (ver financeiro) | Regras RI tocadas: nenhuma
- Dependências: T5-014
- Critérios de aceite:
  - Origem US-18-03: (R6) Como PER-01, quero relatórios financeiros e de rentabilidade (liga a EP-19).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-18-03)
- Testes obrigatórios: ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-FIN-007; EP-FIN-008
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-18-03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-003); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-014 — Cobrança por Pix/boleto via provedor com conciliação e alerta de falha
- Fase: 5 | Release de origem: R6 | Épico: EP-19 (Financeiro e honorários)
- Origem (US/REQ/BEY/outros): US-19-02; REQ-PAG-010; REQ-PAG-012; VER-044; PEND-B07
- Módulos: VERIFICAR (financeiro sem MOD) | Regras RI tocadas: RI-05
- Dependências: T1-023
- Critérios de aceite:
  - Origem US-19-02: (R6) Como PER-04, quero cobrança por Pix/boleto via provedor, com conciliação.
    - DADO cobrança emitida, QUANDO o provedor confirma, ENTÃO a parcela baixa; falha gera alerta. *(Provedor e regras: PEND-B07.)* (copiado de US-19-02)
- Testes obrigatórios: QLT-IDP-001; QLT-IDP-003; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-FIN-006; EP-FIN-007; EP-FIN-009
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: provedor de cobrança (VERIFICAR; conta própria do escritório, REQ-PAG-010) | custo: VERIFICAR (taxa do provedor)
- Pendências/VERIFICAR: BLOQUEADO: provedor e regras (PEND-B07); parecer sobre honorários, conta e movimentação de valores (VER-044) antes de qualquer código
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (provedor e parecer jurídico VERIFICAR); DOR-010 atendido
- Tamanho: M

### T5-015 — Despesas, comissões/repasses e inadimplência por cliente com lembrete sujeito a consentimento e aprovação
- Fase: 5 | Release de origem: R6 | Épico: EP-19 (Financeiro e honorários)
- Origem (US/REQ/BEY/outros): US-19-03; REQ-PAG-012; VER-044
- Módulos: VERIFICAR (financeiro sem MOD) | Regras RI tocadas: RI-01
- Dependências: T5-014, T2-018
- Critérios de aceite:
  - Origem US-19-03: (R6) Como PER-01, quero despesas, comissões/repasses e inadimplência por cliente.
    - DADO parcela vencida, QUANDO a varredura roda, ENTÃO sinaliza inadimplência e sugere lembrete **sujeito a consentimento e aprovação**. (copiado de US-19-03)
- Testes obrigatórios: QLT-GOV-008; QLT-IDP-010
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-FIN-007; EP-FIN-008; EP-FIN-009
- Impacto de migração: sim (expenses)
- Efeitos externos e custo por unidade: WhatsApp (lembrete) | custo: ver T2 WhatsApp
- Front/Figma: SCR-151 (W6); SCR-253 (W6); SCR-311 (TLA-CLI-011); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: BLOQUEADO: parecer (VER-044)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: sim (expenses); ADR: ADR-008); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-016 — Assinatura, faturas, troca de plano e pacotes adicionais sem apagar dados
- Fase: 5 | Release de origem: R6 | Épico: EP-20 (Administração do tenant, planos, billing e metering)
- Origem (US/REQ/BEY/outros): US-20-03
- Módulos: MOD-23 metering | Regras RI tocadas: nenhuma
- Dependências: T3-003, T3-004
- Critérios de aceite:
  - Origem US-20-03: (R6) Como PER-01, quero assinatura, faturas, troca de plano e pacotes adicionais.
    - DADO troca de plano, QUANDO confirmada, ENTÃO limites são aplicados sem apagar dados. (copiado de US-20-03)
- Testes obrigatórios: QLT-IDP-001; QLT-IDP-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-BIL-001; EP-BIL-003; EP-BIL-004; EP-BIL-005
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: provedor de cobrança da Plataforma (VERIFICAR) | custo: VERIFICAR
- Front/Figma: SCR-115 (W6); SCR-405; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: VERIFICAR: provedor de cobrança (OPEN-API; doc 05 §11.22)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (provedor VERIFICAR); DOR-010 atendido
- Tamanho: M

### T5-017 — Exportação total do tenant em formato aberto documentado com integridade verificável (portabilidade)
- Fase: 5 | Release de origem: R6 | Épico: EP-32 (Portabilidade, retenção e encerramento)
- Origem (US/REQ/BEY/outros): US-32-01; BEY-12
- Módulos: VERIFICAR (sem MOD no doc 03 §3.1) | Regras RI tocadas: RI-05; RI-07
- Dependências: T0-018, T1-019, T4-011
- Critérios de aceite:
  - Origem US-32-01: Como PER-01, quero exportar todos os dados do tenant (casos, documentos, versões, aprovações, trilha, citações) em formato aberto documentado.
    - DADO exportação, ENTÃO a integridade é verificável e o evento é auditado. (copiado de US-32-01)
- Testes obrigatórios: QLT-ISO-015; ARQ-CI-004; ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-153)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-153; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-14); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por categoria de dado)
- Tamanho: G

### T5-018 — Cancelamento sem fricção com data de encerramento de cobrança e período de exportação
- Fase: 5 | Release de origem: R6 | Épico: EP-32 (Portabilidade, retenção e encerramento)
- Origem (US/REQ/BEY/outros): US-32-02; BEY-12
- Módulos: MOD-23 metering; MOD-01 identity-tenancy | Regras RI tocadas: nenhuma
- Dependências: T5-016, T5-017
- Critérios de aceite:
  - Origem US-32-02: Como PER-01, quero cancelar sem fricção, com data clara de encerramento de cobrança e período de exportação (resposta às reclamações de cancelamento do mercado [T, títulos]).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-32-02)
- Testes obrigatórios: QLT-ISO-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-32-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-019 — Políticas de retenção e eliminação por categoria com certificação de eliminação
- Fase: 5 | Release de origem: R6 | Épico: EP-32 (Portabilidade, retenção e encerramento)
- Origem (US/REQ/BEY/outros): US-32-03; ADR-026; RSK-14; PEND-14 do doc 01
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T2-028
- Critérios de aceite:
  - Origem US-32-03: Como PER-08, quero políticas de retenção e eliminação por categoria, com certificação de eliminação (PEND-14 do doc 01).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-32-03)
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-016; EP-CAS-017
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-32-03); conflito audit imutável x eliminação (ADR-026; assessoria jurídica)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-020 — Briefing semanal da carteira (pronto, parado, atrasado, em risco), rastreável ao caso e sem juízo de mérito
- Fase: 5 | Release de origem: R6 | Épico: EP-33 (Inteligência de carteira (radar e briefing))
- Origem (US/REQ/BEY/outros): US-33-01; BEY-06
- Módulos: MOD-22 insights; MOD-21 readiness | Regras RI tocadas: RI-06
- Dependências: T5-009, T2-015
- Critérios de aceite:
  - Origem US-33-01: Como PER-01, quero um briefing semanal: o que está pronto, parado, atrasado e em risco.
    - DADO dados do Índice e tarefas, QUANDO gero o briefing, ENTÃO cada item é rastreável ao caso e **não contém avaliação de mérito**. (copiado de US-33-01)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-155)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-155; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-I-12); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-021 — Radar de gargalos e sugestão de redistribuição a ser decidida por humano
- Fase: 5 | Release de origem: R6 | Épico: EP-33 (Inteligência de carteira (radar e briefing))
- Origem (US/REQ/BEY/outros): US-33-02; BEY-06
- Módulos: MOD-22 insights; MOD-06 cases | Regras RI tocadas: RI-06
- Dependências: T5-020, T1-007
- Critérios de aceite:
  - Origem US-33-02: Como PER-06, quero radar de gargalos (casos sem movimentação, solicitações paradas, aprovações paradas) e sugestão de redistribuição **a ser decidida por humano**.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-33-02)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-33-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-022 — PWA do advogado: carteira, prazos, aprovações e citações no celular com mesma autenticação e painel de conferência
- Fase: 5 | Release de origem: R6 | Épico: EP-30 (Experiência mobile do advogado (PWA))
- Origem (US/REQ/BEY/outros): US-30-01; REQ-GOV-002
- Módulos: — (front) | Regras RI tocadas: RI-01
- Dependências: T4-010, T3-018
- Critérios de aceite:
  - Origem US-30-01: Como PER-02, quero consultar carteira, prazos, aprovações e abrir citações no celular.
    - DADO minuta, ENTÃO aprovar no celular exige a mesma autenticação e mostra o mesmo painel de conferência. (copiado de US-30-01)
- Testes obrigatórios: QLT-TST-014; QLT-TST-064; QLT-TST-065; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-CAS-001; EP-DLN-011; EP-APR-001; EP-AIX-003
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: variantes celular de SCR-201, SCR-205, SCR-208 (doc 10 W6); DSC-040 em lista de cartões; front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Teste do PWA em aparelhos reais (VER-049 do doc 09)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-006); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-023 — Notificações push de prazos e aprovações
- Fase: 5 | Release de origem: R6 | Épico: EP-30 (Experiência mobile do advogado (PWA))
- Origem (US/REQ/BEY/outros): US-30-02; PEND-B08
- Módulos: MOD-22 insights | Regras RI tocadas: RI-04
- Dependências: T5-022, T1-026
- Critérios de aceite:
  - Origem US-30-02: Notificações push de prazos e aprovações. *(Tecnologia: PEND-B08.)*
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-30-02)
- Testes obrigatórios: QLT-TST-065
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: tecnologia de notificações push (PEND-B08); critério ausente: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-024 — Painel de conformidade da política de IA (cobertura de termo, uso fora da política, conferência de fontes)
- Fase: 5 | Release de origem: R6 | Épico: EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): US-22-06; BEY-08
- Módulos: MOD-03 audit; MOD-22 insights | Regras RI tocadas: RI-05
- Dependências: T3-025, T2-027
- Critérios de aceite:
  - Origem US-22-06: (R6) Como PER-01, quero painel de conformidade da política de IA (cobertura de termo, uso fora da política, conferência de fontes) (BEY-08).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-22-06)
- Testes obrigatórios: QLT-GOV-007
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-22-06)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-025 — Solicitações de titulares: fila e execução completas (evolução do mínimo da Fase 2)
- Fase: 5 | Release de origem: R6 | Épico: EP-22 (Conformidade OAB/LGPD operacional); EP-32 (Portabilidade, retenção e encerramento)
- Origem (US/REQ/BEY/outros): US-22-04; SCR-118
- Módulos: MOD-03 audit; MOD-05 clients | Regras RI tocadas: RI-05
- Dependências: T2-028, T5-019
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 traz a US-22-04 (critério na Fase 2); o escopo do "completo" (W6) não é detalhado
- Testes obrigatórios: ARQ-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR: fila de pedidos de titulares (doc 10 SCR-118)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-118 (TLA-ADM-018; W6); SCR-312 (TLA-CLI-012); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-026 — Verificação externa do log de auditoria (âncora externa)
- Fase: 5 | Release de origem: R6 | Épico: EP-02 (Auditoria imutável e prova de integridade)
- Origem (US/REQ/BEY/outros): doc 02 §7 R6 ("EP-02 (verificação externa)"); US-02-03; PEND-B03; BEY-03
- Módulos: MOD-03 audit | Regras RI tocadas: RI-05
- Dependências: T0-018
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 cita "verificação externa do log" em R6 e PEND-B03; sem critério de aceite
- Testes obrigatórios: ARQ-CI-012; QLT-GOV-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AUD-003; EP-AUD-004
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: PEND-B03 (definição de "imutável" e verificação por terceiros)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-06); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-027 — Console de incidentes e comunicação de indisponibilidade
- Fase: 5 | Release de origem: R6 (EP-31 evolui) | Épico: EP-31 (Back-office do fornecedor (suporte consentido))
- Origem (US/REQ/BEY/outros): US-31-03
- Módulos: MOD-04 jobs | Regras RI tocadas: nenhuma
- Dependências: T3-006
- Critérios de aceite:
  - Origem US-31-03: Console de incidentes e comunicação de indisponibilidade.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-31-03)
- Testes obrigatórios: QLT-ISO-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-31-03); release não explícito
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T5-028 — Design system Figma, ondas W5 e W6: DSC-035, 046, 055; variante Mobile do TeamShell e DataTable em cartões; paleta de gráficos validada
- Fase: 5 | Release de origem: R5/R6 | Épico: —
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W5, W6)
- Módulos: — (design) | Regras RI tocadas: nenhuma
- Dependências: T4-019
- Critérios de aceite:
  - critério ausente: VERIFICAR: gates de saída do design em doc 10 §5.4 (W5: VER-DS-010 e DEC-DS-007; W6: teste do PWA em aparelhos reais)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-035; DSC-046; DSC-055; DSC-051 (Mobile); DSC-040 (cartões); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: PEND-V-08 (color/chart); DEC-DS-007 pendente
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T5-029 — Telas W5/W6: revisor assistivo, Índice e dashboard completos, financeiro, portabilidade, carteira, billing, privacidade, cobranças do cliente, faturamento da plataforma
- Fase: 5 | Release de origem: R5/R6 | Épico: EP-16 (Revisor jurídico assistivo); EP-17 (Equipe, indicadores e Índice de Preparação); EP-18 (Relatórios e dashboards de gestão); EP-19 (Financeiro e honorários); EP-20 (Administração do tenant, planos, billing e metering); EP-32 (Portabilidade, retenção e encerramento); EP-33 (Inteligência de carteira (radar e briefing)); EP-22 (Conformidade OAB/LGPD operacional)
- Origem (US/REQ/BEY/outros): doc 10 §5.2: SCR-214, SCR-108, SCR-101, SCR-151, SCR-253, SCR-153, SCR-155, SCR-115, SCR-118, SCR-311, SCR-312, SCR-405
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T5-028, T5-001, T5-009, T5-014, T5-017, T5-020, T5-016
- Critérios de aceite:
  - critério ausente: VERIFICAR: sem história de tela no doc 02
- Testes obrigatórios: QLT-TST-014; QLT-TST-005
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-006..008; EP-IND-001..004; EP-FIN-001..009; EP-BIL-001..005
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADV-014; TLA-ADM-008; TLA-ADM-001; TLA-ADM-015; TLA-ADM-018; TLA-CLI-011; TLA-CLI-012; TLA-OPS-005; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G


## Fase 6 — Tribunais, intimações, andamentos

- Origem (CLAUDE.md §6): R7: EP-23, EP-24, EP-08 (histórico), EP-09 (evolução), EP-06 (integração).
- Gate de saída (CLAUDE.md §6): Consulta ao CNJ respondida; termos de revenda do fornecedor lidos; candidato a prazo SEMPRE confirmado por humano; custo repassado por faixa.
- Spikes: Spike S-05 (viabilidade de intimações; doc 02 §7 R0) é precondição da decisão de captura; não é SPK do doc 03.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 6 (11 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T6-001 | Decisão de fonte de captura: consulta ao CNJ respondida e termos de revenda do fornecedor lidos | P-NEG-1 | P | T0-042 |
| T6-002 | Monitoramento por número de processo e por OAB/termos; andamento capturado entra como evento "importado" com fonte e data | US-23-01 | G | T6-001, T1-004, T0-020 |
| T6-003 | Intimação capturada gera prazo sugerido não confirmado e alerta de "confirmar" | US-23-02 | M | T6-002, T1-013, T3-024 |
| T6-004 | Saúde da captura (última sincronização, falhas, cobertura e limitações como segredo de justiça) | US-23-03 | P | T6-002 |
| T6-005 | Vínculo de andamento ao caso (automático com confirmação em ambiguidade; fila manual) | US-23-04 | P | T6-002 |
| T6-006 | Explicação de andamento em linguagem simples proposta por IA e aprovada pelo advogado antes do envio | US-24-01 | M | T6-002, T2-010, T2-018, T3-001 |
| T6-007 | Cliente recebe explicação informativa, sem estimativa de êxito, com aprovador e versão do texto no registro | US-24-02 | P | T6-006 |
| T6-008 | Histórico de comunicação e acompanhamento do caso em linguagem simples (portal) | US-08-08 | P | T6-007 |
| T6-009 | Evolução do WhatsApp (EP-09) em R7 | doc 02 §7 R7 ("EP-09 (evolução)") | P | T2-018 |
| T6-010 | Integração de fonte externa ao EP-06 (caixa de candidatos com origem de fonte externa) | doc 02 §7 R7 ("EP-06 (integração)") | P | T6-003 |
| T6-011 | Design e telas W7: candidatos com fonte externa, liberar andamento ao cliente e conteúdo liberado; textos revisados por jurídico | doc 10 §5.4 (W7) | M | T5-028, T6-003, T6-006 |

### T6-001 — Decisão de fonte de captura: consulta ao CNJ respondida e termos de revenda do fornecedor lidos
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos)
- Origem (US/REQ/BEY/outros): P-NEG-1; PEND-F-06; PEND-04 do doc 01; PEND-V-05
- Módulos: — (decisão) | Regras RI tocadas: nenhuma
- Dependências: T0-042
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 não descreve este ticket; origem CLAUDE.md §6 (gate da Fase 6: consulta ao CNJ respondida; termos de revenda do fornecedor lidos) e §3.1 (P-NEG-1)
- Testes obrigatórios: n/a
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: consulta ao CNJ e ao fornecedor (VERIFICAR)
- Pendências/VERIFICAR: BLOQUEADO: decisão da fundadora (PEND-F-06). Captura em etapas (P-NEG-1): manual + candidatos a prazo -> DJEN/fornecedor -> andamentos via fornecedor; DataJud público proibido para uso comercial (termos V1.2); DJEN sem API oficial lida: consultar CNJ
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo por unidade a medir; doc 08 §11); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-002 — Monitoramento por número de processo e por OAB/termos; andamento capturado entra como evento "importado" com fonte e data
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos)
- Origem (US/REQ/BEY/outros): US-23-01; RI-04
- Módulos: MOD-06 cases; MOD-17 deadlines; MOD-04 jobs | Regras RI tocadas: RI-04
- Dependências: T6-001, T1-004, T0-020
- Critérios de aceite:
  - Origem US-23-01: Como PER-02, quero cadastrar monitoramento por número de processo e por OAB/termos, para receber andamentos.
    - DADO andamento capturado, QUANDO chega, ENTÃO entra como evento "importado" no caso, com fonte e data da captura. (copiado de US-23-01)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004; QLT-IDP-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 05 §11 não traz endpoints de captura)
- Impacto de migração: sim (proceedings; VERIFICAR eventos importados)
- Efeitos externos e custo por unidade: fornecedor de captura (privado) ou fonte oficial (VERIFICAR) | custo: VERIFICAR: tabela do fornecedor por processo monitorado (P-NEG-2: margem cai de ~74% para ~54-70%; medir)
- Pendências/VERIFICAR: Captura em etapas (P-NEG-1): manual + candidatos a prazo -> DJEN/fornecedor -> andamentos via fornecedor; DataJud público proibido para uso comercial (termos V1.2); DJEN sem API oficial lida: consultar CNJ
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (endpoints VERIFICAR); DOR-006 atendido (migração: sim (proceedings; VERIFICAR eventos importados); ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 ausente (fornecedor/CNJ VERIFICAR); DOR-010 ausente (tamanho G: dividir por fonte de captura)
- Tamanho: G

### T6-003 — Intimação capturada gera prazo sugerido não confirmado e alerta de "confirmar"
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos)
- Origem (US/REQ/BEY/outros): US-23-02; REQ-PRZ-002; BEY-14; SCR-211 (W7)
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T6-002, T1-013, T3-024
- Critérios de aceite:
  - Origem US-23-02: Como PER-02, quero que intimações capturadas gerem **prazo sugerido não confirmado**, para confirmação humana.
    - DADO intimação com possível prazo, QUANDO capturada, ENTÃO cria sugestão e alerta de "confirmar"; nunca prazo confirmado (REQ-PRZ-002, MET-G-05). (copiado de US-23-02)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004; QLT-TST-037
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-008; EP-DLN-009; EP-DLN-010
- Impacto de migração: não
- Efeitos externos e custo por unidade: ver T6 captura | custo: ver T6 captura
- Front/Figma: SCR-211 (fonte externa; W7); DSC-049; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T6-004 — Saúde da captura (última sincronização, falhas, cobertura e limitações como segredo de justiça)
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos)
- Origem (US/REQ/BEY/outros): US-23-03
- Módulos: MOD-04 jobs; MOD-22 insights | Regras RI tocadas: RI-07
- Dependências: T6-002
- Critérios de aceite:
  - Origem US-23-03: Como PER-06, quero saber a saúde da captura (última sincronização, falhas, cobertura e limitações como segredo de justiça), para não confiar às cegas.
    - DADO falha de captura, QUANDO ocorre, ENTÃO alerta ao responsável e à Plataforma, com mensagem de limites. (copiado de US-23-03)
- Testes obrigatórios: QLT-ISO-012; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-005 — Vínculo de andamento ao caso (automático com confirmação em ambiguidade; fila manual)
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos)
- Origem (US/REQ/BEY/outros): US-23-04
- Módulos: MOD-06 cases | Regras RI tocadas: RI-07
- Dependências: T6-002
- Critérios de aceite:
  - Origem US-23-04: Como PER-02, quero vincular andamento ao caso (automática com confirmação em caso de ambiguidade).
    - DADO número ambíguo, ENTÃO fila de vinculação manual. (copiado de US-23-04)
- Testes obrigatórios: ARQ-CI-004; QLT-ISO-009
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-23-04 traz apenas parte)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-006 — Explicação de andamento em linguagem simples proposta por IA e aprovada pelo advogado antes do envio
- Fase: 6 | Release de origem: R7 | Épico: EP-24 (Tradução de andamentos ao cliente com aprovação)
- Origem (US/REQ/BEY/outros): US-24-01; BEY-15; REQ-IA-002; REQ-GOV-001
- Módulos: MOD-10 ai-gateway; MOD-15 approvals; MOD-20 portal | Regras RI tocadas: RI-01
- Dependências: T6-002, T2-010, T2-018, T3-001
- Critérios de aceite:
  - Origem US-24-01: Como PER-02, quero que a IA proponha explicação em linguagem simples de um andamento, que eu aprovo antes de enviar.
    - DADO texto proposto, QUANDO não aprovado, ENTÃO não é enviado ao cliente (REQ-IA-002, RI-01). (copiado de US-24-01)
- Testes obrigatórios: QLT-GOV-001; QLT-AI-018; QLT-TST-036
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-255)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: IA (texto) | custo: VERIFICAR: tokens por explicação
- Front/Figma: SCR-255 (tela nova; PAG-008); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (custo a medir); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T6-007 — Cliente recebe explicação informativa, sem estimativa de êxito, com aprovador e versão do texto no registro
- Fase: 6 | Release de origem: R7 | Épico: EP-24 (Tradução de andamentos ao cliente com aprovação)
- Origem (US/REQ/BEY/outros): US-24-02; REQ-IA-001; REQ-IA-002; RI-04 (nunca exibir prazo processual ao cliente como compromisso)
- Módulos: MOD-20 portal; MOD-19 comms | Regras RI tocadas: RI-01; RI-04
- Dependências: T6-006
- Critérios de aceite:
  - Origem US-24-02: Como PER-05, quero receber a explicação no portal/WhatsApp com aviso de que é informativa e sem estimativa de êxito.
    - DADO envio, ENTÃO consta aprovador e versão do texto no registro. (copiado de US-24-02)
- Testes obrigatórios: QLT-GOV-008; QLT-GOV-005; QLT-TST-038
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-007
- Impacto de migração: não
- Efeitos externos e custo por unidade: WhatsApp/portal | custo: ver T2 WhatsApp
- Front/Figma: SCR-307 (TLA-CLI-007; W7); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido; DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-023); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-008 — Histórico de comunicação e acompanhamento do caso em linguagem simples (portal)
- Fase: 6 | Release de origem: R6/R7 | Épico: EP-08 (Solicitação documental e Portal do cliente)
- Origem (US/REQ/BEY/outros): US-08-08
- Módulos: MOD-20 portal | Regras RI tocadas: RI-07
- Dependências: T6-007
- Critérios de aceite:
  - Origem US-08-08: (R6/R7) Como PER-05, quero histórico de comunicação e acompanhamento do caso em linguagem simples (liga a EP-24).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-08-08)
- Testes obrigatórios: QLT-TST-038; QLT-ISO-013
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-POR-002; EP-POR-007
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-08-08); release R6/R7 no doc 02
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-016); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-009 — Evolução do WhatsApp (EP-09) em R7
- Fase: 6 | Release de origem: R7 | Épico: EP-09 (WhatsApp oficial)
- Origem (US/REQ/BEY/outros): doc 02 §7 R7 ("EP-09 (evolução)")
- Módulos: MOD-19 comms | Regras RI tocadas: RI-01
- Dependências: T2-018
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 cita evolução de EP-09 em R7 sem história nem critério
- Testes obrigatórios: QLT-GOV-008
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: escopo a definir com a fundadora
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-010 — Integração de fonte externa ao EP-06 (caixa de candidatos com origem de fonte externa)
- Fase: 6 | Release de origem: R7 | Épico: EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): doc 02 §7 R7 ("EP-06 (integração)"); BEY-14; doc 10 W7
- Módulos: MOD-17 deadlines | Regras RI tocadas: RI-04
- Dependências: T6-003
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 cita "EP-06 (integração)" em R7 sem história; o critério correspondente é o do US-23-02 (ticket de intimação)
- Testes obrigatórios: ARQ-CI-014; QLT-GOV-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-008; EP-DLN-009; EP-DLN-010
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: DSC-049 (variantes com origem de fonte externa); MSG-050; MSG-051; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR-018); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-05); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T6-011 — Design e telas W7: candidatos com fonte externa, liberar andamento ao cliente e conteúdo liberado; textos revisados por jurídico
- Fase: 6 | Release de origem: R7 | Épico: EP-23 (Tribunais, intimações e andamentos); EP-24 (Tradução de andamentos ao cliente com aprovação); EP-08 (Solicitação documental e Portal do cliente); EP-06 (Prazos (internos/processuais) e agenda)
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W7); SCR-211; SCR-255; SCR-307
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T5-028, T6-003, T6-006
- Critérios de aceite:
  - critério ausente: VERIFICAR: gate do design em doc 10 §5.4 (textos revisados por jurídico; nunca exibir prazo processual ao cliente como compromisso)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-DLN-005; EP-DLN-007..010; EP-POR-007; VERIFICAR: SCR-255
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADV-011; TLA-CLI-007; DSC-049; front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (endpoint de SCR-255 VERIFICAR); DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M


## Fase 7 — Pesquisa, assinatura, playbooks, plataforma aberta e escala

- Origem (CLAUDE.md §6): R8 + R9: EP-25, EP-26, EP-34, EP-13 (evolução), EP-16 (evolução), EP-27, EP-35, EP-21 (self-service).
- Gate de saída (CLAUDE.md §6): Pesquisa só com fonte oficial verificável (MOD-24, ADR próprio); assinatura via provedor com parecer; API pública com chave escopada por tenant.
- Spikes: Nenhum spike no doc 03 §15. O MOD-24 exige ADR próprio e fonte oficial verificável.
- Declaração de conclusão da fase: da fundadora (CLAUDE.md §6). Não avançar com gate aberto.

### Índice da Fase 7 (16 tickets)

| ID | Título | Origem | Tam | Dependências |
|---|---|---|---|---|
| T7-001 | ADR próprio da pesquisa jurídica com fonte oficial verificável (MOD-24) | MOD-24 | P | — |
| T7-002 | Pesquisa de legislação e jurisprudência com cada referência apontando para fonte oficial verificável | US-25-01 | G | T7-001, T3-018 |
| T7-003 | Proibição de jurisprudência fictícia: citação sem verificação marcada "sem fonte" e apontada pelo revisor | US-25-02, US-16-04 | P | T7-002, T5-001 |
| T7-004 | Comparar entendimentos e salvar referências no caso com data de consulta, declarando que a conferência não atesta vigência | US-25-03 | P | T7-002 |
| T7-005 | Procuração/termo a partir de modelo homologado enviado para assinatura do cliente via provedor integrado | US-26-01 | M | T4-003, T2-005 |
| T7-006 | A IA não assina em nome do advogado: assinatura exige ação humana autenticada (e segundo fator se configurado) | US-26-02 | P | T7-005, T0-013 |
| T7-007 | Cláusulas e blocos padrão versionados e homologados; bloco não homologado não entra em minuta | US-34-01 | M | T4-003, T4-005 |
| T7-008 | Playbooks por área (documentos, perguntas ao cliente e etapas) | US-34-02 | P | T7-007 |
| T7-009 | Evolução de EP-13 em R8 (escopo não detalhado no doc 02) | doc 02 §7 R8 ("EP-13 (evolução)") | P | T4-003 |
| T7-010 | Credenciais de API por escopo e tenant, revogáveis com efeito imediato | US-27-01 | M | T0-011, T0-017 |
| T7-011 | MCP governado: leitura com citação, nenhuma aprovação/assinatura/protocolo, escrita só em rascunho, mesmas permissões e trilha | US-27-02 | G | T7-010, T4-011 |
| T7-012 | Webhooks de eventos com assinatura e retry | US-27-03 | M | T7-010, T0-020 |
| T7-013 | Unidades/filiais com carteiras e permissões próprias dentro do tenant | US-35-01 | G | T0-011, T0-016 |
| T7-014 | SSO, ERPs e infraestrutura dedicada sob demanda | US-35-02 | M | T7-013 |
| T7-015 | Self-service: contratação e configuração sem implantador; trilhas em vídeo/documentação interativa | US-35-03, US-21-06 | M | T2-023, T5-016 |
| T7-016 | Design e telas W8/W9: pesquisa, assinatura, playbooks, chaves de API/webhooks, integrações, multi-unidade; revisão final de acessibilidade e i18n | doc 10 §5.4 (W8, W9) | G | T6-011, T7-002, T7-005, T7-007, T7-010 |

### T7-001 — ADR próprio da pesquisa jurídica com fonte oficial verificável (MOD-24)
- Fase: 7 | Release de origem: R8 | Épico: EP-25 (Pesquisa jurídica com fonte oficial verificável)
- Origem (US/REQ/BEY/outros): MOD-24; QLT-AI-019; CLAUDE.md §6 (gate Fase 7)
- Módulos: MOD-24 research | Regras RI tocadas: RI-02
- Dependências: nenhuma
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 03 reserva o MOD-24 e exige decisão própria; o doc 02 não traz critério de ADR
- Testes obrigatórios: QLT-AI-019
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: fontes oficiais e acesso (QLT-AI-019)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR novo a criar (ID a atribuir)); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-002 — Pesquisa de legislação e jurisprudência com cada referência apontando para fonte oficial verificável
- Fase: 7 | Release de origem: R8 | Épico: EP-25 (Pesquisa jurídica com fonte oficial verificável)
- Origem (US/REQ/BEY/outros): US-25-01; REQ-RAS-001; BEY-16; QLT-AI-019
- Módulos: MOD-24 research | Regras RI tocadas: RI-02
- Dependências: T7-001, T3-018
- Critérios de aceite:
  - Origem US-25-01: Como PER-02, quero pesquisar legislação e jurisprudência com cada referência apontando para fonte oficial verificável e atualizada.
    - DADO resultado sem fonte conferida, ENTÃO não é oferecido como referência utilizável em minuta (padrão semelhante ao da Lavraria [V], com limites declarados). (copiado de US-25-01)
- Testes obrigatórios: QLT-AI-019; QLT-AI-020; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-254)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: fonte oficial e/ou IA | custo: VERIFICAR
- Front/Figma: SCR-254 (tela nova); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo a medir); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por fonte)
- Tamanho: G

### T7-003 — Proibição de jurisprudência fictícia: citação sem verificação marcada "sem fonte" e apontada pelo revisor
- Fase: 7 | Release de origem: R8 | Épico: EP-25 (Pesquisa jurídica com fonte oficial verificável); EP-16 (Revisor jurídico assistivo)
- Origem (US/REQ/BEY/outros): US-25-02, US-16-04
- Módulos: MOD-24 research; MOD-12 review | Regras RI tocadas: RI-02
- Dependências: T7-002, T5-001
- Critérios de aceite:
  - Origem US-25-02: Como PER-02, quero que a IA **nunca** gere jurisprudência fictícia.
    - DADO tentativa de citação sem verificação, QUANDO a minuta é gerada, ENTÃO fica marcada "sem fonte" e o revisor (EP-16) a aponta. (copiado de US-25-02)
  - Origem US-16-04: Como PER-02, quero que referências sem fonte sejam sinalizadas, para impedir citações inexistentes (liga a EP-25).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-16-04)
- Testes obrigatórios: QLT-AI-019; QLT-AI-016; QLT-GOV-002
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-AIX-006; EP-AIX-007
- Impacto de migração: não
- Efeitos externos e custo por unidade: IA | custo: VERIFICAR
- Pendências/VERIFICAR: Critério ausente: VERIFICAR para US-16-04 (sem DADO/QUANDO/ENTÃO)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 ausente (custo a medir); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ADR novo (ver T7 ADR)); DOR-007 ausente (golden set sintético depende do harness de IA); DOR-008 atendido (MET-G-08); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-004 — Comparar entendimentos e salvar referências no caso com data de consulta, declarando que a conferência não atesta vigência
- Fase: 7 | Release de origem: R8 | Épico: EP-25 (Pesquisa jurídica com fonte oficial verificável)
- Origem (US/REQ/BEY/outros): US-25-03; PRN-09
- Módulos: MOD-24 research | Regras RI tocadas: RI-02
- Dependências: T7-002
- Critérios de aceite:
  - Origem US-25-03: Como PER-02, quero comparar entendimentos e salvar referências no caso com data de consulta; a UI declara que a conferência confirma presença do trecho, **não** vigência nem correspondência ao caso (PRN-09).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-25-03)
- Testes obrigatórios: QLT-AI-019
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-25-03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-005 — Procuração/termo a partir de modelo homologado enviado para assinatura do cliente via provedor integrado
- Fase: 7 | Release de origem: R8 | Épico: EP-26 (Assinatura eletrônica e procurações)
- Origem (US/REQ/BEY/outros): US-26-01; PEND-12 do doc 01
- Módulos: VERIFICAR (sem MOD no doc 03 §3.1) | Regras RI tocadas: RI-01
- Dependências: T4-003, T2-005
- Critérios de aceite:
  - Origem US-26-01: Como PER-02, quero gerar procuração/termo a partir de modelo homologado e enviar para assinatura do cliente via provedor integrado (PEND-12 do doc 01).
    - DADO documento enviado, QUANDO o cliente assina, ENTÃO o comprovante é arquivado com versão imutável. (copiado de US-26-01)
- Testes obrigatórios: QLT-GOV-001; ARQ-CI-016
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (doc 10 SCR-256, SCR-310)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: provedor de assinatura (VERIFICAR) | custo: VERIFICAR
- Front/Figma: SCR-256; SCR-310 (TLA-CLI-010); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: BLOQUEADO: validade jurídica e provedor (PEND-12 do doc 01); ICP-Brasil necessária ou não; não há certificado ICP-Brasil no sistema (RI-1)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 ausente (VERIFICAR); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 ausente (provedor e parecer VERIFICAR); DOR-010 atendido
- Tamanho: M

### T7-006 — A IA não assina em nome do advogado: assinatura exige ação humana autenticada (e segundo fator se configurado)
- Fase: 7 | Release de origem: R8 | Épico: EP-26 (Assinatura eletrônica e procurações)
- Origem (US/REQ/BEY/outros): US-26-02; REQ-GOV-001
- Módulos: MOD-02 authz | Regras RI tocadas: RI-01
- Dependências: T7-005, T0-013
- Critérios de aceite:
  - Origem US-26-02: **A IA não assina em nome do advogado** (RI-01).
    - DADO assinatura do advogado, ENTÃO exige ação humana autenticada (e segundo fator se configurado). (copiado de US-26-02)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-016; QLT-GOV-001
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 atendido (migração: não; ADR: ADR-009; ADR-023); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-007 — Cláusulas e blocos padrão versionados e homologados; bloco não homologado não entra em minuta
- Fase: 7 | Release de origem: R8 | Épico: EP-34 (Playbooks e biblioteca de cláusulas do escritório)
- Origem (US/REQ/BEY/outros): US-34-01; BEY-22
- Módulos: MOD-13 templates; MOD-14 drafting | Regras RI tocadas: RI-03
- Dependências: T4-003, T4-005
- Critérios de aceite:
  - Origem US-34-01: Como PER-06, quero cláusulas/blocos padrão por tipo de peça, versionados e homologados, para reuso.
    - DADO bloco não homologado, ENTÃO não entra em minuta. (copiado de US-34-01)
- Testes obrigatórios: QLT-GOV-001; QLT-TST-025
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TPL-007; EP-TPL-008; EP-TPL-009
- Impacto de migração: sim (cláusulas; VERIFICAR tabelas em doc 04)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-156 (tela nova); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (tabelas VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T7-008 — Playbooks por área (documentos, perguntas ao cliente e etapas)
- Fase: 7 | Release de origem: R8 | Épico: EP-34 (Playbooks e biblioteca de cláusulas do escritório)
- Origem (US/REQ/BEY/outros): US-34-02
- Módulos: MOD-07 flows; MOD-13 templates | Regras RI tocadas: nenhuma
- Dependências: T7-007
- Critérios de aceite:
  - Origem US-34-02: Playbooks por área indicando documentos, perguntas ao cliente e etapas.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-34-02)
- Testes obrigatórios: QLT-GOV-006
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-TPL-007; EP-TPL-009
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-34-02)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-009 — Evolução de EP-13 em R8 (escopo não detalhado no doc 02)
- Fase: 7 | Release de origem: R8 | Épico: EP-13 (Biblioteca de modelos .docx e motor de preenchimento)
- Origem (US/REQ/BEY/outros): doc 02 §7 R8 ("EP-13 (evolução)")
- Módulos: MOD-13 templates | Regras RI tocadas: RI-03
- Dependências: T4-003
- Critérios de aceite:
  - critério ausente: VERIFICAR: o doc 02 cita evolução de EP-13 em R8 sem história nem critério
- Testes obrigatórios: QLT-TST-011
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): nenhum
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: VERIFICAR: escopo a definir com a fundadora
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: P

### T7-010 — Credenciais de API por escopo e tenant, revogáveis com efeito imediato
- Fase: 7 | Release de origem: R9 | Épico: EP-27 (API pública, webhooks e MCP governado)
- Origem (US/REQ/BEY/outros): US-27-01; BEY-13
- Módulos: MOD-01 identity-tenancy; MOD-02 authz | Regras RI tocadas: RI-01; RI-07
- Dependências: T0-011, T0-017
- Critérios de aceite:
  - Origem US-27-01: Como PER-06, quero credenciais de API por escopo e tenant, revogáveis, para integrações.
    - DADO credencial revogada, ENTÃO requisições falham imediatamente. (copiado de US-27-01)
- Testes obrigatórios: ARQ-CI-004; ARQ-CI-016; QLT-GOV-001; SEC-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-INT-001; EP-INT-002; EP-INT-003
- Impacto de migração: sim (api_keys)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-152 (segredo exibido uma vez); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (api_keys); ADR: ADR-016; ADR-020); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T7-011 — MCP governado: leitura com citação, nenhuma aprovação/assinatura/protocolo, escrita só em rascunho, mesmas permissões e trilha
- Fase: 7 | Release de origem: R9 | Épico: EP-27 (API pública, webhooks e MCP governado)
- Origem (US/REQ/BEY/outros): US-27-02; BEY-13; REQ-GOV-001..003; ADR-023
- Módulos: MOD-02 authz; MOD-03 audit | Regras RI tocadas: RI-01; RI-03
- Dependências: T7-010, T4-011
- Critérios de aceite:
  - Origem US-27-02: Como PER-02, quero conectar minha IA externa (Claude/ChatGPT) via MCP aos dados do caso sob as **mesmas** permissões, trilha e travas: leitura com citação; nenhuma aprovação/assinatura/protocolo; escrita só em rascunho.
    - DADO chamada externa que tenta aprovar ou exportar sem aprovação, ENTÃO é negada e auditada. (copiado de US-27-02)
- Testes obrigatórios: ARQ-CI-011; ARQ-CI-013; ARQ-CI-016; QLT-GOV-001; QLT-GOV-003; QLT-AI-020
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR (superfície MCP não consta no doc 05)
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-02; MET-G-03); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por ferramenta MCP)
- Tamanho: G

### T7-012 — Webhooks de eventos com assinatura e retry
- Fase: 7 | Release de origem: R9 | Épico: EP-27 (API pública, webhooks e MCP governado)
- Origem (US/REQ/BEY/outros): US-27-03
- Módulos: MOD-04 jobs | Regras RI tocadas: RI-07
- Dependências: T7-010, T0-020
- Critérios de aceite:
  - Origem US-27-03: Webhooks de eventos (ex.: documento recebido, minuta aprovada) com assinatura e retry.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-27-03)
- Testes obrigatórios: QLT-IDP-001; QLT-IDP-005; QLT-IDP-006; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-INT-004; EP-INT-005; EP-INT-006; EP-INT-007; EP-INT-008; EP-INT-009; EP-INT-010; EP-INT-011
- Impacto de migração: sim (webhook_endpoints, webhook_deliveries)
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-27-03)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: sim (webhook_endpoints, webhook_deliveries); ADR: ADR-008; ADR-020); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T7-013 — Unidades/filiais com carteiras e permissões próprias dentro do tenant
- Fase: 7 | Release de origem: R9 | Épico: EP-35 (Multi-unidade, enterprise e self-service)
- Origem (US/REQ/BEY/outros): US-35-01; REQ-TEN-001
- Módulos: MOD-01 identity-tenancy; MOD-02 authz | Regras RI tocadas: RI-07
- Dependências: T0-011, T0-016
- Critérios de aceite:
  - Origem US-35-01: Como PER-06, quero unidades/filiais com carteiras e permissões próprias dentro do tenant.
    - DADO usuário da unidade A, ENTÃO não vê B sem permissão. (copiado de US-35-01)
- Testes obrigatórios: ARQ-CI-002; ARQ-CI-004; SEC-CI-003; SEC-CI-012
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: sim (VERIFICAR; doc 04)
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-002 (multi-unidade; W9); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 atendido; DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (MET-G-01); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir)
- Tamanho: G

### T7-014 — SSO, ERPs e infraestrutura dedicada sob demanda
- Fase: 7 | Release de origem: R9 | Épico: EP-35 (Multi-unidade, enterprise e self-service)
- Origem (US/REQ/BEY/outros): US-35-02; PLN-04; PEND-B09
- Módulos: MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T7-013
- Critérios de aceite:
  - Origem US-35-02: SSO, ERPs e infraestrutura dedicada sob demanda (PLN-04; SPEC §6.3). *(Opções: PEND-B09.)*
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-35-02)
- Testes obrigatórios: SEC-CI-003
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Pendências/VERIFICAR: BLOQUEADO: opções de SSO/ERP/infra dedicada (PEND-B09); critério ausente: VERIFICAR
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T7-015 — Self-service: contratação e configuração sem implantador; trilhas em vídeo/documentação interativa
- Fase: 7 | Release de origem: R9 | Épico: EP-35 (Multi-unidade, enterprise e self-service); EP-21 (Onboarding guiado e Console de implantação)
- Origem (US/REQ/BEY/outros): US-35-03, US-21-06; PLN-05
- Módulos: MOD-25 onboarding; MOD-01 identity-tenancy | Regras RI tocadas: RI-07
- Dependências: T2-023, T5-016
- Critérios de aceite:
  - Origem US-35-03: Self-service (PLN-05): contratação e configuração sem implantador.
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-35-03)
  - Origem US-21-06: (R9) Como PER-06, quero trilhas em vídeo/documentação interativa (PLN-05).
    - critério ausente: VERIFICAR (o doc 02 não traz DADO/QUANDO/ENTÃO para US-21-06)
- Testes obrigatórios: QLT-TST-014; ARQ-CI-004
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): VERIFICAR
- Impacto de migração: VERIFICAR
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: SCR-116 (v3; W9); front: bloqueado até contrato+estados (§8.2)
- Pendências/VERIFICAR: Critério ausente: VERIFICAR (US-35-03, US-21-06)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 ausente (classificar dados/sensibilidade e LGPD no plano; doc 07); DOR-004 atendido (sem efeito externo); DOR-005 ausente (VERIFICAR); DOR-006 ausente (VERIFICAR); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 ausente (sinais OBS-002/003 a listar no plano); DOR-009 atendido (sem dependência externa); DOR-010 atendido
- Tamanho: M

### T7-016 — Design e telas W8/W9: pesquisa, assinatura, playbooks, chaves de API/webhooks, integrações, multi-unidade; revisão final de acessibilidade e i18n
- Fase: 7 | Release de origem: R8/R9 | Épico: EP-25 (Pesquisa jurídica com fonte oficial verificável); EP-26 (Assinatura eletrônica e procurações); EP-34 (Playbooks e biblioteca de cláusulas do escritório); EP-27 (API pública, webhooks e MCP governado); EP-35 (Multi-unidade, enterprise e self-service)
- Origem (US/REQ/BEY/outros): doc 10 §5.4 (W8, W9); SCR-113, SCR-152, SCR-156, SCR-254, SCR-256, SCR-310
- Módulos: — (front) | Regras RI tocadas: nenhuma
- Dependências: T6-011, T7-002, T7-005, T7-007, T7-010
- Critérios de aceite:
  - critério ausente: VERIFICAR: gates do design em doc 10 §5.4 (W8: declaração de limites, nada de "pesquisa garantida", JRN-POR-005; W9: revisão final de acessibilidade e i18n)
- Testes obrigatórios: QLT-TST-014
- Endpoints (doc 05 §11; ligação por doc 10 §5.2): EP-INT-001..011; EP-TPL-007..009
- Impacto de migração: não
- Efeitos externos e custo por unidade: nenhum
- Front/Figma: TLA-ADM-013; TLA-CLI-010; DSC novos de pesquisa e assinatura (a definir); front: bloqueado até contrato+estados (§8.2)
- DoR: DOR-001 ausente (critério ausente: VERIFICAR); DOR-002 atendido (RI e testes mapeados acima); DOR-003 atendido (sem dado pessoal de negócio); DOR-004 atendido (sem efeito externo); DOR-005 atendido; DOR-006 atendido (migração: não; ADR: ver origem); DOR-007 atendido (fixtures sintéticas do gerador de dados); DOR-008 atendido (n/a); DOR-009 atendido (sem dependência externa); DOR-010 ausente (tamanho G: dividir por tela)
- Tamanho: G


## Lacunas e VERIFICAR

### Tickets com critério ausente (o doc 02 não fornece DADO/QUANDO/ENTÃO; nada foi inventado)

T4-004, T4-007, T4-008, T4-014, T4-019, T4-020, T4-021, T5-002, T5-004, T5-005, T5-007, T5-008, T5-010, T5-013, T5-018, T5-019, T5-021, T5-023, T5-024, T5-025, T5-026, T5-027, T5-028, T5-029, T6-001, T6-008, T6-009, T6-010, T6-011, T7-001, T7-003, T7-004, T7-008, T7-009, T7-012, T7-014, T7-015, T7-016

### Tickets sem história de origem no doc 02 (origem em CLAUDE.md, docs 03/05/08/10 ou decisão derivada; revisar escopo com a fundadora)

T4-019, T4-020, T4-021, T5-007, T5-025, T5-028, T5-029, T6-001, T6-011, T7-001, T7-016

### Tickets com endpoint sem correspondência no catálogo do doc 05 §11 (VERIFICAR)

T4-002, T4-013, T4-017, T4-018, T5-008, T5-012, T5-017, T5-018, T5-020, T5-021, T5-023, T5-024, T5-025, T5-027, T6-002, T6-004, T6-005, T6-006, T6-011, T7-002, T7-004, T7-005, T7-006, T7-011, T7-013, T7-014, T7-015

### Tickets sem MOD correspondente no doc 03 §3.1 (VERIFICAR)

T5-013, T5-014, T5-015, T5-017, T7-005

### Tickets de tamanho G (DOR-010 ausente: dividir antes de iniciar)

T4-005, T4-010, T4-011, T4-020, T5-017, T5-029, T6-002, T7-002, T7-011, T7-013, T7-016

### Tickets bloqueados por pendência ou decisão

T4-011, T5-008, T5-014, T5-015, T5-023, T5-026, T6-001, T7-005, T7-014

### Demais lacunas (manual)

1. Origem do mapa de fases: P-ARQ-3 (PEND-F-04), aceito provisoriamente por PEND-F-09. Fases 1+ seguem bloqueadas pelo gate da Fase 0; este documento é RASCUNHO até a fundadora aprovar (PEND-V-01).
2. PEND-B01 ("idêntico" entre versão aprovada e arquivo exportado), PEND-B02 (peticionamento integrado), PEND-B03 (trilha imutável), PEND-B06 (cálculo do Índice), PEND-B07 (Pix/boleto), PEND-B08 (push), PEND-B09 (SSO/ERP/infra dedicada) e VER-044 (parecer sobre honorários) bloqueiam tickets desta parte.
3. Captura de tribunais (Fase 6): P-NEG-1 e P-NEG-2 pendentes; DataJud público proibido para uso comercial (termos V1.2); DJEN sem API oficial lida; nenhuma integração antes da resposta do CNJ e da leitura dos termos de revenda do fornecedor. Custo/margem a medir (queda de ~74% para ~54-70% é premissa do fornecedor).
4. O doc 02 §7 cita, sem história: EP-10/EP-12 (R5), EP-09 (R7), EP-06 integração (R7), EP-13 (R8), EP-02 verificação externa (R6), EP-31 evolução (R6), EP-16 evolução com referências (R8; coberta por US-16-04). Constam como ticket com escopo ausente.
5. US-08-08 (R6/R7) alocada à Fase 6. US-18-03 e US-19-02/03 (R6) alocadas à Fase 5. US-21-06 e US-35-03 (R9) agrupadas em um ticket da Fase 7: dividir ao detalhar.
6. EP-25 (pesquisa) e MOD-24: sem ADR, sem endpoints no doc 05 e sem critérios completos; QLT-AI-019 exige taxa de referência inexistente igual a zero como gate duro; fontes oficiais e acesso: VERIFICAR.
7. EP-26 (assinatura): PEND-12 do doc 01 (validade jurídica, ICP-Brasil, provedor). Não há certificado ICP-Brasil no sistema (RI-1); a IA nunca assina.
8. EP-27 (API/MCP): superfície MCP não consta do doc 05; ADR próprio necessário (ID a atribuir). Ferramentas MCP de escrita limitadas a rascunho (US-27-02).
9. Endpoints ausentes do catálogo (doc 05 §11): exportação de relatórios, portabilidade, cancelamento, briefing/radar, push, painel de conformidade, captura de tribunais, tradução de andamentos, assinatura, pesquisa, MCP, SSO.
10. Módulos sem MOD no doc 03 §3.1: financeiro, portabilidade, assinatura. Definir dono e fronteira.
11. Conflito a revisar no ticket do revisor: US-16-03 ("a aprovação não depende do revisor") x EP-APR-001 (doc 05 §11.16: exige achados críticos tratados conforme política).
12. Evoluções W5/W6 do design dependem de VER-DS-010 (paleta de gráficos), DEC-DS-007 (exibição individual) e VER-049 do doc 09 (PWA em aparelhos reais).
13. Sem custo por unidade medido para IA (revisão, geração, tradução de andamentos), renderização, provedores de cobrança, assinatura e captura: nenhum valor assumido.

