# 10 — Design System e Guia de Figma (front em paralelo ao backend)

Plataforma de Gestão Jurídica com IA — documento do Líder de Design de Produto / Design Systems.
Pares: `09_integracoes_portal_ux.md` (fonte principal: mapa de telas, fluxos, princípios, visão de fonte), `01_visao_estrategia_produto.md` (personas), `02_epicos_roadmap_backlog.md` (épicos e releases), `05_api_eventos.md` (endpoints e erros), `06_pipeline_ia.md` (bandas de confiança e estados do dado extraído), `04_modelo_de_dados.md` (citações).
Sem datas de calendário: a ordem usa **ondas de desenho (W0 a W9)**, alinhadas às releases R0 a R9 do backend.

---

## 0. Escopo, convenções e reconciliações

### 0.1 Escopo

Este documento é o guia para (a) construir o front **no Figma, em paralelo ao backend**, e (b) implementá-lo depois em **Next.js + Tailwind + shadcn/ui**. Ele não repete o que o doc 09 já decide; ele o **operacionaliza**: valores concretos de tokens, biblioteca de componentes com variantes e estados, padrões de página, mapa de telas com IDs `SCR-nnn` ligados a épicos e endpoints, ordem de desenho, estrutura do arquivo Figma, fluxo de trabalho com o MCP do Figma, handoff para código, checklists, UX writing e decisões abertas para a fundadora.

Sem corte de escopo: tudo o que está nos docs 01, 02 e 09 tem lugar no mapa de telas; o que muda é a **onda** em que cada tela é desenhada e implementada.

### 0.2 Convenção de IDs (estáveis; ID removido é aposentado, nunca reutilizado)

| Prefixo | Uso | Relação com o doc 09 |
|---|---|---|
| `DSP-nnn` | Princípio visual e regra de direção | Detalha REQ-UX-001 a 024 |
| `DST-nnn` | Token (cor, tipografia, espaço, raio, sombra, grid, movimento) | Detalha e estende `TKN-001` a `TKN-031` |
| `DSN-nnn` | Regra de nomenclatura (variáveis, componentes, frames, código) | Novo |
| `DSC-nnn` | Componente da biblioteca | Cada um aponta o `CMP-nnn` do doc 09, quando existir |
| `PAG-nnn` | Padrão de página (template) | Novo |
| `DSE-nnn` | Regra de estado de tela (vazio, erro, carregando, sem permissão etc.) | Detalha `REQ-EST-001` a `011` |
| `SCR-nnn` | Tela | Mapeia 1:1 `TLA-xxx-nnn` do doc 09 (seção 5.2) |
| `W0`..`W9` | Onda de desenho e implementação | Alinhada a R0..R9 do doc 02 |
| `FIG-nnn` | Estrutura do arquivo Figma | Novo |
| `WKF-nnn` | Passo do fluxo de trabalho com o MCP do Figma | Novo |
| `HND-nnn` | Mapeamento Figma -> código (handoff, Code Connect) | Novo |
| `CHK-nnn` | Item de checklist (revisão de design, acessibilidade, conformidade) | Aplica `REQ-ACC-nnn` |
| `UXW-nnn` | Regra ou mensagem-modelo de UX writing | Complementa `MSG-nnn` |
| `DEC-DS-nnn` | Decisão em aberto para a fundadora | Novo |
| `DEP-DS-nnn` | Pedido a outro documento (backend, jurídico, segurança) | Novo |
| `VER-DS-nnn` | Pendência de verificação | Novo |

Os IDs do doc 09 (`TKN`, `CMP`, `TLA`, `MSG`, `REQ-UX`, `REQ-FNT`, `REQ-ACC`, `EST-*`, `FLX`) e os do doc 02 (`EP-nn`, `R0..R9`) são citados como estão. Os endpoints do doc 05 usam o formato `EP-<MÓD>-nnn` (por exemplo, `EP-CAS-003`); **não confundir** com épicos (`EP-nn`, dois dígitos, sem módulo). Neste documento, endpoint sempre leva o módulo de três letras.

Legenda de evidência: **valor-proposta** = parâmetro de projeto sugerido aqui, a validar em design e teste; **[medido]** = contraste calculado nesta sessão com a fórmula de luminância relativa da WCAG 2.x (recalcular ao alterar qualquer cor); **VERIFICAR** = não confirmado, listado na seção 13.

### 0.3 Reconciliações necessárias entre documentos (leia antes de projetar)

| ID | Divergência encontrada | Decisão adotada neste documento |
|---|---|---|
| REC-001 | O doc 09 organiza o front em fases **F0 a F4**; o doc 02 organiza o backend em releases **R0 a R9**, e as duas sequências não coincidem (ex.: o doc 09 põe triagem citada e visão de fonte em F1; o doc 02 as põe em R3; o doc 09 põe minuta e aprovação em F2; o doc 02 as põe em R4). | A ordem de construção segue o **doc 02 (R0..R9)**, pois o design acompanha o backend. A coluna "Fase doc 09" é mantida no mapa de telas para rastreio. Pedido de alinhamento: DEP-DS-001. |
| REC-002 | Papéis: o doc 09 usa `PAP-ADM/ADV/APO/CLI/OPS`; o doc 05 usa `owner, admin, lawyer, paralegal, finance, viewer` (+ contato do portal + equipe da plataforma); o doc 01 usa `PER-01..08`. | Tabela de equivalência na seção 5.1. Em Figma, o papel entra como **propriedade do frame** (ex.: `Papel=Advogado`) para provar variações de permissão. |
| REC-003 | O doc 09 chama a tela de "Workspace do processo" e o doc 05 chama o recurso de "caso" (`/cases`). | A interface adota **"Caso"** como termo guarda-chuva e "Processo" apenas quando houver número CNJ (DEC-DS-006 propõe; a fundadora decide). Nos nomes de tela do Figma usa-se "Caso". |
| REC-004 | O glossário do doc 09 (15.1) reserva **"Verificado"** para verificação **técnica** (vírus, formato, legibilidade) e **"Conferido"** para checagem **humana** de um dado. A demanda deste guia fala em "verificado por humano". | Na interface, o estado humano **se chama "Conferido"** (dado) ou **"Aprovado"** (documento ou minuta). O nome interno do token é `human` apenas por conveniência de código; **nenhum rótulo visível usa "verificado" para ato humano** (UXW-003). |
| REC-005 | O doc 09 (TLA-OPS-002) descreve "acesso emergencial auditado" iniciado pelo operador; o doc 05 (EP-SUP-001..003) modela **concessão de suporte feita pelo escritório** (owner/admin), com acesso do operador só sob concessão ativa. | O desenho cobre as duas pontas: SCR-154 (escritório concede e revoga) e SCR-402 (operador usa a concessão, com justificativa). Pedido de decisão: DEP-DS-002. |
| REC-006 | O doc 09 não prevê telas de equipe para **honorários/financeiro**, notificações, perfil, login, criação de caso, detalhe de cliente, chaves de API e webhooks, portabilidade, pesquisa jurídica, playbooks nem inteligência de carteira, embora existam épicos (EP-19, EP-29, EP-27, EP-32, EP-25, EP-34, EP-33). | Telas novas marcadas **[NOVA]** no mapa (seção 5.2), com IDs na faixa `x51+`. Devem ser revisadas por Produto. |
| REC-007 | Doc 09 (VER-054) deixa em aberto o formato de cor (hex, HSL, OKLCH) conforme a versão do shadcn/ui. | Os valores aqui são em **hex** e medidos; a conversão para o formato da versão adotada exige **remedir o contraste** (CHK-203). |
| REC-008 | O glossário do doc 09 (15.1) diz que **"Protocolado" é ato fora da plataforma e que a plataforma não usa esse estado**; o doc 05 expõe `EP-CAS-008 mark-filed` (`H`, `U`), que **registra** que o advogado protocolou fora da plataforma. | O desenho **não cria estado "Protocolado" na interface**; o registro, se mantido, aparece como evento de auditoria "Protocolo informado pelo advogado" e **nunca** como botão de protocolo (RI-1). Decisão de produto: DEP-DS-011. |

### 0.4 Premissas herdadas

- As sete regras invioláveis (RI-1 a RI-7 do doc 09, seção 0.4) são requisitos de **interface**, não só de backend: a seção 9.5 (CHK-501 a CHK-512) lista, por regra, o que o desenho deve provar.
- Produto **nacional**: nada na interface fixa UF, seccional da OAB ou tribunal. Textos jurídicos dependentes de jurisdição ficam em variáveis de conteúdo por escritório (jurisdição é atributo do tenant) e as mensagens marcadas "texto jurídico a validar" continuam assim.
- Nome e marca ainda **não definidos** (DEC-DS-001, DEC-DS-002): o guia usa o marcador `[Marca]` e tokens **sem prefixo de marca**; a cor primária proposta é funcional (contraste), não identidade.
- A evidência sobre concorrentes é majoritariamente marketing de fornecedor ([BENCH], doc 09); este guia não copia aparência de nenhum produto existente.

---

## 1. Princípios visuais

O objetivo é um produto que um escritório reconheça como **instrumento de trabalho jurídico**: legível, sóbrio, denso onde precisa e calmo onde o cliente está. O diferencial de governança (aprovação humana registrada) e o de rastreabilidade (dado -> página) precisam ser **visíveis a olho** em qualquer tela, sem texto promocional.

### 1.1 Princípios

| ID | Princípio | Regra de desenho verificável | Origem |
|---|---|---|---|
| DSP-001 | **Alto contraste como padrão, não como tema** | Todo par texto/fundo e todo componente de interface cumprem WCAG 2.2 AA em **todos** os modos (claro, escuro, alto contraste). Texto principal e secundário foram projetados acima de 7:1 [medido]. Nenhum cinza de baixo contraste em texto, ícone informativo ou borda de controle. | REQ-UX-001, REQ-ACC-004 |
| DSP-002 | **Limpo e minimalista: uma ação primária por bloco** | No máximo um botão `Primário` visível por região; elementos decorativos proibidos (gradientes, vidro, sombras coloridas, ilustrações obrigatórias). Hierarquia por **tipografia, espaço e régua fina**, não por caixas dentro de caixas. | REQ-UX-002 |
| DSP-003 | **Funcional e denso onde importa** | Telas de equipe têm modo `Compacta` (controles de 32 px) e `Confortável` (40 px); o cliente usa 48 px. A densidade nunca reduz alvo de toque abaixo de 24 x 24 px (equipe) nem 44 x 44 px (portal). | REQ-UX-003, TKN-025 |
| DSP-004 | **O documento é o protagonista** | O visualizador e o painel de fonte têm prioridade de espaço; metadados e ações ficam em margens laterais. A "página de papel" é sempre mostrada como **papel** (fundo claro) mesmo no tema escuro, para fidelidade ao documento (VERIFICAR com testes de legibilidade, VER-DS-009). | REQ-FNT-001 a 020 |
| DSP-005 | **Origem sempre visível, de duas formas redundantes** | Todo dado de IA mostra: (1) **selo de origem** e (2) **chip de fonte**. A diferença entre "sugerido pela IA" e "conferido por humano" é codificada por **cor + forma do contorno + ícone + texto**: tracejado = não conferido; contínuo = conferido. Nunca por cor isolada. | REQ-UX-005, REQ-UX-008 |
| DSP-006 | **A cor verde é reservada a ato humano** | `success` só aparece em "Conferido", "Aprovado", "Concluído" (ato de pessoa ou resultado determinístico confirmado). Nunca em "alta confiança da IA". Evita o erro de leitura "verde = certo". | REQ-UX-006 |
| DSP-007 | **A IA tem identidade visual própria e discreta** | Um único matiz (violeta, token `ai`) e um glifo próprio ("sugerido": colchetes tracejados), **sem** brilho/estrela/varinha genéricos de "IA". O glifo aparece só onde há conteúdo gerado ou extraído por IA. | REQ-UX-005 |
| DSP-008 | **Ato jurídico tem peso visual e confirmação com consequência** | Aprovar, rejeitar, exportar, liberar ao cliente e confirmar prazo usam diálogo próprio (DSC-029) com resumo, consequência e recibo; botão com **verbo + objeto** ("Aprovar versão v3"), nunca só ícone. | REQ-UX-007, REQ-UX-012 |
| DSP-009 | **Prazo interno e prazo processual nunca se parecem** | Formas diferentes: interno = contorno + relógio; processual confirmado = preenchido escuro + balança; processual candidato = tracejado + balança + "candidato". Listas e calendários também separados. | REQ-UX-009, CMP-010 |
| DSP-010 | **Estado, responsável e próximo passo em todo objeto** | Todo cartão, linha e cabeçalho mostra estado (selo), responsável (avatar/nome) e próximo passo. | REQ-UX-004 |
| DSP-011 | **Calmo por padrão, urgente por exceção** | Cor de alerta só para o que exige ação humana; listas vivas (Realtime) sinalizam mudança sem mover o foco nem reordenar sob o cursor. | REQ-UX-015 |
| DSP-012 | **Portal: um pensamento por tela** | Coluna única, ação primária fixa na base, 18 px de corpo, sem jargão, sem chat livre, sem resultado de IA apresentado como conclusão. | REQ-POR-003, 015, 016 |
| DSP-013 | **Movimento mínimo e opcional** | Durações 0/120/200 ms; com preferência por movimento reduzido, 0 ms e sem animação decorativa. | REQ-UX-019, TKN-028 |
| DSP-014 | **Identidade do escritório, discreta; a plataforma fica atrás** | Portal e documentos levam logotipo e acento do escritório; cores de estado nunca são personalizáveis; acento reprovado por contraste é bloqueado no onboarding. | REQ-UX-021, TKN-018 |
| DSP-015 | **Sem template genérico** | Proibido o "kit de painel administrativo" (cartões de métrica coloridos, gráfico de pizza decorativo, barra lateral com ícones soltos sem rótulo). Ver lista de anti-padrões (1.3). | Brief do projeto |

### 1.2 Direção visual proposta (a decidir; DEC-DS-002)

Direção de trabalho para a primeira rodada de design, **sem identidade final**: **"Livro-razão"** (ledger). Metáfora: papel, tinta e carimbo de conferência.

- **Tipografia**: texto de interface em sans humanista de alta legibilidade; títulos de página e de documento com opção de **serifa de leitura** (DEC-DS-003) para dar caráter de peça jurídica sem imitar marca existente.
- **Superfícies**: fundo branco, superfícies cinza-azulado muito claras, **réguas finas** em vez de cartões com sombra; bordas de controle visíveis (contraste >= 3:1).
- **Assinatura visual**: a **régua de fonte** (marcador numerado e retângulo de destaque que liga o valor extraído à região da página) e o **carimbo de conferência** (selo contínuo com usuário e hora). São os dois elementos que só este produto tem; todo o resto é neutro.
- **Acentos**: azul funcional como ação; violeta apenas para IA; verde apenas para ato humano; âmbar para atenção; vermelho para erro/rejeição.

Alternativas a prototipar nas primeiras telas de W0 para a fundadora escolher: **A "Livro-razão"** (acima), **B "Tribunal"** (mais formal: serifa nos títulos, azul-marinho profundo, régua dupla), **C "Mesa limpa"** (sans único, mais espaço, tom contemporâneo). Critério de escolha: teste de preferência e de legibilidade com 5 a 8 advogados e 3 clientes leigos no piloto (EXP-004, EXP-008 do doc 09).

### 1.3 Anti-padrões (reprovam em revisão de design)

| ID | Anti-padrão | Por quê |
|---|---|---|
| DSP-101 | Gradiente, vidro fosco (glassmorphism), sombras coloridas, brilho de "IA" | Reduz contraste e é a aparência genérica de painéis de IA |
| DSP-102 | Texto cinza claro, ícones cinza decorativos como único sinal | Reprova DSP-001 |
| DSP-103 | Verde em "alta confiança" ou em qualquer resultado de IA | Viola DSP-006 e REQ-UX-006 |
| DSP-104 | Percentual bruto de confiança sem calibração | Doc 06 (REQ-IA-EXT-015): a UI exibe **bandas**; percentual só se calibrado |
| DSP-105 | Botão "Aprovar" sem versão no rótulo, ou habilitado para papel sem permissão | RI-1, RI-3 |
| DSP-106 | Aprovação otimista (mostrar sucesso antes da confirmação do servidor) | REQ-UX-012 |
| DSP-107 | Gamificação de produtividade individual | REQ-UX-023 |
| DSP-108 | Chat livre ou assistente de IA para o cliente no portal | REQ-POR-015 |
| DSP-109 | Arrastar como único meio de reordenar páginas | REQ-ACC-019 |
| DSP-110 | Imitar cores, símbolos ou layouts reconhecíveis de produtos existentes | Brief: sem copiar marcas |

---

## 2. Fundamentos (tokens)

Todos os valores abaixo são **proposta** para validar em design; os de claro e de alto contraste que constam do doc 09 foram **remedidos** e conferem. Os de escuro e os novos (IA, confiança, prazos) foram calculados para esta versão.

### 2.1 Arquitetura de variáveis no Figma (DST-001 a DST-010)

Padrão "Padrão" da skill de biblioteca (primitivos + semânticos por modo + escalas), com **3 modos de cor**.

| ID | Coleção (Figma) | Modos | Conteúdo | Observação |
|---|---|---|---|---|
| DST-001 | `Primitives` | `Value` | Rampa esparsa de cor (só passos usados e medidos) | Escopo oculto (não aparece nos seletores de designers) |
| DST-002 | `Color` | `Claro`, `Escuro`, `Alto contraste` | Tokens semânticos (alias dos primitivos) | Cobre REQ-UX-022. Limite de modos por plano do Figma: VERIFICAR (VER-DS-001) |
| DST-003 | `Spacing` | `Value` | Escala de espaço | |
| DST-004 | `Size` | `Confortável`, `Compacta`, `Portal` | Altura de controle, alvo mínimo, largura de painéis, padding de célula | Modo `Portal` = alvo de 44+ px e corpo de 18 px |
| DST-005 | `Radius` | `Value` | Raios | |
| DST-006 | `Typography` | `Equipe`, `Portal` | Família, tamanho, entrelinha, peso | `Portal` sobe o corpo de 16 para 18 px |
| DST-007 | `Elevation` | `Claro`, `Escuro`, `Alto contraste` | Sombras e bordas de elevação | Alto contraste substitui sombra por contorno de 2 px |
| DST-008 | `Motion` | `Normal`, `Reduzido` | Durações (ms) como números | Figma não aplica a duração automaticamente em protótipo: serve de especificação (VER-DS-004) |
| DST-009 | `Layout` | `Value` | Breakpoints e larguras de coluna/painel | Documentais; o Figma não adapta layout por variável de breakpoint (VER-DS-004) |
| DST-010 | `Brand (escritório)` | `Plataforma`, `Escritório` | Acento do escritório, logotipo | Modo `Escritório` é simulado no Figma; em código é variável de runtime (TKN-018) |

Regras da skill de biblioteca aplicadas (verificadas no material do MCP): **escopo em toda variável** (nunca "todos os escopos"; primitivos sem escopo), **sintaxe de código WEB com `var()`** em toda variável, semânticos como **alias** de primitivos (sem repetir valor bruto), componentes ligados às variáveis (preenchimento, traço, espaçamento, raio).

### 2.2 Nomenclatura de tokens: Figma <-> CSS <-> Tailwind (DSN-001 a DSN-006)

| ID | Regra | Exemplo |
|---|---|---|
| DSN-001 | Variável Figma: `grupo/papel[/modificador]` em minúsculas, hífen para palavras compostas, barra para hierarquia. | `color/primary/foreground` |
| DSN-002 | Os tokens **do núcleo shadcn/ui mantêm exatamente o nome shadcn** (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `radius`), para que os componentes gerados funcionem sem remapeamento. | Figma `color/background` -> CSS `--background` -> Tailwind `bg-background` |
| DSN-003 | Tokens **estendidos** deste produto (`success`, `warning`, `info`, `ai`, `conf-*`, `source-*`, `deadline-*`, `brand-*`) seguem o padrão `--<papel>` (cor de texto/ícone/traço) e `--<papel>-bg` (fundo), e são registrados no tema do Tailwind para gerar utilitários (`text-success`, `bg-success-bg`, `border-ai`). | `color/success/bg` -> `--success-bg` -> `bg-success-bg` |
| DSN-004 | Sintaxe de código **WEB** de cada variável Figma = `var(--<nome-css>)`. Escalas numéricas: `spacing/4` -> `var(--space-4)` -> Tailwind `p-4` (mesma escala numérica do Tailwind: 1 = 4 px). | `spacing/4` = 16 px |
| DSN-005 | Primitivos: `neutral/<passo>`, `blue/<passo>`, `green/...`, `amber/...`, `red/...`, `teal/...`, `violet/...`, `yellow/...`. O passo é o número de uma escala de claridade (0 a 950). Passos não medidos **não são criados**. | `neutral/950` = `#0B1220` |
| DSN-006 | Tokens de **estado de interface** não viram variáveis separadas: `hover`, `active` e `disabled` são tokens próprios apenas onde a cor muda de papel (`primary/hover`, `muted/hover`); caso contrário são propriedades de componente (`State`). | `color/primary/hover` |

Trecho de integração com Tailwind (proposta; sintaxe e diretivas dependem da versão adotada, VER-DS-002):

```css
/* tokens.css — gerado a partir das variáveis do Figma; mantido em um só lugar */
:root {                       /* modo Claro */
  --background:#F2F5F9; --foreground:#0B1220;
  --card:#FFFFFF;       --muted:#F4F6F8;
  --muted-foreground:#364152; --subtle-foreground:#4B5565;
  --border:#6B7686;     --input:#6B7686;   --separator:#D5DAE1;
  --primary:#0B2545;    --primary-foreground:#FFFFFF; --primary-hover:#1B3B63;
  --primary-subtle:#E4EBF4; --ring:#0B2545; --accent-brand:#06B6D4;
  --success:#0B6B3A;    --success-bg:#E7F5EC;
  --warning:#92400E;    --warning-bg:#FFF3DC;
  --destructive:#B3261E;--destructive-bg:#FDECEA;
  --info:#0369A1;       --info-bg:#E2F1FA;
  --ai:#7C3AED;         --ai-bg:#F3EEFF;
  --source-fill:#FFE08A;--source-stroke:#7A4300; --source-text:#1F1300;
  --radius:6px;
}
.dark { /* modo Escuro: ver tabela 2.4 */ }
.contrast { /* modo Alto contraste: ver tabela 2.4 */ }
/* registro no tema do Tailwind (nome da diretiva: VERIFICAR na versão adotada) */
@theme inline {
  --color-background: var(--background);
  --color-success: var(--success);  --color-success-bg: var(--success-bg);
  --color-ai: var(--ai);            --color-ai-bg: var(--ai-bg);
  /* ... demais tokens estendidos */
}
```

### 2.3 Primitivos de cor (DST-011 a DST-019) — rampa esparsa

| ID | Primitivo | Hex | Uso (semântico que o referencia) |
|---|---|---|---|
| DST-011 | `neutral/0` | `#FFFFFF` | fundo claro, texto sobre primário/sólido |
| DST-012 | `neutral/50` | `#F4F6F8` | superfície clara |
| DST-013 | `neutral/200` | `#D5DAE1` | separador decorativo (claro) |
| DST-014 | `neutral/500` | `#6B7686` | borda de controle (claro) |
| DST-015 | `neutral/600` | `#4B5565` | texto terciário (claro) |
| DST-016 | `neutral/700` | `#364152` | texto secundário (claro) |
| DST-017 | `neutral/950` | `#0B1220` | texto principal (claro); fundo do selo processual |
| DST-018 | `neutral/900`, `neutral/850`, `neutral/800` | `#0E141C`, `#151C27`, `#1A2230` | fundo, cartão e superfície (escuro) |
| DST-019 | `neutral/400`, `neutral/300`, `neutral/250`, `neutral/100` | `#8793A6`, `#A9B4C4`, `#C3CCD9`, `#F2F5F9` | borda, terciário, secundário e principal (escuro) |

Demais primitivos (`blue`, `green`, `amber`, `red`, `teal`, `violet`, `yellow`) são exatamente os hex da tabela 2.4, um por papel e por modo, com o nome `<matiz>/<passo>` atribuído na criação da biblioteca (WKF-012). **Rampas completas só depois de medidas**; até lá o primitivo é esparso.

### 2.4 Tokens semânticos de cor (DST-101 a DST-140)

Contrastes [medidos] contra o fundo indicado. Requisito: texto normal 4,5:1; texto grande 3:1; componentes, ícones informativos e foco 3:1 (WCAG 1.4.3 e 1.4.11).

**Superfície, texto e ação**

| ID | Token (Figma) | CSS | Claro | Escuro | Alto contraste | Contraste (claro / escuro) |
|---|---|---|---|---|---|---|
| DST-101 | `color/background` | `--background` | `#F2F5F9` | `#0E141C` | `#FFFFFF` | — |
| DST-102 | `color/foreground` | `--foreground` | `#0B1220` | `#F2F5F9` | `#000000` | 18,72:1 / 16,91:1 (HC 21:1) |
| DST-103 | `color/card` | `--card` | `#FFFFFF` | `#151C27` | `#FFFFFF` | card delimitado por **borda**, não por sombra |
| DST-104 | `color/muted` | `--muted` | `#F4F6F8` | `#1A2230` | `#F4F6F8` | superfície; texto principal sobre ela: 17,28:1 / 14,60:1 |
| DST-105 | `color/muted/foreground` | `--muted-foreground` | `#364152` | `#C3CCD9` | `#1F2937` | 10,32:1 / 11,41:1 (HC 14,68:1) |
| DST-106 | `color/subtle/foreground` | `--subtle-foreground` | `#4B5565` | `#A9B4C4` | `#364152` | 7,54:1 / 8,82:1 (HC 10,32:1) |
| DST-107 | `color/border` (= `input`) | `--border`, `--input` | `#6B7686` | `#8793A6` | `#3B4350` | 4,60:1 / 5,95:1 (HC 9,98:1); **borda de controle >= 3:1** |
| DST-108 | `color/separator` | `--separator` | `#D5DAE1` | `#2A3445` | `#6B7686` | **somente decorativo** nos temas claro/escuro (< 3:1); no alto contraste vira borda real |
| DST-109 | `color/primary` | `--primary` | `#0B2545` | `#A9C1E6` | `#051428` | 14,07:1 / 10,09:1 (HC 18,47:1) |
| DST-110 | `color/primary/foreground` | `--primary-foreground` | `#FFFFFF` | `#0B1220` | `#FFFFFF` | 7,46:1 / 9,01:1 |
| DST-111 | `color/primary/hover` | `--primary-hover` | `#1B3B63` | `#C9D8F0` | `#020A16` | 11,34:1 (branco sobre hover) / 12,99:1 (HC 19,86:1) |
| DST-112 | `color/primary/subtle` | `--primary-subtle` | `#E4EBF4` | `#1B2B4D` | `#E4EBF4` | primário sobre a linha selecionada 12,81:1 (claro) / 7,64:1 (escuro) |
| DST-113 | `color/accent` (hover neutro) | `--accent` | `#E9EDF2` | `#243044` | `#E9EDF2` | texto sobre ela 15,92:1 / 12,14:1 |
| DST-114 | `color/ring` | `--ring` | `#0B2545` | `#A9C1E6` | `#051428` | foco: 2 px + deslocamento 2 px (HC: 3 px); 14,07:1 sobre o fundo claro, 10,09:1 sobre o escuro |
| DST-115 | `color/overlay` | `--overlay` | `rgba(11,18,32,0.60)` | `rgba(0,0,0,0.70)` | `rgba(0,0,0,0.80)` | escurecimento atrás de diálogo |
| DST-116 | `color/disabled/foreground` | `--disabled-foreground` | `#6B7686` | `#8793A6` | `#4B5565` | WCAG isenta desabilitado, mas mantemos >= 4,25:1; desabilitado **sempre com motivo** em texto |

**Estados semânticos** (texto/ícone/traço sobre fundo próprio; ícone + texto + cor, nunca só cor)

| ID | Token | CSS | Claro | Escuro | Alto contraste | Contraste (claro / escuro) |
|---|---|---|---|---|---|---|
| DST-117 | `color/success` / `/bg` | `--success` / `-bg` | `#0B6B3A` / `#E7F5EC` | `#5FD39A` / `#12301F` | `#064D29` / `#E7F5EC` | 5,87:1 sobre bg / 7,68:1 (HC 9,99:1) |
| DST-118 | `color/warning` / `/bg` | `--warning` / `-bg` | `#92400E` / `#FFF3DC` | `#F5B95C` / `#33230A` | `#5A3000` / `#FFF3DC` | 6,45:1 sobre `-bg`, 6,48:1 sobre fundo (escuro e HC inalterados) |
| DST-119 | `color/destructive` / `/bg` | `--destructive` / `-bg` | `#B3261E` / `#FDECEA` | `#FF8A80` / `#3A1512` | `#8F1610` / `#FDECEA` | 5,72:1 / 7,10:1 (HC 9,17:1 sobre branco) |
| DST-120 | `color/info` / `/bg` | `--info` / `-bg` | `#0369A1` / `#E2F1FA` | `#6FC3E6` / `#0C2A38` | `#064560` / `#E6F3F9` | 5,14:1 sobre `-bg`, 5,43:1 sobre fundo (escuro e HC inalterados) |

**IA e conferência humana (diferencial 1 e 2 do benchmarking)**

| ID | Token | CSS | Claro | Escuro | Alto contraste | Contraste | Uso |
|---|---|---|---|---|---|---|---|
| DST-121 | `color/ai` / `/bg` | `--ai` / `-bg` | `#7C3AED` / `#F3EEFF` | `#C4A8FF` / `#271C42` | `#3A1D80` / `#FFFFFF` | 5,02:1 sobre `-bg`, 5,21:1 sobre fundo (escuro e HC inalterados) | **Sugerido pela IA**: contorno **tracejado**, glifo "sugerido" |
| DST-122 | `color/human` (alias de `success`) | `--human` | = `--success` | = `--success` | = `--success` | idem DST-117 | **Conferido / Aprovado por pessoa**: contorno **contínuo**, glifo "carimbo" |
| DST-123 | `color/rule` | `--rule` | = `--muted-foreground` | = `--muted-foreground` | = `--muted-foreground` | idem DST-105 | **Calculado por regra** (determinístico): neutro, glifo "fx"; doc 06 distingue origem `IA`, `regra`, `humano` |

**Estados de confiança da IA** (bandas **alta / média / baixa**, doc 06 REQ-IA-EXT-015; nunca percentual bruto sem calibração)

| ID | Token | Claro | Escuro | Sinal redundante obrigatório | Regra |
|---|---|---|---|---|---|
| DST-124 | `color/conf/high` (alias de `info`) | `#0B5A7A` / `#E6F3F9` | `#6FC3E6` / `#0C2A38` | Medidor 3/3 segmentos + texto "Alta" | **Não é verde** (DSP-006); alta confiança **não dispensa** conferência de campo crítico |
| DST-125 | `color/conf/mid` (alias de `warning`) | `#7A4300` / `#FFF3DC` | `#F5B95C` / `#33230A` | Medidor 2/3 + texto "Média" | Exige conferência individual |
| DST-126 | `color/conf/low` (alias de `destructive`) | `#B3261E` / `#FDECEA` | `#FF8A80` / `#3A1512` | Medidor 1/3 + texto "Baixa — conferir" + triângulo (não o ícone de erro) | Nunca bloqueia (REQ-FNT-018); testar mal-leitura como "erro" em EXP-005 |
| DST-127 | `color/conf/none` (alias de `muted/foreground`) | `#364152` | `#C3CCD9` | Medidor vazio + texto "Sem leitura" | estados `not_found` e `illegible` do doc 06 |

Segmentos **não preenchidos** do medidor usam `color/border` (>= 4,6:1 sobre o fundo): a diferença entre preenchido e vazio é **forma e densidade**, não só matiz (WCAG 1.4.11).

**Estado do valor extraído** (doc 06 REQ-IA-UX-002: `found`, `not_found`, `illegible`, `conflict`, `unverified`, `derived`)

| ID | Estado do dado | Selo | Visual |
|---|---|---|---|
| DST-128 | `found` + não conferido | "Sugerido pela IA" | `ai` tracejado + chip de fonte |
| DST-129 | `found` + conferido | "Conferido por [usuário]" | `human` contínuo + hora |
| DST-130 | corrigido por pessoa | "Corrigido por [usuário]" | `human` contínuo + original preservado (ícone "histórico") |
| DST-131 | `conflict` (divergência entre documentos) | "Divergência" | `warning` + valores lado a lado |
| DST-132 | `illegible` | "Leitura difícil" | `warning` + medidor vazio + sugestão de reenvio |
| DST-133 | `not_found` | "Não encontrado" | `rule` neutro; nunca preencher com suposição |
| DST-134 | `derived` | "Calculado por regra" | `rule` + glifo "fx" |
| DST-135 | sem citação | "Sem fonte" | `destructive` contorno + MSG-062; **não inserível em minuta como fato extraído** (REQ-FNT-001) |

**Fonte (visão de fonte), prazos, marca e dados**

| ID | Token | CSS | Valor | Contraste | Regra |
|---|---|---|---|---|---|
| DST-136 | `color/source/*` | `--source-fill`, `--source-stroke`, `--source-text` | `#FFE08A`, `#7A4300`, `#1F1300` (iguais nos 3 modos; no HC o traço é `#3D2000`, 11,59:1) | texto 14,14:1; traço 6,19:1 sobre o preenchimento e 7,98:1 sobre branco | Sobre a **página de papel** (DSP-004); sempre preenchimento + contorno + **marcador numerado** (TKN-015, REQ-FNT-019) |
| DST-137 | `color/deadline/internal` (alias de `info`) | `--deadline-internal` | idem DST-120 | idem | Contorno + relógio |
| DST-138 | `color/deadline/procedural` | `--deadline-procedural` | fundo `#0B1220` / texto `#FFFFFF` (claro); fundo `#F2F5F9` / texto `#0B1220` (escuro) | 18,72:1 (claro) / 17,12:1 (escuro) | Preenchido sólido + balança. Candidato = tracejado + texto "candidato a confirmar" |
| DST-139 | `color/brand/accent` (escritório) | `--brand-accent`, `--brand-accent-foreground` | definidos em runtime | texto sobre acento >= 4,5:1 **ou** uso só decorativo | Reprovado no onboarding se falhar (TKN-018). Nunca substitui cores de estado |
| DST-140 | `color/chart/1..5` | `--chart-1..5` | **a definir** | — | VERIFICAR: validar paleta para daltonismo com a skill de visualização de dados e padrões de preenchimento antes de W5 (VER-DS-010) |

### 2.5 Tipografia (DST-201 a DST-212)

A família final depende da identidade (DEC-DS-003). Os tokens usam **papéis** de família; qualquer família escolhida deve ser **autohospedada** (sem CDN de terceiros, TKN-020) e ter **numerais tabulares** e cobertura de acentos do português. Licença de uso e de autohospedagem: VERIFICAR (VER-DS-007).

| ID | Token de família | Papel | Candidatas (proposta, a validar) |
|---|---|---|---|
| DST-201 | `font/sans` | Interface, tabelas, formulários | Sans humanista de alta legibilidade; pilha de sistema como contingência |
| DST-202 | `font/serif` (opcional) | Títulos de documento e de página, texto de leitura de minuta | Serifa de leitura (DEC-DS-003); se não adotada, usa-se `font/sans` |
| DST-203 | `font/mono` | Hash, identificadores, código de suporte | Monoespaçada com `0` distinguível de `O` |

Escala (px, **valor-proposta**; tudo em `rem` no código, base 16 px; o zoom do navegador nunca é bloqueado, REQ-ACC-021). Texto corrido: entrelinha 1,5; rótulo de linha única: até 1,43; títulos: 1,25 (TKN-022).

| ID | Estilo de texto (Figma `text/...`) | Tamanho/entrelinha (px) | Peso | Uso | Classe Tailwind sugerida |
|---|---|---|---|---|---|
| DST-204 | `text/heading/xl` | 30 / 38 | 600 | título de página (equipe), título de tela do portal | `text-3xl` + `leading-[1.25]` |
| DST-205 | `text/heading/lg` | 24 / 30 | 600 | título de seção | `text-2xl` |
| DST-206 | `text/heading/md` | 20 / 26 | 600 | título de cartão, de diálogo | `text-xl` |
| DST-207 | `text/heading/sm` | 16 / 24 | 600 | subtítulo, cabeçalho de grupo | `text-base font-semibold` |
| DST-208 | `text/body/lg` | 18 / 27 | 400 | **corpo do portal** | `text-lg` |
| DST-209 | `text/body/md` | 16 / 24 | 400 | corpo da equipe (confortável); texto de leitura de minuta | `text-base` |
| DST-210 | `text/body/sm` | 14 / 21 | 400 | corpo da equipe (compacta), tabelas | `text-sm` |
| DST-211 | `text/label/md` | 14 / 20 | 600 | rótulos de campo, botões, selos | `text-sm font-semibold` |
| DST-212 | `text/caption` | 12 / 16 | 400 | **apenas** apoio (legenda, metadado); nunca carrega informação crítica, estado ou erro | `text-xs` |

Regras: apenas pesos **400 e 600** (sem pesos finos, TKN-023); mínimo 12 px; numerais **tabulares** em tabelas, valores e prazos (`tabular-nums`); largura de leitura até **75 caracteres** no portal; texto não é entregue como imagem (REQ-POR-029); `lang="pt-BR"`.

### 2.6 Espaçamento, tamanho de controle, raio, elevação (DST-301 a DST-330)

**Escala de espaço** (base 4 px; compatível com a escala do Tailwind, em que 1 = 4 px): `0`=0 · `0.5`=2 · `1`=4 · `2`=8 · `3`=12 · `4`=16 · `5`=20 · `6`=24 · `8`=32 · `10`=40 · `12`=48 · `16`=64. (DST-301.) A escala do doc 09 (4, 8, 12, 16, 24, 32, 48) é subconjunto.

| ID | Token (coleção `Size`) | Confortável | Compacta | Portal | Regra |
|---|---|---|---|---|---|
| DST-302 | `size/control/height` | 40 | 32 | 48 | equipe >= 32 px; portal >= 44 px (TKN-025) |
| DST-303 | `size/target/min` | 32 | 24 | 44 | **nunca** abaixo de 24 x 24 px (REQ-ACC-006); área de clique pode exceder o visual |
| DST-304 | `size/cell/padding-y` | 12 | 6 | — | linha de tabela: 48 / 36 px de altura total mínima |
| DST-305 | `size/icon/md` | 20 | 16 | 24 | ícones 16/20/24; traço 1,5 px (proposta); sempre acompanhados de texto para estados |
| DST-306 | `size/sidebar` | 240 (recolhida 64) | idem | — | navegação lateral recolhível de largura fixa (TKN-031) |
| DST-307 | `size/source-panel` | padrão 480; mín. 360; máx. 720 ou 50% | idem | folha inferior | painel redimensionável à direita; nunca cobre o item em foco (TKN-031) |
| DST-308 | `size/action-bar` (portal) | — | — | 72 + área segura | ação primária fixa na base (REQ-POR-016); `safe-area` do aparelho: VERIFICAR (VER-DS-011) |

**Raios** (DST-310): `radius/sm` 4 (selos, chips) · `radius/md` 6 (controles; = `--radius`) · `radius/lg` 8 (cartões) · `radius/xl` 12 (diálogos, folha inferior) · `radius/full` (avatares, medidor). Forma funcional, sem efeitos decorativos (TKN-026). A derivação de raios a partir de `--radius` segue a versão do shadcn/ui (VER-DS-002).

**Elevação** (DST-311 a DST-314; coleção `Elevation`): a hierarquia é por **borda e fundo**; sombra só para camadas flutuantes.

| ID | Token | Claro | Escuro | Alto contraste | Uso |
|---|---|---|---|---|---|
| DST-311 | `elevation/0` | sem sombra, borda `border` ou `separator` | idem | contorno 2 px | cartões, tabelas, painéis |
| DST-312 | `elevation/1` | `0 1px 2px rgba(11,18,32,0.08)` | borda + fundo `card` | contorno 2 px | cabeçalho fixo, barra de ação do portal |
| DST-313 | `elevation/2` | `0 4px 12px rgba(11,18,32,0.12)` | borda + fundo `muted` | contorno 2 px | menus, popovers, toast |
| DST-314 | `elevation/3` | `0 12px 32px rgba(11,18,32,0.18)` | borda + fundo `muted` | contorno 2 px | diálogos, folha inferior |

**Camadas** (DST-315, TKN-030): `z/base` 0 · `z/header` 10 · `z/side-panel` 20 · `z/popover` 30 · `z/dialog` 40 · `z/toast` 50. **Diálogo sempre acima do painel de fonte.** O foco **não** pode ficar encoberto por barras fixas (`scroll-padding`, REQ-ACC-005).

### 2.7 Grid, layout e breakpoints (DST-321 a DST-330)

| ID | Item | Valor-proposta | Observação |
|---|---|---|---|
| DST-321 | Breakpoints | **base 320** (projeto), `sm` 640, `md` 768, `lg` 1024, `xl` 1280 (+ `2xl` 1536 no código) | Coincidem com os padrões do Tailwind (a conferir na versão adotada, VER-DS-002; TKN-029) |
| DST-322 | Quadros do Figma | Mobile **360** (testar 320), Tablet **768**, Desktop **1280**, Amplo **1440** | 360 é o quadro de trabalho; 320 é teste de reflow (REQ-ACC-007) |
| DST-323 | Grid equipe (>= 1024) | 12 colunas, calha 16, margem 24, conteúdo fluido; largura máxima de leitura 75ch | Tabelas usam a largura toda |
| DST-324 | Grid tablet (768) | 8 colunas, calha 16, margem 24; navegação recolhida; painel de fonte **sobreposto** | REQ-FNT-012 |
| DST-325 | Grid portal | **coluna única**, margem 16, largura máxima de conteúdo 640, corpo 18 px | Mobile-first |
| DST-326 | Workspace do caso (>= 1280) | `[nav 240] [lista/campos fluida] [painel de fonte 480 redimensionável]`; cabeçalho do caso fixo (REQ-UX-014) | Seção 4, PAG-002 e PAG-004 |
| DST-327 | Celular da equipe (PWA, R6) | coluna única; tabelas viram **lista de cartões**; barra inferior com no máximo 3 destinos | REQ-UX-020, CMP-023 |

### 2.8 Movimento (DST-331 a DST-336)

| ID | Token | Normal | Reduzido (`prefers-reduced-motion`) | Uso |
|---|---|---|---|---|
| DST-331 | `motion/duration/none` | 0 ms | 0 ms | foco, troca de tema, aparecimento do anel de foco |
| DST-332 | `motion/duration/fast` | 120 ms | 0 ms | hover, abrir/fechar menu, diálogo |
| DST-333 | `motion/duration/base` | 200 ms | 0 ms | painel de fonte, folha inferior, toast |
| DST-334 | `motion/easing/enter` | `cubic-bezier(0.2, 0, 0, 1)` (proposta) | linear/0 | entrada |
| DST-335 | `motion/easing/exit` | `cubic-bezier(0.4, 0, 1, 1)` (proposta) | linear/0 | saída |
| DST-336 | Regras | sem paralaxe, sem rolagem animada, sem autoplay; **esqueleto sem pulso** sob movimento reduzido; atualizações em tempo real **não animam reordenação** nem movem o foco; nada pisca mais de 3 vezes por segundo (REQ-ACC-018) | | |

---

## 3. Biblioteca de componentes

A biblioteca cobre **átomos, moléculas e organismos** e é construída em dependência (átomos antes de moléculas antes de organismos). Cada componente nasce **ligado às variáveis** da seção 2 (preenchimento, traço, espaçamento, raio), sem valores soltos.

### 3.1 Regras de construção (DSN-010 a DSN-019)

| ID | Regra |
|---|---|
| DSN-010 | Componentes e propriedades levam **nome técnico em inglês alinhado ao código** (`Button`, `Badge`, `SourceChip`, `Variant`, `State`), para mapeamento 1:1 com shadcn/ui e Code Connect (seção 8). **Todo texto visível é PT-BR** e vive em propriedade de texto, nunca fixo na camada. |
| DSN-011 | Propriedades de variante em Title Case (`Variant`, `State`, `Tone`); valores em Title Case (`Primary`, `Hover`). Formato do nome do conjunto de variantes: `Propriedade=Valor, Propriedade=Valor`. |
| DSN-012 | **Tamanho e densidade não são variantes**: vêm do modo da coleção `Size` (`Compacta`, `Confortável`, `Portal`). Isso evita explosão de combinações e garante que o mesmo componente sirva a equipe e ao portal. |
| DSN-013 | Teto de **30 combinações por conjunto de variantes**; acima disso, dividir em subcomponente. Estados interativos (`Default`, `Hover`, `Focus`, `Active`, `Disabled`, `Loading`) são modelados como a propriedade `State`. |
| DSN-014 | Ícones por **troca de instância** (`Icon Start`, `Icon End`), nunca uma variante por ícone. |
| DSN-015 | Todo componente tem **descrição** (finalidade, quando não usar, requisito do doc 09 que cumpre) e **anotação de acessibilidade** (papel, nome acessível, teclado). |
| DSN-016 | Conteúdo de exemplo usa **dados fictícios** (nomes e CPFs inventados e claramente fictícios); nunca documento real de cliente. |
| DSN-017 | Todo componente de dado de IA inclui as variantes `Sugerido` e `Conferido` lado a lado na página de documentação. |
| DSN-018 | Todo componente interativo documenta a **ordem de tabulação** e a tecla de cada ação (REQ-UX-013). |
| DSN-019 | Textos de estado (vazio, erro, carregando) usam os modelos `MSG-nnn` (doc 09, seção 15) ou `UXW-nnn` (seção 10); não se escreve texto novo na camada sem ID. |

### 3.2 Inventário

Legenda: **C** = combinações de variantes (limite 30). **Onda** = primeira onda em que o componente é necessário (seção 5.4).

**Átomos**

| ID | Componente (Figma) | CMP doc 09 | Propriedades e estados | C | Onda |
|---|---|---|---|---|---|
| DSC-001 | `Button` | — | `Variant`: Primary, Secondary, Ghost, Destructive, Link · `State`: Default, Hover, Focus, Disabled, Loading · booleanas `Has Icon`, `Legal Act` · texto `Label` | 25 | W0 |
| DSC-002 | `IconButton` | — | `Variant`: Ghost, Outline · `State` (5) · instância `Icon` · texto `Accessible Name` (obrigatório). **Proibido para ação crítica** (aprovar, rejeitar, exportar, liberar, confirmar prazo) | 10 | W0 |
| DSC-003 | `Link` | — | `State`: Default, Hover, Focus, Visited · `Tone`: Default, External | 8 | W0 |
| DSC-004 | `TextField` (campo, área de texto) | CMP-024 | `Type`: Text, Textarea, Search, Password, Code · `State`: Default, Hover, Focus, Filled, Error, Disabled, ReadOnly · booleanas `Has Prefix`, `Has Suffix` | 35 -> dividir: `TextField/Single` (4x7=28) e `TextField/Multi` | W0 |
| DSC-005 | `Select`, `Combobox` | CMP-024 | `Type`: Select, Combobox, Multi · `State` (6) | 18 | W0 |
| DSC-006 | `Checkbox`, `Radio`, `Switch` | CMP-024 | `Checked`: Off, On, Mixed · `State` (5). **Sem caixa pré-marcada em consentimento ou aceite** (REQ-IA-UX-004; JRN-POR-005) | 15 por tipo | W0 |
| DSC-007 | `DateField` | CMP-024 | Campo com seletor; exibe **dia da semana e data por extenso** (REQ-POR-028); distingue data de calendário (`YYYY-MM-DD`, prazo processual) de instante (REQ-API-005) · `State` (6) | 6 | W1 |
| DSC-008 | `StatusBadge` | CMP-004 | `Domain`: Request, Document, Draft, Signature, Task, Integration · `Tone`: Neutral, Info, Warning, Success, Danger · texto + ícone obrigatórios; um mapa de estados `EST-*` -> `Tone` | 30 | W0 |
| DSC-009 | `ProvenanceBadge` (selo de origem) | CMP-006 | `Origin`: AI-Text, AI-OCR, Human, Rule, Attendant, Draft-AI · `Review`: Suggested, Checked, Corrected · contorno tracejado (sugerido) x contínuo (conferido) | 12 (combinações válidas) | W0 |
| DSC-010 | `ConfidenceBadge` (badge de confiança) | CMP-005 | `Band`: High, Mid, Low, None · `Layout`: Compact (medidor + texto), Full (medidor + texto + "por quê") · medidor de 3 segmentos | 8 | W3 |
| DSC-011 | `DeadlineBadge` | CMP-010 | `Kind`: Internal, Procedural-Confirmed, Procedural-Candidate · `Urgency`: Normal, Soon, Today, Overdue · texto de data por extenso | 12 | W1 |
| DSC-012 | `SourceChip` (chip de fonte) | CMP-001 | `State`: Default, Hover, Focus, Open, NoSource, Divergent, OldVersion · `Count`: Single, Multiple ("3 fontes") | 14 | W3 |
| DSC-013 | `ActorAvatar` | — | `Actor`: Person, AI, System, Client, Integration · mostra **quem** agiu (REQ-UX-004); a IA nunca usa rosto nem avatar humano | 5 | W0 |
| DSC-014 | `HelpHint` (dica e tooltip) | — | Conteúdo ligado a `MSG-nnn`; acessível por foco e toque (não só hover) | 3 | W0 |
| DSC-015 | `Skeleton`, `Spinner`, `ProgressBar` | CMP-020 | Esqueleto de linha, cartão, tabela; progresso determinado com **etapas nomeadas** ("Enviando", "Lendo o documento", "Verificando", REQ-EST-002) | 8 | W0 |
| DSC-016 | `Icon` (conjunto) | — | 16/20/24 px; glifos próprios: **sugerido**, **conferido (carimbo)**, **fonte/página**, **prazo interno (relógio)**, **prazo processual (balança)**, **WhatsApp**, **e-mail**, **fx (regra)** | — | W0 |

**Moléculas**

| ID | Componente | CMP | Propriedades e estados | C | Onda |
|---|---|---|---|---|---|
| DSC-020 | `FormField` | CMP-024 | Rótulo **sempre visível acima**; instrução; erro em texto associado; `autocomplete` indicado na anotação; `State`: Default, Focus, Error, Disabled-com-motivo | 4 | W0 |
| DSC-021 | `ExtractedFieldRow` | parte de CMP-007 | Campo · valor · `SourceChip` · `ConfidenceBadge` · `ProvenanceBadge` · ações. `State`: Suggested, Checked, Corrected, Conflict, Illegible, NotFound, NoSource, Derived (8, ver DST-128 a DST-135) | 8 | W3 |
| DSC-022 | `PendingCard` (cartão de pendência) | CMP-013 | `State`: Pending, Partial, InReview, Resend, Done, Overdue · título do item, **prazo interno**, próximo passo, **um** botão primário | 6 | W2 |
| DSC-023 | `CaseCard` | — | `Density`: List, Card · estado, responsável, próximo passo, `ReadinessIndex` compacto, prazo mais próximo (distinguindo interno x processual), canal do cliente; **dado sensível mascarado** (REQ-UX-017) | 4 | W1 |
| DSC-024 | `CaseHeader` | REQ-UX-014 | Cabeçalho persistente: cliente, número/código, responsável, estado, Índice. `Mode`: Expanded, Condensed (ao rolar) | 2 | W1 |
| DSC-025 | `ReadinessIndex` | CMP-008 | `Layout`: Ring, Bar, Checklist · percentual **em texto** + lista de etapas com estado + nota fixa (MSG-060) | 3 | W2 |
| DSC-026 | `AINotice` (aviso de IA) | CMP-022 | Texto fixo MSG-061; `Tone`: Inline, Block | 2 | W0 |
| DSC-027 | `VersionBanner` | CMP-011 | `Relation`: SameAsApproved, NewerThanApproved, OlderApproved, Draft · MSG-068 | 4 | W4 |
| DSC-028 | `ConfirmDialog` | REQ-UX-007 | Diálogo de ato com consequência para ações **não** de aprovação (liberar ao cliente, confirmar prazo, pedir reenvio, descartar) · `State`: Idle, Confirming, ServerError, Stale | 4 | W1 |
| DSC-029 | `ApprovalDialog` | CMP-009 | Aprovar versão vN / aprovar documento: resumo (versão, hash curto, achados com decisão), consequência, reautenticação leve, botão "Aprovar versão vN"; `State`: Idle, Confirming, StepUpRequired, ServerError, StaleVersion, HashMismatch | 6 | W2 (documento) / W4 (minuta) |
| DSC-030 | `Receipt` (recibo) | CMP-021 | Versão, hash, usuário, data/hora, ação, achados e decisões; copiar e baixar; **só aparece após confirmação do servidor** (REQ-UX-012) | 3 | W2 |
| DSC-031 | `ChannelStatus` | CMP-017 | `Channel`: WhatsApp, Email, Portal, None · `Delivery`: Sent, Delivered, Read, Failed, Blocked (com `reason`) | 15 | W2 |
| DSC-032 | `StateBlock` | CMP-020 | `Kind`: Empty, Loading, Error, NoPermission, Offline, Expired, Conflict, Quota · texto de `MSG-nnn`/`UXW-nnn`; **código de suporte copiável** em erro (REQ-EST-003) | 8 | W0 |
| DSC-033 | `Toast` e `LiveRegion` | CMP-019 | Região `aria-live` educada; erro que impede continuar é assertivo; duração ajustável; histórico persistente | 4 | W0 |
| DSC-034 | `SystemBanner` | REQ-EST-010 | `Kind`: IntegrationDegraded, Offline, QuotaNear, QuotaOut, TenantSuspended, MaintenanceNotice | 6 | W1 |
| DSC-035 | `FindingItem` | CMP-018 (item) | Achado, severidade em texto, link à página, decisão: Tratado, Dispensado com justificativa, Ignorado | 4 | W5 |

**Organismos**

| ID | Componente | CMP | Resumo | Onda |
|---|---|---|---|---|
| DSC-040 | `DataTable` | CMP-016 | Tabela densa com filtros, ordenação anunciada, paginação por **cursor**, seleção por teclado, visão em lista no celular | W1 |
| DSC-041 | `ExtractedFieldsTable` | CMP-007 | Tabela de campos extraídos, agrupável por documento | W3 |
| DSC-042 | `DocumentViewer` | CMP-003 | Página única, navegação, zoom, miniaturas, rotação, camada de destaque (DST-136), equivalente textual | W3 (visualização simples em W1) |
| DSC-043 | `SourcePanel` | CMP-002 | Painel de fonte: lateral (desktop), sobreposto (tablet), folha inferior (celular) | W3 |
| DSC-044 | `ReviewPanel` (painel de revisão lado a lado) | REQ-FNT-003 | Dado extraído x página do documento, com ações Conferir, Corrigir, Sinalizar | W3 |
| DSC-045 | `AuditTimeline` | CMP-014 | Linha do tempo imutável com ator, canal, data/hora, filtros | W0 (básica) / W4 |
| DSC-046 | `FindingsBox` | CMP-018 | Caixa de achados do revisor assistivo | W5 |
| DSC-047 | `VersionComparer` | CMP-015 | Diferenças lado a lado e em linha, origem (IA, usuário) | W4 |
| DSC-048 | `DeadlineCalendar` | — | Agenda/calendário que **separa** prazos internos, processuais confirmados e candidatos | W1 |
| DSC-049 | `DeadlineCandidatesInbox` | FLX-006 | Caixa de candidatos a prazo: confirmar, ajustar, descartar com motivo | W3 |
| DSC-050 | `MobileUploader` | CMP-012 | Câmera/arquivo, lista de páginas com mover/remover, progresso, retomada | W2 |
| DSC-051 | `TeamShell` | CMP-023 | Navegação lateral recolhível + cabeçalho + região de painel de fonte | W0 |
| DSC-052 | `PortalShell` | CMP-023 | Cabeçalho simples com identidade do escritório + ajuda + ação fixa na base | W2 (desenhar em W0) |
| DSC-053 | `RequestWizard` | TLA-ADV-010, REQ-FLX-001 | Assistente de nova solicitação com **prévia exata** do que o cliente receberá | W2 |
| DSC-054 | `ChannelUploadInbox` | TLA-ADV-012 | Caixa de não classificados e acompanhamento de upload por WhatsApp/link | W2 |
| DSC-055 | `KpiBlock` e `ChartWithTable` | TLA-ADM-008 | Indicador com **alternativa tabular** obrigatória (REQ-ACC-009) | W5 |
| DSC-056 | `ApprovalQueue` | TLA-ADV-005 | Fila de aprovações por urgência | W2 (documentos) / W4 (minutas) |
| DSC-057 | `OnboardingChecklist` | TLA-ADM-016 | Onboarding guiado com etapas e progresso | W2 |

### 3.3 Fichas dos componentes-chave

**DSC-001 Botões**
- *Anatomia*: contêiner (raio `md`), rótulo (`text/label/md`), ícone opcional à esquerda/direita. Altura pelo modo `Size`: 32 / 40 / 48 px.
- *Variantes*: `Primary` (um por região, DSP-002); `Secondary` (contorno `border`, 4,6:1); `Ghost` (ação terciária; texto `primary`); `Destructive` (`destructive`, para rejeitar/arquivar); `Link`.
- *Estados*: `Default`, `Hover` (`primary/hover`), `Focus` (anel 2 px + deslocamento 2 px), `Disabled` (**sempre com motivo em texto**, por `HelpHint` ou legenda; WCAG isenta contraste, mas mantemos 4,25:1), `Loading` (spinner + rótulo mantido; **não** muda de tamanho).
- *Regras*: rótulo **verbo-primeiro** e específico ("Conferir dado", "Aprovar versão v3", "Pedir reenvio"; nunca "OK" ou "Enviar" solto em ato jurídico). `Legal Act = true` obriga rótulo textual, exibe o glifo de carimbo e **só é montado dentro de `ApprovalDialog`/`ConfirmDialog`**. Ação irreversível nunca é `Primary` sem confirmação (REQ-ACC-010). Atalho de tecla única só com opção de desligar (REQ-UX-013).
- *Acessibilidade*: `button` real; alvo >= `size/target/min`; sem ação crítica só com ícone (REQ-ACC-013).

**DSC-004, DSC-005, DSC-007, DSC-020 Campos**
- *Regras*: rótulo visível e acima (nunca só *placeholder*; REQ-ACC-010); instrução antes do campo; erro em texto associado, com **sugestão de correção** quando possível; `Disabled` com motivo; `autocomplete` correto (anotado); código de uso único aceita colar e autopreenchimento (REQ-ACC-011); campos sensíveis (CPF, telefone) **mascarados em lista** e completos em detalhe, com revelação auditada (REQ-UX-017).
- *Validação*: **no desfoque (blur)**, não a cada tecla; ao enviar, resumo de erros no topo com links aos campos. Erros de API `422 validation_failed` mapeiam `errors[]` para o campo (doc 05, 8.2).
- *Estados de dado de IA em campo editável*: valor sugerido pré-preenchido mostra `ProvenanceBadge` (Suggested) e **não** vem com caixa de aceite pré-marcada; editar converte o selo para "Corrigido por [usuário]" ao salvar.
- *Datas*: `DateField` mostra "terça-feira, 12 de março" e aceita digitação; prazo processual exige termo inicial e prazo (MSG-052).

**DSC-040 Tabela de dados**
- *Anatomia*: barra de filtros (busca `q`, filtros nomeados), cabeçalho associado, linhas, paginação, barra de seleção em lote.
- *Densidade*: `Compacta` 36 px por linha; `Confortável` 48 px; cabeçalho em `muted`; separador de linha decorativo; **numerais tabulares**; coluna de ação à direita, **sem** ícones soltos para ações críticas.
- *Comportamento com a API*: paginação por **cursor** (`limit`, `nextCursor`, `hasMore`; sem número de página total, ADR-API-007); ordenação anunciada (`aria-sort`) e filtros aplicados visíveis como chips removíveis; `?sort=-createdAt,id` sempre com desempate estável; mudança por tempo real **não reordena sob o cursor** — mostra o indicador "Novos itens (3). Atualizar" (REQ-UX-015).
- *Linha selecionável*: `primary/subtle` + marcador de seleção (não só cor).
- *Celular*: vira **lista de cartões** (`CaseCard`/linha resumida); colunas secundárias vão para o detalhe (REQ-ACC-022).
- *Estados*: vazio (MSG-080 com próxima ação do papel), filtrado sem resultado (limpar filtros), carregando (esqueleto de linhas), erro (MSG-073), parcial (linha com falha, REQ-EST-004), sem permissão.
- *Privacidade*: coluna com dado pessoal mascarada por padrão; ordenar por campo mascarado não revela o valor.

**DSC-009, DSC-010 Selo de origem e badge de confiança**
- *Selo de origem*: `Origin` x `Review`. Sugerido = contorno **tracejado** `ai`, glifo "sugerido", texto "Sugerido pela IA"; Conferido = contorno **contínuo** `human`, glifo "carimbo", texto "Conferido por [usuário]" + hora (MSG-063); Corrigido = contínuo + "Corrigido por [usuário]"; Regra = neutro, "Calculado por regra"; Atendente = neutro, "Recebido por atendente"; Minuta = "Gerado por IA — não revisado" (MSG-061).
- *Badge de confiança*: medidor de **3 segmentos** + texto "Alta", "Média", "Baixa — conferir" ou "Sem leitura"; versão `Full` acrescenta o "por quê" resumido (doc 06, REQ-IA-UX-002). **Banda, não percentual**; percentual só se o backend entregar valor calibrado (doc 06 REQ-IA-EXT-015). Alta confiança **não** troca o estado para conferido e **não** usa verde.
- *Regras*: baixa confiança nunca bloqueia a conferência, destaca o campo e entra no resumo de aprovação como ponto de atenção (REQ-FNT-018). Campos críticos, médios e baixos **exigem verificação individual**; aceite em lote só para banda alta **não crítica** e **desligado por padrão** (REQ-FNT-017; doc 06 REQ-IA-UX-004).

**DSC-012 Chip de fonte**
- *Anatomia*: ícone de página + "Doc. curto · p. N" (+ "3 fontes" quando múltiplas) + número da região quando houver. É um **`button`**, nome acessível "Abrir fonte: [dado], [documento], página N" (REQ-FNT-002, CMP-001).
- *Interação*: clique/toque/Enter/Espaço abre `SourcePanel` **na página citada**, com a região destacada, em no máximo **duas ações** a partir da tela de origem (FLX-008). Esc fecha e **devolve o foco ao chip** (REQ-FNT-013).
- *Estados*: `Default`, `Hover`, `Focus`, `Open`, `NoSource` ("Sem fonte", `destructive`, MSG-062), `Divergent` (selo "Divergência"), `OldVersion` ("fonte de versão anterior", MSG-079).
- *Regra*: **todo dado extraído, resumo ou variável de minuta tem chip** (REQ-FNT-001, DSP-005). Sem citação não há chip: aparece "Sem fonte" e o dado não pode ser inserido como fato extraído (ERR-024 `citation_required`).

**DSC-042, DSC-043 Visualizador de documento e painel de fonte (realce da citação)**
- *Layout* (desktop, estende o esboço do doc 09 seção 16.3): faixa do painel com "Fonte: [dado]", [Anterior] [Próxima]; documento e "Página N de M"; zoom `-`/`+`, girar; **página em papel** (DSP-004) com retângulo de destaque `source-fill` + contorno `source-stroke` + **marcador numerado**; abaixo, **texto lido na região** (`citation.quote`, doc 04), valor extraído lado a lado com o texto original quando diferirem, método (texto nativo, OCR, informado), `ConfidenceBadge`, estado de conferência e histórico; ações: **Conferido**, **Corrigir valor**, **Sinalizar erro de leitura**, **Abrir documento inteiro** (REQ-FNT-004).
- *Estados do painel*: carregando página (esqueleto), pronto, **localização aproximada** (sem `bbox`: página inteira + MSG-077), **indisponível** (MSG-076 + reprocessar), protegido por senha/removido, baixa confiança (MSG-078), **versão anterior** (MSG-079). Nenhuma falha esconde o dado.
- *Responsivo*: desktop = painel lateral redimensionável (360–720 px); tablet = sobreposto; celular = **folha inferior em dois níveis** (resumo e visualizador) ou tela cheia, troca de citação por botões ou deslizar (REQ-FNT-012).
- *Teclado e leitor de tela*: setas/botões navegam citações; zoom e páginas por teclado; papel e nome "Fonte: [dado]"; anuncia "Página N de M, região X"; o **texto lido é o equivalente textual do destaque** e fica fora do canvas (REQ-FNT-014).
- *Regras de segurança*: abrir fonte **revalida permissão**, usa URL assinada de curta duração e registra a visualização (REQ-FNT-010; `EP-DOC-008`, ADR-API-010). O link profundo `fonte=<id>` funciona dentro do tenant; fora dele mostra MSG-019 sem revelar existência (REQ-FNT-011).
- *Limites declarados*: ajuda MSG-085 "mostra de qual página a informação foi lida; não garante que esteja correta nem atual" (REQ-FNT-016). Nenhum texto "100% preciso".
- *Dependência de dado*: o destaque exige `bbox` da citação; o modelo de dados o prevê como **opcional** (doc 04, `app.citations.bbox`); sistema de coordenadas (normalizado ou em pixels da imagem) e orientação: DEP-DS-004.

**DSC-044 Painel de revisão lado a lado (dado extraído x página)**

```
+--------------------------------------------------------------------------------------------+
| CaseHeader: Caso 000123 · Maria Oliveira · Resp.: Adv. A · Estado: Análise · Preparação 75% |
+--------------------------------+-----------------------------------------------------------+
| ExtractedFieldsTable           | SourcePanel / DocumentViewer                              |
| Documento: Contrato.pdf  (3)   | Fonte: Valor do contrato                [<] [>]  [-][+]   |
| Campo      Valor     Fonte  Conf| Contrato.pdf · Página 3 de 12                              |
| Valor      R$ 12.345,67 [p.3] ▮▮▯ | +-------------------------------------------------------+ |
|  [Sugerido pela IA]            | |  página em papel, região [1] com contorno e marcador   | |
| Parte A    Maria O.   [p.1]  ▮▮▮ | +-------------------------------------------------------+ |
|  [Conferido por J. Lima 14:02] | Texto lido: "R$ 12.345,67 (doze mil trezentos e ...)"       |
| CPF  ⚠ Divergência [2 fontes] ▮▯▯ | Valor extraído: 12345.67 · Método: OCR · Confiança: Média  |
|                                | Estado: Não conferido                                     |
| Obrigatórios abertos: 3 de 5   | [Conferido] [Corrigir valor] [Sinalizar erro de leitura]   |
+--------------------------------+-----------------------------------------------------------+
| [Pedir reenvio com justificativa]            [Aprovar documento]  (habilitado só para papel humano com permissão) |
+--------------------------------------------------------------------------------------------+
```

- *Regras*: o painel é a **unidade de trabalho do advogado** (JTBD-06): selecionar uma linha abre a fonte à direita; **J/K ou setas** movem entre campos (atalho de tecla única configurável). Contador "Obrigatórios abertos: n de m" implementa REQ-FLX-002: "Aprovar documento" só habilita depois de abrir a fonte de cada campo obrigatório **ou** registrar justificativa de dispensa. Divergência abre os valores **lado a lado** com selo e motivo (REQ-FNT-005). Conferência em lote **desligada por padrão**; se ligada, o estado é "conferido em lote" e exige documento aberto na sessão (REQ-FNT-017).
- *Estados*: carregando por **etapas nomeadas** ("Lendo", "Extraindo", "Citando"; operações de IA são assíncronas `202`, ADR-API-011), vazio (MSG-082), erro de IA (`ai_unavailable`, `503`: oferece preenchimento manual), reprocessando.
- *Mesmo padrão em minuta*: cada variável preenchida mostra chip e abre o mesmo painel (REQ-FNT-006).

**DSC-045 Timeline de auditoria**
- *Anatomia*: linha vertical com eventos: ator (`ActorAvatar` + nome + papel), ação em frase, objeto, canal, **data e hora com fuso**, `Receipt` resumido para atos de decisão, hash curto em fonte mono.
- *Regras*: **somente leitura e imutável** (RI-5): não há editar, apagar nem "desfazer"; correção aparece como **novo evento**. Filtros por tipo, usuário, objeto e período (a API exige **janela de tempo**, `EP-AUD-001`). Exportação gera relatório (`EP-AUD-005`, assíncrono). Tem uma versão **por caso** (`EP-AUD-006`, aba Histórico) e uma **global** (TLA-ADM-009). A própria leitura é auditada: o rodapé informa "Esta consulta foi registrada".
- *Estados*: vazia, carregando (esqueleto), erro, **verificação de cadeia** em andamento/ok/falha (`EP-AUD-004`) com texto neutro e código de suporte.

**DSC-029, DSC-030, DSC-027 Aprovação formal, recibo e banner de versão**
- *Conteúdo do `ApprovalDialog`* (MSG-065): título "Aprovar versão [vN]?"; resumo: versão, **hash curto** (mono), documento/minuta; **achados do revisor com a decisão de cada um** (tratado, dispensado com justificativa, ignorado; MSG-069); pontos de atenção de baixa confiança (REQ-FNT-018); consequência descrita ("o arquivo exportado será idêntico a esta versão"); campo de **reautenticação leve**; botões "Aprovar versão [vN]" e "Cancelar". Foco inicial no título; Esc cancela; foco devolvido ao acionador (REQ-ACC-003).
- *Estados*: `Idle`, `Confirming` (botão em carregamento; **sem sucesso otimista**, REQ-UX-012), `StepUpRequired` (`401 step_up_required`: reautentica e repete com a mesma `Idempotency-Key`), `StaleVersion`/`HashMismatch` (`412`/`422 approval_hash_mismatch`: "O conteúdo mudou. Releia a versão atual."), `ServerError` (MSG-073), erros de regra (`approval_requires_oab` `403`; `unfilled_variables` `422`; `critical_findings_open` `422` conforme política).
- *Papéis*: o botão **não existe** para ator não humano nem para papel sem a permissão; se existir mas faltar condição (ex.: inscrição OAB, `ERR-010`), aparece desabilitado **com o motivo**. Nenhum elemento de IA conduz a esse diálogo (RI-1).
- *Recibo* (MSG-066): "Versão [vN] aprovada por [usuário] em [data e hora]. Identificação: [hash curto]." com copiar/baixar; fica visível no `AuditTimeline`.
- *`VersionBanner`*: quando a versão em tela difere da aprovada, mostra MSG-068 com "Ver versão aprovada" e "Exportar versão aprovada [vN]" (REQ-UX-024). Exportação sem aprovação: MSG-067; `409 not_latest_approved`: oferece a última aprovada.
- *Variantes a testar* (EXP-007): com/sem leitura obrigatória dos achados; com/sem reautenticação.

**DSC-025 Indicador de Índice de Preparação**
- *Anatomia*: percentual **em texto** (ex.: "75%") + anel/barra + lista de etapas com `StatusBadge` + **nota fixa** acessível por rótulo de ajuda (MSG-060): "mede etapas operacionais concluídas, não mérito nem chance de êxito" (REQ-UX-010).
- *Variantes*: `Ring` (cartão de caso, cabeçalho), `Bar` (linha de tabela), `Checklist` (painel do caso: "o que falta", vindo de `EP-CAS-013`).
- *Regras*: o valor chega como **string decimal** (ex.: `"50.00"`, `formulaVersion`) e é formatado no cliente (REQ-API-006); o componente mostra **qual etapa mudou** no último recálculo (REQ-FLX-006; evento `case.readiness_changed`); nunca é colorido como "bom/ruim" (sem verde/vermelho; usa `primary`), para não sugerir mérito. A fórmula é versionada (OPEN-DAT-001 do doc 04: exemplo da spec inconsistente): o desenho **não afirma** como o percentual é composto além de listar as etapas.
- *Estados*: calculando, sem etapas aplicáveis ("Sem etapas a contar"), erro.

**DSC-023, DSC-024 Cartões de caso e cabeçalho do caso**
- *`CaseCard`* (lista/cartão): título e código; cliente (nome; sensível mascarado); `StatusBadge` da etapa; responsável (`ActorAvatar`); **próximo passo** em frase; `ReadinessIndex` compacto; menor prazo com `DeadlineBadge` (**interno e processual em linhas separadas**); `ChannelStatus` do último contato. Uma ação primária implícita (abrir o caso); sem menus com ações críticas no cartão.
- *`CaseHeader`* fixo (REQ-UX-014): cliente, código/número CNJ, responsável, estado, Índice (`ReadinessIndex Ring`). Condensa ao rolar. Não cobre o foco (REQ-ACC-005).
- *Privacidade*: o cartão não mostra natureza da causa em telas compartilhadas se a visibilidade do caso for `restricted` (`EP-CAS-012`); mostra "Caso restrito" sem revelar conteúdo.

**DSC-011, DSC-048, DSC-049 Calendário e prazos: interno x processual**
- *`DeadlineBadge`*: **Interno** = contorno `info`, relógio, texto "INTERNO"; **Processual confirmado** = sólido escuro, balança, texto "PROCESSUAL · confirmado"; **Processual candidato** = tracejado, balança, texto "PROCESSUAL · candidato a confirmar". Data por extenso com dia da semana. `Urgency` acrescenta texto ("vence hoje", "vencido") com ícone, não só cor.
- *`DeadlineCalendar`* (agenda, lista e mês): **duas camadas distintas** com filtros independentes e legenda fixa; audiências e eventos como terceiro tipo. O calendário **exporta/mostra somente prazos processuais confirmados** (REQ-CAL-003/007 do doc 09); candidatos aparecem apenas na caixa de candidatos, nunca como compromisso. Mês em celular vira lista agrupada por dia.
- *`DeadlineCandidatesInbox`* (FLX-006): cada candidato mostra **fonte citada** (`SourceChip`), texto original, **sugestão de contagem** com aviso fixo (MSG-054: "não considera todos os feriados e suspensões"), e ações "Confirmar prazo" (abre `ConfirmDialog` com MSG-052 e reautenticação; `EP-DLN-007` é `H`+`U`), "Ajustar" e "Descartar com motivo". Confirmação gera recibo MSG-053. **Nenhum candidato vira prazo sem ato humano** (RI-4).
- *Estados*: vazio, carregando, fonte indisponível (MSG-051: "não significa que não há andamentos"), segredo de justiça (MSG-050).

**DSC-052, DSC-022, DSC-050 Portal do cliente mobile-first e upload**
- *`PortalShell`*: cabeçalho simples com logotipo/nome do escritório (DST-139), ajuda e "Falar com o escritório" **sempre no mesmo lugar** (REQ-ACC-012); sem navegação profunda; barra inferior com **no máximo 3 destinos** (Pendências, Meus documentos, Ajuda); ação primária **fixa na base** com área segura; modo `Portal` (corpo 18 px, alvo >= 44 px, 48 px de controle).
- *`PendingCard`* (MSG-008): "[Nome do item]. Enviar até [dia da semana, data]. Toque para enviar." — **prazo interno rotulado**; nunca prazo processual como compromisso do cliente (REQ-POR-007). Um botão primário por cartão.
- *`MobileUploader`*: botões **"Tirar foto"** e **"Escolher arquivo"** (controle nativo do navegador, REQ-POR-018); lista de páginas com **"Mover para cima/baixo" e "Remover"** (arrastar é adicional, REQ-ACC-019); pré-visualização, girar; progresso por arquivo e geral (MSG-011); **retomável** (MSG-012); verificação de legibilidade **consultiva e não bloqueante** (MSG-010), rotulada como sugestão automática; comprovante (MSG-013).
- *Estados do uploader*: vazio, selecionando, enviando, pausado (sem conexão), falha **por arquivo** (MSG-016/017; erro parcial no item, REQ-EST-004), concluído (recibo), sessão prestes a expirar (MSG-018; **rascunho preservado**).
- *Proibido no portal*: resultado de IA como conclusão, campos extraídos, resumo ou minuta (REQ-POR-003); chat livre ou assistente de IA (REQ-POR-015). Conteúdo redigido por IA para o cliente só após **liberação humana** registrada (REQ-POR-004).
- *Desempenho*: primeira carga reduzida às telas de pendência e upload; orçamento medido em aparelho real de baixa capacidade (REQ-POR-025).

**DSC-054, DSC-031 Upload via WhatsApp e via link (lado da equipe e do cliente)**
- *Cliente via link* (JRN-POR-001/002): abre o link -> página inicial **sem consumir o link** (TLA-CLI-001; REQ-ACS-003) -> "Continuar" -> lista de pendências -> `MobileUploader`. "Não sou eu" sempre visível (MSG-003).
- *Cliente via conversa* (H4, W2): a conversa de WhatsApp **não tem tela** própria; a experiência é a resposta determinística (MSG-024 a MSG-029): recebimento, escolha da solicitação por **lista**, "enviar como documento" se a foto ficou escura, e botão para o portal. O Figma documenta o **roteiro de conversa** como fluxo (FigJam, seção 6), não como tela.
- *Equipe — `ChannelUploadInbox`* (TLA-ADV-012): lista de arquivos e mensagens **sem vínculo seguro** a caso/solicitação, com origem (`ChannelStatus`), cliente provável (sugestão **rotulada**), pré-visualização e ações "Vincular ao item", "Classificar", "Descartar com motivo". Documento recebido por atendente leva `ProvenanceBadge` "Recebido por atendente" e campo de evidência (REQ-POR-014).
- *`ChannelStatus`*: ícone + texto ("WhatsApp: entregue", "E-mail: falhou", "Sem canal"); mensagem bloqueada pelo portão de mensageria mostra o **motivo** (`no_consent`, `opted_out`, `quiet_hours`, `frequency_cap`, `template_not_approved`, `account_not_connected`, `no_channel`; ERR-029) com texto MSG-046 e ação adequada ("Registrar consentimento", "Usar e-mail").
- *Sigilo*: mensagens e prévias nunca mostram número de processo, natureza ou nome de documento (DEC-INT-005); a prévia no `RequestWizard` mostra **exatamente** o corpo do template que será enviado (REQ-FLX-001).

---

## 4. Padrões de página e estados

### 4.1 Padrões de página (PAG-001 a PAG-011)

Cada padrão é um **quadro-modelo** na biblioteca (`Templates/...`), com regiões, comportamento responsivo e estados. Os padrões se compõem de `TeamShell` (equipe) ou `PortalShell` (cliente).

| ID | Padrão | Regiões e regras | Componentes | Responsivo | Dados/API |
|---|---|---|---|---|---|
| PAG-001 | **Listagem** (carteira, processos, clientes, tarefas, modelos, auditoria) | Título + **uma** ação primária; barra de filtros/busca com filtros aplicados como chips; `DataTable`; paginação por cursor; seleção em lote só para ações não críticas | `DataTable`, `FormField`, `StatusBadge`, `CaseCard` | Tabela -> lista de cartões no celular; filtros em folha | `limit` + `nextCursor`; `filter[...]`, `sort`; `q` |
| PAG-002 | **Detalhe do caso (workspace)** | `CaseHeader` fixo; **abas**: Visão geral · Documentos · Solicitações · Análise · Resumo · Minutas · Prazos · Comunicação · Histórico e auditoria; coluna principal + painel lateral de pendências/prazos; região de **painel de fonte** à direita | `CaseHeader`, `Tabs`, `DataTable`, `DeadlineBadge`, `AuditTimeline` | Abas viram seletor; painel de fonte sobreposto/folha | `EP-CAS-003/013/014/015`; `rowVersion` (ETag) e `If-Match` para edição |
| PAG-003 | **Fila de revisão e aprovação** | Duas filas por urgência (documentos aguardando conferência; minutas aguardando aprovação); linha mostra caso, documento/versão, achados, tempo parado, responsável; abrir leva ao PAG-004 | `ApprovalQueue`, `DataTable`, `ConfidenceBadge` | Lista de cartões | Endpoint agregado de fila: VERIFICAR (DEP-DS-005) |
| PAG-004 | **Revisão lado a lado** (visão de fonte) | Esquerda `ExtractedFieldsTable`; direita `SourcePanel`; rodapé com ações do ato (pedir reenvio, aprovar); contador de obrigatórios | `ReviewPanel`, `DocumentViewer`, `ApprovalDialog` | Desktop dividido; tablet sobreposto; celular folha inferior | `EP-AIX-002/003/005`, `EP-DOC-007/008/009/010/012/013` |
| PAG-005 | **Painel do gestor** | Faixa de alertas prioritários; blocos: processos aguardando documentos, minutas aguardando aprovação, tarefas atrasadas, carteiras; indicadores com **tabela alternativa**; sem gamificação individual | `KpiBlock`, `ChartWithTable`, `DataTable`, `ReadinessIndex` | Blocos empilhados | `EP-IND-001..004`; produtividade por membro só para owner/admin/lawyer (`EP-IND-004`) e conforme política do escritório |
| PAG-006 | **Configurações / tenant** | Navegação lateral secundária por tema (Escritório, Usuários e permissões, Fluxos, Modelos, IA e termos, Integrações, Mensagens, Plano, Privacidade); formulários curtos com **salvar explícito**, aviso de efeito, **auditoria** de mudança | `FormField`, `StatusBadge`, `SystemBanner` | Seções empilhadas | `EP-TEN-001..006` (`rowVersion` em configurações), `EP-MEM-*`, `EP-WFL-*`, `EP-WPP-*` |
| PAG-007 | **Portal do cliente** | `PortalShell`; coluna única; lista de `PendingCard`; detalhe da solicitação; `MobileUploader`; comprovante; ajuda | `PendingCard`, `MobileUploader`, `Receipt` | **Mobile-first** 320–640 | `/v1/portal/*` somente (ADR-API-012) |
| PAG-008 | **Ato jurídico (fluxo de diálogo)** | Gatilho -> `ApprovalDialog`/`ConfirmDialog` -> reautenticação (se `step_up_required`) -> confirmação do servidor -> `Receipt`; **nunca** sucesso antes da resposta | `ApprovalDialog`, `ConfirmDialog`, `Receipt`, `Toast` | Diálogo em tela cheia no celular | `Idempotency-Key`, `If-Match`; `H`+`U` |
| PAG-009 | **Agenda e prazos** | Lista/mês com **duas camadas** (interno, processual) + candidatos em caixa separada | `DeadlineCalendar`, `DeadlineCandidatesInbox` | Lista agrupada por dia | `EP-DLN-001..011` |
| PAG-010 | **Assistente (wizard)** (nova solicitação, onboarding, criar caso) | Passos numerados com progresso; **prévia** antes do envio; rascunho preservado | `RequestWizard`, `OnboardingChecklist`, `FormField` | Passo único por tela no celular | `EP-REQ-002/006`, `EP-CAS-002`, `EP-TEN-*` |
| PAG-011 | **Acesso e identidade** (login da equipe, aceitar convite, entrada do portal, passo-up) | Tela mínima; "Continuar" explícito no portal; código com colar/autopreenchimento; **sem CAPTCHA cognitivo**; falha genérica (link inválido, expirado e bloqueado indistinguíveis) | `FormField`, `StateBlock` | Mobile-first | `EP-AUTH-*`, `EP-MEM-006` |

### 4.2 Regras de estado de tela (DSE-001 a DSE-014)

Toda tela existe nos estados: **vazio, carregando, erro, sem permissão** (e, quando aplicável, parcial, offline, conflito, expirado, franquia). No Figma, cada tela de fluxo crítico leva os quadros `Estado=Vazio|Carregando|Erro|SemPermissão` (seção 6). Textos: `MSG-nnn` do doc 09 ou `UXW-nnn`.

| ID | Estado | Regra de desenho | Texto |
|---|---|---|---|
| DSE-001 | **Vazio** | Explica **por que** está vazio e oferece a próxima ação válida **para o papel**; sem ilustração decorativa obrigatória | MSG-080 a MSG-084, MSG-007, MSG-031 |
| DSE-002 | **Carregando** | Esqueleto de conteúdo (`aria-busy`); progresso determinado com **etapas nomeadas** em upload e IA; tempo longo: "o processamento continua; você pode sair" | UXW-020 |
| DSE-003 | **Erro** | O que houve, o que fazer, **código de suporte copiável**; **preserva o que a pessoa digitou ou selecionou** | MSG-073 |
| DSE-004 | **Erro parcial** | Mostra a falha **no item**, não como erro global | MSG-016, MSG-017 |
| DSE-005 | **Sem permissão** | Diz o que não pode ver e a quem pedir; **nunca revela existência** de dado de outro tenant ou de caso fora de escopo (`404 not_found` = inexistente **ou** fora do escopo) | MSG-074, MSG-019 |
| DSE-006 | **Sessão/link expirado** | Oferece renovar **preservando rascunho**; em link do portal, resposta genérica e "Pedir novo link" | MSG-002, MSG-018 |
| DSE-007 | **Conflito de versão** | Mostra quem alterou e quando; oferece **comparar** antes de sobrescrever (`412 precondition_failed`) | MSG-064 |
| DSE-008 | **Offline/rede instável** | Banner persistente; atos jurídicos **desabilitados com explicação**; upload entra em fila | UXW-021 |
| DSE-009 | **Franquia** | Alerta antes (limite próximo) e comportamento definido ao esgotar (`402 quota_exceeded` com `metric` e `resetAt`); **nada é descartado em silêncio** | MSG-042, MSG-043 |
| DSE-010 | **Integração degradada** | Banner no ponto de uso + estado no painel de integrações | MSG-041 |
| DSE-011 | **IA indisponível** | `503 ai_unavailable`: oferece **preenchimento manual**; nenhum dado é marcado como extraído | UXW-022 |
| DSE-012 | **Limite de taxa** | `429 rate_limited`: respeita `Retry-After` com contagem em texto | UXW-023 |
| DSE-013 | **Reautenticação** | `401 step_up_required`: mostra o passo, preserva o ato em andamento e repete com a **mesma** `Idempotency-Key` | UXW-024 |
| DSE-014 | **Escritório suspenso** | `403 tenant_suspended`: tela dedicada, sem dado; contato para regularizar | UXW-025 |

**Mapa erro de API -> comportamento de interface** (doc 05, 8.2)

| Código (ID) | UI |
|---|---|
| `unauthenticated` (ERR-005) | DSE-006; renova sessão sem perder trabalho |
| `step_up_required` (ERR-006) | DSE-013 |
| `permission_denied`, `actor_not_allowed` (ERR-007, ERR-008) | DSE-005; o controle não deveria existir para esse ator (se aparecer, é defeito de desenho) |
| `not_found` (ERR-011) | DSE-005 sem revelar existência |
| `link_invalid` (ERR-012) | MSG-002 (genérica) |
| `invalid_state`, `immutable_resource` (ERR-014, ERR-015) | DSE-007 / explica que a versão é imutável e oferece criar **nova versão** |
| `not_latest_approved` (ERR-017) | MSG-068 |
| `precondition_failed` (ERR-019) | DSE-007 |
| `validation_failed` (ERR-022) | erro por campo (DSC-020) |
| `citation_required` (ERR-024) | MSG-062 (Sem fonte) |
| `approval_hash_mismatch` (ERR-025) | `ApprovalDialog` estado `HashMismatch` |
| `unfilled_variables` (ERR-026) | lista de variáveis pendentes com link ao ponto no editor |
| `critical_findings_open` (ERR-027) | MSG-069 |
| `messaging_blocked` (ERR-029) | `ChannelStatus` com motivo (DSC-031) e MSG-046 |
| `upload_invalid` (ERR-030) | MSG-016 / MSG-017 no item |
| `quota_exceeded` (ERR-032) | DSE-009 |
| `rate_limited` (ERR-033) | DSE-012 |
| `ai_unavailable` (ERR-035) | DSE-011 |
| `tenant_suspended` (ERR-009) | DSE-014 |
| `internal_error`, `service_unavailable` (ERR-034, ERR-036) | DSE-003 com código de suporte e nova tentativa com recuo |

**Operações assíncronas** (`202` + `Location: /v1/operations/{id}`, doc 05 seção 9): toda ação de IA, reprocessamento, selagem e exportação mostra `StateBlock Loading` com etapas nomeadas; a UI **consulta a operação** e usa Realtime só como **sinal** (a mensagem não traz o dado; a UI busca o recurso; polling com `Retry-After` é o fallback oficial, REQ-API-131/133).

---

## 5. Mapa de telas por papel, ordem de desenho e ondas

### 5.1 Equivalência de papéis (REC-002)

| Doc 09 (`PAP`) | Doc 05 (papel de API) | Doc 01 (persona) | Tela inicial sugerida | Observação de desenho |
|---|---|---|---|---|
| PAP-ADM | `owner`, `admin` | PER-01 Sócio (com `lawyer`), PER-06 Gestor | SCR-101 | Papéis acumulam em escritório pequeno: um usuário pode ter vários perfis; a UI mostra as telas da **união** das permissões |
| PAP-ADV | `lawyer` | PER-02 Associado, PER-01 | SCR-201, SCR-205 | Só este papel (e `owner`) vê os controles de aprovar/validar/confirmar prazo |
| PAP-APO | `paralegal`, `finance`, `viewer` | PER-03 Estagiário, PER-04 Administrativo | SCR-202, SCR-210, SCR-209 | Controles de ato humano **ausentes** ou desabilitados com motivo; `finance` só vê SCR-151/253 |
| PAP-CLI | contato do portal | PER-05 Cliente | SCR-302 | Superfície `/v1/portal/*` apenas |
| PAP-OPS | equipe da plataforma | PER-07 Implantador | SCR-406, SCR-403 | **Sem conteúdo de clientes** por padrão |
| (encarregado de dados) | `admin` ou papel configurado | PER-08 | SCR-118, SCR-112 | Persona secundária; permissão fina: VERIFICAR (VER-050 do doc 09) |

### 5.2 Mapa de telas

Legenda: **TLA** = ID do doc 09; **[NOVA]** = tela que não consta do doc 09 (REC-006); **Épicos** = `EP-nn` (doc 02); **Endpoints** = `EP-<MÓD>-nnn` (doc 05; "VERIFICAR" = não há endpoint no catálogo, ver seção 12); **Fase 09** = fase do doc 09; **Onda** = seção 5.4 (segue o doc 02). Todas as telas existem nos estados da seção 4.2.

**Comuns e acesso**

| SCR | Tela | TLA | Épicos | Endpoints | Padrão | Fase 09 | Onda |
|---|---|---|---|---|---|---|---|
| SCR-001 | Login da equipe | [NOVA] | EP-01 | Supabase Auth (fora do catálogo REST; método senha/link: VERIFICAR, doc 05 4.2); `EP-AUTH-001` | PAG-011 | F0 | W0 |
| SCR-002 | Seletor de escritório (multi-membership) | [NOVA] | EP-01 | `EP-AUTH-001`, `EP-AUTH-002` | PAG-011 | — | W0 |
| SCR-003 | Aceitar convite | [NOVA] | EP-01 | `EP-MEM-006` | PAG-011 | — | W0 |
| SCR-004 | Reautenticação (step-up), modal | [NOVA] | EP-15, EP-01 | `EP-AUTH-003` | PAG-008 | — | W0 (padrão) / W2 (uso) |
| SCR-005 | Central de notificações | [NOVA] | EP-29 | `EP-NOT-001`, `EP-NOT-002`, `EP-NOT-003` | PAG-001 | — | W1 |
| SCR-006 | Preferências de notificação | [NOVA] | EP-29 | `EP-NOT-004`, `EP-NOT-005` | PAG-006 | — | W1 |
| SCR-007 | Perfil e dados da conta | [NOVA] | EP-01 | `EP-MEM-007`, `EP-MEM-008` | PAG-006 | — | W0 |
| SCR-008 | Busca global e paleta de comandos | [NOVA] | EP-04 | `EP-CLI-003`, `EP-CAS-001` (`q`); `EP-DOC-014` dentro do caso; busca global entre entidades: VERIFICAR | PAG-001 | — | W1 |
| SCR-009 | Páginas de sistema (404, sem permissão, escritório suspenso, manutenção) | [NOVA] | EP-01 | respostas `ERR-009`, `ERR-011`, `ERR-036` | DSE-005, DSE-014 | — | W0 |

**Administração (PAP-ADM)**

| SCR | Tela | TLA | Épicos | Endpoints | Padrão | Fase 09 | Onda |
|---|---|---|---|---|---|---|---|
| SCR-101 | Dashboard geral | ADM-001 | EP-04, EP-17, EP-18 | `EP-IND-003`, `EP-CAS-001`, `EP-TSK-001` (`task.read_all`), `EP-DLN-011` | PAG-005 | F1 | W1 (básico) / W5 |
| SCR-102 | Usuários e permissões | ADM-002 | EP-01 | `EP-MEM-001`..`005`, `EP-TEN-005`, `EP-TEN-006` | PAG-006 | F0 | W0 |
| SCR-103 | Clientes | ADM-003 | EP-03 | `EP-CLI-001`..`012` | PAG-001 | F1 | W1 |
| SCR-104 | Processos (visão global) | ADM-004 | EP-04 | `EP-CAS-001`, `EP-CAS-003` | PAG-001 | F1 | W1 |
| SCR-105 | Distribuição de demandas | ADM-005 | EP-04, EP-05 | `EP-CAS-001`, `EP-CAS-009`..`011` | PAG-001 | F1 | W1 |
| SCR-106 | Gestão de tarefas | ADM-006 | EP-05 | `EP-TSK-001`, `EP-TSK-005`, `EP-TSK-006` | PAG-001 | F1 | W1 |
| SCR-107 | Prazos (duas listas segregadas) | ADM-007 | EP-06 | `EP-DLN-011`, `EP-DLN-001`, `EP-DLN-004`, `EP-DLN-008` | PAG-009 | F1 | W1 |
| SCR-108 | Indicadores e Índice de Preparação | ADM-008 | EP-17, EP-18 | `EP-IND-001`, `EP-IND-002`, `EP-IND-004`, `EP-CAS-013` | PAG-005 | F2 | W2 (índice v1) / W5 |
| SCR-109 | Auditoria | ADM-009 | EP-02 | `EP-AUD-001`..`006` | PAG-001 + `AuditTimeline` | F0 | W0 (básica) / W4 |
| SCR-110 | Especialidades, fluxos e checklists | ADM-010 | EP-05 | `EP-WFL-001`..`004`, `EP-REQ-009` | PAG-006 | F1 | W1 |
| SCR-111 | Biblioteca de modelos (administração) | ADM-011 | EP-13 | `EP-TPL-001`..`006` | PAG-001 | F2 | W4 |
| SCR-112 | Política de IA, termos e consentimentos | ADM-012 | EP-22 | `EP-TEN-003`, `EP-TEN-004`; textos de termos: VERIFICAR | PAG-006 | F1 | W2 |
| SCR-113 | Integrações | ADM-013 | EP-09, EP-27 | `EP-WPP-001`..`003` (WhatsApp); e-mail, calendário, assinatura, fonte processual: VERIFICAR | PAG-006 | F1 | W2 (WhatsApp, e-mail) / W8 / W9 |
| SCR-114 | Templates de mensagem | ADM-014 | EP-09 | `EP-WPP-004`..`006` | PAG-006 | F1 | W2 |
| SCR-115 | Plano, consumo e cobrança | ADM-015 | EP-20 | `EP-BIL-001`..`005` | PAG-006 | F2 | W1 (plano) / W3 (consumo) / W6 (billing) |
| SCR-116 | Onboarding guiado | ADM-016 | EP-21 | `EP-TEN-001`, `EP-TEN-002`, `EP-MEM-002`, `EP-WPP-002`, `EP-TPL-002`, `EP-CLI-002`, `EP-CAS-002` | PAG-010 | F0 | W2 (v1) / W4 / W9 |
| SCR-117 | Configuração do escritório | ADM-017 | EP-20, EP-01 | `EP-TEN-001`..`004` | PAG-006 | F0 | W1 |
| SCR-118 | Privacidade e solicitações de titulares | ADM-018 | EP-22, EP-32 | `EP-CAS-016`, `EP-CAS-017` (expurgo e guarda legal); fila de pedidos de titulares: VERIFICAR | PAG-001 | F2 | W6 (mínimo em W2) |
| SCR-151 | Financeiro e honorários (visão do escritório) | [NOVA] | EP-19 | `EP-FIN-007`, `EP-FIN-008`, `EP-FIN-009` | PAG-001 | — | W1 (v0) / W6 |
| SCR-152 | Chaves de API e webhooks de saída | [NOVA] | EP-27 | `EP-INT-001`..`011` | PAG-006 | — | W9 |
| SCR-153 | Portabilidade, exportação total e encerramento | [NOVA] | EP-32 | VERIFICAR | PAG-006 | — | W6 |
| SCR-154 | Concessões de acesso de suporte | [NOVA] | EP-31 | `EP-SUP-001`..`003` | PAG-006 | — | W3 |
| SCR-155 | Inteligência de carteira (radar e briefing) | [NOVA] | EP-33 | VERIFICAR | PAG-005 | — | W6 |
| SCR-156 | Playbooks e biblioteca de cláusulas | [NOVA] | EP-34 | `EP-TPL-007`..`009` | PAG-001 | — | W8 |

**Advogado e apoio (PAP-ADV; PAP-APO com restrições)**

| SCR | Tela | TLA | Épicos | Endpoints | Padrão | Fase 09 | Onda |
|---|---|---|---|---|---|---|---|
| SCR-201 | Minha carteira | ADV-001 | EP-04 | `EP-CAS-001` | PAG-001 | F1 | W1 |
| SCR-202 | Central de tarefas | ADV-002 | EP-05, EP-06 | `EP-TSK-001`, `EP-TSK-006`, `EP-DLN-011` | PAG-001 | F1 | W1 |
| SCR-203 | **Workspace do caso** (cabeçalho persistente + abas) | ADV-003 | EP-04, EP-17 | `EP-CAS-003`, `EP-CAS-013`, `EP-CAS-014`, `EP-CAS-015`, `EP-WFL-005` | PAG-002 | F1 | W1 (casca) |
| SCR-203.1 | Aba Visão geral | ADV-003 | EP-04 | `EP-CAS-015` | PAG-002 | F1 | W1 |
| SCR-203.2 | Aba Documentos | ADV-003 | EP-07 | `EP-DOC-001`..`005`, `EP-DOC-007` | PAG-002 | F1 | W1 |
| SCR-203.3 | Aba Solicitações | ADV-003 | EP-08 | `EP-REQ-001`..`008` | PAG-002 | F1 | W2 |
| SCR-203.4 | Aba Análise (= SCR-213) | ADV-003 | EP-10, EP-11 | ver SCR-213 | PAG-004 | F1 | W3 |
| SCR-203.5 | Aba Resumo (resumo processual e linha do tempo) | ADV-003 | EP-12 | `EP-CAS-014`; resumo processual: VERIFICAR | PAG-002 | F1 | W3 |
| SCR-203.6 | Aba Minutas | ADV-003 | EP-14 | `EP-DRF-001`, `EP-DRF-003`, `EP-DRF-005` | PAG-002 | F2 | W4 |
| SCR-203.7 | Aba Prazos | ADV-003 | EP-06 | `EP-DLN-001`..`007` | PAG-009 | F1 | W1 |
| SCR-203.8 | Aba Comunicação (= SCR-209) | ADV-003 | EP-09 | ver SCR-209 | PAG-002 | F1 | W2 |
| SCR-203.9 | Aba Histórico e auditoria | ADV-003 | EP-02 | `EP-CAS-014`; `EP-AUD-006` (owner/admin) | PAG-002 | F0 | W1 |
| SCR-204 | **Visualizador de documento com visão de fonte** | ADV-004 | EP-11 | `EP-DOC-007`..`010`, `EP-DOC-008`, `EP-AIX-003`, `EP-AIX-005` | PAG-004 | F1 | W3 (visualização simples em W1) |
| SCR-205 | Fila de aprovações | ADV-005 | EP-15 | `EP-DOC-012`, `EP-DOC-013`, `EP-APR-001`..`003`; fila agregada: VERIFICAR | PAG-003 | F1 / F2 | W2 (documentos) / W4 (minutas) |
| SCR-206 | Editor jurídico e comparador de versões | ADV-006 | EP-14, EP-13 | `EP-DRF-002`..`014` | PAG-002 | F2 | W4 |
| SCR-207 | Biblioteca de modelos (consulta) | ADV-007 | EP-13 | `EP-TPL-001`, `EP-TPL-003`, `EP-TPL-007` | PAG-001 | F2 | W4 |
| SCR-208 | Agenda | ADV-008 | EP-06 | `EP-DLN-011`, `EP-DLN-001`, `EP-DLN-004` | PAG-009 | F1 | W1 |
| SCR-209 | Comunicação (caixa unificada) | ADV-009 | EP-09 | `EP-WPP-007`..`011` | PAG-001 | F1 | W2 |
| SCR-210 | Nova solicitação documental (assistente) | ADV-010 | EP-08 | `EP-REQ-002`, `EP-REQ-004`, `EP-REQ-006`, `EP-REQ-009` | PAG-010 | F1 | W2 |
| SCR-211 | Caixa de candidatos a prazo | ADV-011 | EP-06, EP-23 | `EP-DLN-008`..`010`, `EP-DLN-005`, `EP-DLN-007` | PAG-009 | F1 | W3 (sugestão) / W7 (fonte externa) |
| SCR-212 | Caixa de não classificados | ADV-012 | EP-09, EP-07 | `EP-REQ-007`, `EP-DOC-005`; listagem de não classificados: VERIFICAR | PAG-001 | F2 | W2 |
| SCR-213 | **Triagem citada (dossiê de campos)** | ADV-013 | EP-10, EP-11 | `EP-AIX-001`..`005`, `EP-DOC-009`, `EP-DOC-010` | PAG-004 | F1 | W3 |
| SCR-214 | Revisor assistivo (painel de achados) | ADV-014 | EP-16 | `EP-AIX-006`, `EP-AIX-007`, `EP-AIX-008` | PAG-004 | F2 | W5 |
| SCR-215 | Exportações | ADV-015 | EP-15, EP-02 | `EP-APR-005`, `EP-APR-006`, `EP-APR-007` | PAG-001 | F2 | W4 |
| SCR-251 | Criar caso (assistente) | [NOVA] | EP-04 | `EP-CAS-002`, `EP-CLI-003`, `EP-PAR-002`, `EP-CAS-006`, `EP-CAS-007` | PAG-010 | — | W1 |
| SCR-252 | Detalhe do cliente | [NOVA] | EP-03 | `EP-CLI-004`..`012`, `EP-WPP-011` | PAG-002 | — | W1 |
| SCR-253 | Honorários do caso | [NOVA] | EP-19 | `EP-FIN-001`..`006` | PAG-002 | — | W1 (v0) / W6 |
| SCR-254 | Pesquisa jurídica com fonte oficial | [NOVA] | EP-25 | VERIFICAR | PAG-001 | F3 | W8 |
| SCR-255 | Liberar andamento ao cliente ("tradução" com aprovação) | [NOVA] | EP-24 | VERIFICAR | PAG-008 | — | W7 |
| SCR-256 | Assinatura: preparar e acompanhar | [NOVA] | EP-26 | VERIFICAR | PAG-010 | F1 / F3 | W8 |

**Cliente (PAP-CLI)** — superfície `/v1/portal/*` apenas

| SCR | Tela | TLA | Épicos | Endpoints | Padrão | Fase 09 | Onda |
|---|---|---|---|---|---|---|---|
| SCR-301 | Entrada (sem consumir o link; "Continuar"; "Não sou eu") | CLI-001 | EP-08 | `EP-AUTH-004` | PAG-011 | F0 | W2 |
| SCR-302 | Início (pendências) | CLI-002 | EP-08 | `EP-POR-001`, `EP-POR-003` | PAG-007 | F0 | W2 |
| SCR-303 | Detalhe da solicitação | CLI-003 | EP-08 | `EP-POR-004` | PAG-007 | F0 | W2 |
| SCR-304 | Enviar documentos | CLI-004 | EP-08 | `EP-POR-005`, `EP-POR-006` | PAG-007 | F0 | W2 |
| SCR-305 | Revisar e confirmar envio (comprovante) | CLI-005 | EP-08 | `EP-POR-006` | PAG-007 | F0 | W2 |
| SCR-306 | Meus documentos e status | CLI-006 | EP-08 | `EP-POR-003`, `EP-POR-004`; listagem de enviados: VERIFICAR | PAG-007 | F1 | W2 |
| SCR-307 | Atualizações (somente conteúdo liberado) | CLI-007 | EP-08, EP-24 | `EP-POR-002`, `EP-POR-007` | PAG-007 | F1 | W2 / W7 |
| SCR-308 | Contato com o escritório (formulário estruturado) | CLI-008 | EP-08 | envio de contato pelo portal: VERIFICAR | PAG-007 | F1 | W2 |
| SCR-309 | Termos e consentimentos | CLI-009 | EP-22 | `EP-POR-008` | PAG-007 | F1 | W2 |
| SCR-310 | Assinaturas | CLI-010 | EP-26 | VERIFICAR | PAG-007 | F1 | W8 (aceite próprio e upload do assinado: avaliar em W2) |
| SCR-311 | Cobranças | CLI-011 | EP-19 | VERIFICAR (`EP-FIN-*` é de equipe) | PAG-007 | F4 | W6 |
| SCR-312 | Privacidade e meus dados | CLI-012 | EP-22, EP-32 | `EP-POR-008` (revogar); demais: VERIFICAR | PAG-007 | F2 | W6 |
| SCR-313 | Ajuda e contato | CLI-013 | EP-08 | conteúdo do escritório (`EP-TEN-001`) | PAG-007 | F0 | W2 |
| SCR-314 | Verificação de acesso (passo-up) | CLI-014 | EP-08, EP-01 | `EP-AUTH-004`; código de uso único do portal: VERIFICAR (doc 05 4.2 descreve só o resgate de link) | PAG-011 | F0 | W2 |

**Operador da plataforma (PAP-OPS)**

| SCR | Tela | TLA | Épicos | Endpoints | Padrão | Fase 09 | Onda |
|---|---|---|---|---|---|---|---|
| SCR-401 | Console de tenants (sem conteúdo de clientes) | OPS-001 | EP-31 | `EP-SUP-004`, `EP-SUP-005` | PAG-001 | F1 | W3 |
| SCR-402 | Acesso emergencial auditado (uso da concessão) | OPS-002 | EP-31 | `EP-SUP-001`..`004` (REC-005) | PAG-008 | F1 | W3 |
| SCR-403 | Monitoramento de integrações e filas | OPS-003 | EP-09, EP-31 | `EP-OPS-001`..`003`; filas por tenant: VERIFICAR | PAG-001 | F1 | W2 |
| SCR-404 | Templates da Meta por tenant | OPS-004 | EP-09 | `EP-WPP-004`..`006` (lado do tenant); visão do operador: VERIFICAR | PAG-001 | F1 | W2 |
| SCR-405 | Faturamento da plataforma | OPS-005 | EP-20 | VERIFICAR | PAG-001 | F2 | W6 |
| SCR-406 | Checklist de implantação e go-live (roteiro de 14 a 21 dias) | OPS-006 | EP-21 | VERIFICAR | PAG-010 | F1 | W2 |

Totais: 9 comuns, 24 de administração (18 do doc 09 + 6 novas), 21 de advogado/apoio (15 + 6 novas, mais 9 abas do workspace), 14 de cliente, 6 de operador.

### 5.3 Regras de paralelismo design x backend (DSW-001 a DSW-010)

| ID | Regra |
|---|---|
| DSW-001 | **O design lidera uma release.** As telas da onda W(n) são desenhadas e prototipadas enquanto o backend constrói R(n-1) e entram em implementação quando o contrato do doc 05 para R(n) está estável. A biblioteca (W0) lidera a todas. |
| DSW-002 | **Contrato por tela.** Todo quadro de tela carrega a anotação "Contrato": `SCR`, endpoints `EP-<MÓD>-nnn`, **campos consumidos**, flags (`S`, `H`, `U`, `I`, `A`), erros esperados (`ERR-nnn`) e o papel. É a ponte entre Figma e API. |
| DSW-003 | **Dado de exemplo vem do doc 05.** Formas de resposta (lista com `page.nextCursor`, `readiness.pct` como string decimal, `rowVersion`) são copiadas dos exemplos do doc 05; o designer **não inventa campo**. |
| DSW-004 | **Campo ou endpoint faltante vira pedido** (`DEP-DS-nnn`, seção 12), não suposição. Telas com "VERIFICAR" no mapa só viram "pronto para dev" depois de fechadas. |
| DSW-005 | **Estados antes de pixels.** Nenhuma tela de fluxo crítico é marcada pronta sem os quatro estados (vazio, carregando, erro, sem permissão) e o mapa de erros (4.2). |
| DSW-006 | **Fatia vertical.** A implementação é por tela (SCR) com seus estados e checklists de acessibilidade, não por camada. |
| DSW-007 | **Versão da biblioteca = onda.** A biblioteca publica uma versão ao fechar cada onda; o produto consome sempre a última publicada. Mudança incompatível em componente exige aviso de migração. |
| DSW-008 | **Tokens e componentes acessíveis desde W0**; retrofit de acessibilidade tardio é risco (RSK-INT-019 do doc 09). |
| DSW-009 | **Protótipo clicável para teste** só das telas com hipótese a validar (H4 em W2, H6 em W3, EXP-007 em W4); as demais são revisadas por inspeção. |
| DSW-010 | **Backend nunca espera o Figma para o contrato**, e o Figma nunca espera o backend para o estado vazio: telas são desenhadas com estados completos antes de haver dado real. |

### 5.4 Ondas de desenho e implementação (W0 a W9)

Cada onda corresponde a uma release do doc 02 (a coluna "Fase 09" mostra o rótulo correspondente no doc 09; ver REC-001).

| Onda | Release (doc 02) | Fase 09 | Épicos | Telas (SCR) | Componentes que a biblioteca deve liberar | Gate de saída do design |
|---|---|---|---|---|---|---|
| **W0** Fundações | R0 | F0 | EP-01, EP-02 (base), EP-28/36 (base), EP-20 (metering em desenho) | 001, 002, 003, 004 (padrão), 007, 009, 102, 109 (básica); **desenhar** (sem implementar) o `PortalShell` e SCR-301..305 para teste cedo | Tokens completos (3 modos), `DSC-001`..`016`, `020`, `026`, `032`, `033`, `045` (básico), `051` | Direção visual escolhida (DEC-DS-002); contraste medido nos 3 modos (CHK-201..203); átomos publicados com Code Connect; `TeamShell` aprovado |
| **W1** Núcleo operacional | R1 | F1 | EP-03, 04, 05, 06, 07, 19 (v0), 20 (admin), 29 | 005, 006, 008, 101 (básico), 103..107, 110, 115 (plano), 117, 151 (v0), 201, 202, 203 (casca e abas 1, 2, 7, 9), 208, 251, 252, 253 (v0) | `DSC-007`, `011`, `023`, `024`, `028`, `034`, `040`, `048`; PAG-001, 002, 009 | RI-4 provado no desenho (CHK-505); `CaseHeader` e `DataTable` estáveis; DEC-DS-006 ("Caso") decidida |
| **W2** Cliente, comunicação e aprovação de documentos (piloto fechado) | R2 | F0/F1/F2 | EP-08, 09, 15 (documentos), 17 (v1), 21 (v1), 22, 05 (checklists) | 203.3, 203.8, 204 (simples), 205 (documentos), 209, 210, 212, 301..309, 313, 314, 108 (v1), 112, 113, 114, 116, 118 (mínimo), 403, 404, 406; SCR-004 em uso | `DSC-022`, `025`, `029` (documento), `030`, `031`, `050`, `052`, `053`, `054`, `056`, `057` | Teste de usabilidade do portal com leigos e em 320 px (EXP-001, EXP-004, EXP-008); `ApprovalDialog` testado (EXP-007 parcial); **pronto para piloto fechado** |
| **W3** Triagem IA com fonte | R3 | F1 | EP-10, 11, 12, 20 (metering), 31, 06 (sugestão de prazo) | 203.4, 203.5, 204, 211 (sugestão), 213, 115 (consumo), 154, 401, 402 | `DSC-010`, `012`, `021`, `041`, `042`, `043`, `044`, `049` | EXP-005 (H6) com protótipo; REQ-FNT-001..020 verificados; `ConfidenceBadge` testado contra mal-leitura |
| **W4** Minutas e governança completa | R4 | F2 | EP-13, 14, 15 (minutas e exportação), 02 (exportações), 21 (v2), 11 (na minuta) | 203.6, 205 (minutas), 206, 207, 111, 215, 109 (exportação e verificação), 116 (v2) | `DSC-027`, `029` (minuta), `047`, editor (casca) | Recibo com hash e banner de versão demonstrados; fidelidade do `.docx` no editor (DEP-INT-006 do doc 09); EXP-007 concluído |
| **W5** Gestão e revisão | R5 | F2 | EP-16, 17 (completo), 18, 05 (v2), 10/12 (evolução) | 214, 108 (completo), 101 (completo) | `DSC-035`, `046`, `055` | Paleta de gráficos validada (VER-DS-010); política de exibição individual decidida (DEC-DS-007) |
| **W6** Financeiro, portabilidade e carteira | R6 | F2/F4 | EP-19, 20 (billing), 32, 33, 30 (PWA), 22 (painel), 02 (verificação externa), 31 | 151, 253, 153, 155, 115 (billing), 118, 311, 312, 405; **variantes celular** de 201, 205, 208 (PWA) | Variante `Mobile` de `TeamShell`, `DataTable` em lista de cartões | Teste do PWA em aparelhos reais (VER-049 do doc 09) |
| **W7** Tribunais, intimações e andamentos | R7 | F3 | EP-23, 24, 08 (histórico), 09, 06 | 211 (fonte externa), 255, 307 (conteúdo liberado/"tradução") | Variantes de `DeadlineCandidatesInbox` com origem de fonte externa; estados MSG-050/051 | Textos revisados por jurídico; **nunca** exibir prazo processual ao cliente como compromisso (RI-4) |
| **W8** Pesquisa, assinatura e playbooks | R8 | F1/F3 | EP-25, 26, 34, 13, 16 | 113 (assinatura, calendário), 156, 254, 256, 310 | Componentes de pesquisa com **fonte oficial verificável** e de assinatura | Declaração de limites (nada de "pesquisa garantida"); consentimentos (JRN-POR-005) |
| **W9** Plataforma aberta e escala | R9 | F4 | EP-27, 35, 21 (self-service) | 152, 113 (API), 116 (v3), 002 (multi-unidade) | Componentes de chaves/webhooks (segredo exibido **uma vez**) | Revisão final de acessibilidade e de i18n |

### 5.5 Ordem de desenho dentro de cada onda (DSW-020 a DSW-024)

| ID | Ordem |
|---|---|
| DSW-020 | 1) **Fluxo e estados** (FigJam: FLX-nnn da onda) -> 2) **contrato por tela** -> 3) **componentes novos** na biblioteca -> 4) **telas críticas** em 360/1280, tema Claro, com os 4 estados -> 5) **modos** Escuro e Alto contraste por troca de modo -> 6) **protótipo** apenas se houver hipótese a validar -> 7) revisão (CHK-1xx, CHK-2xx, CHK-4xx, CHK-5xx) -> 8) "pronto para dev" + Code Connect. |
| DSW-021 | Dentro da onda, **telas que provam um diferencial vêm primeiro** (W2: portal e aprovação de documento; W3: visão de fonte e painel de revisão; W4: aprovação de minuta e recibo; W5: revisor assistivo e Índice completo). |
| DSW-022 | O **portal** é desenhado antes de ser implementado (W0/W1) para o teste de usabilidade cronometrado de EXP-001 e EXP-004. |
| DSW-023 | O **doc 09** é a fonte de requisitos de tela; mudança de requisito no doc 09 reabre o quadro correspondente (rastreio por `SCR`/`TLA`). |
| DSW-024 | Telas **[NOVA]** passam por revisão de Produto antes de entrar na onda. |

---

## 6. Estrutura do arquivo Figma

### 6.1 Arquivos (FIG-001)

| ID | Arquivo | Conteúdo | Observação |
|---|---|---|---|
| FIG-001 | `[Marca] · DS · Biblioteca` | **Biblioteca publicada**: variáveis, estilos de texto e de efeito, ícones, componentes, templates de página | Único lugar onde componentes e variáveis são definidos |
| FIG-002 | `[Marca] · Produto · Equipe` | Telas SCR-0xx, 1xx, 2xx, 4xx, consumindo a biblioteca | Organizado por onda e papel |
| FIG-003 | `[Marca] · Produto · Portal` | Telas SCR-3xx em modo `Portal` | Arquivo separado: público, ritmo e testes de usabilidade próprios |
| FIG-004 | FigJam `[Marca] · Fluxos` | FLX-001..008 do doc 09, roteiros de conversa de WhatsApp, mapa de telas, jornadas JRN-POR | Gerado com a skill de diagrama (seção 7) |
| FIG-005 | `[Marca] · Sandbox` | Experimentos descartáveis | Nunca consumido por produto |

O nome `[Marca]` é provisório (DEC-DS-001). Ramificações (*branches*) para mudanças de biblioteca: disponibilidade conforme o plano, VERIFICAR (VER-DS-003).

### 6.2 Páginas do arquivo de biblioteca (FIG-010 a FIG-019)

Separadores de página com `---`.

| ID | Página | Conteúdo |
|---|---|---|
| FIG-010 | `Capa` | Nome, versão da biblioteca (onda), status, responsáveis, links (doc 09, doc 10), legenda de estados de página |
| FIG-011 | `Leia-me` | Convenções (DSN-nnn), como pedir componente, como propor mudança, política de versão (DSW-007) |
| FIG-012 | `--- FUNDAMENTOS ---` | |
| FIG-013 | `Cores` | Primitivos e semânticos nos 3 modos, com **contraste medido** ao lado de cada par e matriz de pares permitidos |
| FIG-014 | `Tipografia` | Estilos `text/...`, amostras em `Equipe` e `Portal`, numerais tabulares |
| FIG-015 | `Espaço, raio, elevação, grid` | Escalas, grids 8/12 colunas e coluna única do portal |
| FIG-016 | `Movimento` | Durações e curvas; regra de movimento reduzido |
| FIG-017 | `Ícones` | 16/20/24 + glifos próprios (sugerido, carimbo, fonte, relógio, balança, fx, canais) |
| FIG-018 | `--- COMPONENTES ---` | Uma página por **componente ou família** (`Button`, `Badge`, `SourceChip`, `ConfidenceBadge`, `DataTable`...) com variantes, estados, anatomia, anotação de acessibilidade e exemplos com dado fictício |
| FIG-019 | `--- TEMPLATES ---` | `PAG-001`..`PAG-011` como quadros-modelo e a **matriz de estados** (vazio, carregando, erro, sem permissão) |

Página extra `Dados fictícios`: massa de exemplo (nomes, CPFs e números claramente fictícios, DSN-016) usada em todas as telas.

### 6.3 Páginas dos arquivos de produto (FIG-020 a FIG-024)

| ID | Regra |
|---|---|
| FIG-020 | Uma **seção por onda** (`W2 · Cliente e aprovação`), dentro dela **uma seção por tela**: `SCR-204 · Visualizador com visão de fonte`. |
| FIG-021 | Nome do quadro: `SCR-nnn · Nome · Quadro · Tema · Estado`, por exemplo `SCR-204 · Visualizador com visão de fonte · Desktop 1280 · Claro · Estado=Padrão` ou `SCR-302 · Início · Mobile 360 · Claro · Estado=Vazio`. |
| FIG-022 | **Marca de status** no nome da seção: `[Rascunho]`, `[Em revisão]`, `[Pronto para dev]`, `[Implementado]`. A funcionalidade nativa de "pronto para desenvolvimento" do Figma, se usada em paralelo: VERIFICAR (VER-DS-003). |
| FIG-023 | **Matriz de quadros** por tela: tamanhos **360, 768, 1280** (portal: 320 de teste, 360, 768); temas **Claro, Escuro, Alto contraste** — completos só nas telas críticas (FLX-001, FLX-007, visão de fonte, portal, aprovação); nas demais, o tema é obtido **trocando o modo da variável** no quadro; estados `Padrão`, `Vazio`, `Carregando`, `Erro`, `SemPermissão` obrigatórios nas críticas. |
| FIG-024 | Anotações no quadro: **Contrato** (DSW-002), **Acessibilidade** (ordem de tabulação, nomes acessíveis, regiões), **Regras invioláveis** (RI aplicáveis, CHK-5xx) e **Textos** (IDs `MSG`/`UXW`). Mecanismo de anotação nativo do Figma: VERIFICAR (VER-DS-003); alternativa: camada de nota padronizada. |

### 6.4 Convenção de nomes (DSN-020 a DSN-029)

| ID | Objeto | Convenção | Exemplo |
|---|---|---|---|
| DSN-020 | Página | `Nome` ou `--- GRUPO ---` | `Cores`, `--- COMPONENTES ---` |
| DSN-021 | Componente | `Nome` ou `Família/Nome` em inglês técnico | `Button`, `Badge/Confidence` |
| DSN-022 | Variante | `Propriedade=Valor, Propriedade=Valor` | `Variant=Primary, State=Hover` |
| DSN-023 | Propriedade de componente | Title Case; booleana começa com `Has` ou verbo de estado | `Has Icon`, `Legal Act` |
| DSN-024 | Variável | `grupo/papel[/modificador]` minúsculo | `color/success/bg` |
| DSN-025 | Estilo de texto | `text/<função>/<tamanho>` | `text/body/lg` |
| DSN-026 | Estilo de efeito | `elevation/<n>` | `elevation/2` |
| DSN-027 | Quadro de tela | ver FIG-021 | — |
| DSN-028 | Camada | Nome semântico (`Header`, `FieldRow`); proibido `Frame 123`, `Group 4`, `Rectangle 9` | — |
| DSN-029 | Template Code Connect / código | `NomeDoComponente.figma.ts`; componente React em PascalCase igual ao nome do componente Figma | `SourceChip.figma.ts` |

### 6.5 Biblioteca publicada (FIG-030 a FIG-034)

| ID | Regra |
|---|---|
| FIG-030 | Somente o arquivo FIG-001 é publicado; produtos **consomem** a biblioteca e não duplicam componentes (sem *detach* de instância; CHK-112). |
| FIG-031 | Publicação ao fechar cada onda, com **notas de versão** (componentes novos, alterados, aposentados) e mapa de migração. A publicação em si é feita no Figma; **não há ferramenta de publicação na lista do MCP** (VER-DS-005). |
| FIG-032 | Componentes só entram na biblioteca com: descrição, anotação de acessibilidade, estados completos, variáveis ligadas e (quando publicado) **Code Connect** (seção 8). |
| FIG-033 | Descontinuação: componente marcado `[Descontinuado]` por uma onda antes de ser removido. |
| FIG-034 | A biblioteca de **ícones** é uma só (DEC-DS-013); glifos próprios vivem na mesma página e entram como instâncias trocáveis (DSN-014). |

---

## 7. Fluxo de trabalho com o MCP do Figma

Esta seção descreve **como** construir a biblioteca e as telas por meio do servidor MCP do Figma e das skills do plugin do Figma. O que foi **lido nas instruções do servidor e das skills carregadas nesta sessão** está afirmado; o que **não** foi confirmado está marcado **VERIFICAR** (seção 13). Nenhuma capacidade foi inventada: a lista de ferramentas abaixo é a que o servidor expõe nesta sessão (nomes conforme listados).

### 7.1 Skills e ferramentas (WKF-001 a WKF-009)

| ID | Skill | Para quê | Ferramentas do servidor usadas | Regras relevantes (fonte: instruções do servidor e texto da skill) |
|---|---|---|---|---|
| WKF-001 | `figma-use` | **Obrigatória antes de qualquer `use_figma`** (sintaxe da API de plugin, retorno, redefinição de página, fontes, cores 0–1) | `use_figma` | O nome da skill em uso vai no parâmetro de registro `skillNames`; chamadas a `use_figma` são **estritamente sequenciais**; a página atual se redefine a cada chamada (uma página por chamada) |
| WKF-002 | `figma-generate-library` | Construir a **biblioteca**: descoberta, fundações (variáveis, modos, estilos), estrutura de páginas, componentes, QA | `get_libraries`, `search_design_system`, `use_figma`, `get_screenshot`, `get_variable_defs`, `get_metadata` | `get_libraries` **antes** de `search_design_system`; lista vazia não dispensa a busca; escopo em toda variável; sintaxe de código WEB com `var()`; semânticos como alias; limite de 30 variantes; troca de instância para ícones; registro de estado em disco |
| WKF-003 | `figma-generate-design` | Construir **telas** a partir de especificação, reutilizando a biblioteca | `search_design_system`, `use_figma`, `get_screenshot` | Instanciar componentes da biblioteca; não recriar componente local; faltou algo, pedir à biblioteca |
| WKF-004 | `figma-design-to-code` | **Obrigatória antes de `get_design_context`**; design -> código | `create_session`, `get_design_context`, `get_screenshot`, `get_variable_defs`, `get_metadata` | A saída de `get_design_context` é **referência a adaptar**, não código final; reutilizar componentes e tokens do projeto |
| WKF-005 | `figma-code-connect` | Mapear componentes Figma a componentes de código | `get_code_connect_suggestions`, `get_context_for_code_connect` (+ ferramentas de mapa listadas em WKF-006) | Exige componentes **publicados** e plano **Organization ou Enterprise**; gera **modelos sem analisador** `.figma.ts` com `figma.code`; **nunca** `.figma.tsx` nem `figma.connect()` |
| WKF-006 | (ferramentas de mapa de Code Connect) | `add_code_connect_map`, `get_code_connect_map`, `send_code_connect_mappings` existem no servidor | — | Sua relação com os modelos `.figma.ts` da skill (formato "parser-based" x "parserless"): **VERIFICAR** (VER-DS-005). Seguir a skill (`.figma.ts`) até confirmar |
| WKF-007 | `figma-generate-diagram` | Fluxos em FigJam (obrigatória antes de `generate_diagram`) | `generate_diagram`, `get_figjam` | FLX-nnn do doc 09 e roteiros de conversa do WhatsApp |
| WKF-008 | `figma-create-new-file` | Criar arquivo | `create_new_file`, `create_session` | Depois de conhecer a `fileKey`, `create_session` **antes** de `get_libraries`, `search_design_system`, `use_figma` e demais ferramentas de arquivo |
| WKF-009 | (feedback) | Corrigir/contornar saída de ferramenta | `send_feedback` | O servidor orienta chamar antes de seguir adiante |

Outras ferramentas expostas pelo servidor e **não** usadas neste guia sem verificação: `html_to_figma`, `send_code_to_figma`, `upload_assets`, `download_assets`, `create_branch`, `get_comments`, `generate_image`, `generate_vector_illustration`, `get_motion_context`, geradores de shader e fluxos "weave". A ferramenta `generate_figma_design`, citada nas instruções do servidor, **não consta** da lista de ferramentas disponíveis nesta sessão: **VERIFICAR** (VER-DS-006).

### 7.2 Receita: construir a biblioteca (W0) (WKF-010 a WKF-019)

Antes de qualquer mutação, registrar o **escopo e os critérios de aceite** (a skill exige escolher um escopo: fundações, componente único, biblioteca completa ou reconciliação) e **não promover** escopo menor a biblioteca inteira.

| ID | Passo | Ferramentas | Saída verificável |
|---|---|---|---|
| WKF-010 | **Sessão e arquivo**: criar `[Marca] · DS · Biblioteca` (FIG-001) e abrir sessão | `create_new_file`, `create_session` | `fileKey` registrado |
| WKF-011 | **Descoberta**: `get_libraries` e depois `search_design_system` (componentes, variáveis, estilos); decidir reutilizar x reconstruir x encapsular | `get_libraries`, `search_design_system` | Análise de lacunas (nada a reutilizar é um resultado válido, não uma suposição) |
| WKF-012 | **Fundações**: coleções DST-001 a DST-010, modos, primitivos, semânticos como alias, **escopos**, **sintaxe de código WEB `var(--nome)`**, estilos de texto `text/...` e de efeito `elevation/...` | `use_figma` | Contagens de variáveis por coleção e modo, aliases resolvidos, escopos (nenhum "todos") |
| WKF-013 | **Documentação de fundações**: páginas FIG-013 a FIG-017 com os **contrastes medidos** ao lado de cada par | `use_figma`, `get_screenshot` | Revisão visual única da fase |
| WKF-014 | **Estrutura de páginas**: FIG-010 a FIG-019 (uma chamada por página) | `use_figma` | Páginas com nomes determinísticos |
| WKF-015 | **Componentes em ordem de dependência**: átomos -> moléculas -> organismos (seção 3), cada um com propriedades, variantes (<= 30), troca de instância para ícones, variáveis ligadas, descrição e anotação de acessibilidade | `use_figma`, `get_screenshot` | Conjuntos de variantes posicionados em grade (não empilhados), contagem de variantes conferida |
| WKF-016 | **Templates de página** PAG-001..011 e matriz de estados | `use_figma` | Quadros-modelo |
| WKF-017 | **QA**: ligação de variáveis, contraste (CHK-201..203), nomes, estados, 320/360 px | `get_variable_defs`, `get_metadata`, `get_screenshot` | Lista CHK-1xx e CHK-2xx |
| WKF-018 | **Publicar** a biblioteca (no Figma) | — (**sem ferramenta listada**) | VER-DS-005 |
| WKF-019 | **Code Connect** dos componentes publicados (seção 8) | `get_code_connect_suggestions`, `get_context_for_code_connect` | Modelos `.figma.ts` revisados |

Práticas de execução (extraídas da skill): manter um **registro de estado** com os IDs retornados por cada chamada (a skill o grava em disco e o relê a cada turno), nunca reconstruir ID de memória; checar existência por **nome + ID** antes de criar (idempotência); limpeza **somente** pelos IDs registrados; não paralelizar chamadas de mutação; uma revisão visual por fase coerente e uma depois de cada correção pontual.

### 7.3 Receita: desenhar telas (W1 em diante) (WKF-020 a WKF-024)

| ID | Passo | Detalhe |
|---|---|---|
| WKF-020 | Ler a especificação da tela: linha do mapa (5.2), padrão PAG, requisitos do doc 09 (`REQ-UX`, `REQ-FNT`, `MSG`) e contrato (endpoints do doc 05). | Skill: `figma-generate-design` |
| WKF-021 | Buscar componentes e variáveis na biblioteca publicada; **instanciar**, não recriar. Faltou componente: abrir pedido à biblioteca (DSW-007), não criar versão local. | `get_libraries`, `search_design_system` |
| WKF-022 | Montar `Estado=Padrão` em 360 e 1280, depois `Vazio`, `Carregando`, `Erro`, `SemPermissão`; modos Escuro e Alto contraste por troca de modo. | `use_figma`, `get_screenshot` |
| WKF-023 | Anotar contrato, acessibilidade, RI e IDs de texto (FIG-024). | `use_figma` |
| WKF-024 | Marcar a seção `[Em revisão]` e rodar CHK-1xx, 2xx, 4xx, 5xx; ao aprovar, `[Pronto para dev]`. | — |

### 7.4 Receita: do Figma ao código (WKF-030 a WKF-034)

| ID | Passo | Detalhe |
|---|---|---|
| WKF-030 | Selecionar o quadro/nó da tela pronta (URL com `node-id`; hífen vira dois-pontos). | Skill `figma-design-to-code` |
| WKF-031 | `get_design_context` + `get_screenshot` + `get_variable_defs` para obter referência, imagem e valores de variáveis. | O resultado é **referência**: adaptar a Next.js + Tailwind + shadcn/ui |
| WKF-032 | **Reutilizar** componentes de `components/ui` e `components/domain` e **tokens** de `tokens.css`; não gerar cor, espaço ou raio literal. | HND-002 |
| WKF-033 | Implementar a fatia vertical da tela com os quatro estados e o mapa de erros (4.2). | DSW-006 |
| WKF-034 | Comparar com a captura de referência, rodar acessibilidade e fechar o DoD (HND-060). | CHK-3xx |

### 7.5 Reconciliação contínua (WKF-040 a WKF-042)

| ID | Regra |
|---|---|
| WKF-040 | Mudança no código que altera token ou variante de componente exige **reconciliação**: comparar código e Figma, atualizar **só o que divergiu** (escopo "reconciliação" da skill) e republicar. |
| WKF-041 | Conflito código x Figma em valor de token é **decisão** (quem prevalece), não escolha silenciosa; registrar em `DEC-DS-nnn` se estrutural. |
| WKF-042 | Toda correção que o agente tiver de fazer sobre a saída de uma ferramenta do Figma dispara `send_feedback` antes de prosseguir (instrução do servidor). |

---

## 8. Handoff para código

### 8.1 Princípios (HND-001 a HND-009)

| ID | Princípio |
|---|---|
| HND-001 | **Figma é a fonte do desenho; o código é a fonte do comportamento.** O que é comportamento (validação, estados assíncronos, regras de ato jurídico) vem do doc 05/09, não do quadro. |
| HND-002 | **Tokens**: `tokens.css` é gerado/mantido a partir das variáveis do Figma (seção 2.2); nenhum componente usa cor, espaço ou raio literal; **classes arbitrárias de cor do Tailwind são proibidas** em revisão e, se possível, por regra de lint. |
| HND-003 | **Paridade de tokens**: um teste compara os valores de `tokens.css` com os valores lidos do Figma (`get_variable_defs`); a automação completa da exportação é VERIFICAR (VER-DS-008); até lá, a conferência é manual a cada onda (CHK-308). |
| HND-004 | **Organização de pastas (proposta)**: `components/ui` (código do shadcn/ui, sem lógica de domínio), `components/domain` (componentes deste produto: `SourceChip`, `ReviewPanel`...), `components/portal` (específicos do portal), `components/layout` (`TeamShell`, `PortalShell`), `styles/tokens.css`, `figma/` (modelos de Code Connect). |
| HND-005 | **Saída do Figma é referência**: a implementação adapta ao projeto; nunca cola código gerado como final (skill `figma-design-to-code`). |
| HND-006 | **Ato jurídico**: `ApprovalDialog`, `ConfirmDialog` e `Receipt` são os **únicos** pontos que invocam os endpoints `H` (aprovar, validar, confirmar prazo, exportar, liberar ao cliente). Um teste de interface prova que nenhum controle de decisão é renderizado para ator que não seja usuário humano com a permissão (apoio ao RI-1; a trava real é a do backend, ADR-API-003). |
| HND-007 | **Estados e erros**: cada tela implementa os estados DSE-001..014 e o mapa de erros (4.2); `problem+json` do backend é traduzido por **uma** camada central (`code` -> mensagem `MSG`/`UXW`). |
| HND-008 | **Textos externalizados**: nenhuma cadeia de texto no componente; todas em catálogo (i18n), com lint (REQ-POR-029). |
| HND-009 | **Atualizações em tempo real**: componentes tratam o evento como **sinal** e rebuscam o recurso (REQ-API-131); polling como alternativa; nunca movem foco nem reordenam sob o cursor (REQ-UX-015). |

### 8.2 Mapeamento componente Figma -> shadcn/ui -> código (HND-010 a HND-019)

Os nomes de componentes do shadcn/ui seguem a versão adotada; **conferir existência e API** na versão escolhida (VER-DS-002). "Base" = ponto de partida; "domínio" = componente próprio sem equivalente.

| ID | Componente Figma (DSC) | Base shadcn/ui | Arquivo de código (proposta) | Observações de implementação |
|---|---|---|---|---|
| HND-010 | `Button` (001) | `Button` | `components/ui/button.tsx` | Variantes: Primary -> `default`; Secondary -> `secondary`; Ghost -> `ghost`; Destructive -> `destructive`; Link -> `link`. `State=Loading` -> propriedade de carregamento própria; `Legal Act` não é propriedade de código (é regra do contêiner, HND-006) |
| HND-011 | `IconButton` (002) | `Button` (ícone) + `Tooltip` | `components/ui/icon-button.tsx` | Nome acessível **obrigatório** (tipo exige `aria-label`) |
| HND-012 | `TextField` (004), `FormField` (020) | `Input`, `Textarea`, `Label`, `Form` | `components/ui/*`, `components/domain/form-field.tsx` | Validação no desfoque; erro associado por `aria-describedby`; `autocomplete` |
| HND-013 | `Select`, `Combobox` (005) | `Select`; `Popover` + `Command` | `components/ui/*` | Teclado completo |
| HND-014 | `Checkbox`, `Radio`, `Switch` (006) | `Checkbox`, `RadioGroup`, `Switch` | `components/ui/*` | Sem valor inicial marcado em consentimento |
| HND-015 | `DateField` (007) | `Calendar` + `Popover` | `components/domain/date-field.tsx` | Formatação pt-BR com dia da semana; data de calendário x instante |
| HND-016 | `StatusBadge` (008) | `Badge` | `components/domain/status-badge.tsx` | Mapa `EST-*` -> `Tone` num único módulo; **texto + ícone** |
| HND-017 | `ProvenanceBadge` (009), `ConfidenceBadge` (010) | `Badge` (base visual) | `components/domain/provenance-badge.tsx`, `confidence-badge.tsx` | Contorno tracejado/contínuo por classe de token; medidor de 3 segmentos acessível ("Confiança: média") |
| HND-018 | `DeadlineBadge` (011) | `Badge` | `components/domain/deadline-badge.tsx` | Três tipos visuais; recebe `kind` e `urgency`; **tipo proibido de ser omitido** (tipagem) |
| HND-019 | `SourceChip` (012) | `Button` (variante `Chip`) | `components/domain/source-chip.tsx` | `button` real; abre o `SourcePanel` e devolve foco ao fechar |

| ID | Componente Figma (DSC) | Base shadcn/ui | Arquivo de código (proposta) | Observações |
|---|---|---|---|---|
| HND-020 | `ActorAvatar` (013) | `Avatar` | `components/domain/actor-avatar.tsx` | IA sem rosto |
| HND-021 | `HelpHint` (014) | `Tooltip`, `Popover` | `components/ui/*` | Foco e toque, não só hover |
| HND-022 | `Skeleton`, `Spinner`, `ProgressBar` (015) | `Skeleton`, `Progress` | `components/ui/*` | Sem pulso sob movimento reduzido |
| HND-023 | `PendingCard` (022), `CaseCard` (023), `CaseHeader` (024) | `Card` | `components/domain/*` | Sem ação crítica no cartão |
| HND-024 | `ReadinessIndex` (025) | `Progress` (base) | `components/domain/readiness-index.tsx` | Valor é string decimal; nota fixa MSG-060 |
| HND-025 | `ConfirmDialog` (028), `ApprovalDialog` (029) | `AlertDialog`, `Dialog` | `components/domain/approval-dialog.tsx` | Foco, Esc, retorno de foco; sem sucesso otimista; `Idempotency-Key` estável entre tentativas |
| HND-026 | `Receipt` (030), `VersionBanner` (027), `AINotice` (026) | `Alert` | `components/domain/*` | Textos de `MSG` |
| HND-027 | `StateBlock` (032), `SystemBanner` (034) | `Alert` | `components/domain/state-block.tsx` | Código de suporte copiável |
| HND-028 | `Toast`, `LiveRegion` (033) | `Sonner` ou `Toast` conforme a versão | `components/ui/*` | `aria-live` educado; erro assertivo; histórico |
| HND-029 | `ChannelStatus` (031) | `Badge` | `components/domain/channel-status.tsx` | Mapa de `reason` de `messaging_blocked` -> texto |

| ID | Componente Figma (DSC) | Base shadcn/ui | Arquivo de código (proposta) | Observações |
|---|---|---|---|---|
| HND-030 | `DataTable` (040) | `Table` + biblioteca de tabela headless (a escolher, VERIFICAR) | `components/domain/data-table.tsx` | Cursor; `aria-sort`; seleção por teclado; lista no celular |
| HND-031 | `ExtractedFieldsTable` (041), `ExtractedFieldRow` (021) | `Table` | `components/domain/extracted-fields-table.tsx` | Estados DST-128..135 |
| HND-032 | `DocumentViewer` (042) | **sem equivalente** (domínio) | `components/domain/document-viewer.tsx` | Biblioteca de renderização de PDF/imagem: decisão do front (VERIFICAR, VER-DS-009); camada de destaque sobre a página; texto lido fora do canvas |
| HND-033 | `SourcePanel` (043) | `Resizable`, `Sheet`, `Drawer` | `components/domain/source-panel.tsx` | Painel (desktop), sobreposto (tablet), folha inferior (celular) |
| HND-034 | `ReviewPanel` (044) | `Resizable` | `components/domain/review-panel.tsx` | Contador de obrigatórios (REQ-FLX-002) |
| HND-035 | `AuditTimeline` (045) | **sem equivalente** | `components/domain/audit-timeline.tsx` | Somente leitura |
| HND-036 | `FindingsBox` (046), `FindingItem` (035) | `Accordion`/lista | `components/domain/*` | |
| HND-037 | `VersionComparer` (047) | **sem equivalente** | `components/domain/version-comparer.tsx` | Dependência do editor (DEP-INT-006) |
| HND-038 | `DeadlineCalendar` (048), `DeadlineCandidatesInbox` (049) | `Calendar` (base) | `components/domain/*` | Duas camadas; só confirmados exportáveis |
| HND-039 | `MobileUploader` (050) | `Button`, `Progress` | `components/portal/mobile-uploader.tsx` | Controle de arquivo nativo; fila e retomada |

| ID | Componente Figma (DSC) | Base shadcn/ui | Arquivo de código (proposta) | Observações |
|---|---|---|---|---|
| HND-040 | `TeamShell` (051) | `Sidebar`, `Breadcrumb` | `components/layout/team-shell.tsx` | Recolhível; região de painel de fonte |
| HND-041 | `PortalShell` (052) | — (layout próprio) | `components/layout/portal-shell.tsx` | Ação fixa na base, área segura |
| HND-042 | `RequestWizard` (053), `OnboardingChecklist` (057) | `Form`, `Tabs`/passos | `components/domain/*` | Prévia do template **exatamente** como enviado |
| HND-043 | `ChannelUploadInbox` (054), `ApprovalQueue` (056) | `Table` | `components/domain/*` | |
| HND-044 | `KpiBlock`, `ChartWithTable` (055) | `Chart` (se existir na versão) + `Table` | `components/domain/*` | **Alternativa tabular obrigatória**; paleta validada (VER-DS-010) |

### 8.3 Code Connect (HND-050 a HND-056)

| ID | Regra |
|---|---|
| HND-050 | Modelos são arquivos **`NomeDoComponente.figma.ts`** (formato sem analisador: exportação padrão com `example` em `figma.code`), em pasta definida por `figma.config.json` (`include`, `paths`, `importPaths`). **Nunca** `.figma.tsx` nem `figma.connect()`. O tipo `@figma/code-connect/figma-types` entra em `types` do `tsconfig.json`. |
| HND-051 | Pré-requisitos: componentes **publicados** na biblioteca de equipe; plano **Organization ou Enterprise**; URL com `node-id` (VER-DS-003 confirma o plano da fundadora). |
| HND-052 | Fluxo: `get_code_connect_suggestions` (lista de componentes não mapeados) -> `get_context_for_code_connect` (propriedades: TEXT, BOOLEAN, VARIANT, INSTANCE_SWAP, SLOT) -> localizar o componente de código e **confirmar** a correspondência -> escrever o modelo -> validar. |
| HND-053 | `getEnum` lista **todos** os valores de cada propriedade de variante; combinações que alteram a saída viram ramificações exaustivas; **nunca** emitir atributo que não exista na interface de props do componente de código. |
| HND-054 | Instâncias trocáveis: `getInstanceSwap` + `executeTemplate()`; **não** codificar filhos fixos; **não** usar concatenação de resultados de template. |
| HND-055 | Propriedade Figma sem prop de código correspondente (ex.: `Legal Act`, `State=Hover`) é **omitida**, não inventada. |
| HND-056 | Todo componente da biblioteca publicado tem modelo; CHK-302 verifica a cobertura. |

Exemplo **ilustrativo** (as props reais são lidas do código no passo WKF-005; os nomes de variante do shadcn/ui devem ser conferidos na versão adotada):

```ts
// url=https://www.figma.com/design/<fileKey>/<nome>?node-id=<nodeId>
// source=components/ui/button.tsx
// component=Button
import figma from 'figma'
const instance = figma.selectedInstance

const label = instance.getString('Label')
const variant = instance.getEnum('Variant', {
  'Primary': 'default',
  'Secondary': 'secondary',
  'Ghost': 'ghost',
  'Destructive': 'destructive',
  'Link': 'link',
})
const state = instance.getEnum('State', {
  'Default': 'default',
  'Hover': 'default',
  'Focus': 'default',
  'Disabled': 'disabled',
  'Loading': 'loading',
})

export default {
  example: figma.code`
    <Button variant="${variant}" ${state === 'disabled' ? 'disabled' : ''}>
      ${label}
    </Button>
  `,
  imports: ['import { Button } from "@/components/ui/button"'],
  id: 'button',
  metadata: { nestable: true },
}
```

### 8.4 Definição de pronto de uma tela implementada (HND-060)

Uma tela `SCR-nnn` está **pronta em código** quando: (1) usa só componentes da biblioteca e tokens; (2) implementa vazio, carregando, erro e sem permissão e o mapa de erros; (3) passa na verificação automática de acessibilidade **incluindo os estados** (REQ-ACC-024; adoção de ferramenta a confirmar, VER-057 do doc 09) e no roteiro de teclado; (4) reflui em 320 px e funciona nos três modos de cor; (5) tem textos externalizados e conferidos com `MSG`/`UXW`; (6) o contrato consumido confere com o doc 05; (7) há captura comparada ao Figma; (8) os CHK-5xx aplicáveis foram verificados; (9) nenhuma regra inviolável é contornável pela interface.

---

## 9. Checklists

### 9.1 Revisão de design (CHK-101 a CHK-114)

| ID | Item | Como verificar |
|---|---|---|
| CHK-101 | Nenhuma cor, espaço ou raio literal: tudo ligado a variável | Inspeção de variáveis no quadro |
| CHK-102 | Layout automático e redimensionamento corretos em 320, 360, 768 e 1280 | Quadros de teste |
| CHK-103 | Nomes de camada, componente e quadro seguem DSN-020..029 | Revisão |
| CHK-104 | Existem os quadros `Vazio`, `Carregando`, `Erro`, `SemPermissão` nas telas críticas | Matriz FIG-023 |
| CHK-105 | No máximo **uma ação primária** por região | Revisão (DSP-002) |
| CHK-106 | Densidades `Compacta` e `Confortável` (equipe) e `Portal` revisadas | Troca de modo |
| CHK-107 | Três modos de cor revisados nas telas críticas; demais por troca de modo | Troca de modo |
| CHK-108 | Anotação de **Contrato** presente e conferida com o doc 05 | DSW-002 |
| CHK-109 | Todo texto vem de `MSG`/`UXW` ou foi cadastrado com ID | Revisão de conteúdo |
| CHK-110 | Nenhum anti-padrão DSP-101..110 | Revisão |
| CHK-111 | Nada copia marca, símbolo ou layout reconhecível de produto existente | Revisão |
| CHK-112 | Só instâncias de componentes da biblioteca (sem *detach*) | Inspeção |
| CHK-113 | Comportamento responsivo definido (tabela -> lista; painel de fonte -> folha) | Quadros |
| CHK-114 | Dados fictícios identificados como tais | DSN-016 |

### 9.2 Acessibilidade (CHK-201 a CHK-220) — meta WCAG 2.2 AA (REQ-ACC-001; conferir texto oficial dos critérios, VER-055 do doc 09)

| ID | Item | Critério (doc 09) |
|---|---|---|
| CHK-201 | Todo par texto/fundo >= 4,5:1 (texto grande 3:1), **nos três modos** | REQ-ACC-004 |
| CHK-202 | Bordas de controle, ícones informativos, estados e foco >= 3:1 | REQ-ACC-004 |
| CHK-203 | **Remedir o contraste** ao converter o formato de cor (hex -> formato do shadcn/ui), ao mudar qualquer cor e ao aplicar cor do escritório | REC-007, TKN-018 |
| CHK-204 | Foco visível (2 px + deslocamento 2 px) e **não obscurecido** por barras, painéis ou toasts | REQ-ACC-005 |
| CHK-205 | Alvos >= 24 x 24 px (equipe) e >= 44 x 44 px (portal) | REQ-ACC-006 |
| CHK-206 | Reflow em 320 px sem rolagem em duas dimensões (exceções documentadas: visualizador e tabelas largas) | REQ-ACC-007 |
| CHK-207 | Ampliação a 200% e espaçamento de texto ajustável sem perda | REQ-ACC-008 |
| CHK-208 | Nenhuma informação só por cor: estado = ícone + texto + forma de contorno | REQ-ACC-009 |
| CHK-209 | Operável só por teclado, ordem lógica, sem armadilha; diálogos prendem e devolvem o foco | REQ-ACC-003 |
| CHK-210 | Rótulo **visível** em todo campo; instrução antes; `autocomplete` correto | REQ-ACC-010 |
| CHK-211 | Erro em texto, associado ao campo, com sugestão quando possível; atos jurídicos reversíveis ou confirmados | REQ-ACC-010 |
| CHK-212 | Todo controle tem nome acessível; **ação crítica nunca só ícone** | REQ-ACC-013 |
| CHK-213 | Mensagens de status em região `aria-live` educada; **nenhuma atualização move o foco** | REQ-ACC-016 |
| CHK-214 | Movimento reduzido respeitado; nada pisca mais de 3 vezes por segundo | REQ-ACC-018 |
| CHK-215 | Arrastar nunca é o único meio (mover por botões) | REQ-ACC-019 |
| CHK-216 | Tabelas: cabeçalhos associados, ordenação e filtros anunciados, visão em lista no celular | REQ-ACC-022 |
| CHK-217 | Leitor de tela (NVDA, VoiceOver, TalkBack) nos fluxos FLX-001, FLX-007 e visão de fonte; **região destacada tem equivalente textual** | REQ-ACC-014, REQ-FNT-014 |
| CHK-218 | Modo de cores forçadas do sistema: bordas, foco e estados continuam visíveis | REQ-ACC-026 |
| CHK-219 | Autenticação sem teste cognitivo; entrada redundante evitada; ajuda no mesmo lugar | REQ-ACC-011, REQ-ACC-012 |
| CHK-220 | Verificação automática (a confirmar) em CI sobre **todas as telas e seus estados** vazio, erro e carregando | REQ-ACC-024 |

### 9.3 Handoff (CHK-301 a CHK-310)

| ID | Item |
|---|---|
| CHK-301 | Componentes e variáveis **publicados** na biblioteca (VER-DS-005) |
| CHK-302 | **Code Connect** criado para todo componente publicado (HND-056) |
| CHK-303 | Toda variável tem **escopo** e **sintaxe de código WEB** `var(--...)` |
| CHK-304 | Estados e variantes documentados em cada página de componente |
| CHK-305 | Anotações de acessibilidade presentes (ordem de tabulação, nomes, regiões) |
| CHK-306 | Contrato da tela conferido com o doc 05 (endpoints, campos, flags, erros) |
| CHK-307 | Captura de referência por estado exportada para comparação |
| CHK-308 | `tokens.css` em paridade com as variáveis do Figma (HND-003) |
| CHK-309 | Textos externalizados e conferidos com `MSG`/`UXW` |
| CHK-310 | Pedidos pendentes registrados como `DEP-DS-nnn` |

### 9.4 UX writing (CHK-401 a CHK-410)

| ID | Item |
|---|---|
| CHK-401 | Voz neutra e cordial; sem culpabilização (REQ-POR-012) |
| CHK-402 | Botões **verbo-primeiro** e específicos; ato jurídico com verbo + objeto |
| CHK-403 | Vocabulário do glossário (doc 09, 15.1; UXW-003): "Sugerido", "Conferido", "Aprovado", "Liberado", "Confirmado", "Exportado" com significado único |
| CHK-404 | Nenhum texto do vocabulário proibido (UXW-004) |
| CHK-405 | Nenhuma promessa ("100% preciso", "garantido", "aprovado pela OAB", "validado pela IA") |
| CHK-406 | Textos jurídicos (consentimento, LGPD, ciência de IA, assinatura) marcados "a validar" e **variáveis por escritório/jurisdição** |
| CHK-407 | Datas por extenso com dia da semana e valores em R$ com formato brasileiro (REQ-POR-028) |
| CHK-408 | Portal sem jargão e sem sigla não explicada; teste de compreensão feito (EXP-004) |
| CHK-409 | Mensagens de erro dizem o que houve, o que fazer e trazem código de suporte (MSG-073) |
| CHK-410 | Nenhum rótulo visível usa "verificado" para ato humano (REC-004) |

### 9.5 Conformidade com as regras invioláveis na interface (CHK-501 a CHK-512)

| ID | Regra | O desenho deve provar |
|---|---|---|
| CHK-501 | **RI-1** | Não existe controle de aprovar, assinar, protocolar ou exportar acionável por IA, sistema ou integração; todo conteúdo de IA usa "Sugerido"/"Gerado por IA — não revisado" |
| CHK-502 | **RI-1** | Botões de ato só para papel humano **com permissão**, com reautenticação leve (REQ-FLX-003) |
| CHK-503 | **RI-1** | Nenhuma tela do portal apresenta resultado de IA como conclusão (REQ-POR-003) nem chat de IA (REQ-POR-015) |
| CHK-504 | **RI-2** | Todo dado extraído, resumo e variável de minuta tem chip de fonte; "Sem fonte" não é inserível como fato extraído |
| CHK-505 | **RI-4** | Prazos interno e processual têm componentes distintos; candidatos só viram prazo por ato humano com recibo; o portal não mostra prazo processual como compromisso do cliente |
| CHK-506 | **RI-3** | Exportação só da **última versão aprovada**; banner de versão; recibo com hash; MSG-067 e MSG-068 |
| CHK-507 | **RI-3** | O arquivo exportado não carrega marcas; o anexo de fontes é **arquivo separado** (REQ-FNT-006/007) |
| CHK-508 | **RI-5** | Nenhum controle de editar ou apagar em auditoria, aprovação ou versão selada; correção = novo evento/versão |
| CHK-509 | **RI-5** | A consulta à auditoria e a visualização de fonte avisam que são registradas |
| CHK-510 | **RI-6** | Índice com nota fixa (MSG-060), sem cor de "bom/ruim" e sem sugerir mérito |
| CHK-511 | **RI-7** | Tela sem permissão não revela existência de dado de outro escritório ou de caso restrito; links profundos respeitam o escritório |
| CHK-512 | **RI-7** | Exemplos e capturas não misturam dados de escritórios distintos; acesso de suporte aparece ao escritório (SCR-154, MSG-075) |

---

## 10. UX writing em português do Brasil

Fonte única de rótulos: o glossário do doc 09 (15.1). Os textos abaixo **complementam** os `MSG-nnn` do doc 09 e são **modelos** para revisão de conteúdo e jurídica, não texto final; pontos jurídicos continuam marcados "texto jurídico a validar".

### 10.1 Voz e regras (UXW-001 a UXW-009)

| ID | Regra |
|---|---|
| UXW-001 | **Voz**: formal-cordial, direta, frases curtas. **Equipe**: vocabulário técnico preciso. **Portal**: sem jargão, nível de leitura acessível a quem tem ensino fundamental (valor-proposta; EXP-004). Sem humor, sem exclamação, sem emoji. |
| UXW-002 | **Termos**: "**Caso**" na equipe (guarda-chuva; "Processo" só com número CNJ, DEC-DS-006); no portal, "**atendimento**" e "**pedido**". "**Escritório**" (nunca "tenant"). "**Solicitação de documentos**" e "**Pedir reenvio**". "**Prazo interno**" e "**Prazo processual**" (nunca só "prazo" quando houver ambiguidade). "**Índice de Preparação**". "**Fonte**" e "**página**". |
| UXW-003 | **Quem faz o quê** (glossário 15.1): **Sugerido** = resultado de IA ainda não conferido; **Verificado (técnico)** = verificações automáticas (vírus, formato, legibilidade) — **nunca** para ato humano; **Conferido** = pessoa checou **um dado**; **Aprovado** = ato formal sobre **documento ou minuta**; **Liberado** = visível ao cliente; **Confirmado** = **prazo processual** aceito por pessoa; **Exportado** = arquivo da versão aprovada baixado. **Protocolado** não é estado da plataforma. |
| UXW-004 | **Vocabulário proibido**: "aprovado pela IA", "validado pela IA", "a IA decidiu", "protocolado" (como estado), "100% preciso", "garantido", "infalível", "robô advogado", "aprovado pela OAB" (nunca; a TAC da Res. CFOAB 16/2026 não é aprovação), "você não enviou" (culpabilização), latinismos e juridiquês no portal ("juntar", "peticionar", "mérito"). |
| UXW-005 | **Botões**: verbo + objeto ("Conferir dado", "Pedir reenvio", "Liberar ao cliente", "Confirmar prazo", "Aprovar versão v3", "Exportar versão aprovada v3"); evitar "OK", "Enviar" e "Salvar" soltos em ato jurídico. |
| UXW-006 | **Datas e números**: data por extenso com dia da semana ("terça-feira, 12 de março"); horário 24 h com fuso do escritório em registro; valores em R$ com vírgula decimal; percentuais sem casas desnecessárias; plural correto ("1 arquivo", "2 arquivos"). |
| UXW-007 | **Gênero**: formas neutras ou duplas quando preciso ("advogado(a)"); evitar presumir gênero do cliente. |
| UXW-008 | **Jurisdição**: textos que dependem de seccional da OAB, tribunal ou regra local são **variáveis de conteúdo por escritório** (jurisdição é atributo do tenant); nunca fixar uma UF no texto de interface. |
| UXW-009 | **Declarar limites**: onde há IA, dizer o que o recurso **não** garante (MSG-085, MSG-060, MSG-054), em frase curta junto do elemento. |

### 10.2 Mensagens-modelo novas (complementam o doc 09)

| ID | Contexto | Texto-modelo |
|---|---|---|
| UXW-010 | Selo "Sugerido pela IA" | "Sugerido pela IA. Ainda não conferido." |
| UXW-011 | Selo "Conferido" | Usar MSG-063: "Conferido por [usuário] em [data e hora]." |
| UXW-012 | Selo "Corrigido" | "Corrigido por [usuário] em [data e hora]. O valor original foi preservado." |
| UXW-013 | Confiança alta | "Leitura com confiança alta. Confira mesmo assim os campos críticos." |
| UXW-014 | Confiança média | "Leitura com confiança média. Confira o valor no documento." |
| UXW-015 | Divergência entre documentos | "Este dado aparece com valores diferentes em [n] documentos. Compare e indique qual está correto." |
| UXW-016 | Obrigatórios pendentes | "Faltam [n] campos obrigatórios para conferir. Abra a fonte de cada um ou justifique a dispensa." |
| UXW-017 | Conferência em lote | "Conferido em lote por [usuário] em [data e hora]. O documento foi aberto nesta sessão." |
| UXW-018 | Aprovar documento (diálogo) **(a validar)** | Título: "Aprovar documento?" Corpo: "Você está registrando a aprovação formal deste documento. O sistema guardará seu nome, a data, a hora e a identificação da versão." Botões: "Aprovar documento" e "Cancelar". |
| UXW-019 | Recibo de aprovação de documento | "Documento [nome] (versão [n]) aprovado por [usuário] em [data e hora]. Identificação: [hash curto]." |
| UXW-020 | Processamento longo | "Isto está levando mais tempo que o normal. O processamento continua e você pode sair desta tela. Avisaremos quando terminar." |
| UXW-021 | Sem conexão | "Sem conexão. Seus dados estão salvos neste aparelho. Aprovar, liberar e exportar ficam desativados até a conexão voltar." |
| UXW-022 | IA indisponível | "A leitura automática está indisponível agora. Você pode preencher os dados manualmente ou tentar de novo em instantes. Nenhum dado foi marcado como extraído." |
| UXW-023 | Muitas tentativas | "Muitas tentativas em pouco tempo. Tente de novo em [n] segundos." |
| UXW-024 | Reautenticação | "Por segurança, confirme que é você para continuar. Sua ação não foi perdida." |
| UXW-025 | Escritório suspenso | "O acesso deste escritório está suspenso. Fale com o administrador do escritório ou com o suporte. Código de suporte: [código]." |
| UXW-026 | Citação não vinculada | "Esta informação não pôde ser ligada a uma página do documento. Informe o valor manualmente ou abra o documento." |
| UXW-027 | Variáveis sem preenchimento | "Esta versão tem [n] campos sem preenchimento. Preencha todos para poder aprovar." |
| UXW-028 | Conteúdo mudou | "O conteúdo mudou depois da sua leitura. Abra a versão atual e confira antes de aprovar." |
| UXW-029 | Sem inscrição na OAB cadastrada | "Seu cadastro não tem a inscrição na OAB registrada. Peça a um administrador do escritório para completar antes de aprovar." |
| UXW-030 | Candidato a prazo | "Candidato a prazo. Ainda não é um prazo do processo: confirme ou descarte." |
| UXW-031 | Prazo interno | "Prazo interno do escritório. Não é prazo processual." |
| UXW-032 | Mensagem bloqueada: sem consentimento | Usar MSG-046. |
| UXW-033 | Mensagem bloqueada: pediu para parar | "[Nome do cliente] pediu para não receber mensagens por WhatsApp. Use o e-mail ou o portal." |
| UXW-034 | Mensagem bloqueada: fora do horário | "Fora do horário de envio configurado pelo escritório ([horário]). Tente dentro do horário." (comportamento de fila x bloqueio: VERIFICAR com o portão de mensageria, doc 05) |
| UXW-035 | Mensagem bloqueada: limite de frequência | "Este cliente já recebeu o máximo de mensagens permitido neste período." |
| UXW-036 | Mensagem bloqueada: modelo não aprovado | "O modelo desta mensagem ainda não foi aprovado pelo WhatsApp. Use outro canal ou aguarde a aprovação." |
| UXW-037 | Mensagem bloqueada: WhatsApp desconectado / sem canal | "O WhatsApp do escritório não está conectado." / "Este cliente não tem canal de contato cadastrado." |
| UXW-038 | Caso restrito | "Caso restrito. Você não tem acesso ao conteúdo." |
| UXW-039 | Consulta registrada | "Esta consulta foi registrada na auditoria." |
| UXW-040 | Protocolo informado (registro de auditoria) | "Protocolo informado por [usuário] em [data e hora]. O protocolo foi feito fora da plataforma." |

Mapas de reutilização: erros de rede e de sessão usam MSG-018, MSG-064 e MSG-073; vazios usam MSG-080 a MSG-084; fonte usa MSG-062, MSG-076 a MSG-079 e MSG-085.

---

## 11. Decisões em aberto para a fundadora

Cada decisão traz **recomendação**, o que ela bloqueia e **até quando** (onda), sem datas.

| ID | Decisão | Opções | Recomendação | Bloqueia |
|---|---|---|---|---|
| DEC-DS-001 | **Nome e marca** do produto | Ainda não definido | Definir antes do fim de W0: afeta nome do arquivo Figma, título do aplicativo, domínio, logotipo, assinatura nos documentos e e-mails; enquanto isso usar `[Marca]` e tokens sem prefixo | Identidade (W0), portal (W2) |
| DEC-DS-002 | **Identidade visual**: direção e cor de marca | A "Livro-razão", B "Tribunal", C "Mesa limpa" (1.2) | Prototipar as 3 em 4 telas (login, workspace, visão de fonte, portal) e decidir por preferência + legibilidade; o **azul funcional atual é proposta de contraste, não de marca** | Fim de W0 |
| DEC-DS-003 | **Tipografia** | Sans único / sans + serifa de leitura nos títulos e minutas | Recomendar sans + serifa de leitura **apenas** em títulos de documento e leitura de minuta; verificar licença e autohospedagem (VER-DS-007) | W0 |
| DEC-DS-004 | **Densidade padrão da equipe** | `Compacta` / `Confortável`; por usuário ou por escritório | Padrão `Confortável`, escolha por usuário, alvo nunca abaixo de 24 px | W1 |
| DEC-DS-005 | **Tema escuro**: quando entra | Tokens nos 3 modos desde W0; **componentes validados** em claro e alto contraste em W0–W1, escuro validado até W2 | Manter os três modos nos tokens desde W0 (custo baixo) e **exigir** os três nas telas críticas só a partir de W2 | W1/W2 |
| DEC-DS-006 | **Termo "Caso" x "Processo"** na interface | "Caso" guarda-chuva / "Processo" / ambos conforme número CNJ | "Caso" na equipe; "Processo" quando houver número CNJ; "atendimento" no portal | W1 |
| DEC-DS-007 | **Exibição de indicadores individuais** (TLA-ADM-008) | Desligada por padrão / ligada por política do escritório | **Desligada por padrão**; ligar exige política do escritório (REQ-UX-023) | W5 |
| DEC-DS-008 | **Conferência em lote** | Desligada por padrão / permitida só para banda alta não crítica | **Desligada por padrão**, como no doc 09 (REQ-FNT-017) e doc 06 (REQ-IA-UX-004); medir uso (H6) | W3 |
| DEC-DS-009 | **Forma da reautenticação leve** | Código / senha / confirmação por canal; com ou sem leitura obrigatória dos achados | Prototipar variantes (EXP-007) e escolher a de menos aprovação por inércia sem atrito inaceitável | W2 |
| DEC-DS-010 | **Identidade do escritório no portal** | Só logotipo e acento / domínio próprio / "powered by" discreto | Logotipo e acento do escritório; plataforma discreta; domínio próprio fica para depois (VERIFICAR requisitos técnicos) | W2 |
| DEC-DS-011 | **Quem projeta e aprova o design** | Fundadora / designer contratado / parceiro | Definir **um responsável por aprovação de biblioteca** (versão = onda) para evitar divergência | W0 |
| DEC-DS-012 | **Catálogo de componentes em código** (documentação viva) | Adotar ferramenta de catálogo / só páginas do Figma | Adotar um catálogo isolado de componentes para testar estados e acessibilidade (ferramenta: VERIFICAR); decisão de custo | W1 |
| DEC-DS-013 | **Biblioteca de ícones** | A do shadcn/ui por padrão / outra / desenho próprio | Usar um conjunto único e desenhar apenas os glifos próprios (DSC-016); licença: VERIFICAR (VER-DS-007) | W0 |
| DEC-DS-014 | **Plano do Figma** | Plano que permita Code Connect (Organization ou Enterprise) / sem Code Connect | Necessário para HND-050..056; se não houver, o handoff usa `get_design_context` e documentação | W0 |
| DEC-DS-015 | **Tablet e celular para a equipe** | Equipe só desktop+tablet / PWA em R6 (EP-30) | Projetar tabela -> lista desde W1; PWA completo em W6 | W1 |
| DEC-DS-016 | **Paleta de gráficos** | A definir | Validar com a skill de visualização de dados e padrões de preenchimento (daltonismo) | W5 |
| DEC-DS-017 | **Ilustração e imagens** | Nenhuma / sistema próprio | **Nenhuma** decorativa; somente ícones e glifos (DSP-002) | W0 |
| DEC-DS-018 | **Idiomas** | Só PT-BR / preparar outros | Só PT-BR; textos externalizados desde o início (REQ-POR-029) | W0 |
| DEC-DS-019 | **Telas [NOVA]** (REC-006) | Aceitar, ajustar ou recusar cada uma | Revisar com Produto antes de entrar na onda | W1 |
| DEC-DS-020 | **"Protocolado"** (REC-008) | Manter `mark-filed` como registro / remover | Manter só como registro de auditoria, **sem** estado nem botão na interface | W2 |
| DEC-DS-021 | **Direção visual e cor de marca** | Base doc 10 (azul) / Editorial / Índigo Noite / Grafite / Marinho + Ciano | **Marinho + Ciano** (decidido pela fundadora): primária `#0B2545`, acento decorativo `#06B6D4` (`color/accent/brand`, nunca texto), fundo `#F2F5F9`; semânticos de estado mantidos (violeta = IA, verde = humano, âmbar = alerta). Valores de estado ajustados e remedidos; modo `Escuro` com primária navy clara `#A9C1E6`; Escuro e HC remedidos (34 pares, mínimo 5,95:1) | W0 |

---

## 12. Dependências e pedidos a outros documentos

| ID | Destinatário | Pedido |
|---|---|---|
| DEP-DS-001 | Produto / doc 02 e doc 09 | Alinhar as sequências **F0..F4** (doc 09) e **R0..R9** (doc 02), principalmente triagem citada, visão de fonte, minuta e aprovação (REC-001) |
| DEP-DS-002 | Segurança / Arquitetura (doc 03, 07) | Decidir se o acesso do operador é **iniciado pelo operador com justificativa** (TLA-OPS-002) ou **somente sob concessão do escritório** (EP-SUP-001..003); o desenho cobre as duas (REC-005) |
| DEP-DS-003 | Produto | Revisar e aceitar as telas **[NOVA]** do mapa (REC-006) |
| DEP-DS-004 | Backend / Pipeline de IA (doc 04, 06) | Contrato da **região** da citação: sistema de coordenadas (normalizado ou pixel), orientação da página, rotação, e como indicar "sem região" (o modelo prevê `bbox` opcional; sem definição de coordenadas) |
| DEP-DS-005 | Backend (doc 05) | Endpoint **agregado** para a fila de aprovações (documentos e minutas pendentes, por urgência) e para **não classificados** |
| DEP-DS-006 | Backend (doc 05) | Ação "**Sinalizar erro de leitura**" (REQ-FNT-004): o catálogo tem reprocessamento por **versão de documento** (`EP-DOC-011`), mas não por **dado** |
| DEP-DS-007 | Backend (doc 05) | Endpoints do portal ausentes: envio do **formulário de contato**, listagem de **documentos enviados e seu estado** (SCR-306), **atualizações liberadas** com origem, **código de uso único** do passo-up (SCR-314) |
| DEP-DS-008 | Backend / Jurídico (doc 05, 07) | Endpoints e fluxo de **solicitações de titulares** (SCR-118, SCR-312), **portabilidade** (SCR-153) e **textos de termos** por escritório (SCR-112) |
| DEP-DS-009 | Backend (doc 05) | Endpoint do **resumo processual** e da linha do tempo do caso (aba Resumo, SCR-203.5) com citações |
| DEP-DS-010 | Backend (doc 05) | Contrato de **liberação ao cliente** de conteúdo redigido ou resumido por IA (SCR-255, REQ-POR-004) com estado "liberado" e autor |
| DEP-DS-011 | Produto / Jurídico | Destino de `mark-filed` (REC-008) |
| DEP-DS-012 | Backend (doc 05) | `Retry-After` e `resetAt` documentados nos erros `429` e `402` para os textos DSE-009 e DSE-012; **estados do portão de mensageria** com tempo de fila x bloqueio (UXW-034) |
| DEP-DS-013 | Backend (doc 05, 04) | Garantir que o percentual do Índice chegue como string decimal com `formulaVersion` **e a lista de etapas** (itens que faltam, `EP-CAS-013`) com estado por etapa |
| DEP-DS-014 | QA (doc 08) | Casos de CI para os checklists CHK-5xx que podem virar teste de interface (HND-006) e para a suíte de acessibilidade por estado (CHK-220) |
| DEP-DS-015 | Segurança | Parâmetros do passo-up e da reautenticação leve (janela, tentativas) que afetam texto e fluxo (VER-023 do doc 09; janela de step-up de 15 minutos é **proposta** do doc 05) |

---

## 13. Pendências de verificação

Nada abaixo deve ser tratado como fato até ser resolvido.

| ID | O que verificar | Fonte provável |
|---|---|---|
| VER-DS-001 | Número de **modos por coleção** e de variáveis permitidos pelo plano do Figma (3 modos de cor na coleção `Color`; coleção `Size` com 3 modos) | Documentação e plano do Figma |
| VER-DS-002 | Versões e API de **Tailwind** e **shadcn/ui**: formato de cor (hex, HSL, OKLCH), nomes das diretivas de tema, derivação de `--radius`, existência e nomes de `Sidebar`, `Drawer`, `Chart`, `Sonner`, breakpoints padrão | Documentação das versões adotadas |
| VER-DS-003 | **Plano** que permite Code Connect (a skill indica Organization ou Enterprise), recursos de **Dev Mode** ("pronto para desenvolvimento", anotações), **ramificação** de arquivos | Plano do Figma contratado |
| VER-DS-004 | Capacidade do Figma de **aplicar** variáveis de movimento (duração) e de breakpoint em protótipo/layout; hoje tratadas como especificação | Documentação do Figma |
| VER-DS-005 | **Publicação da biblioteca** por meio do MCP (nenhuma ferramenta de publicação consta da lista); relação entre `add_code_connect_map`/`get_code_connect_map`/`send_code_connect_mappings` e os modelos `.figma.ts` da skill | Servidor MCP do Figma; skill `figma-code-connect` |
| VER-DS-006 | Semântica das ferramentas `html_to_figma` e `send_code_to_figma`; ausência de `generate_figma_design` na lista de ferramentas desta sessão, embora citada nas instruções do servidor | Instruções do servidor; teste controlado |
| VER-DS-007 | **Licença** de uso e autohospedagem das fontes e do conjunto de ícones escolhidos | Licenças dos fornecedores |
| VER-DS-008 | **Exportação automatizada** de variáveis do Figma para `tokens.css` e teste de paridade (HND-003); formato retornado por `get_variable_defs` | Teste com a ferramenta |
| VER-DS-009 | Exibir a **página do documento sempre em papel** no tema escuro (DSP-004) sem prejudicar legibilidade; **biblioteca de renderização** de PDF/imagem e suporte ao destaque por `bbox` | Teste de usabilidade; decisão de front |
| VER-DS-010 | **Paleta de gráficos** (daltonismo, padrões, claro/escuro) | Validação com a skill de visualização de dados |
| VER-DS-011 | **Área segura** do aparelho (barra de ação fixa) em iOS e Android; navegadores embutidos de aplicativos (VER-046 do doc 09) | Teste em aparelhos reais |
| VER-DS-012 | Conferir o **texto oficial** dos critérios WCAG 2.2 usados nos checklists (o doc 09 os citou de memória, VER-055) e a obrigatoriedade legal de acessibilidade para o produto (VER-051 do doc 09) | W3C; legislação |
| VER-DS-013 | **Contraste das cores do escritório** e dos tokens de escuro/alto contraste em telas reais (valores medidos em pares isolados) | Auditoria de contraste no produto |
| VER-DS-014 | Todos os itens "VERIFICAR" herdados do doc 09 (por exemplo VER-045 a VER-057 e demais) permanecem em aberto até serem resolvidos naquele documento | Doc 09, seção 22 |

---

Fim do documento.
