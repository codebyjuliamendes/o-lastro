# 02 — Épicos, Roadmap e Backlog
## Plataforma de Gestão Jurídica com IA

Documento irmão: `01_visao_estrategia_produto.md` (IDs VIS, PER, JTBD, PRN, MOAT, PLN, GTM, MET, HP, EXP, RSK, PEND, DIF, PAR, RI definidos lá; usados aqui por referência).

---

## 0. Convenções

| Prefixo | Significado |
|---|---|
| EP-xx | Épico |
| US-xx-nn | História de usuário do épico EP-xx |
| REQ-xxx-nnn | Requisito transversal (seção 2) |
| BEY-xx | Funcionalidade "além" dos concorrentes (seção 10) |
| R0..R9 | Releases: **ordem de entrega**, não corte |
| S-xx | Spike de descoberta técnica (R0) |
| PEND-Bxx | Pendência de verificação deste documento (seção 12); PEND-xx sem B refere-se ao doc 01 |

Critérios de aceite em **Given/When/Then** escritos como **DADO / QUANDO / ENTÃO**. Personas: PER-01 Sócio, PER-02 Associado, PER-03 Estagiário/paralegal, PER-04 Administrativo, PER-05 Cliente, PER-06 Gestor, PER-07 Implantador, PER-08 Encarregado de dados. Regras RI-01..RI-07 conforme doc 01 §0.4. Hipóteses H1–H7 (BRIEF) e HP-xx (doc 01 §13).

**Nota sobre a SPEC:** a especificação não descreve módulo financeiro, tribunais/intimações, assinatura eletrônica, API/MCP nem portabilidade. Esses épicos (EP-19, 23, 26, 27, 32) vêm do benchmarking (paridade) e do pedido de "tudo e mais"; estão marcados como "além da SPEC".

---

## 1. Princípio de ordem e portões (gates)

1. **Nada é cortado.** Todo épico EP-01..EP-36 entra; o release indica quando entra pela primeira vez e quando evolui.
2. **Portão de release.** Um release só é considerado concluído se: (a) todos os guarda-corpos "0" do doc 01 §12.3 aplicáveis estão verdes em CI; (b) testes de isolamento entre tenants (RI-07) passam; (c) as histórias do release atendem aos critérios de aceite; (d) a documentação de limites ("O que isto não garante", PRN-09) existe para cada recurso de IA do release.
3. **Dependência antes de valor.** A ordem respeita dependências técnicas e de validação (H1, H2, H3, H5 têm spike em R0).
4. **Feature flags e planos** controlam exposição por escritório; não removem capacidades.
5. **Definition of Ready (DoR):** história com persona, regra(s) RI aplicável(is), critério G/W/T, dependências e métrica de instrumentação.
6. **Definition of Done (DoD):** testes automatizados (incluindo os de RI aplicáveis), evento de auditoria emitido quando houver mutação relevante, instrumentação de métrica, texto de limites quando houver IA, acessibilidade básica nas telas do cliente.

---

## 2. Requisitos transversais (REQ)

Valem para todos os épicos. O **mecanismo** é decisão do Arquiteto (ADRs; D1–D5); aqui estão os **comportamentos obrigatórios** observáveis.

### 2.1 Governança (RI-01, RI-03)
| ID | Requisito |
|---|---|
| REQ-GOV-001 | A IA opera sob um principal sem capacidade de aprovar, assinar ou protocolar. Tentativas devem falhar no nível de dados/serviço, não só na interface, e gerar evento de auditoria de "tentativa negada". Teste automatizado em CI tenta cada ação proibida por esse principal e exige falha (RI-01, MET-G-03) |
| REQ-GOV-002 | Aprovação registra obrigatoriamente: usuário humano autenticado, data e carimbo de horário, identificador e hash da versão aprovada, resultado do revisor assistivo disponível no momento (se houver) |
| REQ-GOV-003 | Exportação (.pdf e .docx) só é possível a partir de versão com aprovação válida; o arquivo exportado é derivado exclusivamente da última versão aprovada e carrega referência verificável a ela (RI-03). Definição operacional de "idêntico" para renderizações: **PEND-B01** |
| REQ-GOV-004 | Editar uma minuta aprovada cria nova versão em estado "em revisão" e invalida a prontidão para exportação; a aprovação anterior permanece no histórico |
| REQ-GOV-005 | Aprovação em "quatro olhos" (aprovador ≠ gerador/editor) configurável por escritório e por tipo de peça (BEY-09) |
| REQ-GOV-006 | A Plataforma não protocola peças. O protocolo externo é ação independente do advogado; a Plataforma pode registrar manualmente "protocolada" (número, data, comprovante) (SPEC §3.3). Peticionamento integrado é decisão futura sujeita a ADR e parecer jurídico (PEND-B02) |
| REQ-GOV-007 | O fluxo de aprovação tem níveis configuráveis (PRN-06): obrigatório para minuta e exportação; configurável para documentos do cliente |

### 2.2 Rastreabilidade (RI-02)
| ID | Requisito |
|---|---|
| REQ-RAS-001 | Todo dado extraído por IA persiste: documento (id e versão), página, trecho/região quando disponível, método (texto nativo ou OCR), confiança e modelo/versão de prompt. Dado sem documento+página **não** é persistido como "extraído"; pode existir como "observação sem fonte" visualmente distinta e **bloqueada** de preencher minuta sem decisão humana |
| REQ-RAS-002 | A citação é navegável: um clique abre o documento na página (e, quando possível, destaca a região) |
| REQ-RAS-003 | Se o documento é substituído, citações antigas continuam apontando para a versão original; a UI sinaliza que existe versão mais nova |
| REQ-RAS-004 | Cada campo tem estado de conferência: não conferido / conferido por [usuário, data] / corrigido por humano; estado acompanha o dado em minutas e dossiê |
| REQ-RAS-005 | Cada recurso de IA exibe confiança e qualidade de leitura (ex.: legibilidade) e o bloco "O que isto não garante" (PRN-09) |

### 2.3 Prazos (RI-04)
| ID | Requisito |
|---|---|
| REQ-PRZ-001 | Dois tipos disjuntos: **prazo interno** (envio de documentos pelo cliente, revisões da equipe; criado, lembrado e escalado automaticamente) e **prazo processual** (fatal/judicial) |
| REQ-PRZ-002 | Prazo processual só é criado, alterado, confirmado ou baixado por humano identificado; qualquer sugestão (de IA, importação ou integração) fica em estado "sugerido — não confirmado" e não gera status "cumprido" |
| REQ-PRZ-003 | **Interpretação do PO a confirmar:** notificações de vencimento sobre prazo processual **já confirmado** por humano são permitidas (notificar não é decidir); a baixa é sempre humana |
| REQ-PRZ-004 | Qualquer auxílio de contagem exibe suas premissas e limites, e exige confirmação humana (PEND-13 do doc 01) |

### 2.4 Auditoria e imutabilidade (RI-05)
| ID | Requisito |
|---|---|
| REQ-AUD-001 | Eventos de auditoria são append-only; nem o próprio tenant nem o suporte da Plataforma podem editar/apagar; correção é novo evento |
| REQ-AUD-002 | Eventos cobrem: autenticação, mutações relevantes, aprovações, exportações, chamadas de IA (finalidade, tenant, documento/páginas, modelo, resultado), acessos de suporte, mudanças de permissão, envio de mensagens ao cliente |
| REQ-AUD-003 | A integridade do log é verificável (detecção de adulteração); definição verificável de "imutável": **PEND-B03** |
| REQ-AUD-004 | Versões de documentos e minutas são imutáveis e identificadas por id único e hash |

### 2.5 Tenant, privacidade e IA (RI-07)
| ID | Requisito |
|---|---|
| REQ-TEN-001 | Todo dado de negócio pertence a um tenant; testes automatizados em CI provam que usuários, clientes do portal, workers, buscas vetoriais e arquivos de um tenant não alcançam dados de outro (RI-07, MET-G-01) |
| REQ-TEN-002 | Busca semântica é sempre filtrada por tenant e processo |
| REQ-LGPD-001 | Minimização: a IA recebe só os dados autorizados e necessários à tarefa; sem treino com dados de escritórios; provedores e retenção documentados e informados ao escritório (H3, PEND-06) |
| REQ-LGPD-002 | Consentimento e opt-out de comunicação por WhatsApp registrados; respeito a janelas de horário e frequência máxima |
| REQ-LGPD-003 | Acesso do suporte da Plataforma a dados do tenant é consentido, temporário, escopado e auditado (RSK-20) |
| REQ-IA-001 | Chatbots/assistentes dirigidos ao cliente declaram que são automatizados, não emitem parecer, estimativa de êxito ou conselho jurídico e oferecem encaminhamento humano (Recomendação OAB 2.4 e 4.3 via resumo; PEND-01) |
| REQ-IA-002 | Mensagens ao cliente com conteúdo sobre andamento processual exigem aprovação humana por padrão |
| REQ-IA-003 | Cada geração registra proveniência: modelo, versão de prompt, versão do modelo de documento, insumos (dados e documentos) |
| REQ-IA-004 | Documentos recebidos do cliente passam por verificação de segurança do arquivo (malware, tipo, tamanho) antes de entrar no repositório |
| REQ-UX-001 | Portal do cliente: mobile-first, sem senha (magic link/código), linguagem simples, acessível |

---

## 3. Mapa de módulos → épicos

| Módulo (pedido) | Épicos | Origem |
|---|---|---|
| Cadastro / processos | EP-03, EP-04, EP-05 | SPEC Módulos A/B |
| Prazos e agenda | EP-06, EP-29 | SPEC Módulos A/B, §4 |
| Documentos | EP-07 | SPEC Módulo B |
| Portal do cliente | EP-08 | SPEC Módulo C |
| WhatsApp | EP-09 | SPEC §4.3 |
| Triagem IA com fonte | EP-10, EP-11, EP-12, EP-28 | SPEC Módulo D |
| Minutas .docx | EP-13, EP-14 | SPEC §3 |
| Aprovação / governança | EP-15, EP-02, EP-16, EP-22 | SPEC §3.3, §7.2 |
| Financeiro / honorários | EP-19 | Além da SPEC |
| Equipe / indicadores / Índice | EP-17, EP-18, EP-33 | SPEC Módulo A |
| Relatórios | EP-18 | SPEC Módulo A |
| Administração / tenant / billing | EP-01, EP-20, EP-21, EP-31, EP-32, EP-35 | SPEC §5, §6, §7 |
| Integrações / tribunais | EP-23, EP-24, EP-26, EP-27 | Além da SPEC (benchmarking) |
| Pesquisa jurídica | EP-25, EP-34 | SPEC D.4 |
| Experiência do advogado mobile | EP-30 | Benchmarking |
| Validação e descoberta | EP-36 | BRIEF |
| "Além" dos concorrentes | BEY-01..BEY-22 (seção 10) | PO |

---

## 4. Catálogo de épicos

Camadas: **Fundação** (habilita), **Paridade** (iguala o mercado), **Paridade+** (iguala e supera), **Diferencial** (DIF-1..5 do BRIEF), **Além** (DIF-6..9 e extensões).

| ID | Épico | Camada | Personas | DIF | Regras RI | Entrada | Evolui em |
|---|---|---|---|---|---|---|---|
| EP-01 | Fundação multi-tenant, identidade e controle de acesso | Fundação | PER-06, todas | DIF-1 | RI-07 | R0 | R1, R9 |
| EP-02 | Auditoria imutável e prova de integridade | Diferencial | PER-01, PER-08 | DIF-1 | RI-05 | R0 | R4, R6 |
| EP-03 | Clientes, partes e consentimentos | Paridade | PER-04, PER-06 | — | — | R1 | R2 |
| EP-04 | Casos/processos e workspace único | Paridade | PER-02, PER-06 | — | — | R1 | R3, R4 |
| EP-05 | Tarefas e fluxos jurídicos configuráveis | Paridade+ | PER-03, PER-06 | DIF-4 | RI-06 | R1 | R5 |
| EP-06 | Prazos (internos/processuais) e agenda | Paridade+ | PER-02, PER-04 | DIF-1 | RI-04 | R1 | R3, R7 |
| EP-07 | Documentos: repositório, versões, storage e pipeline | Fundação | PER-02, PER-03 | DIF-2 | RI-05, RI-07 | R1 | R3 |
| EP-08 | Solicitação documental e Portal do cliente | Paridade+ | PER-05, PER-03 | DIF-3 | — | R2 | R6, R7 |
| EP-09 | WhatsApp oficial | Paridade+ | PER-04, PER-05 | — | RI-01 | R2 | R7 |
| EP-10 | Triagem IA com fonte (OCR, classificação, extração) | Diferencial | PER-02, PER-03 | DIF-2 | RI-01, RI-02 | R3 | R5 |
| EP-11 | Visualizador de evidência e conferência | Diferencial | PER-02, PER-01 | DIF-2 | RI-02 | R3 | R4, R5 |
| EP-12 | Resumo processual e dossiê com linha do tempo | Paridade+ | PER-02 | DIF-2 | RI-02 | R3 | R5 |
| EP-13 | Biblioteca de modelos .docx e motor de preenchimento | Diferencial | PER-06, PER-02, PER-07 | DIF-5 | RI-03 | R4 | R8 |
| EP-14 | Geração de minutas e editor jurídico com versões | Paridade+ | PER-02 | DIF-5, DIF-1 | RI-01, RI-03 | R4 | R5 |
| EP-15 | Aprovação, governança e exportação controlada | Diferencial | PER-01, PER-02 | DIF-1 | RI-01, RI-03, RI-05 | R2 | R4 |
| EP-16 | Revisor jurídico assistivo | Diferencial | PER-02, PER-01 | DIF-2 | RI-02 | R5 | R8 |
| EP-17 | Equipe, indicadores e Índice de Preparação | Diferencial | PER-06, PER-01 | DIF-4 | RI-06 | R2 | R5 |
| EP-18 | Relatórios e dashboards de gestão | Paridade | PER-01, PER-06 | DIF-4 | — | R5 | R6 |
| EP-19 | Financeiro e honorários | Paridade | PER-04, PER-01 | — | — | R1 | R6 |
| EP-20 | Administração do tenant, planos, billing e metering | Fundação | PER-06, PER-01 | — | — | R1 | R3, R6 |
| EP-21 | Onboarding guiado e Console de implantação | Diferencial | PER-07, PER-06 | DIF-3 | — | R2 | R4, R9 |
| EP-22 | Conformidade OAB/LGPD operacional | Diferencial | PER-08, PER-01, PER-05 | DIF-6 | — | R2 | R3, R6 |
| EP-23 | Tribunais, intimações e andamentos | Paridade | PER-02, PER-04 | — | RI-04 | R7 | R9 |
| EP-24 | Tradução de andamentos ao cliente com aprovação | Paridade+ | PER-05, PER-02 | DIF-1 | RI-01 | R7 | — |
| EP-25 | Pesquisa jurídica com fonte oficial verificável | Paridade+ | PER-02 | DIF-2 | RI-02 | R8 | — |
| EP-26 | Assinatura eletrônica e procurações | Paridade | PER-01, PER-05 | — | RI-01 | R8 | — |
| EP-27 | API pública, webhooks e MCP governado | Além | PER-01, PER-06 | DIF-8 | RI-01, RI-03 | R9 | — |
| EP-28 | Qualidade e avaliação de IA (evals, FinOps de IA) | Fundação | PER-07 | DIF-2 | RI-02 | R0 | todos |
| EP-29 | Notificações e preferências | Fundação | Todas | — | — | R1 | R2 |
| EP-30 | Experiência mobile do advogado (PWA) | Paridade | PER-02, PER-01 | — | — | R6 | — |
| EP-31 | Back-office do fornecedor (suporte consentido) | Fundação | PER-07 | DIF-3 | RI-05 | R3 | R6 |
| EP-32 | Portabilidade, retenção e encerramento | Além | PER-01, PER-08 | DIF-7 | — | R6 | — |
| EP-33 | Inteligência de carteira (radar e briefing) | Além | PER-01, PER-06 | DIF-9 | RI-06 | R6 | — |
| EP-34 | Playbooks e biblioteca de cláusulas do escritório | Além | PER-02, PER-06 | DIF-5 | — | R8 | — |
| EP-35 | Multi-unidade, enterprise e self-service | Além | PER-06 | DIF-3 | RI-07 | R9 | — |
| EP-36 | Descoberta e validação contínua (H1–H7) | Fundação | PO | todos | — | R0 | todos |

---

## 5. Histórias de usuário e critérios de aceite

Épicos centrais têm G/W/T completo. Demais têm G/W/T resumido por história.

### EP-01 — Fundação multi-tenant, identidade e controle de acesso (R0)
**Objetivo:** criar o tenant (escritório), autenticar usuários e clientes e garantir isolamento provado. **Dependências:** nenhuma. **Hipóteses:** D1, D3.

**US-01-01** Como PER-06, quero criar o escritório e convidar usuários com papéis, para iniciar a operação.
- DADO um tenant novo, QUANDO o administrador convida um usuário com papel "Associado", ENTÃO o usuário só acessa dados do seu tenant e apenas o que o papel permite.
- DADO um convite expirado, QUANDO o convidado tenta entrar, ENTÃO o acesso é negado e o evento é auditado.

**US-01-02** Como PER-06, quero uma matriz de permissões por papel (sócio, associado, estagiário, administrativo, gestor), para controlar quem vê, edita e aprova.
- DADO que o papel "Estagiário" não possui permissão de aprovar, QUANDO ele tenta aprovar documento, ENTÃO a ação é negada no nível de serviço e registrada.
- DADO que o papel foi alterado, QUANDO o usuário atualiza a sessão, ENTÃO as novas permissões valem e a mudança consta na auditoria.

**US-01-03** Como PER-05, quero acessar o portal por link seguro sem criar senha, para enviar documentos pelo celular.
- DADO um link emitido para o cliente C do caso X, QUANDO C abre o link, ENTÃO vê somente o que foi autorizado para ele em X.
- DADO um link expirado ou usado além do limite de tentativas, QUANDO aberto, ENTÃO é bloqueado e o escritório é notificado.

**US-01-04** Como equipe de engenharia, quero testes automatizados de isolamento entre tenants no CI, para provar a RI-07.
- DADO dois tenants A e B com dados em todas as tabelas de negócio, QUANDO usuário, cliente de portal, worker e busca vetorial de A tentam ler/escrever dados de B, ENTÃO todas as tentativas falham.
- DADO uma nova tabela de negócio sem política de isolamento, QUANDO o pipeline roda, ENTÃO o build falha.

**US-01-05** Como PER-06, quero autenticação reforçada (segundo fator) para papéis privilegiados, para reduzir risco de tomada de conta. *(VERIFICAR método suportado pelo provedor de autenticação; PEND-B04)*
- DADO que o escritório exigiu segundo fator para aprovação, QUANDO o aprovador não o possui, ENTÃO a aprovação é bloqueada com orientação de configuração.

### EP-02 — Auditoria imutável e prova de integridade (R0, evolui R4/R6)
**Objetivo:** trilha de eventos imutável e verificável (RI-05, REQ-AUD-*). **DIF-1.**

**US-02-01** Como PER-01, quero consultar quem fez o quê e quando em um caso, para provar supervisão.
- DADO um caso com eventos de upload, extração, aprovação e exportação, QUANDO consulto a trilha, ENTÃO vejo usuário/principal (humano ou IA), ação, data/hora e referência ao objeto, em ordem.
- DADO um usuário sem permissão de auditoria, QUANDO tenta consultar, ENTÃO é negado.

**US-02-02** Como PER-08, quero garantia de que eventos não podem ser alterados, para sustentar valor probatório interno.
- DADO um evento registrado, QUANDO qualquer usuário (inclusive administrador do tenant) tenta editá-lo ou apagá-lo, ENTÃO a operação é impossível e a tentativa é registrada.
- DADO uma adulteração simulada em teste, QUANDO a verificação de integridade roda, ENTÃO a divergência é detectada e sinalizada (MET-G-06).

**US-02-03** Como PER-01, quero exportar um relatório de auditoria do caso e um relatório de conformidade técnica (trava de IA testada em CI), para apresentar a cliente ou fiscalização.
- DADO um caso, QUANDO exporto o relatório, ENTÃO ele traz eventos, versões aprovadas (hash) e a lista de tentativas negadas de principal de IA; o próprio export é registrado.
- *(Evolui em R4: inclui exportações; R6: verificação externa do log — PEND-B03.)*

### EP-03 — Clientes, partes e consentimentos (R1)
**US-03-01** Como PER-04, quero cadastrar cliente (PF/PJ) e partes, com contatos e canal preferido, para iniciar atendimento.
- DADO dados mínimos válidos, QUANDO salvo o cliente, ENTÃO ele fica vinculado ao tenant e disponível para casos; duplicidade provável (documento/telefone) é alertada.
**US-03-02** Como PER-04, quero registrar consentimentos (LGPD/WhatsApp) com origem e data, para respeitar preferências.
- DADO que o cliente fez opt-out de WhatsApp, QUANDO uma automação tenta enviar mensagem, ENTÃO o envio é bloqueado e registrado (REQ-LGPD-002).
**US-03-03** Como PER-06, quero visualizar a carteira de clientes e o histórico de atendimentos, para gestão centralizada.
- DADO filtros por responsável/especialidade, QUANDO aplico, ENTÃO a lista reflete somente registros permitidos ao meu papel.

### EP-04 — Casos/processos e workspace único (R1; evolui R3/R4)
**Objetivo:** uma área de trabalho por caso reunindo cadastro, documentos, linha do tempo, tarefas, solicitações, análises de IA, minutas e aprovações (SPEC Módulo B).

**US-04-01** Como PER-02, quero criar um caso com cliente, área jurídica, tipo de demanda e responsável, para centralizar a operação.
- DADO um caso novo, QUANDO é criado, ENTÃO nasce com checklist do fluxo da especialidade (se existir) e evento de auditoria.
- DADO caso sem responsável, QUANDO salvo, ENTÃO aparece em "sem advogado responsável" no painel (US-17-03).
**US-04-02** Como PER-02, quero um workspace do caso com abas: dados, documentos, linha do tempo, tarefas, solicitações, análises, minutas e aprovações, para não alternar ferramentas.
- DADO um caso, QUANDO abro o workspace, ENTÃO vejo estado do Índice de Preparação, pendências e próximos prazos; o conteúdo de IA aparece sempre com origem (a partir de R3).
**US-04-03** Como PER-06, quero distribuir e redistribuir casos entre advogados, para balancear carga.
- DADO caso atribuído a A, QUANDO o gestor atribui a B, ENTÃO B ganha acesso, A perde (salvo política), tarefas abertas são realocadas por regra e tudo é auditado.
**US-04-04** Como PER-02, quero registrar que uma peça foi protocolada externamente (número, data, comprovante), para fechar o ciclo sem a Plataforma protocolar (REQ-GOV-006).
- DADO minuta aprovada e exportada, QUANDO registro o protocolo, ENTÃO o estado do caso muda e o comprovante é arquivado com versão imutável.
**US-04-05** Como PER-06, quero marcar segredo de justiça/sensibilidade e restringir acesso por caso, para proteger dados sensíveis (RSK-15).
- DADO caso restrito, QUANDO usuário fora da lista tenta acessar, ENTÃO é negado e auditado.

### EP-05 — Tarefas e fluxos jurídicos configuráveis (R1; avançado R5)
**US-05-01** Como PER-03, quero uma central de tarefas por caso e por pessoa, para saber o que fazer.
- DADO tarefa atribuída com prazo interno, QUANDO vence sem conclusão, ENTÃO alerta é emitido ao responsável e sinalizado no painel (SPEC §4.2).
**US-05-02** Como PER-06, quero definir fluxos por especialidade (etapas, documentos obrigatórios, modelos vinculados, responsáveis padrão, prazos internos e etapas que exigem aprovação), para padronizar a operação (SPEC §5.2).
- DADO fluxo "Trabalhista" com etapa "Revisão" que exige aprovação, QUANDO um caso trabalhista avança, ENTÃO a etapa só conclui com aprovação registrada.
**US-05-03** Como PER-02, quero que a IA sugira o fluxo e checklist ao classificar o caso (D.1), para ganhar tempo, **com confirmação obrigatória do advogado**.
- DADO sugestão com confiança X, QUANDO o advogado não confirma, ENTÃO o fluxo não é aplicado (RI-01).
**US-05-04** (R5) Como PER-06, quero medir o tempo médio de permanência por etapa, para achar gargalos (alimenta EP-17).

### EP-06 — Prazos (internos/processuais) e agenda (R1; evolui R3/R7)
**Objetivo:** segregação rigorosa e agenda unificada (RI-04, REQ-PRZ-*).

**US-06-01** Como PER-03, quero prazos internos (envio de documentos pelo cliente, revisões da equipe) criados e lembrados automaticamente, para não depender de memória.
- DADO solicitação documental com prazo interno, QUANDO faltam N dias (configurável), ENTÃO o lembrete é disparado conforme regras de canal, horário e frequência.
- DADO prazo interno vencido, QUANDO a varredura diária roda, ENTÃO é sinalizado como atrasado ao responsável e ao painel.
**US-06-02** Como PER-02, quero cadastrar um prazo processual com origem (intimação/decisão), data fatal, tipo e responsável, para controle jurídico.
- DADO cadastro por humano, QUANDO salvo, ENTÃO fica "confirmado por [usuário, data]" e visível distintamente dos internos.
- DADO tentativa de criar prazo processual por automação/IA/importação, QUANDO ocorre, ENTÃO ele é criado apenas como "sugerido — não confirmado" e não aparece como confirmado em agenda e alertas (REQ-PRZ-002, MET-G-05).
**US-06-03** Como PER-02, quero baixar/cumprir e reprogramar prazo processual com justificativa, para manter histórico fiel.
- DADO prazo confirmado, QUANDO baixo, ENTÃO exige usuário humano, data e (opcional) referência à peça protocolada; histórico preservado.
**US-06-04** Como PER-04, quero uma agenda consolidada (audiências, compromissos, prazos internos e processuais), com filtro por tipo e responsável.
- DADO prazo processual confirmado e audiência, QUANDO abro a semana, ENTÃO ambos aparecem com identificação visual e sem mistura com prazos internos.
**US-06-05** (R3) Como PER-02, quero que uma intimação anexada gere **sugestão** de prazo com a página de origem, para acelerar o cadastro, **sempre confirmada por humano** (BEY-14).
- DADO intimação processada, QUANDO a IA identifica possível prazo, ENTÃO cria sugestão com citação documento+página e nenhum alerta de prazo confirmado.
**US-06-06** Como PER-01, quero alertas de vencimento sobre prazos processuais confirmados e escalonamento ao sócio, para reduzir risco (REQ-PRZ-003).
- DADO prazo confirmado a vencer, QUANDO a janela de alerta chega, ENTÃO responsável e sócio são notificados; **nenhuma baixa automática**.
**US-06-07** Como PER-02, quero um auxílio de contagem opcional que exibe premissas e exige confirmação, para conferir manualmente (REQ-PRZ-004; **depende de PEND-13 do doc 01**).
- DADO uso do auxílio, QUANDO calculo, ENTÃO o resultado mostra premissas, limites ("não considera X") e só vira prazo ao ser confirmado.

### EP-07 — Documentos: repositório, versões, storage e pipeline (R1; evolui R3)
**US-07-01** Como PER-03, quero enviar documentos ao caso (PDF, imagem), classificando tipo, para organizar.
- DADO arquivo permitido, QUANDO enviado, ENTÃO é armazenado no escopo do tenant e do caso, com hash, versão e evento de auditoria.
**US-07-02** Como PER-02, quero versões imutáveis de documentos e peças, para auditar mudanças.
- DADO substituição de documento, QUANDO salvo, ENTÃO nova versão é criada, a anterior permanece e as citações antigas continuam resolvendo (REQ-RAS-003).
**US-07-03** Como PER-02, quero acesso aos arquivos por link assinado de curta duração com checagem de permissão, para segurança.
- DADO usuário sem permissão ou link expirado, QUANDO acessa, ENTÃO é negado.
**US-07-04** Como PER-06, quero verificação de segurança dos arquivos enviados (REQ-IA-004), para proteger o repositório.
- DADO arquivo suspeito/inválido, QUANDO enviado, ENTÃO é bloqueado, o remetente é informado e o evento é auditado.
**US-07-05** Como engenharia, quero fila de processamento por documento (OCR/extração) com status, retry e timeout, para resiliência (SPEC §4.1).
- DADO falha transitória, QUANDO o worker falha, ENTÃO há retry com limite e o status é visível; após limite, vai a "falha — intervenção humana".

### EP-08 — Solicitação documental e Portal do cliente (R2)
**Objetivo:** fluxo ponta a ponta da SPEC (Módulo C): solicitação → orientação → notificação → upload → triagem → validação. **Hipóteses:** H4, HP-10.

**US-08-01** Como PER-03, quero criar uma solicitação documental a partir do checklist do caso com prazo interno, para organizar o que o cliente deve enviar.
- DADO checklist de 5 itens, QUANDO crio a solicitação, ENTÃO cada item ganha estado (pendente/enviado/validado/reenvio) e prazo interno.
**US-08-02** Como PER-03, quero que a IA redija orientação em linguagem simples para o cliente, que eu reviso, para clareza.
- DADO texto gerado, QUANDO o responsável não o aprova, ENTÃO ele não é enviado (REQ-IA-002).
**US-08-03** Como PER-05, quero abrir o portal pelo link do WhatsApp/e-mail e ver minhas pendências, para saber o que enviar.
- DADO link válido, QUANDO abro no celular, ENTÃO vejo apenas as solicitações autorizadas, com prazo e exemplos, sem criar senha.
**US-08-04** Como PER-05, quero enviar foto ou PDF direto do celular, para resolver em minutos.
- DADO upload concluído, QUANDO o arquivo passa na verificação de segurança, ENTÃO é vinculado automaticamente ao item e enfileirado para triagem (EP-10).
- DADO arquivo ilegível, QUANDO a checagem de legibilidade falha (R3), ENTÃO o cliente recebe orientação de reenvio.
**US-08-05** Como PER-05, quero ver o status de cada documento (recebido, em análise, aceito, reenviar com motivo), para acompanhar.
- DADO documento rejeitado pelo advogado, QUANDO justificativa é registrada, ENTÃO o cliente vê o motivo e a instrução de correção.
**US-08-06** Como PER-02, quero decidir quais atualizações do caso o cliente vê, para controlar a transparência.
- DADO atualização não liberada, QUANDO o cliente consulta, ENTÃO ela não aparece.
**US-08-07** Como PER-05, quero registrar ciência/consentimento de uso de IA no portal (ligado a EP-22), para decidir com informação.
**US-08-08** (R6/R7) Como PER-05, quero histórico de comunicação e acompanhamento do caso em linguagem simples (liga a EP-24).

### EP-09 — WhatsApp oficial (R2; evolui R7)
**Objetivo:** notificações e (se H4 confirmada) recepção de documentos, com templates aprovados, janelas, frequência, consentimento e status de entrega (SPEC §4.3). **H4, H5, PEND-10 do doc 01.**

**US-09-01** Como PER-06, quero conectar a conta oficial do escritório e submeter templates, para iniciar a comunicação.
- DADO conta conectada, QUANDO templates são submetidos, ENTÃO o status (pendente/aprovado/rejeitado) é visível e mensagens só usam templates aprovados.
**US-09-02** Como PER-04, quero lembretes automáticos de documento pendente com link do portal, para não perseguir.
- DADO prazo interno chegando e cliente com consentimento, QUANDO a automação roda, ENTÃO envia respeitando janela de horário e frequência máxima.
- DADO cliente sem consentimento ou em horário vedado, QUANDO a automação tenta, ENTÃO adia ou bloqueia e registra.
**US-09-03** Como PER-04, quero ver status de entrega e resposta, para saber se chegou.
- DADO webhook de status, QUANDO chega, ENTÃO o status é atualizado na solicitação.
**US-09-04** Como PER-05, quero responder "parar" para encerrar mensagens, para controle.
- DADO opt-out, QUANDO recebido, ENTÃO é registrado e respeitado imediatamente em todos os fluxos.
**US-09-05** Como PER-05, quero enviar documentos pelo WhatsApp e vê-los vinculados ao caso (**condicionado a H4**).
- DADO documento recebido por WhatsApp, QUANDO o remetente é identificado e o item corresponde a uma solicitação aberta, ENTÃO o arquivo entra no repositório com a mesma verificação e triagem; remetente não identificado fica em fila para triagem humana.
**US-09-06** Como PER-05, quero que o assistente se declare automatizado, não dê parecer e ofereça atendimento humano, para segurança (REQ-IA-001).
- DADO pergunta sobre mérito ou êxito, QUANDO o assistente responde, ENTÃO recusa opinar, orienta contato humano e registra a conversa.

### EP-10 — Triagem IA com fonte: OCR, classificação, extração (R3)
**Objetivo:** D.1 e D.2 da SPEC. **H2, H3, H6; RI-01, RI-02.**

**US-10-01** Como PER-02, quero que o documento recebido seja lido (texto nativo ou OCR) com verificação de legibilidade, para saber se é utilizável.
- DADO PDF nativo e foto de celular, QUANDO processados, ENTÃO ambos geram texto por página com indicação de método e qualidade; baixa qualidade gera aviso, não dado "confiável".
**US-10-02** Como PER-02, quero classificação sugerida do tipo documental e da área/subárea/demanda com nível de confiança, para acelerar.
- DADO sugestão, QUANDO o advogado não confirma, ENTÃO a classificação permanece "sugerida" e não altera o fluxo (RI-01).
**US-10-03** Como PER-02, quero extração de datas, valores, partes e qualificações **com documento e página**, para auditar.
- DADO documento de 12 páginas com valor na página 7, QUANDO a extração conclui, ENTÃO o valor cita documento e página 7 (REQ-RAS-001).
- DADO dado sem página identificável, QUANDO a extração conclui, ENTÃO o dado **não** é persistido como extraído (MET-G-04).
**US-10-04** Como PER-02, quero que a triagem sinalize inconsistências entre arquivos e documentos potencialmente ausentes, para decidir cobrança ao cliente.
- DADO nomes diferentes para a mesma parte em dois documentos, QUANDO analiso, ENTÃO a divergência cita ambos (documento+página) e fica pendente de decisão humana.
**US-10-05** Como PER-06, quero política de dados enviados à IA (minimização, provedor, retenção) visível e auditada, para transparência (REQ-LGPD-001).
- DADO chamada de IA, QUANDO ocorre, ENTÃO o evento registra finalidade, documento/páginas, modelo e resultado, sem permitir retenção ou treino não contratado (H3).
**US-10-06** Como PER-02, quero um modo sombra em que a triagem roda em paralelo ao meu fluxo e compara resultados, para avaliar confiança (BEY-18; EXP-06).
**US-10-07** Como PER-02, quero detecção de duplicados e de documentos ausentes por tipo de demanda com orientação ao cliente (BEY-20).

### EP-11 — Visualizador de evidência e conferência (R3; evolui R4/R5)
**Objetivo:** tornar RI-02 utilizável: clique, página, destaque, estado de conferência. **DIF-2; H6.**

**US-11-01** Como PER-02, quero clicar em qualquer dado extraído e abrir o documento na página citada, para conferir em segundos.
- DADO dado com citação, QUANDO clico, ENTÃO o documento abre na página; quando houver região, ela é destacada.
**US-11-02** Como PER-02, quero marcar cada dado como conferido ou corrigi-lo, para registrar minha verificação.
- DADO dado conferido por mim, QUANDO volto, ENTÃO vejo "conferido por [eu, data]"; correção gera nova versão do dado, com a anterior preservada.
**US-11-03** Como PER-01, quero ver a proporção de dados conferidos antes de aprovar uma peça, para decidir.
- DADO minuta com 20 dados, 12 conferidos, QUANDO abro a aprovação, ENTÃO vejo 12/20 e os não conferidos listados.
**US-11-04** Como PER-02, quero ver a confiança e o aviso de limites ao lado de cada dado, para não confiar cegamente (PRN-09).
**US-11-05** (R5) Como PER-02, quero que o revisor assistivo aponte divergências com link para a mesma página (liga a EP-16).

### EP-12 — Resumo processual e dossiê com linha do tempo (R3)
**US-12-01** Como PER-02, quero um resumo estruturado (fatos, partes, pedidos, inventário, linha do tempo, pendências) a partir do conjunto documental validado (D.3).
- DADO documentos validados, QUANDO gero o resumo, ENTÃO cada item cita documento+página e itens sem fonte não aparecem como fato.
- DADO documentos ainda não validados, QUANDO gero o resumo, ENTÃO o resumo marca o que depende deles (a SPEC usa o conjunto **validado**).
**US-12-02** Como PER-02, quero linha do tempo cronológica com cada evento ancorado (BEY-21).
**US-12-03** Como PER-02, quero exportar o dossiê para consulta interna, com a mesma regra de exportação (RI-03 aplica-se a peças; dossiê exporta com marca de "rascunho de IA não aprovado" ou após aprovação, conforme política — **decisão PEND-B05**).

### EP-13 — Biblioteca de modelos .docx e motor de preenchimento (R4)
**Objetivo:** modelos versionados do escritório com campos variáveis estruturados, fidelidade formal (SPEC §3.1). **H1; DIF-5.**

**US-13-01** Como PER-06, quero cadastrar modelos .docx com campos variáveis vinculados a área e tipo de demanda, com versão, para reutilizar.
- DADO modelo com cabeçalho, rodapé e estilos, QUANDO é cadastrado, ENTÃO os campos variáveis são listados, validados e versionados.
**US-13-02** Como PER-07, quero um teste de fidelidade do modelo antes do go-live (BEY-10), para garantir qualidade.
- DADO modelo e dados de exemplo, QUANDO executo o teste, ENTÃO o relatório compara saída com original (cabeçalho, rodapé, margens, estilos, numeração) e lista divergências.
**US-13-03** Como PER-06, quero homologar modelos (aprovação do modelo pelo escritório), para que apenas modelos aprovados gerem peças.
- DADO modelo não homologado, QUANDO um advogado tenta usá-lo, ENTÃO é bloqueado.
**US-13-04** Como PER-06, quero limites de modelos conforme plano (PLN-01..03) sem apagar os existentes, para governar franquia (EP-20).

### EP-14 — Geração de minutas e editor jurídico com versões (R4)
**US-14-01** Como PER-02, quero escolher modelo homologado e gerar minuta com dados do caso (com fonte) e diretrizes minhas, para partir do modelo do escritório.
- DADO caso com dados validados, QUANDO gero, ENTÃO variáveis são preenchidas somente com dados autorizados e com fonte; dados sem fonte ficam em branco destacados.
- DADO geração concluída, QUANDO termina, ENTÃO cria tarefa de revisão vinculada ao responsável (SPEC §4.2) e registra proveniência (REQ-IA-003).
**US-14-02** Como PER-02, quero editar no editor integrado, pedir ajustes pontuais à IA e comparar versões, para refinar.
- DADO duas versões, QUANDO comparo, ENTÃO vejo diferenças e autoria humano x IA por trecho (BEY-22).
**US-14-03** Como PER-02, quero rejeitar a minuta e pedir nova geração com novos parâmetros, para controle (SPEC §3.3).
**US-14-04** Como PER-02, quero ver, na minuta, de onde veio cada fato (clique para a fonte), para conferência.
**US-14-05** Como PER-02, quero que a IA **não** tenha botões de aprovar, assinar ou protocolar, e que nenhum fluxo automatizado o faça (RI-01).
- DADO uma geração automática, QUANDO conclui, ENTÃO o estado é "em revisão" e nunca "aprovada".

### EP-15 — Aprovação, governança e exportação controlada (R2 documentos; R4 minutas)
**Objetivo:** RI-01, RI-03, RI-05. **DIF-1; HP-03.**

**US-15-01** Como PER-02, quero uma fila de aprovações (documentos recebidos e minutas), para tratar tudo em um lugar.
- DADO itens pendentes, QUANDO abro a fila, ENTÃO vejo prioridade, caso, origem e idade; itens com revisor/triagem mostram achados.
**US-15-02** Como PER-02, quero aprovar documento do cliente ou solicitar nova versão com justificativa, para fechar a validação.
- DADO aprovação, QUANDO confirmo, ENTÃO o status atualiza e o Índice é recalculado (SPEC §4.2); se solicito reenvio, o cliente é notificado com instrução.
**US-15-03** Como PER-02, quero aprovar minuta registrando usuário, data/hora e versão, para liberar exportação.
- DADO minuta em revisão, QUANDO aprovo, ENTÃO a versão exata é selada (id e hash) e o evento é imutável (REQ-GOV-002).
- DADO que a IA tenta aprovar por API/serviço, QUANDO ocorre, ENTÃO falha e é registrada (REQ-GOV-001, MET-G-03).
**US-15-04** Como PER-02, quero exportar .pdf e .docx somente da versão aprovada, para uso externo.
- DADO versão aprovada V3, QUANDO exporto, ENTÃO o arquivo corresponde a V3 e carrega referência a ela (REQ-GOV-003).
- DADO minuta não aprovada ou editada após a aprovação, QUANDO tento exportar, ENTÃO a exportação é negada (MET-G-02).
**US-15-05** Como PER-01, quero política de aprovação configurável (níveis, quatro olhos, quem pode aprovar o quê), para adequar ao escritório (REQ-GOV-005/007).
- DADO "quatro olhos" ativo, QUANDO o editor tenta aprovar a própria minuta, ENTÃO a ação é negada.
**US-15-06** Como PER-02, quero aprovação rápida de baixo risco (atalhos, lote) sem perder rastreio, para evitar atrito (PRN-06).
- DADO lote de documentos legíveis e conferidos, QUANDO aprovo em lote, ENTÃO cada item tem evento individual e a amostra conferida é registrada.
**US-15-07** Como PER-02, quero rejeitar com motivo e histórico, para registro (SPEC §3.3).

### EP-16 — Revisor jurídico assistivo (R5)
**Objetivo:** D.5 — apontar contradições, divergências com anexos, campos vazios, menções a documentos ausentes, referências sem fonte e falhas estruturais. Exclusivamente assistivo. **DIF-2.**

**US-16-01** Como PER-02, quero rodar o revisor antes de aprovar, para reduzir erros.
- DADO minuta com valor diferente do contrato anexo, QUANDO o revisor roda, ENTÃO aponta divergência com links para trecho da minuta e documento+página.
- DADO campo variável vazio, QUANDO roda, ENTÃO aponta o campo.
**US-16-02** Como PER-02, quero que cada achado tenha estado (aceito/descartado com justificativa), para registro.
**US-16-03** Como PER-01, quero que o resultado do revisor conste no registro de aprovação, **sem bloquear nem substituir a decisão humana**, para evidenciar supervisão.
- DADO revisor com achados abertos, QUANDO o advogado aprova, ENTÃO o registro guarda achados e decisões; a aprovação não depende do revisor.
**US-16-04** Como PER-02, quero que referências sem fonte sejam sinalizadas, para impedir citações inexistentes (liga a EP-25).

### EP-17 — Equipe, indicadores e Índice de Preparação (R2 índice v1; R5 completo)
**Objetivo:** Módulo A da SPEC. **RI-06, DIF-4; HP-01.**

**US-17-01** Como PER-06, quero o Índice de Preparação por caso (etapas internas concluídas), para saber prontidão antes do protocolo.
- DADO etapas: documentos recebidos (concluído), analisados (concluído), análise jurídica (em andamento), minuta (não iniciada), revisão (não iniciada), QUANDO o Índice é calculado, ENTÃO exibe o percentual conforme a regra do escritório e **a nota de que não mede mérito, qualidade nem probabilidade de êxito** (SPEC).
- DADO documento validado ou etapa concluída, QUANDO ocorre, ENTÃO o Índice recalcula automaticamente.
**US-17-02** Como PER-06, quero configurar pesos/etapas do índice por fluxo, para refletir o escritório. *(Regra de cálculo da SPEC não definida: PEND-B06.)*
**US-17-03** Como PER-06, quero indicadores: processos ativos/novos, sem responsável, aguardando documentos, em análise, minutas aguardando aprovação, tarefas atrasadas por responsável, solicitações próximas do vencimento, volume por advogado e tempo médio entre etapas (SPEC Módulo A), com filtros por status, advogado, especialidade, cliente e nível de preparação.
- DADO filtros combinados, QUANDO aplico, ENTÃO números e lista batem com os registros permitidos ao meu papel.
**US-17-04** Como PER-01, quero explicação do Índice (quais etapas faltam), para agir.
**US-17-05** Como PER-06, quero que indicadores nunca sejam tratados como avaliação individual de qualidade sem transparência (RSK de vigilância), com descrição do que é medido, para a equipe saber.

### EP-18 a EP-36 (histórias)

#### EP-18 — Relatórios e dashboards de gestão (R5; evolui R6)
- **US-18-01** Como PER-01, quero dashboard geral com carteiras, alertas prioritários e status. DADO papel de sócio, QUANDO abro, ENTÃO vejo consolidado do tenant em tempo quase real; DADO papel de associado, ENTÃO só minha carteira.
- **US-18-02** Como PER-06, quero relatórios exportáveis (produtividade, gargalos, solicitações, aprovações). DADO relatório exportado, QUANDO gerado, ENTÃO a exportação é auditada e respeita permissões.
- **US-18-03** (R6) Como PER-01, quero relatórios financeiros e de rentabilidade (liga a EP-19).

#### EP-19 — Financeiro e honorários (v0 em R1; completo em R6; além da SPEC)
- **US-19-01** (R1) Como PER-04, quero registrar contrato de honorários, parcelas e recebimentos manualmente por caso. DADO contrato com 3 parcelas, QUANDO marco uma como paga, ENTÃO o saldo atualiza e há auditoria.
- **US-19-02** (R6) Como PER-04, quero cobrança por Pix/boleto via provedor, com conciliação. DADO cobrança emitida, QUANDO o provedor confirma, ENTÃO a parcela baixa; falha gera alerta. *(Provedor e regras: PEND-B07.)*
- **US-19-03** (R6) Como PER-01, quero despesas, comissões/repasses e inadimplência por cliente. DADO parcela vencida, QUANDO a varredura roda, ENTÃO sinaliza inadimplência e sugere lembrete **sujeito a consentimento e aprovação**.
- **US-19-04** Como PER-01, quero que o produto **não** vincule remuneração da Plataforma a honorários ou resultado do caso (salvaguarda regulatória; PEND-03 do doc 01). DADO cadastro de honorários, ENTÃO esses dados não alimentam cobrança da Plataforma.

#### EP-20 — Administração do tenant, planos, billing e metering (R1 admin; R3 metering; R6 billing)
- **US-20-01** Como PER-06, quero gerir dados do escritório, identidade visual e configurações. DADO alteração, ENTÃO auditada.
- **US-20-02** (R3) Como PER-06, quero ver consumo de franquias (páginas OCR, disparos WhatsApp, usuários, processos, modelos). DADO consumo próximo do limite, QUANDO atinge o limiar, ENTÃO alerta ao administrador; **nenhuma funcionalidade que proteja prazo processual é bloqueada** (PEND-08 do doc 01).
- **US-20-03** (R6) Como PER-01, quero assinatura, faturas, troca de plano e pacotes adicionais. DADO troca de plano, QUANDO confirmada, ENTÃO limites são aplicados sem apagar dados.
- **US-20-04** Como PER-07, quero criar/ajustar planos e franquias (PLN-01..05) sem deploy, para testar H7. DADO novo plano, ENTÃO só afeta tenants atribuídos.
- **US-20-05** (R3) Como PER-07, quero custo de IA por caso/tenant (BEY-17) para margem (MET-G-11).

#### EP-21 — Onboarding guiado e Console de implantação (R2 v1; R4 v2; R9 self-service)
**Objetivo:** executar IMP-01..IMP-10 com ferramentas. **DIF-3; HP-06.**
- **US-21-01** Como PER-06, quero um assistente de primeiro acesso: identidade, especialidades, usuários, permissões, modelos .docx, WhatsApp, primeiro cliente e caso piloto (SPEC §5.1). DADO etapa incompleta, QUANDO retomo, ENTÃO continuo de onde parei; DADO todas concluídas, ENTÃO o tenant fica "pronto para go-live".
- **US-21-02** Como PER-07, quero console com roteiro (dias 1–10 e 11–14), checklist por escritório, responsáveis e horas registradas. DADO escritório em implantação, QUANDO abro o console, ENTÃO vejo etapas, pendências, bloqueios (ex.: template Meta pendente) e horas acumuladas (MET-I-10).
- **US-21-03** (R4) Como PER-07, quero converter modelos em lote com relatório de fidelidade (liga a EP-13). DADO 30 modelos, QUANDO converto, ENTÃO cada um tem status e divergências.
- **US-21-04** (R4) Como PER-07, quero importar carteira ativa (planilha/exportação de outro sistema) com validação e relatório de rejeições (PAR-14; reclamações de importação em concorrentes [T, títulos]). DADO arquivo com erros, QUANDO importo, ENTÃO linhas válidas entram, inválidas vão a relatório, nada é sobrescrito sem confirmação, e o lote é desfazível enquanto sem edição posterior.
- **US-21-05** Como PER-07, quero roteiro de treinamento prático com casos reais e registro de presença/adoção da semana 1–4. 
- **US-21-06** (R9) Como PER-06, quero trilhas em vídeo/documentação interativa (PLN-05).

#### EP-22 — Conformidade OAB/LGPD operacional (R2; evolui R3/R6)
**Objetivo:** transformar supervisão e transparência em artefatos de produto (DIF-6). *Conteúdo dos itens OAB depende de PEND-01.*
- **US-22-01** Como PER-08, quero configurar a política de uso de IA do escritório (finalidades permitidas, quem pode usar, revisão obrigatória), para formalizar supervisão (OAB 3.6 via resumo). DADO política publicada, QUANDO um papel sem permissão tenta usar recurso de IA, ENTÃO é bloqueado.
- **US-22-02** Como PER-02, quero gerar e enviar ao cliente o documento de ciência de uso de IA em linguagem simples (finalidade, benefícios e limites, riscos, segurança, possibilidade de revisão humana) com registro do consentimento arquivado (OAB 4.2/4.3 via resumo; HP-04). DADO cliente que recusou, QUANDO o caso usa recurso de IA, ENTÃO o recurso é bloqueado para aquele caso e a recusa fica registrada; DADO consentimento, ENTÃO o documento e a prova (data, canal, versão do texto) ficam disponíveis para auditoria.
- **US-22-03** Como PER-08, quero registro de uso de IA por caso (quem, quando, finalidade, documento/páginas, modelo), consultável e exportável. DADO caso, QUANDO consulto, ENTÃO vejo cada chamada e o responsável humano.
- **US-22-04** Como PER-08, quero atender solicitação de titular (acesso, correção, eliminação onde cabível) com localização dos dados e prova. DADO pedido, QUANDO executo, ENTÃO o sistema lista onde o titular aparece e registra a resposta; exceções de retenção são sinalizadas (PEND-14 do doc 01).
- **US-22-05** Como PER-08, quero registros de tratamento e avaliação de risco (modelos de ROPA/RIPD) pré-preenchidos com provedores e fluxos reais (VERIFICAR requisitos com jurista).
- **US-22-06** (R6) Como PER-01, quero painel de conformidade da política de IA (cobertura de termo, uso fora da política, conferência de fontes) (BEY-08).

#### EP-23 — Tribunais, intimações e andamentos (R7; spike R0; além da SPEC)
**Objetivo:** captura de andamentos/intimações como **sugestões** (RI-04). *Viabilidade: PEND-04 do doc 01.*
- **US-23-01** Como PER-02, quero cadastrar monitoramento por número de processo e por OAB/termos, para receber andamentos. DADO andamento capturado, QUANDO chega, ENTÃO entra como evento "importado" no caso, com fonte e data da captura.
- **US-23-02** Como PER-02, quero que intimações capturadas gerem **prazo sugerido não confirmado**, para confirmação humana. DADO intimação com possível prazo, QUANDO capturada, ENTÃO cria sugestão e alerta de "confirmar"; nunca prazo confirmado (REQ-PRZ-002, MET-G-05).
- **US-23-03** Como PER-06, quero saber a saúde da captura (última sincronização, falhas, cobertura e limitações como segredo de justiça), para não confiar às cegas. DADO falha de captura, QUANDO ocorre, ENTÃO alerta ao responsável e à Plataforma, com mensagem de limites.
- **US-23-04** Como PER-02, quero vincular andamento ao caso (automática com confirmação em caso de ambiguidade). DADO número ambíguo, ENTÃO fila de vinculação manual.

#### EP-24 — Tradução de andamentos ao cliente com aprovação (R7)
- **US-24-01** Como PER-02, quero que a IA proponha explicação em linguagem simples de um andamento, que eu aprovo antes de enviar. DADO texto proposto, QUANDO não aprovado, ENTÃO não é enviado ao cliente (REQ-IA-002, RI-01).
- **US-24-02** Como PER-05, quero receber a explicação no portal/WhatsApp com aviso de que é informativa e sem estimativa de êxito. DADO envio, ENTÃO consta aprovador e versão do texto no registro.

#### EP-25 — Pesquisa jurídica com fonte oficial verificável (R8; SPEC D.4)
- **US-25-01** Como PER-02, quero pesquisar legislação e jurisprudência com cada referência apontando para fonte oficial verificável e atualizada. DADO resultado sem fonte conferida, ENTÃO não é oferecido como referência utilizável em minuta (padrão semelhante ao da Lavraria [V], com limites declarados).
- **US-25-02** Como PER-02, quero que a IA **nunca** gere jurisprudência fictícia. DADO tentativa de citação sem verificação, QUANDO a minuta é gerada, ENTÃO fica marcada "sem fonte" e o revisor (EP-16) a aponta.
- **US-25-03** Como PER-02, quero comparar entendimentos e salvar referências no caso com data de consulta; a UI declara que a conferência confirma presença do trecho, **não** vigência nem correspondência ao caso (PRN-09).

#### EP-26 — Assinatura eletrônica e procurações (R8; além da SPEC)
- **US-26-01** Como PER-02, quero gerar procuração/termo a partir de modelo homologado e enviar para assinatura do cliente via provedor integrado (PEND-12 do doc 01). DADO documento enviado, QUANDO o cliente assina, ENTÃO o comprovante é arquivado com versão imutável.
- **US-26-02** **A IA não assina em nome do advogado** (RI-01). DADO assinatura do advogado, ENTÃO exige ação humana autenticada (e segundo fator se configurado).

#### EP-27 — API pública, webhooks e MCP governado (R9; DIF-8)
- **US-27-01** Como PER-06, quero credenciais de API por escopo e tenant, revogáveis, para integrações. DADO credencial revogada, ENTÃO requisições falham imediatamente.
- **US-27-02** Como PER-02, quero conectar minha IA externa (Claude/ChatGPT) via MCP aos dados do caso sob as **mesmas** permissões, trilha e travas: leitura com citação; nenhuma aprovação/assinatura/protocolo; escrita só em rascunho. DADO chamada externa que tenta aprovar ou exportar sem aprovação, ENTÃO é negada e auditada.
- **US-27-03** Webhooks de eventos (ex.: documento recebido, minuta aprovada) com assinatura e retry.

#### EP-28 — Qualidade e avaliação de IA (R0 base; contínuo)
- **US-28-01** Como PER-07, quero golden sets anonimizados por tipo de documento (nativo, escaneado, foto) com métricas de campo e de página, para medir H2 (MET-G-07/08).
- **US-28-02** Como PER-07, quero que mudança de modelo/prompt seja bloqueada se regredir no golden set. DADO regressão acima do limiar, QUANDO o pipeline roda, ENTÃO a promoção é barrada.
- **US-28-03** Como PER-07, quero roteamento entre provedores/modelos por complexidade e política de ZDR, com FinOps de IA (custo por tarefa). DADO provedor sem ZDR contratado, ENTÃO não recebe dados de escritórios (H3).
- **US-28-04** Uso de correções humanas para melhoria somente com base contratual e consentimento (PEND-06 do doc 01).

#### EP-29 — Notificações e preferências (R1)
- **US-29-01** Como usuário, quero notificações no app/e-mail para tarefas, prazos, aprovações e atrasos com preferências. DADO preferência desligada para tipo não crítico, ENTÃO respeitada; alertas de prazo processual **não** podem ser desligados totalmente (ao menos um canal).
- **US-29-02** Atualização em tempo real de status e indicadores nos painéis (SPEC §4.1).

#### EP-30 — Experiência mobile do advogado (PWA) (R6)
- **US-30-01** Como PER-02, quero consultar carteira, prazos, aprovações e abrir citações no celular. DADO minuta, ENTÃO aprovar no celular exige a mesma autenticação e mostra o mesmo painel de conferência.
- **US-30-02** Notificações push de prazos e aprovações. *(Tecnologia: PEND-B08.)*

#### EP-31 — Back-office do fornecedor (R3; evolui R6)
- **US-31-01** Como PER-07, quero acessar um tenant para suporte **somente** com consentimento temporário do escritório, escopo definido e auditoria visível ao escritório (REQ-LGPD-003). DADO acesso sem consentimento, ENTÃO negado.
- **US-31-02** Painel de status de filas/OCR/IA/WhatsApp por tenant para suporte proativo (sem conteúdo dos documentos).
- **US-31-03** Console de incidentes e comunicação de indisponibilidade.

#### EP-32 — Portabilidade, retenção e encerramento (R6; DIF-7)
- **US-32-01** Como PER-01, quero exportar todos os dados do tenant (casos, documentos, versões, aprovações, trilha, citações) em formato aberto documentado. DADO exportação, ENTÃO a integridade é verificável e o evento é auditado.
- **US-32-02** Como PER-01, quero cancelar sem fricção, com data clara de encerramento de cobrança e período de exportação (resposta às reclamações de cancelamento do mercado [T, títulos]).
- **US-32-03** Como PER-08, quero políticas de retenção e eliminação por categoria, com certificação de eliminação (PEND-14 do doc 01).

#### EP-33 — Inteligência de carteira (R6; DIF-9)
- **US-33-01** Como PER-01, quero um briefing semanal: o que está pronto, parado, atrasado e em risco. DADO dados do Índice e tarefas, QUANDO gero o briefing, ENTÃO cada item é rastreável ao caso e **não contém avaliação de mérito**.
- **US-33-02** Como PER-06, quero radar de gargalos (casos sem movimentação, solicitações paradas, aprovações paradas) e sugestão de redistribuição **a ser decidida por humano**.

#### EP-34 — Playbooks e biblioteca de cláusulas (R8)
- **US-34-01** Como PER-06, quero cláusulas/blocos padrão por tipo de peça, versionados e homologados, para reuso. DADO bloco não homologado, ENTÃO não entra em minuta.
- **US-34-02** Playbooks por área indicando documentos, perguntas ao cliente e etapas.

#### EP-35 — Multi-unidade, enterprise e self-service (R9)
- **US-35-01** Como PER-06, quero unidades/filiais com carteiras e permissões próprias dentro do tenant. DADO usuário da unidade A, ENTÃO não vê B sem permissão.
- **US-35-02** SSO, ERPs e infraestrutura dedicada sob demanda (PLN-04; SPEC §6.3). *(Opções: PEND-B09.)*
- **US-35-03** Self-service (PLN-05): contratação e configuração sem implantador.

#### EP-36 — Descoberta e validação contínua (R0 e contínuo)
- **US-36-01** Executar EXP-01 (trials dos concorrentes com documentos plantados) e registrar achados. Aceite: relatório comparativo com grade única; HP-07 respondida.
- **US-36-02** Executar EXP-02/03/04 como spikes S-01..S-03 antes de R3/R4. Aceite: decisão registrada por hipótese (continua/ajusta; nunca corta).
- **US-36-03** Entrevista-piloto em São Luís (EXP-07) e checagem de players locais. Aceite: respostas a H7.1–H7.5, HP-05, HP-08, HP-09.
- **US-36-04** Instrumentar MET-N/MET-I/MET-G desde o release em que cada uma é possível.

---

## 6. Priorização (valor × esforço × risco)

**Escalas (1–5, julgamento do PO, sem dado quantitativo):** V = valor para o diferencial/paridade e para o comprador; E = esforço relativo; R = risco (técnico, regulatório, de hipótese). **Score = 2V − (E + R)** (heurística para ordenar o debate; **não** decide sozinha). Ordem de entrega real = score + dependências + de-risking de hipóteses (seção 7).

Leituras importantes:
- **EP-10, EP-13 e EP-23** têm score baixo por risco/esforço altos, mas são diferenciais ou paridade críticos: entram **cedo com spike** (R0) para reduzir risco, e a entrega plena vem na ordem das dependências.
- **EP-36, EP-28, EP-01, EP-02** lideram por serem baratos de-risking e fundação das regras invioláveis.
- **EP-25 e EP-35** têm menor score e vão por último, sem corte.

| Rank | Épico | Nome | V | E | R | Score | Camada | Release de entrada |
|---|---|---|---|---|---|---|---|---|
| 1 | EP-36 | Descoberta e validação contínua (H1–H7) | 5 | 1 | 1 | 8 | Fundação | R0 |
| 2 | EP-04 | Casos/processos e workspace único | 5 | 3 | 2 | 5 | Paridade | R1 |
| 3 | EP-28 | Qualidade e avaliação de IA (evals, FinOps de IA) | 5 | 3 | 2 | 5 | Fundação | R0 |
| 4 | EP-01 | Fundação multi-tenant, identidade e acesso | 5 | 3 | 3 | 4 | Fundação | R0 |
| 5 | EP-02 | Auditoria imutável e prova de integridade | 5 | 3 | 3 | 4 | Diferencial | R0 |
| 6 | EP-06 | Prazos (internos/processuais) e agenda | 5 | 3 | 3 | 4 | Paridade+ | R1 |
| 7 | EP-07 | Documentos: repositório, versões, storage e pipeline | 5 | 3 | 3 | 4 | Fundação | R1 |
| 8 | EP-08 | Solicitação documental e Portal do cliente | 5 | 3 | 3 | 4 | Paridade+ | R2 |
| 9 | EP-11 | Visualizador de evidência e conferência | 5 | 3 | 3 | 4 | Diferencial | R3 |
| 10 | EP-15 | Aprovação, governança e exportação controlada | 5 | 3 | 3 | 4 | Diferencial | R2 |
| 11 | EP-22 | Conformidade OAB/LGPD operacional | 5 | 3 | 3 | 4 | Diferencial | R2 |
| 12 | EP-03 | Clientes, partes e consentimentos | 4 | 2 | 2 | 4 | Paridade | R1 |
| 13 | EP-32 | Portabilidade, retenção e encerramento | 4 | 2 | 2 | 4 | Além | R6 |
| 14 | EP-14 | Geração de minutas e editor jurídico com versões | 5 | 4 | 3 | 3 | Paridade+ | R4 |
| 15 | EP-21 | Onboarding guiado e Console de implantação | 5 | 4 | 3 | 3 | Diferencial | R2 |
| 16 | EP-05 | Tarefas e fluxos jurídicos configuráveis | 4 | 3 | 2 | 3 | Paridade+ | R1 |
| 17 | EP-17 | Equipe, indicadores e Índice de Preparação | 4 | 3 | 2 | 3 | Diferencial | R2 |
| 18 | EP-24 | Tradução de andamentos ao cliente com aprovação | 4 | 2 | 3 | 3 | Paridade+ | R7 |
| 19 | EP-29 | Notificações e preferências | 3 | 2 | 1 | 3 | Fundação | R1 |
| 20 | EP-09 | WhatsApp oficial | 5 | 4 | 4 | 2 | Paridade+ | R2 |
| 21 | EP-12 | Resumo processual e dossiê com linha do tempo | 4 | 3 | 3 | 2 | Paridade+ | R3 |
| 22 | EP-16 | Revisor jurídico assistivo | 4 | 3 | 3 | 2 | Diferencial | R5 |
| 23 | EP-20 | Administração do tenant, planos, billing e metering | 4 | 3 | 3 | 2 | Fundação | R1 |
| 24 | EP-33 | Inteligência de carteira (radar e briefing) | 4 | 3 | 3 | 2 | Além | R6 |
| 25 | EP-19 | Financeiro e honorários | 4 | 4 | 3 | 1 | Paridade | R1 |
| 26 | EP-18 | Relatórios e dashboards de gestão | 3 | 3 | 2 | 1 | Paridade | R5 |
| 27 | EP-30 | Experiência mobile do advogado (PWA) | 3 | 3 | 2 | 1 | Paridade | R6 |
| 28 | EP-10 | Triagem IA com fonte (OCR, classificação, extração) | 5 | 5 | 5 | 0 | Diferencial | R3 |
| 29 | EP-23 | Tribunais, intimações e andamentos | 5 | 5 | 5 | 0 | Paridade | R7 |
| 30 | EP-13 | Biblioteca de modelos .docx e motor de preenchimento | 4 | 4 | 4 | 0 | Diferencial | R4 |
| 31 | EP-26 | Assinatura eletrônica e procurações | 3 | 3 | 3 | 0 | Paridade | R8 |
| 32 | EP-27 | API pública, webhooks e MCP governado | 3 | 3 | 3 | 0 | Além | R9 |
| 33 | EP-31 | Back-office do fornecedor (suporte consentido) | 3 | 3 | 3 | 0 | Fundação | R3 |
| 34 | EP-34 | Playbooks e biblioteca de cláusulas do escritório | 3 | 3 | 3 | 0 | Além | R8 |
| 35 | EP-35 | Multi-unidade, enterprise e self-service | 3 | 4 | 3 | -1 | Além | R9 |
| 36 | EP-25 | Pesquisa jurídica com fonte oficial verificável | 4 | 5 | 5 | -2 | Paridade+ | R8 |

---

## 7. Ordem de entrega: releases R0..R9

Marcos comerciais (ver doc 01 §10): **Piloto fechado** após R2 (R3 para triagem); **Venda assistida** após R4 (ciclo completo até exportação controlada).

### R0 — Fundação e provas
- **Épicos:** EP-01, EP-02 (base), EP-28 (base), EP-36, EP-20 (design de metering), EP-07 (pipeline mínimo para spikes).
- **Spikes:** S-01 fidelidade DOCX (H1, EXP-02); S-02 OCR+LLM com página (H2, EXP-03); S-03 ZDR/contratos (H3, EXP-04); S-04 iniciar verificação de negócio e templates Meta (H5, PEND-10 do doc 01); S-05 viabilidade de intimações (PEND-04); S-06 limites de Queues/Edge/RLS (D1–D5).
- **Entregas:** tenant, auth, papéis, RLS com **testes de isolamento no CI**, log append-only, harness de avaliação de IA, EXP-01 e entrevistas.
- **Saída:** MET-G-01 verde; decisão por hipótese registrada; ADRs D1–D5 propostos.

### R1 — Núcleo operacional
- **Épicos:** EP-03, EP-04, EP-05 (v1), EP-06 (internos + processuais manuais + agenda), EP-07, EP-19 (v0), EP-20 (admin), EP-29; painel administrativo básico dentro de EP-04.
- **Entregas:** cadastro, workspace, tarefas, prazos segregados, agenda, documentos versionados, honorários manuais.
- **Saída:** MET-G-05 verde (prazo processual só humano); HP-09 testada com o piloto.

### R2 — Cliente, comunicação e aprovação de documentos (piloto fechado)
- **Épicos:** EP-08, EP-09, EP-15 (documentos), EP-17 (Índice v1), EP-21 (v1), EP-22 (política, termo de ciência), EP-05 (checklists).
- **Entregas:** solicitação documental ponta a ponta, portal mobile, WhatsApp oficial, aprovação de documentos, Índice, onboarding guiado.
- **Validações:** H4, H5, HP-04, HP-10, HP-06; instrumentação MET-I-01..04.
- **Saída:** primeiro design partner opera casos reais.

### R3 — Triagem IA com fonte
- **Épicos:** EP-10, EP-11, EP-12, EP-20 (metering), EP-31, EP-06 (sugestão de prazo com fonte), EP-28 (contínuo).
- **Entregas:** OCR, classificação, extração com documento+página, evidence viewer, resumo e linha do tempo, modo sombra.
- **Validações:** H2, H3, H6, HP-03; MET-I-05..07; MET-G-04, G-07, G-08 verdes.
- **Saída:** nenhum dado "extraído" sem página; golden set com limiares definidos.

### R4 — Minutas e governança completa (venda assistida)
- **Épicos:** EP-13, EP-14, EP-15 (minutas, exportação), EP-02 (exportações), EP-21 (v2: conversão em lote, migração), EP-11 (na minuta).
- **Entregas:** modelos .docx, geração, editor/versões, aprovação, exportação só aprovada.
- **Validações:** H1; MET-G-02, G-03, G-09 verdes; MET-I-08/09.
- **Saída:** ciclo completo documento→dado com fonte→minuta→aprovação→exportação.

### R5 — Gestão e revisão
- **Épicos:** EP-16, EP-17 (completo), EP-18, EP-05 (v2), EP-10 (evolução), EP-12 (evolução).
- **Validações:** HP-01 (MET-I-12).

### R6 — Financeiro, portabilidade e carteira
- **Épicos:** EP-19 (completo), EP-20 (billing), EP-32, EP-33, EP-30, EP-22 (painel), EP-02 (verificação externa), EP-31 (evolução), EP-18 (financeiros).

### R7 — Tribunais, intimações e andamentos
- **Épicos:** EP-23, EP-24, EP-08 (histórico), EP-09 (evolução), EP-06 (integração).
- **Observação:** se HP-09 falhar no piloto, **antecipar** EP-23 (reordenar), sem alterar escopo.

### R8 — Pesquisa, assinatura e playbooks
- **Épicos:** EP-25, EP-26, EP-34, EP-13 (evolução), EP-16 (evolução com referências).

### R9 — Plataforma aberta e escala
- **Épicos:** EP-27, EP-35, EP-21 (self-service).

### 7.1 Visão de dependências
| Épico | Depende de |
|---|---|
| EP-04 | EP-01, EP-03 |
| EP-06 | EP-04, EP-29 |
| EP-08 | EP-03, EP-04, EP-07, EP-15, EP-29 |
| EP-09 | EP-03, EP-08, EP-22 (consentimento) |
| EP-10 | EP-07, EP-28, EP-22, EP-20 (metering) |
| EP-11, EP-12 | EP-10 |
| EP-13 | EP-01, EP-07 |
| EP-14 | EP-11, EP-13, EP-15 |
| EP-15 | EP-01, EP-02 |
| EP-16 | EP-14, EP-11 |
| EP-17 | EP-05, EP-15 |
| EP-23 | EP-06, EP-10 (para extração em anexos) |
| EP-24 | EP-23, EP-15, EP-09 |
| EP-27 | EP-01, EP-15, EP-02 |

---

## 8. Matriz de paridade (PAR → épico → release)

| PAR | Capacidade | Épico | Release de entrada | Release de completude | Observação |
|---|---|---|---|---|---|
| PAR-01 | Processos, clientes, workspace | EP-03, EP-04 | R1 | R4 | |
| PAR-02 | Prazos, agenda, audiências | EP-06 | R1 | R7 | Prazos processuais manuais até R7 (HP-09) |
| PAR-03 | Portal do cliente | EP-08 | R2 | R7 | |
| PAR-04 | WhatsApp | EP-09 | R2 | R7 | H4/H5 |
| PAR-05 | Financeiro | EP-19 | R1 (v0) | R6 | |
| PAR-06 | Intimações/andamentos | EP-23 | R7 (spike R0) | R9 | Risco comercial RSK-06 |
| PAR-07 | Assinatura/procurações | EP-26 | R8 | R8 | Pode ser antecipado se o piloto exigir |
| PAR-08 | Relatórios/BI/indicadores | EP-17, EP-18 | R2 | R6 | |
| PAR-09 | Mobile | EP-08 (portal), EP-30 | R2 | R6 | |
| PAR-10 | Peças com IA e modelos | EP-13, EP-14 | R4 | R8 | |
| PAR-11 | Pesquisa de jurisprudência | EP-25 | R8 | R8 | |
| PAR-12 | Tradução de andamentos | EP-24 | R7 | R7 | |
| PAR-13 | API/MCP | EP-27 | R9 | R9 | |
| PAR-14 | Migração/importação | EP-21 | R2 (assistida manual) | R4 | |

---

## 9. Matriz rastreável: épico → diferencial → hipótese → requisitos → release

Hipóteses: H1–H7 (BRIEF) e HP-xx (doc 01 §13). "—" = nenhuma hipótese específica (paridade).

| Épico | Diferencial (DIF) | Hipótese(s) | Regras RI | REQ aplicáveis | Métricas | Release |
|---|---|---|---|---|---|---|
| EP-01 | DIF-1 | — | RI-07 | REQ-TEN-001/002, REQ-LGPD-003 | MET-G-01 | R0 |
| EP-02 | DIF-1 | HP-07 | RI-05 | REQ-AUD-001..004 | MET-G-06 | R0 |
| EP-03 | — | — | — | REQ-LGPD-002 | MET-I-11 | R1 |
| EP-04 | — | HP-05 | RI-07 | REQ-GOV-006 | MET-I-11 | R1 |
| EP-05 | DIF-4 | HP-01 | RI-06 | REQ-GOV-007 | MET-I-12 | R1 |
| EP-06 | DIF-1 | HP-09 | RI-04 | REQ-PRZ-001..004 | MET-G-05 | R1 |
| EP-07 | DIF-2 | H2 | RI-05, RI-07 | REQ-AUD-004, REQ-IA-004 | MET-G-01 | R1 |
| EP-08 | DIF-3 | H4, HP-10, HP-04 | — | REQ-UX-001, REQ-IA-002 | MET-I-02..04 | R2 |
| EP-09 | — | H4, H5 | RI-01 | REQ-LGPD-002, REQ-IA-001/002 | MET-G-10 | R2 |
| EP-10 | DIF-2 | H2, H3, H6 | RI-01, RI-02 | REQ-RAS-001/005, REQ-LGPD-001 | MET-I-05/07, MET-G-04/07/08 | R3 |
| EP-11 | DIF-2 | H6, HP-03 | RI-02 | REQ-RAS-002..005 | MET-I-06 | R3 |
| EP-12 | DIF-2 | H6 | RI-02 | REQ-RAS-001 | MET-I-05 | R3 |
| EP-13 | DIF-5 | H1 | RI-03 | REQ-GOV-003 | MET-G-09 | R4 |
| EP-14 | DIF-5, DIF-1 | H1, H6 | RI-01, RI-03 | REQ-GOV-001/004, REQ-IA-003 | MET-I-08/09 | R4 |
| EP-15 | DIF-1 | HP-03 | RI-01, RI-03, RI-05 | REQ-GOV-001..007 | MET-G-02/03/12 | R2/R4 |
| EP-16 | DIF-2 | H6 | RI-02 | REQ-RAS-001 | MET-I-07 | R5 |
| EP-17 | DIF-4 | HP-01 | RI-06 | — | MET-I-12 | R2/R5 |
| EP-18 | DIF-4 | HP-01 | — | — | MET-I-11 | R5 |
| EP-19 | — | H7 | — | — | MET-G-11 | R1/R6 |
| EP-20 | — | H7.3 | — | REQ-LGPD-001 | MET-I-14, MET-G-11 | R1/R3/R6 |
| EP-21 | DIF-3 | H5, HP-05, HP-06, H7.2 | — | — | MET-I-01, MET-I-10 | R2/R4 |
| EP-22 | DIF-6 | H3, HP-04 | — | REQ-LGPD-001, REQ-IA-001 | MET-I-13 | R2 |
| EP-23 | — | HP-09 | RI-04 | REQ-PRZ-002 | MET-G-05 | R7 |
| EP-24 | DIF-1 | H6 | RI-01 | REQ-IA-002 | — | R7 |
| EP-25 | DIF-2 | H2, H6 | RI-02 | REQ-RAS-001 | MET-G-08 | R8 |
| EP-26 | — | — | RI-01 | REQ-GOV-001 | — | R8 |
| EP-27 | DIF-8 | HP-07 | RI-01, RI-03 | REQ-GOV-001..003, REQ-AUD-002 | MET-G-02/03 | R9 |
| EP-28 | DIF-2 | H2, H3, H6 | RI-02 | REQ-RAS-005, REQ-LGPD-001 | MET-G-07/08/11 | R0 |
| EP-29 | — | — | — | — | MET-I-11 | R1 |
| EP-30 | — | — | RI-01 | REQ-GOV-002 | MET-I-11 | R6 |
| EP-31 | DIF-3 | — | RI-05, RI-07 | REQ-LGPD-003 | — | R3 |
| EP-32 | DIF-7 | H7 | — | — | MET-G-14 | R6 |
| EP-33 | DIF-9 | HP-01 | RI-06 | — | MET-I-12 | R6 |
| EP-34 | DIF-5 | H1 | — | — | — | R8 |
| EP-35 | DIF-3 | H7.5 | RI-07 | REQ-TEN-001 | MET-G-01 | R9 |
| EP-36 | todos | H1–H7, HP-01..10 | — | — | — | R0 |

**Cobertura inversa (hipótese → épicos que a validam):** H1 → EP-13, EP-14, EP-34, EP-36; H2 → EP-07, EP-10, EP-25, EP-28; H3 → EP-10, EP-22, EP-28; H4 → EP-08, EP-09; H5 → EP-09, EP-21; H6 → EP-10, EP-11, EP-12, EP-14, EP-16, EP-24, EP-25; H7 → EP-19, EP-20, EP-21, EP-32, EP-35; HP-09 → EP-06, EP-23.

---

## 10. Funcionalidades "além" dos concorrentes (BEY)

| ID | Funcionalidade | Épico | DIF | Evidência de lacuna [BENCH] | Release |
|---|---|---|---|---|---|
| BEY-01 | Visualizador de evidência com estado "conferido por" por campo | EP-11 | DIF-2 | Única alegação (Lavraria) sem mecanismo | R3 |
| BEY-02 | Relatório de conformidade técnica: tentativas negadas de IA, testes de trava em CI | EP-02 | DIF-1 | Trava técnica não descrita (só contratual) | R0/R4 |
| BEY-03 | Trilha imutável com verificação de integridade | EP-02 | DIF-1 | "Imutável" não apareceu em nenhuma fonte | R0/R6 |
| BEY-04 | Revisor assistivo ancorado em página | EP-16 | DIF-2 | Checagem minuta x anexos não aparece | R5 |
| BEY-05 | Índice de Preparação explicado e configurável | EP-17 | DIF-4 | Sem concorrente nas páginas | R2/R5 |
| BEY-06 | Radar de gargalos e briefing do sócio | EP-33 | DIF-9 | Indicadores existem, não prontidão | R6 |
| BEY-07 | Termo de ciência de IA do cliente com registro | EP-22 | DIF-6 | Não encontrado em concorrentes | R2 |
| BEY-08 | Painel de conformidade da política de IA | EP-22 | DIF-6 | Idem | R6 |
| BEY-09 | Aprovação em quatro olhos configurável | EP-15 | DIF-1 | Aprovação só como aviso/opcional | R4 |
| BEY-10 | Teste de fidelidade do modelo .docx pré-go-live | EP-13 | DIF-5 | Claims parciais, mecanismo não descrito | R4 |
| BEY-11 | Console de implantação com prazo-alvo e horas | EP-21 | DIF-3 | Prazo-garantia não encontrado | R2 |
| BEY-12 | Portabilidade total e cancelamento sem fricção | EP-32 | DIF-7 | Reclamações de cancelamento (títulos) | R6 |
| BEY-13 | MCP/API sob as mesmas travas | EP-27 | DIF-8 | MCP existe nos concorrentes, sem governança descrita | R9 |
| BEY-14 | Sugestão de prazo com página da intimação + confirmação humana | EP-06, EP-23 | DIF-1 | Lexio admite limites da calculadora | R3/R7 |
| BEY-15 | Tradução de andamentos com aprovação e registro | EP-24 | DIF-1 | Astrea: aprovação "opcional" | R7 |
| BEY-16 | "O que isto não garante" em cada recurso de IA | EP-10, EP-16, EP-25 | DIF-7 | Lavraria é a única que declara limites | R3 |
| BEY-17 | Orçamento/consumo de IA por caso | EP-20, EP-28 | — | Franquias existem, custo por caso não | R3 |
| BEY-18 | Modo sombra de triagem no escritório | EP-10 | DIF-2 | Não encontrado | R3 |
| BEY-19 | Checklists documentais que aprendem com o escritório | EP-05 | DIF-4 | Não encontrado | R5 |
| BEY-20 | Duplicados, ausentes e ilegíveis com orientação ao cliente | EP-10 | DIF-2 | Parcial | R3 |
| BEY-21 | Linha do tempo com eventos ancorados | EP-12 | DIF-2 | Não encontrado | R3 |
| BEY-22 | Comparador de versões com autoria humano x IA por trecho | EP-14 | DIF-1 | Trilha de alterações é terreno do Word/Claude | R4 |

---

## 11. Premissas, decisões em aberto e interfaces com o Arquiteto

| ID | Ponto | Impacto no backlog |
|---|---|---|
| DEC-B01 | D1 (NestJS x Edge x workers) e D2 (linguagem de worker) | Dimensiona EP-07, EP-10, EP-13 |
| DEC-B02 | D3 (RLS + autorização na aplicação) | Testes de EP-01 (RI-07) |
| DEC-B03 | D4 (provedor de IA único atrás de interface) | EP-28, H3 |
| DEC-B04 | D5 (limites de Queues) | Volume de OCR/WhatsApp (R2/R3) |
| DEC-B05 | Mecanismo da trava técnica de IA (REQ-GOV-001) e da imutabilidade (REQ-AUD-003) | ADR obrigatório antes de R0 sair |

Premissas do PO: (1) implantação inicial assistida e presencial em São Luís; (2) o piloto opera prazos processuais por entrada manual até R7 (HP-09); (3) as histórias são de produto; a decomposição técnica pertence ao Arquiteto/Engenharia.

---

## 12. Pendências de verificação (PEND-B)

Pendências do doc 01 (PEND-01..PEND-14) também se aplicam. Específicas deste documento:

| ID | O que verificar | Onde impacta |
|---|---|---|
| PEND-B01 | Definição operacional de "idêntico" entre versão aprovada e arquivo exportado (hash do conteúdo canônico x do arquivo; PDF e .docx renderizados) | REQ-GOV-003, EP-15 |
| PEND-B02 | Se e quando haverá peticionamento integrado e parecer jurídico sobre isso | REQ-GOV-006 |
| PEND-B03 | Definição verificável de "trilha imutável" (e mecanismo de verificação por terceiros) | REQ-AUD-003, EP-02 |
| PEND-B04 | Segundo fator e métodos suportados pelo provedor de autenticação | US-01-05 |
| PEND-B05 | Política de exportação do dossiê (rascunho de IA x aprovado) | US-12-03 |
| PEND-B06 | Regra de cálculo do Índice de Preparação (pesos, etapas opcionais, tratamento de etapas não aplicáveis); a SPEC só mostra o exemplo de 75% | EP-17 |
| PEND-B07 | Provedor e regras de cobrança Pix/boleto e conciliação | EP-19 |
| PEND-B08 | Tecnologia de notificações push para PWA | EP-30 |
| PEND-B09 | Opções de SSO/ERP/infra dedicada | EP-35 |
| PEND-B10 | Confirmar com a fundadora a interpretação REQ-PRZ-003 (alertas sobre prazo processual confirmado) | EP-06 |
