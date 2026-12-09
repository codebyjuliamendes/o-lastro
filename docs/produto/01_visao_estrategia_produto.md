# 01 — Visão e Estratégia de Produto
## Plataforma de Gestão Jurídica com IA (SaaS multi-tenant para escritórios de advocacia)

Autor: Product Owner sênior (LegalTech B2B SaaS). Documento irmão: `02_epicos_roadmap_backlog.md` (épicos EP-xx, histórias US-xx-nn, releases R0..R9, matriz de rastreabilidade).

---

## 0. Controle do documento

### 0.1 Escopo e premissa central
- **Nenhum escopo é cortado.** Tudo o que a especificação (PDF) e o benchmarking indicam permanece no produto. O que este documento e o backlog definem é a **ordem de construção e de exposição ao mercado** (releases R0..R9), nunca a exclusão de capacidades. Quando uma capacidade é "tardia", ela está sequenciada, com dependências e critérios de entrada explícitos (PRN-12).
- Posicionamento: produto **muito superior** aos concorrentes em **verificabilidade** (origem de cada dado, aprovação registrada, limites declarados), **com paridade completa** nas capacidades de gestão que o mercado já trata como obrigatórias (processos, prazos, financeiro, portal, WhatsApp, intimações, assinatura).

### 0.2 Fontes
| Código | Fonte | Observação |
|---|---|---|
| SPEC | Especificação completa do produto (PDF, 12 páginas) | Módulos A–D, seções 3–7; preços da seção 6.3 tratados como hipótese H7 |
| BENCH | `/home/claude/reports/Benchmarking software jurídico Brasil.md` e notas de pesquisa | Evidência majoritariamente de marketing do fornecedor |
| BRIEF | `00_BRIEF_COMPARTILHADO.md` | Regras invioláveis, diferenciais, hipóteses H1–H7, regras de escrita |

### 0.3 Níveis de evidência usados neste documento
- **[V]** declarado pelo fornecedor (marketing, não verificado). **[T]** terceiro (agregador, imprensa, entidade). **[INF]** inferência do PO sobre as fontes. **[HIP]** hipótese a validar (ID H1–H7 do BRIEF, ou HP-xx definida na seção 13).
- "Não encontrado" nas páginas públicas **não significa** "não existe". Toda afirmação de lacuna de concorrente é sujeita à hipótese **HP-07** (a lacuna é de produto, não só de comunicação).

### 0.4 Convenções de ID (estáveis; usadas nos dois documentos)
| Prefixo | Significado | Prefixo | Significado |
|---|---|---|---|
| VIS | Visão/objetivo estratégico | MOAT | Barreira defensável |
| PER | Persona | PLN | Plano/precificação (hipótese) |
| JTBD | Job to be done | GTM | Go-to-market |
| PRN | Princípio de produto | IMP | Implantação assistida |
| RI | Regra inviolável (RI-01..RI-07 = regras 1..7 do BRIEF) | MET-N / MET-I / MET-G | Métrica norte / entrada / guarda-corpo |
| DIF | Diferencial (DIF-1..DIF-5 = ranking do BRIEF; DIF-6..DIF-9 = adicionados pelo PO) | EXP | Experimento de validação |
| PAR | Paridade obrigatória | HP | Hipótese de produto adicional (H1–H7 vêm do BRIEF) |
| RSK | Risco de produto | PEND | Pendência de verificação |

**Regras invioláveis (RI)** — transcritas do BRIEF e referenciadas em ambos os documentos:
| ID | Regra |
|---|---|
| RI-01 | IA nunca aprova, assina ou protocola — trava técnica, não só política |
| RI-02 | Todo dado extraído cita documento + página (rastreabilidade) |
| RI-03 | Exportação só após aprovação formal e idêntica à última versão aprovada |
| RI-04 | Prazos internos automatizados; prazos processuais sempre manuais/confirmados por humano |
| RI-05 | Histórico de auditoria e versões imutável |
| RI-06 | Índice de Preparação Processual por caso |
| RI-07 | Isolamento por tenant provado por testes automatizados em CI |

**Diferenciais (DIF)**:
| ID | Diferencial | Origem |
|---|---|---|
| DIF-1 | Governança com aprovação humana registrada (trava técnica, trilha imutável, exportação condicionada) | BRIEF #1 |
| DIF-2 | Rastreabilidade por página, clicável, até o documento do caso + revisor assistivo ancorado em página | BRIEF #2 (inclui item 3 do BENCH) |
| DIF-3 | Implantação assistida em São Luís e no Nordeste (prazo-alvo, presença regional, treinamento) | BRIEF #3 |
| DIF-4 | Gestão de equipe com Índice de Preparação Processual | BRIEF #4 |
| DIF-5 | Minuta no .docx do escritório com fidelidade formal (requisito de qualidade, não bandeira) | BRIEF #5 |
| DIF-6 | Conformidade OAB/LGPD operacional (termo de ciência de IA do cliente, registro de uso de IA, política do escritório) | PO |
| DIF-7 | Transparência de limites e portabilidade (declara o que cada IA não garante; exportação total; cancelamento sem fricção) | PO |
| DIF-8 | IA externa governada (API/MCP sujeitos às mesmas travas e à mesma trilha) | PO |
| DIF-9 | Inteligência de carteira (radar de gargalos, briefing do sócio) construída sobre o Índice e a trilha | PO |

---

## 1. Visão, missão e objetivos estratégicos

**VIS-01 — Visão.** Ser a plataforma em que o escritório de advocacia pode **usar IA com a confiança de quem consegue provar** de onde veio cada dado, quem aprovou cada peça e o que a máquina não fez.

**VIS-02 — Missão.** Dar a escritórios de 1 a 15 advogados, a começar pelo Maranhão e pelo Nordeste, uma operação jurídica digital **pronta para uso em 14 a 21 dias** [SPEC §6.1, ver HP-06], na qual: o escritório administra; o advogado executa e valida; a IA auxilia e automatiza; o cliente participa e acompanha (SPEC §0).

**VIS-03 — Tese.** O mercado já tem gestão, prazos, financeiro, portal e "IA de peças". O que falta, segundo o benchmarking, são **provas**: quase nenhum concorrente descreve de forma verificável a rastreabilidade por página nem uma trava técnica que impeça a IA de agir sem aprovação [BENCH, resposta curta e conclusão]. A camada de IA tende a virar commodity (concorrentes já conectam Claude/ChatGPT via MCP) [BENCH, ameaças]; a vantagem sustentável está em **dados, fluxo e controle**, não em geração de texto.

**Objetivos estratégicos (ordenados)**
| ID | Objetivo | Resultado observável |
|---|---|---|
| VIS-04 | Provar a tese de verificabilidade com escritórios reais | Design partners em São Luís aprovam e usam o ciclo documento→dado com fonte→aprovação (EXP-01..EXP-06) |
| VIS-05 | Atingir paridade funcional de gestão sem sacrificar as regras invioláveis | Matriz PAR (doc 02, seção 8) toda coberta por épico e release |
| VIS-06 | Fazer da implantação assistida um produto repetível | Go-live no prazo-alvo, com horas de implantação medidas e decrescentes (MET-I-10) |
| VIS-07 | Construir confiança regulatória | Termo de ciência de IA, registro de uso e trilha prontos para "auditoria" no sentido da Recomendação OAB (verificar texto oficial; PEND-01) |
| VIS-08 | Reter | Escritório que sai leva seus dados e quem fica não consegue replicar o que a plataforma acumulou (MOAT-01..MOAT-03, DIF-7) |

---

## 2. Contexto e problema

### 2.1 Dados de mercado usados (todos com ressalvas do BENCH)
| Fato | Valor | Fonte / ressalva |
|---|---|---|
| Advogados no Maranhão | 26.638 (coluna "advogados"; quadro total com estagiários: 29.391); Brasil: 1.515.611 | CFOAB, consulta em 07/12/2026 [T]; sempre citar a coluna usada |
| Advogados no Nordeste (nove UFs) | 274.807 (cálculo próprio do BENCH), ~18,1% do país | [INF] sobre linhas do CFOAB |
| Concentração em São Luís | 63,66% dos inscritos (out/2022); mas 53% dos advogados do MA atuam exclusivamente no interior (Perfil ADV) | [T]; medidas diferentes (inscrição x atuação); **não** permite concluir que o mercado é concentrado na capital |
| Autonomia | 72% dos advogados brasileiros se declaram autônomos; 29% em empresas/sociedades (categorias sobrepostas) | [T]. Aplicar 29% ao MA daria ~7,7 mil em sociedades: **ilustrativo, forte incerteza** |
| Adoção de IA | 77% de uso frequente; apenas 34% das organizações com orçamento dedicado; ~51% sem diretrizes formais | [T] (OAB-SP; Capital Aberto); viés de respondentes engajados; sem recorte MA |
| Entrada de preço dos concorrentes | R$ 209–229/mês (Astrea Up anual/EasyJur Start/ADVBOX Essencial); Astrea Light grátis por 1 ano | [V]; ver seção 9 |
| Player local | Nenhum software de gestão jurídica sediado em São Luís/MA encontrado | [INF]: ausência na web não prova ausência no mercado; checar LinkedIn, Sebrae-MA, AB2L |
| Número de escritórios (sociedades) por UF | **Não encontrado** — o dado mais importante que falta | PEND-02 |

### 2.2 O problema em uma frase (por ator)
- **Sócio:** não sabe, sem perguntar, o estado real do trabalho; teme usar IA sem controle (e sem registro) e ser responsabilizado.
- **Associado:** gasta horas em triagem de documentos e em transcrever fatos para a minuta; não confia em IA que não mostra a origem.
- **Estagiário/paralegal e administrativo:** perseguem clientes por documentos via mensagens soltas; retrabalham arquivos.
- **Cliente:** não sabe o que falta enviar nem em que pé está o caso; abre-se mão de segurança ao mandar documentos por aplicativo pessoal.
- **Gestor:** convive com planilhas, sem indicador de gargalo nem de prontidão.

### 2.3 Cinco gargalos da SPEC (§1.2) e sua tradução em capacidades
| Gargalo (SPEC) | Capacidade do produto | Épicos |
|---|---|---|
| Visibilidade gerencial | Painel, indicadores, Índice de Preparação | EP-17, EP-18, EP-33 |
| Automação documental | Solicitação, lembretes, triagem | EP-08, EP-09, EP-10 |
| Comunicação estruturada | WhatsApp oficial e portal | EP-08, EP-09 |
| Produção centralizada | Modelos .docx e minutas | EP-13, EP-14 |
| Controle de gargalos | Prazos internos, tarefas, alertas, inatividade | EP-05, EP-06, EP-17 |

---

## 3. Posicionamento frente aos concorrentes

### 3.1 Declaração de posicionamento
> Para **escritórios de advocacia de 1 a 15 advogados** que já usam (ou querem usar) IA no trabalho, mas não podem abrir mão de controle, a **Plataforma** é a gestão jurídica em que **cada dado extraído por IA tem documento e página de origem, cada peça só sai depois da aprovação registrada de um advogado e cada limite da IA é declarado** — implantada em 14 a 21 dias por uma equipe que atende na sua cidade. Ao contrário de suítes que tratam a supervisão humana como um aviso e de IAs gerais que redigem sem contexto de carteira, a Plataforma torna a Recomendação de supervisão da OAB um **requisito de produto verificável**, não uma promessa.

Nota de claims: a Recomendação OAB 01/2024 é **orientativa**; os itens citados no BENCH vêm de resumo de ferramenta e **devem ser conferidos no PDF oficial** antes de qualquer citação literal (PEND-01). O produto não alega "conformidade garantida" com a OAB.

### 3.2 Mapa competitivo por grupo
| Grupo | Integrantes (BENCH) | Força | Fragilidade relevante para nós | Como respondemos |
|---|---|---|---|---|
| G1 Suítes de gestão incumbentes | Astrea, Projuris ADV, ADVBOX, EasyJur | Base instalada declarada, cobertura funcional ampla, financeiro, intimações | Supervisão humana como aviso; rastreabilidade por página e trava técnica não documentadas; reclamações de suporte, importação e cancelamento (apenas títulos do Reclame Aqui) | Paridade + governança verificável + implantação com prazo e presença regional |
| G2 AI-first pequenos | Lavraria, Escritório.APP, Lexio, Advogue Plus | Preço baixo (R$ 50–R$ 500), velocidade, MCP; Lavraria alega "trecho e página"; Lexio "nada entra sem o seu clique"; Escritório.APP registro de atividades | Sem verificação independente; mecanismos não descritos; sem implantação regional; autoatendimento sem SLA | Provar o mecanismo (demonstrável, auditável); não disputar preço de entrada |
| G3 Assistentes/pesquisa de IA | Jurídico AI, Jusbrasil/Jus IA | Pesquisa, jurisprudência com link ao tribunal, base de usuários enorme | Não são gestão; referências a fontes jurídicas, não a documentos do caso | Pesquisa (EP-25) integrada ao caso e à trilha |
| G4 IAs gerais | Claude for Legal, ChatGPT, Copilot no Word | Redação no Word, trilha de alterações, "link para a passagem exata" | Páginas lidas não mencionam Brasil, português, PJe nem gestão de carteira; sem preço público | Integração com carteira, prazos, governança alinhada à OAB, implantação local; **aceitar** que minuta/Word é território comum (DIF-5 é requisito, não bandeira) |

### 3.3 Onde a Plataforma é superior (e quão forte é a evidência)
| DIF | Superioridade pretendida | Evidência de lacuna [BENCH] | Dificuldade de cópia | Contraevidência a monitorar |
|---|---|---|---|---|
| DIF-1 | Aprovação humana registrada + trava técnica de IA + exportação condicionada + trilha imutável | Forte. Lexio alega "nada entra sem o seu clique"; Escritório.APP tem "registro de atividades" com antes/depois; **"imutável" não apareceu em nenhuma fonte** | Média (decisão de arquitetura) | Astrea e Escritório.APP vendem IA que age sozinha como vantagem; posicionar "IA que não age sozinha" pode soar menos automático (RSK-05) |
| DIF-2 | Cada dado extraído → documento + página clicáveis; revisor assistivo ancorado | Forte. Única alegação positiva: Lavraria ("trecho e página"), sem mecanismo; Claude for Legal promete link à passagem exata | Média-alta (ancorar em PDF e OCR de baixa qualidade) | Concorrentes podem ter o recurso sem divulgar (HP-07) |
| DIF-3 | Implantação assistida regional com prazo-alvo | Média. Projuris ADV e ADVBOX já anunciam implantação/migração assistida; **prazo-garantia e presença regional não encontrados** como claim | Alta para presença física; baixa escala | Demanda regional pagante não verificada (H7) |
| DIF-4 | Índice de Preparação como ferramenta de gestão | Fraca no geral (Projuris, ADVBOX e Astrea cobrem indicadores); **média só para o índice** | Baixa (incumbentes têm os dados) | Ausência de claim ≠ ausência de recurso |
| DIF-5 | Minuta no .docx do escritório | Fraca (claims parciais; território de Claude/Copilot) | Baixa | Tratar como requisito de qualidade (H1) |
| DIF-6..9 | Conformidade OAB operacional; transparência e portabilidade; MCP governado; inteligência de carteira | Propostos pelo PO como extensão coerente dos DIF-1/2/4; evidência indireta (OAB 4.x via resumo; reclamações de cancelamento; MCP dos concorrentes) | Média | Validar em EXP-04, EXP-07 |

**Coesão como diferencial maior:** DIF-1, DIF-2 e DIF-3 reforçam-se — o revisor só vale se cada divergência aponta a página; a aprovação só é auditável se o registro referencia exatamente o que foi revisado [BENCH]. A defesa é a **combinação**, não o item isolado.

### 3.4 Paridade obrigatória (table stakes)
O que os concorrentes entregam e o mercado trata como mínimo. Entram **todos** (nenhum cortado); a ordem está no doc 02, seção 8.
| PAR | Capacidade de paridade | Quem declara [V] | Épico(s) |
|---|---|---|---|
| PAR-01 | Cadastro de processos, clientes, workspace do caso | Todos de gestão | EP-03, EP-04 |
| PAR-02 | Prazos, agenda, audiências, lembretes | Todos de gestão | EP-06 |
| PAR-03 | Portal do cliente | Astrea, Projuris, Advogue, Lavraria | EP-08 |
| PAR-04 | WhatsApp integrado | Projuris, EasyJur, Escritório.APP, Lexio, Advogue | EP-09 |
| PAR-05 | Financeiro: honorários, despesas, cobrança (Pix/boleto), comissões | Astrea, Projuris, ADVBOX, Lexio, Escritório.APP | EP-19 |
| PAR-06 | Captura de intimações/andamentos (OAB, DJEN, tribunais) | Astrea, Projuris, ADVBOX, EasyJur, Escritório.APP, Advogue | EP-23 |
| PAR-07 | Assinatura eletrônica / procurações | Escritório.APP, Lexio, Advogue | EP-26 |
| PAR-08 | Relatórios, BI e indicadores de equipe | Astrea, Projuris, ADVBOX | EP-17, EP-18 |
| PAR-09 | App/experiência mobile | Astrea, Projuris | EP-08, EP-30 |
| PAR-10 | Geração de peças com IA e modelos do escritório | Astrea (5 modelos), ADVBOX, EasyJur, Escritório.APP, Lexio, Jurídico AI | EP-13, EP-14 |
| PAR-11 | Pesquisa de jurisprudência com fonte | Astrea (Jux), Lavraria, Jurídico AI, Jusbrasil | EP-25 |
| PAR-12 | Tradução de andamentos para o cliente | Astrea | EP-24 |
| PAR-13 | API/MCP | EasyJur, Advogue, Jurídico AI | EP-27 |
| PAR-14 | Migração/importação de outro sistema | Projuris, ADVBOX, EasyJur | EP-21 |

**Observação de risco comercial:** captura de intimações (PAR-06) é o ponto onde "backend-first sem integração com tribunais" pode impedir comparação [BENCH, risco de execução]. A entrada de prazos processuais é **manual/assistida** desde R1 (compatível com RI-04) e a captura automática é sequenciada em R7, com spike de viabilidade em R0 (HP-09, PEND-04).

### 3.5 Mensagens e limites de claims
| Permitido (após prova no produto) | Proibido |
|---|---|
| "Cada dado extraído mostra o documento e a página de origem." | "IA sem alucinação", "sem erro", "100% preciso" |
| "A IA não aprova, não assina e não protocola — isso é bloqueado pelo sistema." (somente após teste de CI da RI-01 demonstrável) | "Conformidade total com a OAB" / "aprovado pela OAB" |
| "Só exporta o que um advogado aprovou, idêntico à versão aprovada." | "Substitui o advogado/parecer" ou qualquer opinião de êxito (OAB 2.4/3.1 via resumo; PEND-01) |
| "Implantação em 14 a 21 dias" (após medição em design partners; HP-06) | Prometer prazo antes de medir |
| "Seus dados saem com você." | Pacote que misture preço único de tecnologia e serviço jurídico; remuneração atrelada a resultado (Resolução OAB-RJ 616/2026, ad referendum, via resumo de imprensa; PEND-03) |

Cada recurso de IA publica um bloco **"O que isto não garante"** (PRN-09), seguindo o exemplo da Lavraria, que admite que sua conferência confirma só a presença do trecho, não vigência nem correspondência [BENCH].

### 3.6 Resposta à ameaça das IAs gerais (G4)
1. Não competir em "quem escreve melhor": minuta no Word é terreno de Claude/Copilot. A Plataforma exige que a minuta nasça **do caso** (dados com fonte, modelo homologado, fluxo do escritório) e **só exporte aprovada**.
2. Competir em **carteira, prazos, governança alinhada à OAB, rastreabilidade por documento do caso e implantação local** — onde as páginas lidas de G4 não mostram cobertura no Brasil [INF, não verificado].
3. Oferecer **API/MCP governados** (EP-27, DIF-8): o advogado que prefere Claude/ChatGPT usa-os **sobre** a Plataforma, sob as mesmas travas (RI-01, RI-03, RI-05). Convertemos a ameaça em canal.

---

## 4. Personas

Personas construídas a partir da SPEC (ambientes Administração/Advogado/Cliente/IA) e do BENCH; **não houve pesquisa de campo** — todas são [HIP] a validar na entrevista-piloto (EXP-07). Em escritórios pequenos, papéis acumulam (sócio = advogado = gestor): o sistema suporta perfis múltiplos por usuário.

### PER-01 — Sócio / titular
| Atributo | Descrição |
|---|---|
| Perfil | Decide a compra; responde ética e civilmente; quer crescer sem aumentar proporcionalmente a equipe administrativa (SPEC §1.1) |
| Dores | Falta de visibilidade sem perguntar; medo de IA sem supervisão e sem registro (Recomendação OAB 3.1/3.6/3.7, via resumo); dependência de planilha; custo de erro (prazo, peça errada) |
| Ganhos | Painel do que está parado; certeza de que nada saiu sem aprovação; prova de supervisão; indicador de prontidão |
| Permissões | Todas as aprovações finais; configuração de política de IA; auditoria; relatórios; billing |
| Funcionalidades-chave | EP-17, EP-18, EP-33, EP-15, EP-22, EP-02 |
| Sucesso | Consegue responder "qual caso está pronto e qual está travado" sem perguntar a ninguém; aprova em poucos cliques |
| Objeções previstas | "Mais caro que o que já uso" (entrada de R$ 209–229 nos concorrentes); "IA que não age sozinha parece menos moderna" (RSK-05); "e a intimação?" (PAR-06) |

### PER-02 — Advogado associado
| Atributo | Descrição |
|---|---|
| Perfil | Executa o caso; valida documentos; redige e ajusta minutas; carrega carteira |
| Dores | Triagem manual de PDFs/fotos; refazer cabeçalhos/formatação; desconfiança de IA que não mostra a origem; alternar entre planilha, pasta, WhatsApp e Word |
| Ganhos | Workspace único; fatos prontos com fonte; minuta no modelo do escritório; revisor apontando divergências |
| Permissões | Carteira própria; aprovação de documentos/minutas **conforme política**; sem acesso a carteiras alheias (salvo atribuição) |
| Funcionalidades-chave | EP-04, EP-07, EP-10, EP-11, EP-12, EP-13, EP-14, EP-16 |
| Sucesso | Confere um dado em um clique; termina a primeira versão da minuta em menos tempo sem perder controle |
| Objeções | "Vou perder tempo aprovando" (RSK-04, HP-03); "e se a IA errar a página?" (H2, H6) |

### PER-03 — Estagiário / paralegal
| Atributo | Descrição |
|---|---|
| Perfil | Operação do dia a dia sob supervisão (Recomendação 3.6 via resumo: sócios supervisionam associados e estagiários que usam IA) |
| Dores | Perseguir clientes por documentos; cadastro repetitivo; insegurança sobre o que pode fazer |
| Ganhos | Checklists; lembretes automáticos; tarefas claras; limites visíveis do que precisa de aprovação |
| Permissões | Cadastro, upload, pré-triagem, preparação de rascunhos; **não aprova** documentos/minutas (configurável) |
| Funcionalidades-chave | EP-05, EP-07, EP-08, EP-10 |
| Sucesso | Não precisa lembrar prazos de envio do cliente; sabe o que está pendente |
| Objeções | Medo de "ser monitorado" (mitigar: transparência do que é registrado) |

### PER-04 — Administrativo / secretaria
| Atributo | Descrição |
|---|---|
| Perfil | Agenda, atendimento, cobrança de documentos, financeiro básico, organização de arquivos |
| Dores | Mensagens manuais repetitivas; arquivos soltos em WhatsApp pessoal; conciliação manual |
| Ganhos | Solicitações automáticas; lembretes; agenda; honorários |
| Permissões | Agenda, clientes, solicitações, financeiro (conforme papel); sem acesso a conteúdo jurídico sensível por padrão |
| Funcionalidades-chave | EP-03, EP-06, EP-08, EP-09, EP-19 |
| Sucesso | Cliente envia documento sem ligar; cobra sem planilha |

### PER-05 — Cliente final
| Atributo | Descrição |
|---|---|
| Perfil | Pessoa física (ou pequena empresa); celular como dispositivo principal; baixo letramento digital possível (HP-10) |
| Dores | Não sabe o que enviar nem o que está acontecendo; receio de mandar documento sensível por canal inseguro; juridiquês |
| Ganhos | Pendências claras, upload pelo celular sem criar senha, status do documento, informação autorizada pelo advogado |
| Permissões | Somente processos/documentos/atualizações **explicitamente autorizados** (SPEC Módulo C) |
| Funcionalidades-chave | EP-08, EP-09, EP-22, EP-24 |
| Sucesso | Envia o documento certo na primeira vez; entende o termo de uso de IA (OAB 4.x via resumo; HP-04) |
| Objeções | Desconfiança de link no WhatsApp (golpes) — mitigar com identificação do escritório e mensagens previsíveis |

### PER-06 — Gestor de escritório (office manager / controladoria)
| Atributo | Descrição |
|---|---|
| Perfil | Administra equipe, carteiras, produtividade e processos; em bancas pequenas é o sócio |
| Dores | Não enxerga gargalos; redistribui trabalho "no escuro"; relatórios manuais |
| Ganhos | Distribuição de carteiras; tarefas atrasadas por responsável; tempo médio entre etapas; Índice de Preparação |
| Permissões | Usuários, papéis, carteiras, modelos, fluxos, relatórios; **não** aprova mérito jurídico (configurável) |
| Funcionalidades-chave | EP-01, EP-05, EP-17, EP-18, EP-20, EP-21, EP-33 |
| Sucesso | Redistribui carga com base em dados; vê processos parados sem perguntar |
| Objeções | Índice "de vaidade" sem consequência (HP-01) |

### Personas secundárias (internas ao ecossistema)
| ID | Persona | Papel no produto | Épicos |
|---|---|---|---|
| PER-07 | Implantador (equipe da Plataforma) | Executa o roteiro de 14–21 dias, converte modelos .docx, migra carteira, homologa WhatsApp | EP-21, EP-31, EP-13 |
| PER-08 | Encarregado de dados / responsável por LGPD (do escritório ou terceirizado) | Política de IA, registros, atendimento de titulares, retenção | EP-22, EP-32 |

---

## 5. Jobs to be done

Formato: *Quando [situação], quero [capacidade], para [resultado].*

| ID | Persona | Job | Épicos |
|---|---|---|---|
| JTBD-01 | PER-01 | Quando preciso decidir se uma peça pode sair, quero ver o que a IA extraiu com origem e o que o revisor apontou, para aprovar com segurança e deixar registro | EP-11, EP-15, EP-16 |
| JTBD-02 | PER-01 | Quando a OAB ou um cliente questiona o uso de IA, quero provar quem aprovou o quê e o que a IA fez, para demonstrar supervisão | EP-02, EP-22 |
| JTBD-03 | PER-01/06 | Quando começa a semana, quero saber o que está parado, atrasado ou pronto, para redistribuir esforço sem interrogar a equipe | EP-17, EP-33 |
| JTBD-04 | PER-01 | Quando considero trocar de sistema, quero migrar sem perder histórico e poder sair levando meus dados, para não ficar refém | EP-21, EP-32 |
| JTBD-05 | PER-02 | Quando recebo documentos novos de um caso, quero que sejam lidos, classificados e resumidos com fonte, para começar a análise pelo que importa | EP-10, EP-12 |
| JTBD-06 | PER-02 | Quando duvido de um dado extraído, quero abrir o documento na página exata em um clique, para conferir em segundos | EP-11 |
| JTBD-07 | PER-02 | Quando preciso redigir uma peça, quero partir do modelo do escritório já preenchido com fatos do caso, para não refazer formatação nem digitar fatos | EP-13, EP-14 |
| JTBD-08 | PER-02 | Quando termino a minuta, quero que algo aponte divergências, campos vazios e referências sem fonte, para reduzir erro antes da aprovação | EP-16 |
| JTBD-09 | PER-02/01 | Quando recebo uma intimação, quero registrar o prazo processual com a origem e confirmá-lo, para ninguém depender de memória | EP-06, EP-23 |
| JTBD-10 | PER-03 | Quando um cliente precisa enviar documentos, quero criar a solicitação a partir de um checklist e deixar os lembretes automáticos, para não perseguir | EP-08, EP-09 |
| JTBD-11 | PER-03 | Quando tenho dúvida sobre o que posso fazer sozinho, quero limites claros e filas de aprovação, para trabalhar com segurança | EP-01, EP-15 |
| JTBD-12 | PER-04 | Quando o cliente tem pendências, quero mensagens oficiais agendadas dentro de regras de horário e frequência, para não incomodar nem perder o prazo interno | EP-09 |
| JTBD-13 | PER-04 | Quando fecho um atendimento, quero registrar honorários e acompanhar recebimentos, para não conciliar em planilha | EP-19 |
| JTBD-14 | PER-05 | Quando o escritório me pede algo, quero enviar pelo celular sem criar senha e saber se foi aceito, para resolver rápido | EP-08 |
| JTBD-15 | PER-05 | Quando quero saber do meu caso, quero ver o que o advogado autorizou em linguagem simples, para não precisar ligar | EP-08, EP-24 |
| JTBD-16 | PER-05 | Quando o escritório usa IA no meu caso, quero entender finalidade, limites e riscos e poder pedir atendimento humano, para decidir com consentimento | EP-22 |
| JTBD-17 | PER-06 | Quando uma carteira está sobrecarregada, quero ver volume por advogado e tempo médio entre etapas, para redistribuir | EP-05, EP-17 |
| JTBD-18 | PER-06 | Quando contrato novo cliente, quero cadastro, portal e checklist prontos automaticamente, para entrar em operação rápido | EP-03, EP-05, EP-08 |
| JTBD-19 | PER-07 | Quando implanto um escritório, quero um roteiro com checklist, conversão de modelos e homologação, para cumprir o prazo-alvo | EP-21 |
| JTBD-20 | PER-08 | Quando um titular pede acesso/eliminação, quero localizar e responder com prova, para cumprir LGPD | EP-22, EP-32 |

---

## 6. Princípios de produto

| ID | Princípio | Implicação prática | Regras / DIF |
|---|---|---|---|
| PRN-01 | **Provar antes de prometer.** Capacidade só entra na comunicação quando demonstrável (teste em CI, demo com documentos plantados) | Cada claim de marketing tem um teste ou evidência associada | DIF-1, DIF-2 |
| PRN-02 | **O humano decide; a IA propõe.** A trava é técnica (a IA não tem capacidade de aprovar/assinar/protocolar), não só política | Principal de IA sem permissões de aprovação; teste automatizado tenta e falha | RI-01 |
| PRN-03 | **Toda saída de IA tem origem clicável.** Sem origem, o dado não é tratado como "extraído" | Citação documento+página persistida; UI abre a página | RI-02 |
| PRN-04 | **Prazo processual é decisão humana; prazo interno é automação.** O sistema nunca "decide" nem "baixa" prazo processual | Segregação visual e de dados; confirmação humana com identificação | RI-04 |
| PRN-05 | **Nada some.** Versões e auditoria imutáveis; correção é nova versão, nunca sobrescrita | Append-only; exportações atreladas à versão aprovada | RI-03, RI-05 |
| PRN-06 | **Fricção proporcional ao risco.** Aprovação formal é obrigatória onde o risco é alto (minuta, exportação), leve onde é baixo (documento legível e conferido). Evita que a governança vire burocracia | Níveis de aprovação configuráveis; atalhos de teclado; revisão em lote com amostragem rastreada (HP-03) | DIF-1 |
| PRN-07 | **O escritório continua sendo o escritório.** Modelos, cabeçalhos, voz, fluxos e nomenclatura são dele | .docx do cliente como fonte de verdade; sem "template da plataforma" imposto | DIF-5 |
| PRN-08 | **Cliente sem fricção.** Sem senha, mobile-first, link seguro e curto, linguagem simples | Magic link, upload por foto, status claro | PER-05 |
| PRN-09 | **Declarar limites.** Cada recurso de IA informa o que não garante (confiança, qualidade de OCR, escopo) | Bloco "O que isto não garante" na UI e na documentação | DIF-7 |
| PRN-10 | **Implantação é parte do produto.** O prazo-alvo, o roteiro e as ferramentas do implantador têm backlog próprio | Console de implantação (EP-21) com métricas de horas e prazo | DIF-3 |
| PRN-11 | **Privacidade e tenant por padrão.** Menor privilégio; minimização de dados enviados à IA; isolamento provado | Testes de isolamento em CI; ZDR verificado | RI-07 |
| PRN-12 | **Completo por design, entregue em ordem.** Nada é cortado; capacidades tardias são sequenciadas, com feature flags e planos, não removidas | Roadmap em releases com dependências explícitas | — |
| PRN-13 | **Portabilidade gera confiança.** O escritório pode sair levando dados e histórico | Exportação total; cancelamento sem fricção | DIF-7 |

---

## 7. Proposta de valor

### 7.1 Por persona
| Persona | Proposta de valor (uma frase) | Prova (o que mostramos na demo) |
|---|---|---|
| PER-01 Sócio | "Veja o que está pronto, parado ou atrasado — e só aprove o que você consegue verificar." | Painel + Índice + fila de aprovações com fonte |
| PER-02 Associado | "Dados do caso com origem em um clique e a minuta já no modelo do escritório." | Evidence viewer + minuta .docx no timbrado |
| PER-03 Estagiário | "Checklists e lembretes que trabalham por você, com limites claros do que pede aprovação." | Solicitação documental ponta a ponta |
| PER-04 Administrativo | "O cliente envia sozinho; você acompanha e cobra sem planilha." | Portal + WhatsApp + honorários |
| PER-05 Cliente | "Saiba o que enviar, envie pelo celular em um minuto e acompanhe o que o seu advogado liberar." | Portal mobile por link |
| PER-06 Gestor | "Distribua a carga com dados e enxergue gargalos antes de virarem atraso." | Indicadores + radar |

### 7.2 Para o escritório (proposta consolidada)
1. **Controle verificável de IA** (DIF-1/2/6): trava técnica, origem por página, trilha imutável, termo de ciência do cliente.
2. **Operação documental automatizada** (SPEC Módulos C e 4): solicitação → lembrete → triagem → validação.
3. **Produção no seu modelo** (DIF-5): minuta no .docx do escritório, exportação só após aprovação.
4. **Gestão com prontidão** (DIF-4/9): Índice de Preparação e radar de gargalos.
5. **Entrada assistida** (DIF-3): operação pronta em 14–21 dias, com treinamento prático.
6. **Saída garantida** (DIF-7): seus dados e seu histórico são seus.

### 7.3 Ancoragem econômica (a validar)
A SPEC ancora o investimento na "economia de horas administrativas" e na substituição de triagem manual (§6). **Não há dado de horas economizadas**: é a principal hipótese de valor mensurável (MET-I-04, MET-I-05; H7). Projetar benefício antes da medição no piloto é proibido na comunicação (seção 3.5).

---

## 8. Moat (barreiras defensáveis)

Avaliação honesta: nenhum item é intransponível isoladamente; a defesa é a **soma acumulativa**. Classificação: Força = Baixa/Média/Alta (impacto no custo de cópia); Prazo = tempo até a barreira se firmar.

| ID | Barreira | Mecanismo | Força | Como se erode / como reforçar |
|---|---|---|---|---|
| MOAT-01 | **Grafo de proveniência por página** acumulado por escritório (dados extraídos → documento/página → conferido por humano → peça) | Concorrente pode copiar a UI, mas não o histórico acumulado nem a conferência humana registrada por campo | Alta (com o tempo) | Erode se concorrente lançar recurso equivalente e migrar dados. Reforçar: conferência humana por campo (dado de ouro para o golden set, MOAT-04), exportação **sem** perder as referências |
| MOAT-02 | **Acervo de modelos .docx convertidos e fluxos por especialidade**, parametrizados na implantação | Custo de troca: o escritório investiu 14–21 dias de parametrização | Média | Erode com portabilidade (que prometemos, DIF-7). Reforçar: valor acima do arquivo (campos, regras, fluxos, aprovações vinculadas) |
| MOAT-03 | **Presença e relacionamento regional** (implantação, treinamento, suporte em São Luís/Nordeste) | Equipe local; reputação por indicação em comunidade pequena | Média-alta regionalmente; baixa em escala | Erode se incumbentes abrirem escritórios locais (Projuris abriu unidade em Fortaleza em 2019 [T]). Reforçar: parcerias com seccionais (VERIFICAR; PEND-05), cases locais |
| MOAT-04 | **Golden sets e avaliação contínua em português jurídico brasileiro**, com correções humanas consentidas | Medição de acurácia de extração/OCR por tipo de documento do Nordeste; sem treinar modelos de terceiros (ZDR, H3) | Média | Reforçar: EP-28; uso de correções **apenas** com base contratual e consentimento (PEND-06) |
| MOAT-05 | **Arquitetura das travas** (RI-01, RI-03, RI-05, RI-07) provada em CI e auditável por terceiros | Difícil de adicionar depois a produto desenhado para IA que "age" | Média | Copiável por produto novo; reforçar com relatório de conformidade técnica exportável (EP-02) |
| MOAT-06 | **Integrações brasileiras** (tribunais/intimações, provedores de assinatura, Pix/boleto) com qualidade | Cobertura e confiabilidade custam; reclamações de concorrentes em intimações [T, títulos] indicam dificuldade | Média | Viabilidade ainda não verificada (PEND-04); EP-23 inclui spike |
| MOAT-07 | **Confiança regulatória**: artefatos de conformidade (termo de ciência de IA, política, registros) alinhados à Recomendação e à LGPD | Primeiro a institucionalizar vira referência | Média | Norma é orientativa e pode mudar; acompanhar OAB-MA e CFOAB (PEND-03) |

**Anti-moat (não depender de):** geração de texto (commodity), preço baixo (Lexio R$ 129,90 por 5 usuários, Lavraria a partir de R$ 97 [V]), jurisprudência (Jusbrasil incluída em todos os planos [T]).

---

## 9. Modelo de planos e preço (hipóteses H7 — a validar)

> **Todos os valores abaixo são hipóteses H7.** Os preços e franquias de implantação/mensalidade vêm da SPEC §6.3 e **não foram validados** com escritórios; os preços de concorrentes vêm do BENCH (marketing [V], reconferir antes de qualquer decisão, pois mudam com frequência).

### 9.1 Estrutura proposta pela SPEC (PLN-01..PLN-05)
| ID | Plano | Implantação (única) | Mensalidade | Franquia/recursos (SPEC §6.3) |
|---|---|---|---|---|
| PLN-01 | Boutique / Solo (1–2 advogados) | R$ 1.990–2.500 | R$ 597–797 | até 2 usuários; 100 processos ativos; até 8 modelos DOCX; 500 páginas OCR/mês; notificações WhatsApp |
| PLN-02 | Escritório em Expansão (3–6) | R$ 3.500–4.500 | R$ 1.197–1.497 | até 6 usuários; 300 processos ativos; até 15 modelos DOCX; 1.500 páginas OCR/mês; fluxos por especialidade |
| PLN-03 | Operação Estruturada (7–15) | R$ 6.000–8.500 | R$ 2.200–2.990 | até 15 usuários; processos ilimitados; até 30 modelos DOCX; migração assistida; 4.000 páginas OCR/mês; suporte prioritário |
| PLN-04 | Enterprise (>15) | Sob consulta | Sob consulta | Infra dedicada; integrações com ERPs/tribunais; SLA corporativo; franquias sob medida |
| PLN-05 | Self-Service (escala futura) | — | — | Trilhas em vídeo, templates prontos, documentação interativa (SPEC §6.2) — após consolidação |

Modalidades de implantação (SPEC §6.2): **Assisted Onboarding** e **Premium Setup** (migração assistida da carteira ativa, conversão de até 30 modelos .docx, desenho de fluxos por área, acompanhamento de Go-Live). Cenário ilustrativo da SPEC: 8 escritórios no plano intermediário (ticket médio R$ 1.297/mês) → MRR R$ 10.376; 8 implantações a R$ 3.500 → R$ 28.000; receita bruta ano 1 R$ 152.512 (**ilustrativo; antes de impostos, custos de API/infra e CAC**).

### 9.2 Âncoras de mercado [BENCH, V]
| Produto | Entrada | Observação |
|---|---|---|
| Astrea Up | R$ 249 mensal / R$ 209 anual | 150 processos, 2 usuários; Light gratuito 1 ano (40 processos, 1 usuário); Jux (IA) grátis até 15/01/2027, depois cobrança à parte |
| ADVBOX Essencial | R$ 220 | até 2.000 processos ativos; Elite R$ 1.800 (ou 1.750) |
| EasyJur OS Start | R$ 229 | 2 usuários; Premium R$ 499; Work (IA) 720–8.880 à parte |
| Projuris ADV Start | a partir de R$ 79 (oferta Black até 11/12/2026) | 1–5 usuários; plano 6+ não público |
| Lavraria | R$ 97 / 147 / 397 | IA por franquia de páginas (80/250/800) |
| Lexio | R$ 49,90 / 129,90 / 249,90 | todos os módulos em todos os planos |
| Escritório.APP | R$ 498 (3 usuários) + módulos de R$ 49–199 | implantação R$ 399 única |

### 9.3 Leitura do PO
1. **Prêmio de preço.** O plano Solo da SPEC (R$ 597–797/mês) equivale a **aproximadamente 2,4 a 3,8 vezes** a faixa de entrada R$ 209–249 dos incumbentes (cálculo do PO; escopos não equivalentes). Justificativa possível: implantação assistida, franquias de OCR/WhatsApp inclusas, governança. **Não há evidência de que o mercado local pague** (H7.1). Em 2026 só 34% das organizações têm orçamento dedicado a IA [T]; o argumento de venda é "controle e horas", não "IA".
2. **Preço baixo não é diferencial** (BENCH): AI-first de pequeno porte praticam R$ 50–400 e o Astrea oferece plano gratuito; competir por preço é improvável.
3. **Implantação cobrada.** Escritório.APP cobra R$ 399; os demais não cobram ou não informam. A SPEC cobra R$ 1.990–8.500: é diferenciador **e** risco (H7.2).
4. **Franquias explícitas (OCR e WhatsApp)** protegem margem contra custo variável (SPEC §6.3) mas **adicionam complexidade de compreensão** (H7.3) e exigem medição de uso confiável (EP-20, EP-28).
5. **Custo de IA por caso é desconhecido** — sem ele, margem é incerta (PEND-07).
6. **Conformidade comercial.** Licença de software e **implantação técnica** são serviços de tecnologia; devem ser contratados **separadamente** de qualquer serviço jurídico, sem preço único de pacote e sem remuneração atrelada ao resultado do cliente (Resolução OAB-RJ 616/2026 via resumo de imprensa; PEND-03). Conversão de modelos .docx é trabalho técnico: a Plataforma **não redige conteúdo jurídico** do escritório.

### 9.4 Sub-hipóteses de H7 e experimentos
| ID | Hipótese | Teste (EXP-07) | Critério de decisão |
|---|---|---|---|
| H7.1 | Escritório de 1–2 advogados em São Luís aceita pagar R$ 597–797/mês por controle + automação | Perguntas de preço aceitável/caro/barato na entrevista-piloto; apresentação de propostas A/B (com e sem franquias) | Definir faixa a partir de dados; limiar a calibrar no baseline |
| H7.2 | Aceita taxa única de implantação (R$ 1.990–2.500 no Solo) | Proposta com implantação separada x diluída em mensalidade | Escolher modelo de menor fricção sem destruir margem |
| H7.3 | Compreende e aceita franquia de páginas OCR e disparos WhatsApp | Simulação de consumo com carteira real do piloto | Se houver rejeição, avaliar franquia maior/abstraída (ex.: por processo ativo) |
| H7.4 | Governança/rastreabilidade é motivo de compra (e não só "nice to have") | Perguntar o que o fez decidir; teste de A/B de mensagem em demo | Priorizar na venda o que o piloto cita espontaneamente |
| H7.5 | Plano de entrada **sem** implantação assistida (self-service) é necessário para competir com R$ 209–229 | Medir perda de oportunidades por preço na prospecção | Antecipar PLN-05 se a perda for relevante (a SPEC o posterga) |

### 9.5 Políticas de plano (a decidir)
- Excedente de franquia: pacotes adicionais sob demanda (SPEC §6.3); política de bloqueio x cobrança de excedente — **decisão PEND-08** (não bloquear prazo/segurança por falta de franquia: nenhuma funcionalidade que proteja prazo processual pode ser desativada por franquia).
- Piloto fundador: condições especiais a design partners em troca de caso, métricas e feedback — **sem** remuneração atrelada a resultado.
- Plano anual x mensal: hipótese a testar (concorrentes diferenciam).

---

## 10. Go-to-market regional (São Luís → Nordeste)

### 10.1 Princípios
- **GTM-P1:** vender **implantação + governança**, não "mais uma IA". A conversa de venda parte do diagnóstico de gargalos documentais (SPEC §6.1) e da prova (demo com documentos plantados com divergências).
- **GTM-P2:** começar **pequeno e denso**: poucos escritórios de 2 a 10 pessoas em São Luís, onde a implantação presencial é viável (BENCH: segmento mais plausível de pagar é o de advogados em sociedades).
- **GTM-P3:** só ampliar quando a implantação é repetível e o custo de implantação é medido (MET-I-10).
- **GTM-P4:** a venda **não promete** o que ainda está sequenciado (ex.: intimações em R7): ver "o que está disponível em cada release" (doc 02, seção 7).

### 10.2 Fases (ordem, sem datas)
| Fase | Objetivo | Atividades | Pré-condição técnica | Critério de passagem |
|---|---|---|---|---|
| GTM-0 Descoberta | Validar dor e disposição a pagar | Trials dos concorrentes com documentos plantados (EXP-01); entrevistas com escritório-piloto (EXP-07); checagem de player local (LinkedIn, Sebrae-MA, AB2L) | R0 em andamento | Resposta clara a HP-07, H7.1, H7.4 |
| GTM-1 Design partners (2–3 escritórios em São Luís) | Operar casos reais em piloto fechado | Implantação manual assistida, métricas desde o primeiro dia, "modo sombra" (BEY-18) | R2 (portal + WhatsApp + aprovação de documentos); R3 para triagem | H4, H5, H6 respondidas; baseline de MET-I definido |
| GTM-2 Venda assistida em São Luís | Replicar implantação e fechar contratos pagos | Demonstração prática, diagnóstico, proposta com implantação; referências dos design partners; eventos locais com escritórios e subseções (VERIFICAR regras de publicidade da advocacia; PEND-05) | R4 (ciclo completo até exportação controlada) | Implantações no prazo-alvo; churn zero de design partners |
| GTM-3 Interior do Maranhão | Alcançar os 53% que atuam exclusivamente no interior [T] | Implantação remota + visitas; materiais em vídeo | R5–R6 (gestão e financeiro) | Custo de implantação remota medido |
| GTM-4 Nordeste | Replicar por polo (Teresina, Fortaleza, Recife, Salvador etc.) | Parceiros locais de implantação (a avaliar), eventos | R7 (intimações) é crítico para comparação nacional | Playbook de implantação documentado; PLN-05 avaliado |

### 10.3 Canais (hipóteses)
| ID | Canal | Hipótese | Cuidado |
|---|---|---|---|
| GTM-C1 | Indicação de design partners e rede de contatos jurídica local | Comunidade pequena, confiança por indicação | Case só com autorização escrita |
| GTM-C2 | Demonstrações presenciais com diagnóstico | Venda consultiva (SPEC §6.1) | Medir horas de pré-venda |
| GTM-C3 | Seccionais/subseções da OAB e escolas da advocacia | Palestras sobre uso ético de IA (Recomendação) | Verificar regras de publicidade e eventuais conflitos; sem alegar chancela (PEND-05) |
| GTM-C4 | Contabilidade/consultorias que atendem escritórios | Indicação cruzada | Sem comissão atrelada a resultado do cliente (PEND-03) |
| GTM-C5 | Conteúdo educativo (uso responsável de IA na advocacia; shadow AI) | 51% das organizações sem diretrizes [T] cria demanda de política de IA | Não prometer conformidade |
| GTM-C6 | Programas locais de inovação (Porto Digital–Prefeitura de São Luís, Centelha, incubadoras) | Apoio financeiro e rede, sem foco jurídico [T] | Editais atuais não verificados (PEND-09) |

### 10.4 Oferta de entrada
| Item | Descrição |
|---|---|
| Diagnóstico gratuito de gargalos documentais | SPEC §6.1; entrada do funil |
| Demo "documentos plantados" | Divergências inseridas (nome, valor, data, campo em branco, citação inexistente) para mostrar a origem por página e o revisor |
| Piloto fundador | Condições a definir; implantação cobrada ou subsidiada conforme H7.2 |
| Garantia | **Apenas** garantia de prazo de implantação **após** medir em design partners (HP-06) |

---

## 11. Implantação assistida como produto (IMP)

A SPEC define roteiro de **14 a 21 dias**, com cronograma detalhado até o dia 14 (mapeamento e parametrização nos dias 1–10; treinamento e Go-Live nos dias 11–14). **Interpretação do PO:** 14 dias para Assisted Onboarding; até 21 dias para Premium Setup (migração + 30 modelos). Marcado como **HP-06**.

| ID | Etapa | Entregável | Ferramenta de produto (épico) | Métrica |
|---|---|---|---|---|
| IMP-01 | Diagnóstico | Lista de gargalos, áreas de atuação, sistemas atuais | Questionário/checklist no Console (EP-21) | Tempo de diagnóstico |
| IMP-02 | Contratação e setup | Contrato de licença e de implantação separados; tenant criado | EP-20, EP-21 | Tempo contratação→tenant |
| IMP-03 | Mapeamento e parametrização (dias 1–10) | Especialidades, fluxos, checklists, matriz de permissões, política de IA | EP-05, EP-01, EP-22 | % de configuração concluída |
| IMP-04 | Conversão de modelos .docx | Modelos com variáveis; **teste de fidelidade** (DIF-5) | EP-13 | Fidelidade (H1) por modelo |
| IMP-05 | Homologação do WhatsApp | Conta oficial conectada; templates submetidos/aprovados | EP-09 | Tempo até templates aprovados (H5) |
| IMP-06 | Migração da carteira (Premium) | Importação com validação e relatório de divergências | EP-21 | Registros migrados x rejeitados |
| IMP-07 | Treinamento prático e Go-Live (dias 11–14) | Sócios e advogados cadastram os primeiros casos reais | EP-21 | Casos reais criados no go-live |
| IMP-08 | Acompanhamento de Go-Live | Revisão de uso, correção de configuração | EP-21, EP-31 | Adoção na semana 1–4 |
| IMP-09 | Termo de ciência de IA ao cliente (OAB 4.x via resumo) | Texto configurado, fluxo de coleta de consentimento | EP-22 | % de clientes com termo coletado quando aplicável |
| IMP-10 | Transição para sustentação | Suporte, revisão trimestral de indicadores | EP-31, EP-17 | Retenção, NPS |

**Risco-chave:** implantação high-touch **não escala**; o Console (EP-21) existe para reduzir horas por implantação e preparar o PLN-05 (self-service) (RSK-09).

---

## 12. Métricas

### 12.1 Métrica norte
| ID | Métrica | Definição proposta | Por que |
|---|---|---|---|
| **MET-N-01** | **Casos Verificados por Semana (CVS) por escritório ativo** | Nº de casos distintos que, na semana, tiveram ao menos um ciclo completo: documento processado → dado(s) com origem consultada por humano → aprovação registrada de documento ou minuta | Mede valor **e** diferencial: uso real da cadeia de verificação. Proposta [HIP]; calibrar com piloto (risco de "gaming": exigir conferência efetiva, não só clique) |

Alternativas consideradas e descartadas: "horas economizadas" (sem baseline mensurável); "minutas geradas" (incentiva volume sem controle); "MAU" (não reflete valor).

### 12.2 Métricas de entrada (alavancas da norte)
| ID | Métrica | Definição | Persona | Release de instrumentação |
|---|---|---|---|---|
| MET-I-01 | Ativação: go-live no prazo-alvo | % de escritórios com primeiro caso real operando em ≤ prazo-alvo (IMP) | PER-06 | R2 |
| MET-I-02 | Tempo até primeira solicitação documental enviada | Do go-live à primeira solicitação criada | PER-03 | R2 |
| MET-I-03 | Taxa de resposta do cliente | % de solicitações com ≥ 1 documento enviado dentro do prazo interno | PER-05 | R2 |
| MET-I-04 | Tempo médio entre solicitação e documento válido | Mediana, por tipo de documento | PER-04 | R2 |
| MET-I-05 | Tempo de triagem por documento (baseline vs com IA) | Tempo humano médio para validar documento | PER-02 | R3 |
| MET-I-06 | Taxa de conferência de fonte | % de campos/dados extraídos cuja origem foi aberta por humano antes da aprovação | PER-02 | R3 |
| MET-I-07 | Taxa de aceitação de sugestões de IA por campo | % aceitas sem edição / editadas / rejeitadas (por tipo de campo) | PER-02 | R3 |
| MET-I-08 | Tempo de ciclo da minuta | Do início da geração à aprovação, e nº de versões até aprovar | PER-02 | R4 |
| MET-I-09 | % de minutas exportadas após aprovação sem edição pós-aprovação | Qualidade da primeira aprovação | PER-01 | R4 |
| MET-I-10 | Horas de equipe por implantação | Horas de PER-07 do contrato ao go-live; tendência decrescente | PER-07 | R2 |
| MET-I-11 | Adoção semanal por persona | Usuários ativos semanais / licenciados, por persona | Todas | R1 |
| MET-I-12 | Uso do Índice de Preparação | % de sócios/gestores que consultam semanalmente e agem (redistribuição, tarefa) | PER-06 | R5 |
| MET-I-13 | Cobertura de termo de ciência de IA | % de casos com IA e termo registrado (quando aplicável) | PER-08 | R2/R3 |
| MET-I-14 | Atendimento da franquia | % de escritórios dentro da franquia OCR/WhatsApp; incidência de excedente | PER-06 | R3 |

### 12.3 Guarda-corpos (devem ficar dentro do limite; "0" = tolerância zero e bloqueia release)
| ID | Guarda-corpo | Limite | Fonte/observação |
|---|---|---|---|
| MET-G-01 | Acessos entre tenants (testes CI + produção) | **0** (qualquer falha bloqueia release) | RI-07 |
| MET-G-02 | Exportações sem aprovação válida | **0** | RI-03 |
| MET-G-03 | Ações de aprovação/assinatura/protocolo originadas de principal de IA | **0** | RI-01 |
| MET-G-04 | Dados extraídos persistidos como "fato" sem documento+página | **0** | RI-02 |
| MET-G-05 | Prazos processuais criados, alterados ou baixados sem identificação humana | **0** | RI-04 |
| MET-G-06 | Eventos de auditoria com falha de verificação de integridade | **0** | RI-05 |
| MET-G-07 | Acurácia por campo no golden set (por tipo de documento) | Limiar por campo definido no baseline (EP-28) e **bloqueia** promoção de modelo/prompt se regredir | H2, H6 |
| MET-G-08 | Divergência entre página citada e conteúdo (amostragem humana) | Limiar a definir no baseline; sobe alerta | H2 |
| MET-G-09 | Falhas de fidelidade DOCX (cabeçalho/rodapé/estilo) | Limiar por modelo definido em EXP-02 | H1 |
| MET-G-10 | Qualidade de número WhatsApp, bloqueios/opt-out, taxa de falha de entrega | Limites definidos pela Meta e pela política interna (VERIFICAR; PEND-10) | H5 |
| MET-G-11 | Custo de IA por caso / margem bruta por plano | Teto a definir após PEND-07 | H7 |
| MET-G-12 | Tempo médio de aprovação por minuta (atrito de governança) | Não pode exceder limiar definido com o piloto (HP-03) | PRN-06 |
| MET-G-13 | Disponibilidade/latência dos fluxos críticos e fila (Queues) | SLO a definir pelo Arquiteto (D5) | — |
| MET-G-14 | Churn e NPS por coorte | Baseline após design partners | VIS-08 |

---

## 13. Hipóteses e plano de validação

### 13.1 Hipóteses do BRIEF (H1–H7) e adicionais (HP)
| ID | Hipótese | Experimento | Épico dependente | Falha significa |
|---|---|---|---|---|
| H1 | Fidelidade DOCX: preencher o .docx do escritório preservando cabeçalho, rodapé, margens, estilos e campos variáveis | EXP-02 | EP-13, EP-14 | Ajustar estratégia (ex.: restrições de modelo, ferramenta de conversão); **não** corta DIF-5, rebaixa a "requisito" |
| H2 | OCR + LLM mantém página correta, inclusive em escaneados ruins | EXP-03 | EP-10, EP-11 | Reduzir prometido; sinalização de baixa confiança; revisão obrigatória; investir em pré-processamento |
| H3 | Zero data retention com provedor de IA viável contratualmente | EXP-04 | EP-10, EP-22, EP-28 | Opção de provedor alternativo/isolamento (D4); mensagem de transparência |
| H4 | Cliente sobe documentos via WhatsApp (além do portal) | EXP-05 | EP-08, EP-09 | Portal é canal único; WhatsApp só notifica |
| H5 | Aprovação de templates Meta é viável em prazo compatível com a implantação | EXP-05 | EP-09 | Reordenar etapas da implantação; templates genéricos pré-aprovados |
| H6 | Advogado confia na triagem citada (a ponto de reduzir tempo sem perder controle) | EXP-06 | EP-10, EP-11 | Ajustar UX de conferência; modo sombra mais longo |
| H7 | Disposição a pagar (H7.1–H7.5) | EXP-07 | EP-20, EP-21 | Revisar preço/implantação/planos |
| HP-01 | Sócios/gestores usam o Índice de Preparação para decisões (não só para ver) | EXP-08 | EP-17, EP-33 | Reposicionar como DIF secundário |
| HP-02 | Compartilhar prova (conferido por, página) aumenta confiança do cliente final | Entrevistas | EP-08, EP-22 | — |
| HP-03 | A governança não adiciona atrito inaceitável (tempo extra por aprovação) | EXP-06 | EP-15 | Níveis de aprovação, revisão em lote |
| HP-04 | Cliente final aceita o termo de ciência de IA sem queda de adesão | EXP-05 | EP-22 | Reescrever texto; momento do consentimento |
| HP-05 | Escritórios migram de planilha/Drive/WhatsApp de bom grado | EXP-07 | EP-21 | Reforçar migração assistida |
| HP-06 | Implantação em 14–21 dias é viável com horas de equipe sustentáveis | Medição nos design partners | EP-21 | Revisar prazos/preços |
| HP-07 | **A lacuna dos concorrentes é de produto, não só de comunicação** (premissa do BENCH) | EXP-01 | DIF-1, DIF-2 | Reposicionar: de "só nós" para "nós com mais rigor" |
| HP-08 | Escritório-alvo é de 2–10 pessoas em sociedade | EXP-07 | GTM | Ajustar segmento |
| HP-09 | **Prazos processuais por entrada manual/assistida são aceitáveis até a captura automática (R7)** | EXP-07 | EP-06, EP-23 | Antecipar EP-23 |
| HP-10 | Cliente de baixo letramento digital consegue enviar documentos por link/WhatsApp | EXP-05 | EP-08 | Atendimento assistido, vídeos |

### 13.2 Experimentos (EXP)
| ID | Experimento | Descrição | Entrada | Saída |
|---|---|---|---|---|
| EXP-01 | Trials dos concorrentes com documentos plantados | Mesmo conjunto anonimizado: divergências plantadas (nome, valor, data trocados, campos em branco, citações inexistentes) e um modelo .docx com cabeçalho, rodapé e estilos próprios; grade idêntica; checar se vincula dado a página, o que a trilha registra, se a IA age sem aprovação, como preserva o .docx. **Não enviar documentos reais de clientes** a serviços sem base contratual; verificar retenção/treino antes | Trials: Projuris (7 dias), ADVBOX (7), EasyJur (7, 50 processos), Astrea (10), Lavraria (7, 30 páginas de IA), Lexio (7), Advogue (3), Jurídico AI (conta gratuita) [BENCH] | Confirmar/refutar HP-07 e DIF-1/2 |
| EXP-02 | Teste de fidelidade DOCX | 5–10 modelos reais e feios (estilos, tabelas, rodapés com numeração, cabeçalho com logo); comparar saída com original | Modelos de escritório-piloto | Taxa de fidelidade; lista de restrições |
| EXP-03 | Teste de página correta | Golden set com PDFs nativos, escaneados bons e escaneados ruins (inclui fotos de celular); medir acerto de página e de valor | Documentos anonimizados | Acurácia por tipo; limiar de confiança |
| EXP-04 | Contratos/ZDR | Verificar termos dos provedores (região, retenção, treino); mapear fluxo de dados | Termos vigentes | Decisão D4/PEND-06 |
| EXP-05 | Piloto de cliente final | Link seguro, upload por foto, WhatsApp; medir taxa de conclusão; testar termo de ciência de IA | Design partners | H4, H5, HP-04, HP-10 |
| EXP-06 | Modo sombra | Rodar a triagem em paralelo ao fluxo manual do escritório; comparar tempo e erros; medir conferência e tempo de aprovação | Design partners | H6, HP-03 |
| EXP-07 | Entrevista-piloto em São Luís | Sistemas atuais, quanto paga, quem decide, tempo de implantação aceitável, política de IA existente, reclamações de suporte; testar "governança" e "rastreabilidade" como dores sentidas; sensibilidade de preço | Escritório de 2–10 pessoas | H7.x, HP-05, HP-08, HP-09 |
| EXP-08 | Uso do Índice | Observar se o gestor age a partir do Índice | Design partners | HP-01 |

---

## 14. Riscos de produto

Escala: Probabilidade (P) e Impacto (I) em Baixa/Média/Alta (julgamento do PO, sem dado quantitativo).

| ID | Risco | P | I | Mitigação | Gatilho de revisão | Épico/ID relacionado |
|---|---|---|---|---|---|---|
| RSK-01 | **Lacuna de concorrente era só de comunicação** (concorrentes já têm rastreabilidade/trava, sem divulgar) | M | A | EXP-01 antes do investimento pesado; posicionar em "provas demonstráveis" (limites declarados, relatório de conformidade) | EXP-01 mostrar paridade real | HP-07, DIF-1/2 |
| RSK-02 | OCR+LLM errar página/valor em escaneados ruins; advogado confia demais (viés de automação) | A | A | Confiança por campo; origem em um clique; **conferência registrada**; golden set; limites declarados; revisão obrigatória | MET-G-07/08 abaixo do limiar | H2, H6, EP-10, EP-11, EP-28 |
| RSK-03 | Fidelidade DOCX insuficiente em modelos reais | M | A | EXP-02 em R0; restrições de modelo explícitas; teste de modelo pré-go-live (BEY-10) | MET-G-09 | H1, EP-13 |
| RSK-04 | **Governança vira atrito** e reduz adoção; advogados contornam (usam IA externa) | M | A | PRN-06 (fricção proporcional); atalhos; níveis de aprovação; medir tempo de aprovação (MET-G-12) | HP-03 falha | EP-15 |
| RSK-05 | Mensagem "IA não age sozinha" soa menos moderna que "IA que faz tudo" (Astrea/Escritório.APP) | M | M | Posicionar como "automação com controle": a IA faz o trabalho pesado, o humano decide | Perda de vendas por esse motivo | DIF-1 |
| RSK-06 | Falta de captura de intimações (R7) impede comparação | A | A | Entrada assistida de prazos com fonte (EP-06); spike de viabilidade em R0; antecipar EP-23 se HP-09 falhar | HP-09 falha | PAR-06, EP-23 |
| RSK-07 | Prazo processual perdido por confiança indevida no sistema | B | A (crítico) | RI-04; sem "calculadora autoritativa"; avisos; dupla confirmação opcional; texto de limites (Lexio admite que sua calculadora ignora feriados municipais, suspensões e prazo em dobro [V]) | Qualquer incidente | EP-06 |
| RSK-08 | Custo variável de IA/OCR/WhatsApp compromete margem | M | A | Franquias; metering; FinOps de IA; roteamento por complexidade | MET-G-11 | EP-20, EP-28 |
| RSK-09 | Implantação high-touch não escala; consome tempo da equipe | A | M | Console de implantação; medir horas; PLN-05 | MET-I-10 | EP-21 |
| RSK-10 | Aprovação de templates Meta/qualidade do número atrasa ou penaliza | M | M | Iniciar verificação cedo (R0); templates genéricos; limites de frequência | MET-G-10 | H5, EP-09 |
| RSK-11 | Zero retention não obtido/contratualmente fraco; transferência internacional | M | A | EXP-04; provedor intercambiável (D4); transparência de provedores (benchmark: Lavraria é referência) | EXP-04 inconclusivo | H3 |
| RSK-12 | Regulação evolui (OAB-RJ 616/2026 e outras) afetando modelo comercial/IA | M | M | Separar contratos; acompanhar CFOAB/OAB-MA; consultoria jurídica | Nova norma/seccional | PEND-03 |
| RSK-13 | Incumbentes ou Claude for Legal chegam ao português com recursos equivalentes | M | A | Moat cumulativo (MOAT-01..07); DIF-8 (integrar, não competir) | Lançamento em português | G4 |
| RSK-14 | Disposição a pagar menor que o preço da SPEC | A | A | EXP-07; plano de entrada; pilotos | H7.1 falhar | H7 |
| RSK-15 | Dados sensíveis (saúde, família, trabalhista) elevam risco LGPD/segurança | M | A | Minimização; classificação; controles; auditoria de acesso; ROPA/RIPD (VERIFICAR requisitos com jurista) | Incidente | EP-22 |
| RSK-16 | Escopo completo excede capacidade de execução; qualidade cai | A | A | Ordem por release com gates; feature flags; Definition of Done com testes das RI; não abrir release novo com guarda-corpo vermelho | Atraso de gate | doc 02 §1 |
| RSK-17 | Limites do Supabase Queues/RLS/Edge (D1–D5) restringem escala ou latência | M | M | ADRs do Arquiteto; testes de carga cedo | ADR rejeitado | D1–D5 |
| RSK-18 | Reclamações típicas do mercado (importação, suporte, cancelamento) se repetem conosco | M | A | Importação validada; SLA de suporte; cancelamento sem fricção (EP-32) | Primeiras reclamações | DIF-7 |
| RSK-19 | Cliente final não adere ao portal/WhatsApp (letramento digital, desconfiança de link) | M | M | Linguagem simples; identificação clara do escritório; atendimento assistido; vídeos curtos | MET-I-03 baixa | HP-10 |
| RSK-20 | Vazamento por suporte interno (acesso a dados do tenant) | B | A | Acesso consentido, temporário e auditado (EP-31); sem acesso por padrão | Qualquer acesso não consentido | RI-05, RI-07 |

---

## 15. Pendências de verificação (PEND)

| ID | O que verificar | Por quê | Responsável sugerido |
|---|---|---|---|
| PEND-01 | Texto oficial da Recomendação OAB 01/2024 (PDF): numeração, redação e se o número "001/2024" consta; **não citar itens como literais** até conferir | O BENCH registra que itens vêm de resumo de ferramenta | PO + assessoria jurídica |
| PEND-02 | Número de escritórios (sociedades) por UF e distribuição por porte (MA e Nordeste) | É o dado que mais falta para dimensionar mercado | PO (OAB-MA, Sebrae-MA, AB2L, CFOAB) |
| PEND-03 | Resolução OAB-RJ 616/2026: texto oficial, status (ad referendum), posição do Conselho; normas de OAB-MA sobre tecnologia e publicidade; desenho contratual de implantação sem serviço jurídico embutido | Impacta modelo comercial e comunicação | Assessoria jurídica |
| PEND-04 | Viabilidade, custo, termos e confiabilidade de integrações com tribunais/DJEN/OAB para intimações e andamentos (inclusive a cobertura de segredo de justiça) | Paridade PAR-06 | Arquiteto + PO |
| PEND-05 | Regras éticas de publicidade e parcerias com seccionais/subseções para canal GTM-C3; viabilidade de parceria | Evitar infração e dano reputacional | Assessoria jurídica |
| PEND-06 | Contratos de provedores de IA: ZDR, região de processamento, treino, sub-operadores; base legal e papéis LGPD (controlador/operador) | H3; DIF-7 | Arquiteto + jurídico |
| PEND-07 | Custo unitário real de OCR, LLM, armazenamento e WhatsApp por caso/página | Precificação e margem | Arquiteto + PO |
| PEND-08 | Política de excedente de franquia (bloquear x cobrar) e garantia de que recursos que protegem prazo nunca bloqueiem | Plano | PO |
| PEND-09 | Editais e programas atuais de fomento em São Luís/MA (os citados no BENCH já encerraram) | GTM-C6 | PO |
| PEND-10 | Regras vigentes do WhatsApp Business/Meta: categorias de template, janelas, limites, qualidade, verificação de negócio, custos | H5; MET-G-10; EP-09 | Arquiteto + PO |
| PEND-11 | Preços e planos de concorrentes: reconferir (mudam; ADVBOX Elite tem R$ 1.800 x R$ 1.750; EasyJur com tabelas divergentes; Jux gratuito até 15/01/2027) | BENCH reconhece volatilidade | PO |
| PEND-12 | Validade jurídica de assinatura eletrônica de procurações/termos e opções de provedor (ex.: provedores que concorrentes citam são ClickSign/ZapSign [V]); ICP-Brasil necessária ou não | EP-26, EP-22 | Jurídico + Arquiteto |
| PEND-13 | Regras de contagem de prazos processuais (dias úteis, feriados, suspensões, prazo em dobro) para qualquer **auxílio** de cálculo; decisão se haverá calculadora (sempre com confirmação humana) | RI-04; RSK-07 | Assessoria jurídica |
| PEND-14 | Prazo e política de retenção de documentos/ dados pessoais por categoria; direitos de titulares | EP-22, EP-32 | Jurídico/DPO |
