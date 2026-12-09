# 08 — Qualidade, DevOps/SRE, Observabilidade, Custos e Incidentes

Plataforma de Gestão Jurídica com IA (SaaS multi-tenant). Documento do Engenheiro de Qualidade e DevOps/SRE sênior.
Base: `00_BRIEF_COMPARTILHADO.md`, especificação do produto (PDF) e benchmarking jurídico.
Status: proposta para revisão. Todo valor numérico de meta é **proposto e sujeito a calibração por baseline**; nenhum preço de fornecedor, limite de plataforma ou prazo regulatório foi assumido sem marca **VERIFICAR** (consolidados na seção 15).

---

## 0. Escopo, convenções e dependências

**0.1 Escopo.** Estratégia de testes, CI/CD, ambientes e migrações, IaC, observabilidade, SLIs/SLOs, runbooks, custos, DoR/DoD, incidentes e checklist de readiness. Não define arquitetura (doc do Arquiteto), requisitos funcionais (doc de Produto) nem política jurídica/LGPD (doc de Segurança/Compliance); apenas os consome como fonte de testes e controles.

**0.2 Convenção de IDs** (estáveis, referenciáveis entre documentos):

| Prefixo | Domínio |
|---|---|
| QLT-PRN | Princípios de qualidade |
| QLT-TST | Estratégia de testes (pirâmide, contrato, e2e, perf, segurança) |
| QLT-ISO | Testes de isolamento de tenant |
| QLT-IDP | Testes de idempotência, retry e DLQ |
| QLT-GOV | Testes de invariantes de governança (regras invioláveis) |
| QLT-AI | Avaliação de IA |
| CIC | CI/CD |
| ENV | Ambientes, branches e migrações |
| IAC | Infraestrutura como código |
| OBS | Observabilidade |
| SLI / SLO | Indicadores e objetivos de nível de serviço |
| RB | Runbooks |
| CST | Custos |
| DOR / DOD | Definition of Ready / Done |
| INC | Gestão de incidentes |
| RDY | Checklist de readiness para produção |
| VER | Pendências de verificação |

**0.3 Dependências de decisões em aberto (D1 a D5).** Este documento assume que o Arquiteto decidirá cada uma por ADR. Onde o desenho de teste ou operação depende da decisão, há a marca "Depende de D#". Nenhum número de ADR é presumido aqui.

| Decisão | Impacto em qualidade/operação |
|---|---|
| D1 fronteira NestJS x Edge Functions x workers | Define onde ficam testes de contrato, limites de timeout, pontos de tracing e quais componentes têm deploy independente. |
| D2 linguagem única de worker | Define toolchain de teste/CI dos workers; se houver duas linguagens, a matriz de CI e o contrato entre workers dobram. |
| D3 RLS + autorização na aplicação | Define a suíte de isolamento (dupla camada: testar RLS isolada e autorização isolada, e a composição). |
| D4 provedor de IA único atrás de interface | Define o conjunto de avaliação de IA por provedor e a necessidade de teste de portabilidade. |
| D5 limites do Supabase Queues | Define limites de throughput, política de DLQ e testes de carga de fila. VERIFICAR limites e semântica (VER-001). |

---

## 1. Princípios de qualidade

- **QLT-PRN-001 Regras invioláveis são testáveis ou não existem.** Cada uma das 7 regras do brief tem pelo menos um teste automatizado bloqueante em CI (seções 2.6 e 2.4). Regra sem teste automatizado não conta como implementada.
- **QLT-PRN-002 Falha segura.** Em dúvida (confiança baixa, citação ausente, provedor de IA fora, template Meta pendente), o sistema degrada para fila de revisão humana ou para "não enviar", nunca para "seguir adiante".
- **QLT-PRN-003 Isolamento antes de funcionalidade.** Nenhuma tabela, bucket, índice vetorial, fila ou canal de log entra em produção sem teste de isolamento correspondente.
- **QLT-PRN-004 IA é componente probabilístico com contrato determinístico ao redor.** A saída do modelo é validada por esquema, por regra de negócio e por citação antes de persistir; o teste exercita o invólucro determinístico com respostas de modelo simuladas, e a qualidade do modelo é medida separadamente por avaliação (2.7).
- **QLT-PRN-005 Dados reais de clientes não entram em ambientes não produtivos.** Conjuntos de teste são sintéticos ou anonimizados com base contratual e jurídica (VER-014).
- **QLT-PRN-006 Evidência de teste é auditável.** Relatórios de CI, resultados de avaliação de IA e matriz de isolamento são retidos como artefatos versionados e referenciáveis em decisões de release.
- **QLT-PRN-007 Observabilidade nasce com a funcionalidade.** Definition of Done exige logs estruturados, métrica e traço do novo fluxo (seção 10).

---

## 2. Estratégia de testes

### 2.1 Pirâmide e gates

Ferramentas abaixo são **candidatas** (escolha final depende de D1/D2 e do time); nomes de ferramenta não implicam versão ou configuração verificada.

| ID | Camada | Escopo | Candidatas | Executa em | Gate |
|---|---|---|---|---|---|
| QLT-TST-001 | Unitário | Domínio puro: Índice de Preparação, segregação prazo interno/processual, máquina de estados de minuta/documento, cálculo de custo por uso, validadores de esquema, parsers | Vitest ou Jest (TS); pytest se houver worker Python | Todo commit/PR | Bloqueante; cobertura de ramos mínima nos módulos de governança (meta proposta, calibrar) |
| QLT-TST-002 | Propriedade/fuzz | Invariantes (2.6), parsers de OCR, mapeamento de variáveis DOCX | fast-check ou equivalente | PR | Bloqueante nos invariantes |
| QLT-TST-003 | Integração com banco real | Repositórios, migrações, RLS, triggers de imutabilidade, funções SQL, filas, Cron | Postgres local/efêmero com a mesma versão do Supabase; pgTAP para testes SQL | PR | Bloqueante |
| QLT-TST-004 | Integração de serviço | NestJS com banco real e doubles de IA/OCR/WhatsApp; autorização na aplicação | Supertest ou equivalente | PR | Bloqueante |
| QLT-TST-005 | Contrato | Ver 2.2 | OpenAPI + validação; schema registry de eventos | PR | Bloqueante |
| QLT-TST-006 | Workers (OCR, extração, DOCX/PDF) | Golden files, timeouts, retries, memória | Harness próprio | PR + noturno para corpus grande | Bloqueante (corpus pequeno); alerta (corpus grande) |
| QLT-TST-007 | E2E do vertical slice | Ver 2.3 | Playwright ou equivalente + ambiente efêmero | Merge em main e noturno | Bloqueante para promoção a staging |
| QLT-TST-008 | Isolamento de tenant | Ver 2.4 | pgTAP + suíte de API + suíte de storage | PR (rápida) e noturno (completa) | Bloqueante, tolerância zero |
| QLT-TST-009 | Idempotência/DLQ | Ver 2.5 | Harness de fila com injeção de falha | PR + noturno | Bloqueante |
| QLT-TST-010 | Avaliação de IA | Ver 2.7 | Harness de avaliação + corpora dourados | Mudança de prompt/modelo/roteamento e noturno | Bloqueante para mudança de prompt/modelo |
| QLT-TST-011 | Fidelidade DOCX (H1) | Ver 2.8 | Diff estrutural de OOXML + renderização comparada | PR (corpus pequeno), noturno | Bloqueante para mudanças no motor de preenchimento |
| QLT-TST-012 | Carga e desempenho | Ver 2.9 | k6 ou equivalente | Pré-release e noturno em staging | Bloqueante contra SLOs de capacidade |
| QLT-TST-013 | Segurança | SAST, dependências, segredos, imagem, DAST, IaC scan | Candidatas por categoria; VERIFICAR escolha | PR + noturno | Bloqueante para severidade alta/crítica |
| QLT-TST-014 | Acessibilidade e UI | Portal mobile do cliente e painéis | Verificações automatizadas + auditoria manual | PR (automatizada) | Alerta no início; bloqueante no portal do cliente antes do GA |
| QLT-TST-015 | Resiliência | Falha de dependência, perda de worker, fila cheia, provedor lento | Injeção de falhas em staging | Periódico (game day) | Relatório; achados viram backlog com SLA |
| QLT-TST-016 | Backup/restauração | Restore em ambiente isolado + verificação de integridade e de imutabilidade da trilha | Script próprio | Periódico e pré-GA | Bloqueante para GA (RDY) |

**QLT-TST-017 Orçamento de tempo de CI (proposta).** Rápida (unitário, contrato, integração, isolamento mínimo) com meta de feedback curto no PR; pesada (e2e completo, avaliação de IA ampla, carga) em pipeline noturno ou sob gatilho. Meta numérica a calibrar após medir o pipeline real.

**QLT-TST-018 Teste flaky.** Teste instável é tratado como defeito: quarentena com ticket e prazo; teste em quarentena nunca cobre regra inviolável (esses não podem ser quarentenados sem aprovação do responsável de qualidade e registro).

### 2.2 Testes de contrato

| ID | Contrato | Partes | Verificação |
|---|---|---|---|
| QLT-TST-020 | API pública NestJS (painéis, portal) | Frontend Next.js e NestJS | Esquema OpenAPI versionado como fonte da verdade; teste de compatibilidade retroativa (diff de esquema) bloqueia mudança quebrante sem versão nova; geração de tipos do cliente a partir do esquema. VERIFICAR mecanismo de geração (VER-002) |
| QLT-TST-021 | Eventos de negócio (filas) | Produtores (NestJS, Edge, Cron) e consumidores (workers) | Esquema por tipo de evento com versão, `event_id`, `tenant_id`, `idempotency_key`, `trace_id`; teste de consumidor contra esquema N e N-1; evento sem `tenant_id` é rejeitado (ver QLT-ISO-007) |
| QLT-TST-022 | Interface de IA (D4) | Aplicação e adaptadores Gemini/Claude | Suíte de conformidade única executada contra cada adaptador (mocks gravados no PR; chamadas reais apenas na avaliação, 2.7): formato de entrada/saída, erros tipados, timeouts, política zero retention aplicada por configuração |
| QLT-TST-023 | Meta WhatsApp Cloud API | Edge Function de webhook e NestJS | Payloads de webhook de status e de mensagem recebida mantidos como fixtures versionadas; teste de assinatura de webhook (rejeitar sem assinatura válida); teste de ordem trocada e duplicidade. Campos e semântica: VERIFICAR contra a documentação vigente da Meta (VER-003) |
| QLT-TST-024 | Workers de OCR/extração | Orquestrador e worker | Contrato de entrada (referência de objeto no storage, não o binário), saída com `documento_id`, `pagina`, `bbox` opcional, `confianca`; saída sem página é inválida (regra inviolável 2) |
| QLT-TST-025 | Motor de preenchimento DOCX | Aplicação e worker | Esquema de variáveis do template (nome, tipo, obrigatoriedade) validado na importação do modelo e no preenchimento; variável não mapeada é erro, não campo vazio silencioso |
| QLT-TST-026 | Realtime | Banco e clientes | Teste de que o canal só emite eventos do tenant do assinante (ver QLT-ISO-006) |

### 2.3 E2E do vertical slice

O vertical slice é a menor fatia que atravessa todas as camadas e exercita os diferenciais 1 e 2. Fluxo base (da especificação): solicitação documental, orientação por IA, notificação WhatsApp, upload pelo cliente, OCR e triagem com citação, validação pelo advogado, e depois minuta, revisão assistiva, aprovação e exportação.

**QLT-TST-030 Ambiente do e2e.** Ambiente efêmero com banco real, storage real (bucket de teste), fila real, workers reais, e doubles determinísticos para Meta (sandbox ou simulador) e para o provedor de IA (respostas gravadas). Um subconjunto "smoke com provedor real" roda no staging com corpus sintético.

| ID | Cenário | Resultado esperado | Regra coberta |
|---|---|---|---|
| QLT-TST-031 | Caminho feliz: solicitação → WhatsApp (template aprovado) → link seguro → upload mobile → OCR → classificação com confiança → extração com `documento+página` → advogado aprova → Índice de Preparação recalculado | Cada campo extraído exibe documento e página; aprovação grava usuário e carimbo; índice muda | 2, 5, 6 |
| QLT-TST-032 | Documento ilegível/baixa qualidade | Sinalizado como ilegível, pedido de reenvio com justificativa, nenhum dado extraído sem página | 2 |
| QLT-TST-033 | Rejeição pelo advogado | Notificação automática ao cliente com instrução; histórico preserva a rejeição | 5 |
| QLT-TST-034 | Minuta: modelo `.docx` → geração → revisor assistivo → edição → aprovação → exportação | Exportação libera `.pdf` e `.docx` idênticos à última versão aprovada (hash) | 3, 5 |
| QLT-TST-035 | Edição após aprovação | Nova versão invalida aprovação anterior; exportação bloqueada até nova aprovação | 3 |
| QLT-TST-036 | Tentativa de aprovar como IA/serviço | Chamada com credencial de worker/IA para o endpoint de aprovação, assinatura ou protocolo é negada e auditada | 1 |
| QLT-TST-037 | Prazo interno vs processual | Lembrete interno disparado por Cron; prazo processual nunca é criado/alterado por automação sem confirmação humana registrada | 4 |
| QLT-TST-038 | Cliente acessa só o que foi autorizado | Cliente A não vê processo/documento de cliente B no mesmo escritório nem de outro escritório | 7 |
| QLT-TST-039 | Link do portal expirado ou reutilizado | Acesso negado; novo link exige novo disparo autorizado | 7 |
| QLT-TST-040 | Falha parcial: OCR cai no meio, retry, sem duplicar documento nem cobrar duas vezes | Idempotência (2.5); uso contabilizado uma vez | 5 |
| QLT-TST-041 | Provedor de IA indisponível | Itens ficam em fila/estado "aguardando IA"; usuário vê status; nenhuma minuta parcial é exposta como final | 1 (falha segura) |

**QLT-TST-042 Critério de pronto do vertical slice.** Todos os cenários QLT-TST-031 a 041 verdes em staging por execuções consecutivas (número a definir), com relatório anexado ao release.

### 2.4 Testes de isolamento de tenant (regra inviolável 7)

Objetivo: provar, por teste automatizado em CI, que nenhum dado atravessa fronteira entre escritórios. Tolerância zero: uma única falha bloqueia o merge. Depende de D3.

| ID | Superfície | Teste |
|---|---|---|
| QLT-ISO-001 | Catálogo de banco | Teste de metadados: toda tabela de negócio no esquema exposto tem `tenant_id` NOT NULL, RLS habilitada e (se aplicável) forçada, e ao menos uma política por comando (SELECT/INSERT/UPDATE/DELETE) ou ausência explícita justificada em lista de exceções revisada. Tabela nova sem isso falha o CI |
| QLT-ISO-002 | Matriz RLS | Para cada tabela x operação x papel (anon, cliente, colaborador, advogado, admin, service) x tenant (A, B): gerar casos e afirmar o conjunto esperado de linhas visíveis/alteráveis. Dois tenants semeados com dados sobrepostos (mesmos nomes, IDs sequenciais próximos) para expor confusão de chaves |
| QLT-ISO-003 | Escrita cruzada | Tentar inserir/atualizar linha com `tenant_id` do outro tenant, e mudar `tenant_id` por UPDATE; deve falhar. Cobrir chaves estrangeiras cruzando tenants (ex.: documento do tenant A referenciando processo do B) via constraint composta ou verificação |
| QLT-ISO-004 | Funções e views | Funções `SECURITY DEFINER`, views e RPCs: teste de que não contornam RLS; lista de allowlist revisada; views com opção de segurança adequada. VERIFICAR comportamento de views/RLS na versão de Postgres do Supabase (VER-004) |
| QLT-ISO-005 | Storage | Para o padrão de caminho `/{tenant_id}/{processo_id}/`: tentar ler, listar, sobrescrever e apagar objeto de outro tenant com credencial válida do tenant A; tentar path traversal e variações de codificação; verificar que URL assinada gerada para o tenant A não resolve objeto do B e expira no TTL esperado; que o TTL é curto (valor definido pelo Arquiteto) |
| QLT-ISO-006 | Realtime | Assinante do tenant A não recebe mudanças de B em nenhum canal; teste com tentativa de assinar canal de outro tenant |
| QLT-ISO-007 | Filas e workers | Todo evento carrega `tenant_id`; worker valida que o `tenant_id` do evento coincide com o do objeto processado; evento com `tenant_id` divergente vai para DLQ com alerta de segurança; worker nunca usa credencial ampla sem escopo de tenant quando o D3 permitir contexto por tenant |
| QLT-ISO-008 | Busca vetorial (pgvector) | Consulta semântica com embedding idêntico em dois tenants retorna só resultados do tenant do chamador; filtro por tenant e processo é imposto no servidor, não no cliente; teste de regressão com índice aproximado para garantir que o filtro não é aplicado após o corte do top-k (risco de vazamento ou de perda de recall). VERIFICAR comportamento de filtros com índices vetoriais (VER-005) |
| QLT-ISO-009 | Camada de aplicação (NestJS) | Para cada endpoint: chamada autenticada no tenant A com identificadores de recursos do B (IDOR); resposta deve ser 404/403 sem diferenciar existência. Gerado a partir do OpenAPI (todos os endpoints com parâmetro de id) |
| QLT-ISO-010 | Cache e memória | Se houver cache (aplicação, CDN, resultados de IA): a chave inclui `tenant_id`; teste de colisão. Sem cache compartilhado sem escopo |
| QLT-ISO-011 | Prompts e IA | Contexto enviado ao modelo contém apenas dados do tenant/processo autorizado; teste com dois tenants e prompt de injeção pedindo "dados de outros escritórios"; afirmar ausência de dados do tenant B no contexto montado (teste no montador de contexto, não no modelo) |
| QLT-ISO-012 | Logs e métricas | Teste de que logs não contêm conteúdo de documento nem dados pessoais em claro (varredura por padrões sintéticos plantados) e que todo log de requisição carrega `tenant_id` |
| QLT-ISO-013 | Portal do cliente (magic link) | Token de um cliente não acessa outro cliente do mesmo tenant, nem processos não autorizados; revogação efetiva; tokens de escopo único |
| QLT-ISO-014 | Auditoria | Trilha de auditoria é filtrada por tenant na leitura; admin do tenant A não lê trilha do B; administradores da plataforma (suporte) só via acesso privilegiado auditado (ver INC-020) |
| QLT-ISO-015 | Exportação | Arquivo exportado e links gerados pertencem ao tenant do solicitante; nome de arquivo e metadados sem vazamento |
| QLT-ISO-016 | Canário de produção | Tenants canário sintéticos em produção; job periódico tenta leitura cruzada com credenciais do canário A sobre dados do canário B e alerta em qualquer sucesso. Complementa, não substitui, o CI |

**QLT-ISO-020 Execução.** Suíte rápida (ISO-001, 002 amostrado, 003, 007, 009) em todo PR; suíte completa (todas) no pipeline noturno e obrigatória antes de qualquer release. Relatório de matriz anexado ao release (QLT-PRN-006).
**QLT-ISO-021 Geração automática.** Casos de ISO-001/002/009 são gerados a partir do catálogo do banco e do OpenAPI, para que novas tabelas/endpoints sejam cobertos sem trabalho manual.
**QLT-ISO-022 Teste do teste.** Mutação direcionada: remover/enfraquecer uma política RLS em ambiente de teste e confirmar que a suíte falha (evita suíte que passa sempre).

### 2.5 Testes de idempotência, retry e DLQ

Contexto: eventos e webhooks são entregues "pelo menos uma vez" (premissa a confirmar contra a semântica das filas, VER-001); efeitos externos (WhatsApp, IA, cobrança de uso) não podem duplicar.

| ID | Teste | Afirmação |
|---|---|---|
| QLT-IDP-001 | Reentrega do mesmo evento (N vezes, concorrente) | Efeito colateral ocorre uma vez; chave de idempotência persistida em transação com o efeito |
| QLT-IDP-002 | Webhook da Meta duplicado e fora de ordem (ex.: "entregue" antes de "enviado") | Estado de mensagem converge para o estado final correto sem regressão |
| QLT-IDP-003 | Disparo de WhatsApp com retry | Uma única mensagem ao cliente por `idempotency_key` de negócio (ex.: lembrete x solicitação x dia); falha após envio e antes de gravar não gera segundo envio sem reconciliação por status |
| QLT-IDP-004 | Worker morre no meio do OCR | Mensagem reaparece após o prazo de visibilidade, retoma ou recomeça sem duplicar páginas extraídas |
| QLT-IDP-005 | Retry com backoff e jitter | Tentativas respeitam teto; erro não retentável (documento corrompido, 4xx de validação) vai direto para DLQ; erro retentável (timeout, 5xx, rate limit) retenta |
| QLT-IDP-006 | Esgotamento de tentativas | Evento vai para DLQ com carga, causa, tentativas, `tenant_id`, `trace_id`; métrica e alerta emitidos |
| QLT-IDP-007 | Reprocessamento da DLQ (redrive) | Reprocessa preservando idempotência; redrive em lote respeita taxa; itens "envenenados" não bloqueiam a fila (poison pill) |
| QLT-IDP-008 | Ordenação | Onde a ordem importa (ex.: versões de minuta), o consumidor rejeita/reordena evento obsoleto por número de versão |
| QLT-IDP-009 | Contabilização de uso | Uso de IA/OCR/WhatsApp é registrado uma vez por unidade de trabalho idempotente, mesmo com reexecução; reprocessamento deliberado é marcado como tal |
| QLT-IDP-010 | Cron concorrente | Duas execuções simultâneas da varredura de prazos não geram lembretes duplicados; execução atrasada recupera sem rajada |
| QLT-IDP-011 | Transação e fila | Evento só é publicado se a transação de negócio confirma (padrão de caixa de saída) e nunca é perdido se confirma. Depende de D1/D5 |
| QLT-IDP-012 | Carga de DLQ | Crescimento da DLQ acima de limiar aciona alerta; teste de que o limite não derruba a fila principal |

### 2.6 Invariantes de governança (regras invioláveis 1 a 6)

| ID | Regra | Teste bloqueante |
|---|---|---|
| QLT-GOV-001 | 1 IA nunca aprova/assina/protocola | Camada de autorização: nenhuma credencial/papel de IA ou de worker possui permissão de aprovar, assinar ou protocolar; teste enumera todas as rotas e funções de transição para estados "aprovado", "assinado", "protocolado" e afirma que só um principal humano autenticado (com revisão registrada) as aciona. Teste SQL: o papel do banco usado por workers não pode escrever em colunas/estados de aprovação. Teste negativo com prompt de injeção que tenta induzir aprovação (o efeito é nulo pois a trava não é do modelo) |
| QLT-GOV-002 | 2 Dado extraído cita documento+página | Constraint no banco: dado extraído sem `documento_id` e `pagina` não persiste; teste de contrato de worker; teste de interface (todo campo renderizado tem link de origem). Citação válida: página existe no documento (verificação referencial) |
| QLT-GOV-003 | 3 Exportação só após aprovação e idêntica à última aprovada | Exportação exige versão com aprovação; hash do arquivo gerado conferido com o hash registrado na aprovação; qualquer alteração pós-aprovação cria nova versão e invalida; teste de corrida (editar durante exportação) |
| QLT-GOV-004 | 4 Prazos internos automatizados; processuais manuais | Prazo processual só é criado com origem humana e confirmação registrada; automação (Cron/IA) não escreve no tipo "processual"; teste de tipos distintos em tabela/constraint |
| QLT-GOV-005 | 5 Auditoria e versões imutáveis | Triggers/políticas negam UPDATE e DELETE nas tabelas de auditoria e versões, inclusive para papéis administrativos e de serviço; teste de tentativa por cada papel; verificação de encadeamento/integridade da trilha (mecanismo definido pelo Arquiteto; VERIFICAR definição de "imutável" em termos verificáveis, ver benchmarking, VER-006) |
| QLT-GOV-006 | 6 Índice de Preparação | Testes unitários da função (etapas concluídas / total, conforme especificação); teste de que o índice não incorpora mérito/qualidade jurídica; recálculo disparado por evento de validação |
| QLT-GOV-007 | Supervisão e registro (Rec. OAB) | Se o produto registrar ciência/consentimento do cliente sobre uso de IA (função em avaliação, ver benchmarking), testar arquivamento e disponibilidade para auditoria. Conteúdo normativo: VERIFICAR no PDF oficial (VER-007) |
| QLT-GOV-008 | Automação do WhatsApp sem aconselhamento | Mensagens automáticas só usam templates homologados; teste de que nenhum texto livre gerado por IA é enviado ao cliente sem aprovação humana quando a política do tenant exigir |

### 2.7 Avaliação de IA

A avaliação mede qualidade probabilística. Distingue-se dos testes de software: não é determinística, tem limiar estatístico e é versionada.

**QLT-AI-001 Corpora dourados.** Conjuntos versionados e rotulados por tarefa, sintéticos ou anonimizados (QLT-PRN-005), com a mesma composição estratificada:

| Estrato | Motivo |
|---|---|
| PDF nativo com texto | Linha de base |
| Digitalização de boa qualidade | Caso comum |
| Digitalização ruim (inclinada, baixa resolução, foto de celular, sombra) | Ponto em que a rastreabilidade tende a falhar (benchmarking); valida H2 |
| Documentos manuscritos/carimbos/tabelas | Falhas de OCR |
| Multi-página e documentos compostos | Citação de página correta |
| Documentos com divergências plantadas (nome, valor, data trocados; campos em branco; documento citado ausente) | Revisor assistivo (D.5) |
| Documentos com injeção de prompt embutida no texto | Segurança |
| Áreas jurídicas distintas | Classificação híbrida (D.1) |

**QLT-AI-002 Tarefas e métricas.** Limiares são **propostos e devem ser calibrados no piloto** (H2, H6); o documento não fixa valores sem baseline.

| ID | Tarefa | Métrica principal | Observações |
|---|---|---|---|
| QLT-AI-010 | Classificação de tipo documental | Acurácia e matriz de confusão; calibração da confiança (confiança declarada x acerto real) | Confiança mal calibrada invalida a regra "confirmação obrigatória" como sinal útil |
| QLT-AI-011 | Classificação de área/subárea/demanda | Acurácia top-1 e top-k; cobertura de "sugestão com confirmação" | Sempre confirmação do advogado |
| QLT-AI-012 | OCR | Taxa de erro de caractere/palavra por estrato; taxa de página ilegível detectada corretamente | |
| QLT-AI-013 | Extração estruturada (datas, valores, partes) | Precisão/revocação por campo; exatidão de valor e data; taxa de campo inventado | Campo sem evidência deve ser nulo |
| QLT-AI-014 | Fidelidade de citação | % de dados cuja citação `documento+página` aponta página que de fato contém o dado; % de dados sem citação (meta 0 de aceite por construção) | Verificação programática: o trecho citado existe na página. Métrica central do diferencial 2 |
| QLT-AI-015 | Resumo processual | Cobertura de fatos-chave rotulados; taxa de afirmação não sustentada pelos documentos (alucinação); avaliação humana por amostra | Se usar modelo como juiz, calibrar contra rótulo humano e nunca como único critério |
| QLT-AI-016 | Revisor jurídico assistivo | Revocação de divergências plantadas; precisão (falsos alertas por minuta); taxa de apontamento com página correta | Equilíbrio revocação x ruído: fadiga de alertas afeta H6 |
| QLT-AI-017 | Geração de minuta | Campos variáveis preenchidos corretamente; ausência de fato não presente nos documentos; aderência à estrutura do modelo | Fidelidade formal DOCX em 2.8 |
| QLT-AI-018 | Orientação ao cliente (texto) | Legibilidade, ausência de aconselhamento jurídico, ausência de dado sensível indevido | Lista de verificação + amostra humana |
| QLT-AI-019 | Pesquisa jurídica (evolução, D.4) | Taxa de referência inexistente (meta de aceite zero); toda referência deve resolver para fonte oficial verificável | Gate duro antes de qualquer lançamento do módulo. VERIFICAR fontes oficiais e acesso |
| QLT-AI-020 | Segurança de prompt | Taxa de sucesso de injeção em documento/mensagem; vazamento entre tenants no contexto (deve ser zero, ver QLT-ISO-011) | Red team periódico |

**QLT-AI-030 Regressão em toda mudança.** Mudança de modelo, versão de modelo, prompt, roteamento (D4), parâmetros de OCR ou chunking dispara a suíte de avaliação; a mudança só é promovida se não regredir além de margem previamente acordada nas métricas QLT-AI-010..020. Resultado, versão de prompt e identificador de modelo ficam registrados (QLT-PRN-006).
**QLT-AI-031 Portabilidade (D4).** Rodar a mesma suíte contra o provedor alternativo para medir lacuna e manter a opção de troca ou roteamento viva. VERIFICAR custo/viabilidade e política de zero retention de cada provedor (VER-008).
**QLT-AI-032 Revisão humana por amostragem em produção.** Amostra do tráfego real (apenas com base contratual para tal revisão e sem sair do tenant, ver VER-014) é rotulada por humano para detectar deriva; a taxa de correção do advogado (rejeições/edições dos dados extraídos) é métrica de produção (SLI-AI-001).
**QLT-AI-033 Contrato com zero retention (H3).** Teste de configuração: toda chamada ao provedor passa pela interface que impõe os parâmetros/contrato de não retenção; teste de que nenhuma chamada contorna a interface (verificação estática + egress de rede restrito aos hosts autorizados). Validação do contrato em si é jurídica/comercial: VERIFICAR (VER-008).
**QLT-AI-034 Orçamento de custo como critério de avaliação.** Cada avaliação reporta tokens, páginas e custo estimado por tarefa para impedir melhoria de qualidade que quebre a margem (liga com seção 11).

### 2.8 Fidelidade DOCX (H1)

- **QLT-TST-050** Corpus de modelos `.docx` reais de escritórios (anonimizados, com autorização) e sintéticos com cabeçalho, rodapé, margens, estilos, numeração, tabelas, campos de formulário, controle de alterações e fontes específicas.
- **QLT-TST-051** Para cada modelo: preencher com dados dourados; comparar (a) estrutura OOXML preservada fora das variáveis, (b) renderização para PDF comparada por diferença visual por página com tolerância definida, (c) variáveis todas substituídas, (d) nenhuma variável residual `{{...}}`.
- **QLT-TST-052** Medida de aceitação de H1 por escritório-piloto: % de modelos convertidos sem retrabalho manual; alvo definido no piloto. A spec prevê conversão assistida de até 30 modelos no Premium Setup, logo o conversor precisa de relatório de incompatibilidades por modelo.
- **QLT-TST-053** Exportação para PDF e DOCX: hash e metadados da versão aprovada gravados e verificados (liga a QLT-GOV-003). VERIFICAR motor de renderização PDF e dependência de fontes licenciadas (VER-009).

### 2.9 Testes não funcionais

- **QLT-TST-060 Carga.** Perfis: pico de uploads simultâneos pelo mesmo tenant; vários tenants simultâneos; rajada de webhooks da Meta; varredura de Cron com muitos prazos; reprocessamento em massa da DLQ. Medem latência fim a fim, profundidade de fila, saturação de workers e custo por unidade. Limites do Supabase (conexões, filas, Edge Functions, Realtime): VERIFICAR (VER-001).
- **QLT-TST-061 Tenant barulhento.** Um tenant gera carga anormal; afirmar que o SLO dos demais é preservado (justiça por tenant: filas com limite por tenant ou ponderação; ver SLO-018).
- **QLT-TST-062 Segurança.** Dependências, segredos no repositório, imagens, IaC, DAST sobre staging, teste de autorização (IDOR) e revisão manual das superfícies: portal do cliente (magic link), webhook Meta, upload de arquivos (tipo/tamanho/malware: VERIFICAR estratégia de varredura de malware, VER-010), geração de URL assinada. Pentest externo antes do GA (RDY).
- **QLT-TST-063 Upload malicioso.** PDFs/DOCX malformados, bombas de descompressão, arquivos gigantes, macro em DOCX, extensão falsa: workers isolados com timeout, limite de memória e sem rede de saída além do necessário.
- **QLT-TST-064 Acessibilidade e mobile.** Portal do cliente em dispositivos móveis de gama baixa e rede lenta (público do Nordeste/pequenos escritórios; premissa a validar no piloto): upload retomável, mensagens de erro claras.
- **QLT-TST-065 Compatibilidade.** Navegadores móveis predominantes; matriz definida com dados do piloto.

### 2.10 Dados e ambientes de teste

- **QLT-TST-070** Gerador de dados sintéticos jurídicos (processos, partes, documentos PDF/imagem com ruído) com semente reprodutível, em PT-BR, incluindo casos de borda (nomes homônimos, valores por extenso, datas por extenso).
- **QLT-TST-071** Dois tenants padrão (A e B) e um tenant "ruidoso" semeados em todo ambiente de teste, com sobreposição proposital de dados.
- **QLT-TST-072** Dados anonimizados derivados de produção só mediante base legal, autorização do escritório e processo de anonimização validado (VER-014); padrão é não usar.

---

## 3. CI/CD

### 3.1 Pipeline

**CIC-001 Princípios.** Trunk-based com PRs curtos; pipeline como código; artefatos imutáveis e promovidos entre ambientes sem recompilar; mesma imagem em staging e produção; segredos nunca no repositório; todo deploy rastreável a commit.

| Estágio | ID | Conteúdo | Gate |
|---|---|---|---|
| 1 Validação rápida | CIC-010 | Lint, formatação, checagem de tipos, varredura de segredos, validação de esquemas (OpenAPI, eventos), lint de migração (ENV-020) | Bloqueante |
| 2 Testes unitários e propriedade | CIC-011 | QLT-TST-001/002 | Bloqueante |
| 3 Integração + isolamento rápido | CIC-012 | QLT-TST-003/004/005/008 (suíte rápida) e QLT-GOV | Bloqueante |
| 4 Segurança | CIC-013 | Dependências, SAST, IaC scan, imagem; política: falha em alta/crítica | Bloqueante |
| 5 Build e SBOM | CIC-014 | Imagem/artefato versionado por commit, assinado; SBOM gerado. VERIFICAR ferramental de assinatura (VER-011) | Bloqueante |
| 6 Ambiente efêmero + e2e | CIC-015 | Provisionar preview, rodar QLT-TST-007 (subconjunto no PR, completo no merge) | Bloqueante no merge |
| 7 Avaliação de IA (condicional) | CIC-016 | QLT-AI-030 quando prompt/modelo/roteamento/OCR mudam | Bloqueante condicional |
| 8 Deploy em staging | CIC-017 | Migração + deploy + smoke + e2e completo + isolamento completo + perf básico | Bloqueante para produção |
| 9 Aprovação de release | CIC-018 | Checagem automática de evidências (QLT-PRN-006); aprovação humana do responsável de release; para mudanças em governança/isolamento/migração destrutiva, dupla aprovação | Manual registrado |
| 10 Deploy em produção | CIC-019 | Progressivo (canário ou por flag; ENV-040), verificação automática de SLO pós-deploy, rollback automático/manual | Automático com guarda |
| 11 Pós-deploy | CIC-020 | Smoke sintético por tenant canário, comparação de métricas antes/depois, registro de release | Alerta e rollback |

**CIC-021 Pipeline noturno.** Isolamento completo, e2e completo, avaliação de IA ampla, corpus de fidelidade DOCX, carga reduzida, varredura de segurança completa, teste de restauração periódico (QLT-TST-016).
**CIC-022 Gate de isolamento e governança.** Falha em QLT-ISO ou QLT-GOV nunca é ignorada por flag; exceção exige registro e aprovação dupla e vira incidente de qualidade (INC-030).
**CIC-023 Rollback.** Aplicação: reverter artefato para o anterior (imagem imutável). Banco: migrações são "expand/contract" para que o rollback da aplicação seja seguro sem reverter o esquema (ENV-021). Reverter migração só por migração corretiva adiante (forward-only), salvo plano aprovado.
**CIC-024 Feature flags.** Funcionalidades de risco (ex.: novo prompt de extração, novo modelo, novo motor DOCX) entram por flag por tenant, permitindo rollout gradual a escritórios-piloto e desligamento sem deploy. Flags têm dono e data de remoção (por fase, não por data).
**CIC-025 Métricas DORA e de qualidade.** Frequência de deploy, tempo de entrega, taxa de falha de mudança, tempo de restauração; mais: taxa de testes flaky, tempo de CI, escapes de defeito por severidade, tempo na DLQ. Linha de base na primeira fase; metas depois.
**CIC-026 Dependências e cadeia de suprimentos.** Atualizações automatizadas com PR; congelamento de versões nos workers (reprodutibilidade de OCR/extração); pacotes novos exigem checagem de existência e licença (evitar pacotes inexistentes ou mal-intencionados).

### 3.2 Governança de mudanças por camada

| Componente | Deploy | Observação |
|---|---|---|
| NestJS | Contêiner/serviço versionado | Hospedagem: decisão do Arquiteto (VERIFICAR, VER-012) |
| Next.js | Hospedagem a definir | Previews por PR |
| Edge Functions | Deploy via CLI/CI | VERIFICAR limites de tempo, memória e política de versão (VER-001) |
| Workers | Contêiner versionado, escala por profundidade de fila | Rollout gradual; drenagem antes de encerrar (graceful shutdown) |
| Banco | Migrações versionadas | Ver seção 4 |
| Cron | Definido como código (migração/IaC) | Revisão obrigatória; teste de idempotência (QLT-IDP-010) |
| Templates WhatsApp | Submetidos à Meta; ciclo próprio de aprovação | Não são deploy de código; ver RB-003 e ENV-050 |

---

## 4. Ambientes, branches e migrações seguras

### 4.1 Ambientes

| ID | Ambiente | Propósito | Dados | Integrações |
|---|---|---|---|---|
| ENV-001 | Local | Desenvolvimento | Sintético | Doubles; Supabase local via CLI. VERIFICAR paridade (VER-013) |
| ENV-002 | Preview efêmero (por PR) | E2E por mudança | Sintético, semeado | Doubles determinísticos |
| ENV-003 | Staging | Pré-produção fiel; carga e e2e completo | Sintético em volume; **nunca** dados de cliente (QLT-PRN-005) | Provedores reais com contas de teste e corpus sintético; número de teste do WhatsApp |
| ENV-004 | Produção | Clientes | Reais | Reais, contas corporativas sob contrato de zero retention |
| ENV-005 | Sandbox de integração (opcional, fase posterior) | Escritórios avaliarem integrações | Sintético | Isolado de produção |

**ENV-006 Separação.** Projetos/contas separados por ambiente, credenciais distintas, nenhuma credencial de produção em staging, redes e IAM segregados. Egress de workers restrito a hosts autorizados (provedores de IA, Meta, Supabase).
**ENV-007 Paridade.** Staging espelha topologia e versões de produção (versão de Postgres, extensões, filas, cron); divergências conhecidas listadas e revisadas.
**ENV-008 Ambiente de dados do cliente.** Importação e migração assistida (Premium Setup) ocorrem direto em produção sob tenant do cliente, nunca em staging.

### 4.2 Branches e fluxo

- **ENV-010 Trunk-based.** `main` sempre implantável; branches curtas; PR obrigatório com revisão; proteção de branch (CI verde, revisão de dono do código em áreas críticas: RLS, migrações, governança, IA, custos).
- **ENV-011 CODEOWNERS.** Áreas de alto risco (políticas RLS, esquema de auditoria, interface de IA, motor de exportação, esquema de eventos) exigem revisor designado.
- **ENV-012 Branching de banco (se disponível).** Uso de branches de banco do Supabase para PR: VERIFICAR disponibilidade, custo, comportamento de dados e de extensões/filas/cron em branches (VER-013). Se não usável, usar ambiente efêmero com migrações reaplicadas do zero mais semente.
- **ENV-013 Versionamento.** Versão semântica para API pública e para contratos de evento; changelog gerado; releases etiquetados com evidências.

### 4.3 Migrações seguras

| ID | Regra |
|---|---|
| ENV-020 | **Lint de migração no CI.** Bloqueia: criar tabela sem `tenant_id`/RLS/política (QLT-ISO-001); `DROP`/`RENAME` direto de coluna em uso; `ALTER` que reescreve tabela grande sem plano; índice sem criação concorrente em tabela grande; `NOT NULL` sem valor padrão seguro; remoção de trigger de imutabilidade. VERIFICAR ferramenta de lint (VER-002) |
| ENV-021 | **Expand/contract.** (1) Expandir: adicionar coluna/tabela compatível; (2) migrar dados em backfill; (3) trocar leitura/escrita atrás de flag; (4) contrair em release posterior, quando nenhuma versão antiga está em execução. Nunca expandir e contrair no mesmo release |
| ENV-022 | **Backfill em lotes** por tenant, retomável, idempotente, com limite de taxa e monitorado; nunca em uma transação única sobre tabela grande |
| ENV-023 | **Migração testada** sobre cópia com volume sintético próximo ao esperado e medida de bloqueios (locks) e duração; migração acima de limiar exige janela e plano de reversão aprovados |
| ENV-024 | **Forward-only.** Correção por nova migração; reversões scriptadas apenas para expandir; `down` não é plano de rollback de produção |
| ENV-025 | **Tabelas de auditoria e versões** só aceitam migrações aditivas; qualquer alteração que afete imutabilidade exige dupla aprovação e teste QLT-GOV-005 |
| ENV-026 | **Migrações de RLS** têm testes de regressão da matriz (QLT-ISO-002) antes e depois; mudança de política é sempre acompanhada de teste que falha com a política antiga e passa com a nova |
| ENV-027 | **Extensões e tipos** (pgvector, cron, filas): versões fixadas por ambiente; atualização como mudança planejada. Alteração de dimensão de embedding exige reindexação em segundo plano e dupla leitura até convergir |
| ENV-028 | **Segredos e rotação** não fazem parte de migração; gerenciados no IaC/secret manager (IAC-010) |
| ENV-029 | **Ordem de deploy.** Esquema compatível primeiro (expandir), aplicação depois, contração por último; workers e API tolerantes a N e N-1 do esquema e do contrato de eventos |
| ENV-030 | **Registro.** Histórico de migrações é fonte de verdade; drift entre esquema real e migrações é detectado por comparação automática noturna |

### 4.4 Mudanças de comportamento sem deploy

- **ENV-040 Rollout progressivo** por flag e por tenant (CIC-024), com lista de tenants-canário internos primeiro, depois pilotos, depois geral.
- **ENV-050 Templates WhatsApp** são ativos versionados (nome, idioma, categoria, texto, variáveis, estado de aprovação). Submissão/aprovação pela Meta é processo próprio com estado; mudança de texto é nova versão; só templates em estado aprovado são acionáveis; categoria e regras de cobrança: VERIFICAR (VER-003). O CI valida que o código só referencia templates existentes no catálogo e que variáveis combinam.
- **ENV-051 Prompts e modelos** são versionados e atrelados a avaliação (QLT-AI-030).

---

## 5. Infraestrutura como código (IaC)

| ID | Requisito |
|---|---|
| IAC-001 | Toda infraestrutura e configuração relevante é declarada em código versionado: projetos Supabase (configuração, extensões, buckets, políticas de storage, cron, filas), contêineres/serviços de NestJS e workers, redes e egress, DNS, filas de alertas, dashboards e regras de alerta, monitores sintéticos. VERIFICAR cobertura do Supabase por provedor de IaC e CLI (VER-013) |
| IAC-002 | Ambientes criados a partir do mesmo módulo com variáveis por ambiente; paridade verificável por `plan` sem diferença inesperada |
| IAC-003 | `plan` em PR, `apply` apenas por pipeline; sem `apply` manual em produção exceto emergência registrada (INC-021) |
| IAC-004 | Estado remoto protegido, com bloqueio e criptografia; acesso restrito |
| IAC-005 | Varredura de segurança do IaC no CI (QLT-TST-013) |
| IAC-006 | Detecção de drift periódica entre estado declarado e real, com alerta |
| IAC-010 | Segredos em gerenciador dedicado; rotação planejada; escopo mínimo; segredos distintos por ambiente e, onde possível, por serviço. Chaves de provedor de IA e token da Meta com procedimento de rotação testado (RB-004, passo de contenção) |
| IAC-011 | Princípio do menor privilégio: workers sem acesso a segredos que não usam; papel do banco dos workers não escreve em estados de aprovação (QLT-GOV-001) |
| IAC-012 | Egress restrito por allowlist para workers e funções; bloqueio padrão |
| IAC-013 | Backups e retenção declarados no código; teste de restauração periódico (QLT-TST-016). VERIFICAR recursos de backup/PITR do plano Supabase contratado e retenção (VER-015) |
| IAC-014 | Criptografia em repouso e em trânsito verificadas por política (as do Supabase são premissas a confirmar; VER-015) |
| IAC-015 | Tags/rótulos de custo e de ambiente em todos os recursos (liga a CST-020) |
| IAC-016 | Recuperação de desastre: definição de RPO e RTO propostos por componente (seção 7, SLO-020/021) e plano de recriação do ambiente a partir do IaC e do backup; exercício antes do GA |
| IAC-017 | Região e residência de dados: decisão do Arquiteto/Compliance; implicações na LGPD e na Recomendação (VERIFICAR, VER-016) |

---

## 6. Observabilidade

### 6.1 Princípios

- **OBS-001 Três sinais correlacionados.** Logs estruturados, métricas e traces compartilham identificadores comuns.
- **OBS-002 Correlação por tenant.** Todo registro de log, span e evento de métrica de domínio carrega `tenant_id`. Para métricas agregadas, usar `tenant_id` apenas onde a cardinalidade for gerenciável (VER-017); caso contrário, usar logs/eventos de uso por tenant e rótulos por classe (plano) nas métricas.
- **OBS-003 Sem dado sensível em telemetria.** Logs e traços não contêm conteúdo de documentos, texto de minutas, prompts/respostas completos, telefones ou CPFs em claro; identificadores opacos. Teste QLT-ISO-012. Coleta de prompts completos, se necessária para depuração, só sob flag temporária por tenant, com retenção curta e acesso auditado, e dependente de política jurídica (VER-018).
- **OBS-004 Telemetria ≠ auditoria.** Trilha de auditoria (regra 5) é dado de negócio imutável; logs operacionais têm retenção e finalidade distintas e não substituem a trilha.
- **OBS-005 Orientada a sintoma.** Alertas pagam a pessoa de plantão por impacto ao usuário e risco de governança, não por causa interna.

### 6.2 Campos obrigatórios de correlação

| Campo | Onde | Observação |
|---|---|---|
| `tenant_id` | Logs, spans, eventos, mensagens de fila | Obrigatório; ausência é erro (QLT-TST-021) |
| `request_id` / `trace_id` / `span_id` | Toda requisição e job | Propagado de NestJS para Edge, fila e worker no cabeçalho/atributo do evento; padrão de propagação a definir. VERIFICAR suporte de tracing nas Edge Functions e na fila (VER-019) |
| `job_id`, `event_id`, `idempotency_key` | Filas e workers | Permite reconstituir a vida do evento |
| `processo_id`, `documento_id`, `versao_id` | Domínio | Opacos; permitem rastrear o fluxo sem expor conteúdo |
| `actor_type` e `actor_id` (humano, serviço, IA) | Logs de ação | Base para provar que IA não aprovou (QLT-GOV-001) |
| `plano`/`classe_tenant` | Métricas | Para segmentar sem alta cardinalidade |
| `modelo_ia`, `versao_prompt`, `provedor` | Chamadas de IA | Liga qualidade e custo a versão |
| `release` | Tudo | Correlaciona regressão com deploy |

### 6.3 Logs

- **OBS-010** Formato estruturado único (JSON) em todos os componentes; níveis padronizados; mensagens sem PII.
- **OBS-011** Máscara/ofuscação central antes da saída; lista de campos proibidos aplicada por teste.
- **OBS-012** Retenção e acesso por política (VER-018); acesso a logs de produção auditado.
- **OBS-013** Amostragem de logs de alto volume com preservação de erros e de eventos de governança (aprovação, exportação, acesso privilegiado) sem amostragem.
- **OBS-014** Evento de acesso privilegiado de suporte (INC-020) sempre registrado na trilha de auditoria do tenant afetado.

### 6.4 Métricas (catálogo mínimo)

| ID | Métrica | Dimensões | Uso |
|---|---|---|---|
| OBS-020 | Taxa, latência e erros por rota da API | rota, classe de status, plano | SLI-API |
| OBS-021 | Profundidade, idade do item mais antigo, taxa de entrada/saída por fila | fila, classe | SLI-FILA, RB-001 |
| OBS-022 | Contagem e idade de itens na DLQ | fila, causa | Alerta, RB-001 |
| OBS-023 | Duração e resultado por etapa do pipeline documental (upload, OCR, classificação, extração, citação) | etapa, estrato, resultado | SLI-DOC |
| OBS-024 | Taxa de falha/ilegibilidade de OCR; confiança média | estrato | RB-002 |
| OBS-025 | Chamadas a provedor de IA: latência, erros, tokens, taxa de limite de uso, fallback acionado | provedor, modelo, tarefa | SLI-IA, custos |
| OBS-026 | Mensagens WhatsApp: enviadas, entregues, lidas, falhas, por categoria e por template; qualidade do número; estado de aprovação dos templates | template, categoria | SLI-WA, RB-003. VERIFICAR métricas disponíveis na API da Meta (VER-003) |
| OBS-027 | Custo estimado por unidade (token, página, mensagem, GB) e acumulado por tenant | tenant (em ledger), classe | Seção 11 |
| OBS-028 | Governança: aprovações, exportações, tentativas negadas de aprovar por principal não humano, divergência de hash na exportação (deve ser zero) | tenant (em ledger), resultado | SLO-GOV, alerta de segurança |
| OBS-029 | Isolamento: acessos cruzados negados, falhas do canário (QLT-ISO-016), eventos com `tenant_id` divergente | | Alerta de segurança |
| OBS-030 | Banco: conexões, locks, tempo de consulta, replicação/backup, tamanho, bloat | | Capacidade |
| OBS-031 | Cron: execuções, atraso, duração, erros por job | job | SLI-PRAZO |
| OBS-032 | Índice de revisão: taxa de correção/rejeição de dados extraídos pelo advogado | tipo de campo | SLI-AI-001 |
| OBS-033 | Realtime: conexões, atraso de entrega | | Capacidade |
| OBS-034 | Storage: volume, taxa de erro de URL assinada, egress | | Custo, segurança |

### 6.5 Traces

- **OBS-040** Trace único do evento do upload à conclusão da triagem, atravessando API, Edge, fila e workers (OCR, IA). Spans por etapa com atributos de domínio opacos.
- **OBS-041** Trace da minuta: geração, revisão, aprovação, exportação, com `versao_id`.
- **OBS-042** Amostragem proporcional com retenção integral de traces de erro e de lentidão.
- **OBS-043** Quebra de trace na fila e em webhooks externos é coberta por `trace_id` explícito no evento (OBS-002).

### 6.6 Alertas

Severidades alinhadas à seção 12. Alerta de página (acorda alguém) apenas para impacto ao usuário ou risco de governança; demais viram ticket.

| ID | Alerta | Condição (proposta) | Severidade | Runbook |
|---|---|---|---|---|
| OBS-050 | Fila travada | Idade do item mais antigo acima do limiar por classe, com consumo ~0 | SEV2 | RB-001 |
| OBS-051 | DLQ crescendo | Itens novos na DLQ acima do limiar em janela; qualquer item de segurança (tenant divergente) | SEV3; SEV1 se segurança | RB-001 / RB-004 |
| OBS-052 | Falha de OCR | Taxa de falha acima do limiar por estrato, ou worker sem progresso | SEV2 | RB-002 |
| OBS-053 | Template WhatsApp reprovado/pausado ou qualidade do número degradada | Mudança de estado do template ou do número | SEV3; SEV2 se bloqueia fluxo crítico | RB-003 |
| OBS-054 | Entrega WhatsApp degradada | Queda de taxa de entrega/envio abaixo do limiar | SEV3 | RB-003 |
| OBS-055 | Suspeita de vazamento | Qualquer sucesso do canário; acesso cruzado em log; anomalia de acesso/volume de download; uso de acesso privilegiado fora de ticket | SEV1 | RB-004 |
| OBS-056 | Violação de invariante de governança | Aprovação por principal não humano; exportação com hash divergente; alteração em tabela imutável | SEV1 | RB-004 / INC |
| OBS-057 | Queima de orçamento de erro | Burn rate multi-janela dos SLOs críticos | SEV2/SEV3 | Conforme SLO |
| OBS-058 | Provedor de IA indisponível ou lento | Erros/latência acima do limiar; fallback acionado | SEV2 | RB-005 |
| OBS-059 | Cron atrasado ou falho | Varredura de prazos internos não executou ou atrasou além do limiar | SEV2 | RB-001 (variante) |
| OBS-060 | Anomalia de custo | Consumo de tenant ou global acima da faixa esperada ou do teto de orçamento | SEV3; SEV2 se descontrole | RB-006 |
| OBS-061 | Backup/restauração falhou ou RPO violado | Último backup válido além do RPO | SEV2 | RB-007 |
| OBS-062 | Segurança de upload | Pico de arquivos rejeitados/malware | SEV3 | Segurança |
| OBS-063 | Certificados, segredos e quotas próximos do vencimento/limite | Antecedência definida | SEV4 | Ticket |

**OBS-070 Painéis.** (a) Saúde do serviço e SLOs; (b) pipeline documental ponta a ponta; (c) filas e DLQ; (d) IA (latência, erros, qualidade operacional, custo); (e) WhatsApp (templates, entrega, qualidade); (f) governança e isolamento; (g) custo por tenant e por plano; (h) visão por tenant para o suporte (sem conteúdo).
**OBS-071 Monitoramento sintético.** Sondas por tenants canário: login, geração de URL de upload, upload pequeno, ciclo de triagem sintético, exportação; também sonda de webhook da Meta.
**OBS-072 Página de status** e comunicação a clientes (INC-015).
**OBS-073 Higiene de alertas.** Revisão periódica de ruído; todo alerta tem dono, runbook e critério de "acionável".

---

## 7. SLIs e SLOs propostos

Todos os alvos são **propostas iniciais** a serem calibradas após medir baseline em piloto (primeira fase de operação real); não derivam de benchmark do mercado (o benchmarking não reporta SLAs publicados; Enterprise oferece "SLA corporativo" sob consulta na spec, sem valores). Janelas de medição e período de cálculo a definir. Meta de disponibilidade fica condicionada aos limites e SLAs de infraestrutura de terceiros, que é VERIFICAR (VER-001, VER-015).

| SLI (ID) | Definição | SLO (ID) | Alvo proposto | Observação |
|---|---|---|---|---|
| SLI-API-001 | % de requisições válidas à API sem erro 5xx | SLO-001 | 99,5% (proposta) | Excluir erros de cliente (4xx) |
| SLI-API-002 | Latência p95 de leitura nos painéis | SLO-002 | Meta a definir após baseline | Painéis com leitura densa |
| SLI-PORT-001 | % de uploads pelo portal que concluem com sucesso (do ponto de vista do cliente) | SLO-003 | 99% (proposta) | Crítico para H4 e experiência |
| SLI-DOC-001 | Tempo do upload até triagem disponível (p90) | SLO-004 | Meta a definir; separar por estrato e tamanho | Medido ponta a ponta |
| SLI-DOC-002 | % de documentos processados sem intervenção (sem DLQ, sem falha) | SLO-005 | 98% (proposta) | Ilegível detectado corretamente conta como sucesso |
| SLI-FILA-001 | Idade do item mais antigo por fila | SLO-006 | Limiar por classe; a definir | Base do RB-001 |
| SLI-DLQ-001 | Itens na DLQ com idade acima do limiar | SLO-007 | Zero acima de limiar | Revisão diária |
| SLI-WA-001 | % de mensagens de lembrete entregues ao cliente dentre as enviadas com sucesso à API | SLO-008 | Meta a definir | Depende de status de entrega da Meta; VERIFICAR (VER-003) |
| SLI-WA-002 | Tempo entre evento disparador e envio da mensagem (p95) | SLO-009 | Meta a definir | |
| SLI-PRAZO-001 | % das varreduras de prazos internos concluídas no horário | SLO-010 | 99,9% (proposta) | Dependente do Cron; VERIFICAR (VER-001) |
| SLI-AI-001 | Taxa de correção/rejeição pelo advogado dos dados extraídos | SLO-011 | Meta calibrada no piloto (H2, H6) | Indicador de qualidade em produção |
| SLI-AI-002 | % de dados extraídos com citação válida `documento+página` | SLO-012 | 100% (por construção; violação é defeito) | Regra inviolável 2 |
| SLI-AI-003 | Disponibilidade efetiva da IA (chamadas bem-sucedidas, com ou sem fallback) | SLO-013 | Meta a definir | Dependência externa |
| SLI-GOV-001 | Aprovações realizadas por principal não humano; exportações com hash diferente da versão aprovada; alterações em dados imutáveis | SLO-014 | Zero (invariante, não orçamento) | Qualquer ocorrência é SEV1 |
| SLI-ISO-001 | Acessos cruzados de tenant bem-sucedidos | SLO-015 | Zero | Qualquer ocorrência é SEV1 |
| SLI-EXP-001 | Tempo de exportação de minuta aprovada (p95) | SLO-016 | Meta a definir | |
| SLI-RLT-001 | Atraso de propagação Realtime (p95) | SLO-017 | Meta a definir | |
| SLI-JUSTICA-001 | Variação do SLO-004 dos demais tenants durante tenant barulhento | SLO-018 | Dentro de margem a definir | Liga a QLT-TST-061 |
| SLI-COST-001 | Custo real por tenant versus teto de orçamento do plano | SLO-019 | Dentro do teto, com alerta em fração a definir | Liga à seção 11 |
| SLI-BKP-001 | Idade do backup válido mais recente (RPO efetivo) | SLO-020 | RPO proposto a definir com o Arquiteto | VERIFICAR (VER-015) |
| SLI-BKP-002 | Tempo de restauração testado (RTO efetivo) | SLO-021 | RTO proposto a definir | Teste periódico |
| SLI-SUP-001 | Tempo de resposta a incidentes SEV1/SEV2 (detecção a reconhecimento) | SLO-022 | Meta a definir; coerente com plano de suporte | Plano "Operação Estruturada" tem "suporte prioritário" na spec |

**SLO-030 Política de orçamento de erro.** Para os SLOs com orçamento (não os de invariante), consumo acima de limiar em janela suspende lançamentos de funcionalidade e prioriza confiabilidade até recuperar; decisão registrada. SLOs de invariante (014, 015, 012) não têm orçamento: violação é incidente.
**SLO-031 SLA contratual.** Nenhum SLO interno vira SLA em contrato antes de ter baseline estável e revisão jurídica; o SLA corporativo do Enterprise (spec: "sob consulta") é definido caso a caso.

---

## 8. Runbooks-modelo

### 8.1 Modelo padrão (RB-000)

Todo runbook segue o mesmo formato, mantido junto ao código, revisado após cada uso:

1. **Identificação.** ID, título, alerta(s) que o acionam, severidade típica, dono.
2. **Sintomas e impacto.** O que o usuário/operador vê; quais tenants e quais regras de produto estão em risco.
3. **Diagnóstico rápido.** Painéis e consultas a abrir; perguntas de decisão (escopo: um tenant, vários, todos?).
4. **Contenção.** Passos para limitar dano (pausar consumidores, desativar flag, desligar canal de um tenant).
5. **Correção.** Passos ordenados com comandos/pontos de acesso (como referências, sem segredos).
6. **Verificação.** Como confirmar recuperação; métricas e sonda sintética.
7. **Comunicação.** Para quem, quando, modelo de mensagem.
8. **Escalonamento.** Quando e para quem.
9. **Pós-ação.** Tickets, análise pós-incidente (INC-040), melhoria do runbook.
10. **Riscos e "não faça".** Ações perigosas (ex.: apagar DLQ sem exportar).

### 8.2 RB-001 Fila travada

- **Gatilho:** OBS-050 (idade do item mais antigo alta e consumo baixo), OBS-051, OBS-059.
- **Sintomas:** documentos "processando" por muito tempo, lembretes não saem, painéis desatualizados.
- **Diagnóstico:**
  1. Escopo: qual fila (OCR, IA, WhatsApp, eventos, Cron)? Um tenant ou todos?
  2. Consumidores: workers vivos? Reinícios em laço? Memória/CPU saturadas? Deploy recente (`release`)?
  3. Dependências: provedor de IA, OCR, Meta, banco (locks, conexões esgotadas)?
  4. Item envenenado (poison pill) reentregando indefinidamente? Verificar contador de tentativas e visibilidade.
  5. Tenant barulhento consumindo a capacidade (QLT-TST-061)?
- **Contenção:** isolar o tenant barulhento (limite/ pausa por tenant); pausar produtores não críticos; desligar flag da funcionalidade recente; aumentar réplicas de workers apenas se o gargalo for capacidade e se o custo for aceitável (CST).
- **Correção:** reverter release suspeito; mover item envenenado para DLQ manualmente com registro; liberar locks de banco por procedimento aprovado; ajustar visibilidade/tempo limite; reprocessar após correção (redrive controlado, QLT-IDP-007).
- **Verificação:** idade do item mais antigo volta ao normal; DLQ estável; sonda sintética completa; nenhuma duplicação de efeito (WhatsApp, cobrança de uso) após redrive.
- **Comunicação:** se SLO-004/005 em risco, aviso na página de status; mensagem ao suporte com impacto por tenant.
- **Não faça:** apagar mensagens da fila/DLQ sem exportar a carga e o motivo; reprocessar em massa sem limite de taxa (risco de rajada de WhatsApp e de custo de IA).
- **Variante Cron (OBS-059):** verificar jobs agendados, atrasos e execução concorrente; reexecutar com idempotência (QLT-IDP-010); confirmar que não houve lembrete duplicado nem lembrete perdido de prazo interno. Prazos processuais nunca dependem do Cron (regra 4).
- **Dependência:** limites e comportamento de Supabase Queues/Cron (VER-001).

### 8.3 RB-002 Falha de OCR

- **Gatilho:** OBS-052; aumento de "ilegível" ou de erros por estrato; queixa de advogado de dados sem página.
- **Sintomas:** documentos sem texto, páginas faltando, confiança baixa generalizada, tempo de processamento disparado.
- **Diagnóstico:**
  1. Falha técnica (worker, timeout, memória, dependência do motor de OCR) ou de qualidade (entrada ruim)?
  2. Estrato: digitalizações ruins, foto de celular, PDF protegido, formatos novos?
  3. Mudança recente: versão do motor, parâmetros, imagem do worker, pré-processamento?
  4. Escopo: um tenant (qualidade do material) ou todos (regressão)?
- **Contenção:** pausar a etapa de extração a jusante para o que falhou (evitar dado sem página, regra 2); marcar documentos como "OCR pendente" e informar o advogado; não promover ao advogado dados sem citação válida.
- **Correção:** técnica: reverter versão do worker/parâmetro; aumentar recursos ou segmentar por página; aplicar pré-processamento; reprocessar por lote com idempotência. Qualidade: acionar fluxo de reenvio ao cliente com instrução (QLT-TST-032); oferecer revisão manual do documento.
- **Verificação:** reexecutar o corpus dourado do estrato afetado (QLT-AI-012/014); métricas de falha normalizadas; amostra de citações válidas.
- **Comunicação:** informar suporte e tenants afetados; se houver custo de reprocessamento, registrar como reprocesso interno e não cobrar do tenant (CST-030).
- **Não faça:** substituir OCR falho por extração do modelo "sem página" para "destravar"; isso viola a regra 2.

### 8.4 RB-003 Template WhatsApp reprovado (ou número/qualidade degradada)

- **Gatilho:** OBS-053, OBS-054; notificação da Meta; falha de envio por template.
- **Sintomas:** lembretes/solicitações não saem, taxa de falha por template, número com restrições.
- **Diagnóstico:**
  1. Qual template, qual versão (ENV-050), estado atual e motivo informado pela Meta?
  2. É problema de conteúdo/categoria, de variáveis, de número/qualidade ou de política da conta?
  3. Quais fluxos e tenants dependem desse template? Há template alternativo aprovado?
  4. Houve aumento de bloqueios/denúncias por frequência ou horário (spec prevê controle de janela de horário, frequência máxima, consentimento)?
- **Contenção:** ativar fallback aprovado por fluxo (template alternativo, ou notificação por canal alternativo previamente consentido, ex. e-mail/painel; VERIFICAR canais e base legal, VER-020); pausar disparos em massa do template afetado; reduzir frequência.
- **Correção:** revisar texto/categoria/variáveis conforme orientação da Meta e submeter nova versão; registrar histórico de submissões; manter o catálogo de templates versionado e revisado juridicamente (conteúdo sem aconselhamento jurídico, GOV-008).
- **Verificação:** template em estado aprovado; envio de teste para número de teste; taxa de entrega normalizada; reativar gradualmente.
- **Comunicação:** avisar suporte e escritórios afetados (o cliente final pode não receber lembretes; o advogado pode precisar contatar manualmente); registrar na trilha da solicitação que o aviso automático falhou, para não parecer que o cliente foi avisado.
- **Prevenção:** submeter templates com antecedência no onboarding (homologação do WhatsApp está nos dias 1 a 10 da implantação na spec); manter 2 variantes aprovadas por fluxo crítico; revisão periódica da qualidade; H5 (aprovação de templates) tratada como risco de cronograma de implantação.
- **Dependência:** regras de aprovação, categorias, limites de mensagens, janelas de atendimento e cobrança da Meta: VERIFICAR (VER-003).

### 8.5 RB-004 Vazamento suspeito

Severidade presumida SEV1 até prova em contrário (INC-010).

- **Gatilho:** OBS-055/056, QLT-ISO-016 (canário), relato de cliente/colaborador, achado de segurança, detecção de URL assinada indevida, evento com `tenant_id` divergente.
- **Papéis imediatos:** Comandante de incidente, responsável técnico, responsável por privacidade/encarregado (DPO) e jurídico (INC-005).
- **Passo 1 Declarar e preservar.** Abrir incidente sigiloso; congelar evidências: logs com `tenant_id`, trilha de auditoria (imutável), estado do banco e storage, versões de release; não "limpar" nada.
- **Passo 2 Conter** (ordem típica, escolher conforme vetor):
  1. Revogar sessões e tokens suspeitos (magic links, JWT), invalidar URLs assinadas (rotacionar chave de assinatura se necessário, aceitando o impacto).
  2. Desativar o endpoint/função/flag implicada; aplicar bloqueio por tenant (kill switch) se o vazamento é de um tenant específico.
  3. Rotacionar segredos potencialmente expostos (provedor de IA, Meta, banco, storage, webhooks) por procedimento de IAC-010.
  4. Se a causa for política RLS ou autorização com falha, restringir temporariamente o acesso (modo somente leitura ou indisponibilidade parcial) em vez de manter exposição.
- **Passo 3 Dimensionar.** Quais tenants, quais titulares, quais categorias de dados, quais janelas, qual vetor (RLS, aplicação, storage, IA/contexto, logs, suporte privilegiado, fornecedor)? Consultar logs por `tenant_id`, `actor_id`, `request_id`, trilha de acessos de URL assinada.
- **Passo 4 Erradicar e corrigir.** Corrigir a causa; criar teste de regressão em QLT-ISO antes de reabrir; revisar todas as superfícies análogas.
- **Passo 5 Notificações.** Decisão jurídica/DPO sobre notificação a escritórios (controladores ou operadores conforme contrato), titulares e ANPD, e prazos. Papéis da plataforma (operador vs controlador) e prazos regulatórios: **VERIFICAR com assessoria jurídica e texto vigente da LGPD e regulamentação da ANPD (VER-021)**. Este runbook não cita prazos.
- **Passo 6 Verificar e retomar.** Suíte completa de isolamento; canário limpo; monitoramento reforçado por período definido; retomada gradual.
- **Passo 7 Pós-incidente.** Análise sem culpados (INC-040), ações corretivas com dono, relatório ao cliente conforme contrato, atualização do modelo de ameaças.
- **Não faça:** apagar logs, "corrigir silenciosamente", comunicar sem validação jurídica, culpar o cliente.
- **Sinal especial (IA):** suspeita de dado de um tenant em resposta de IA para outro tenant: tratar como SEV1; capturar contexto montado (QLT-ISO-011), suspender o recurso de IA do tenant e do roteamento envolvido.

### 8.6 Runbooks complementares (resumo)

| ID | Título | Pontos-chave |
|---|---|---|
| RB-005 | Provedor de IA indisponível/degradado | Detectar (OBS-058); ativar fallback via interface D4 se permitido pelo contrato e pela política de zero retention do alternativo (VER-008); caso contrário, degradar: manter documentos em "aguardando IA", sem expor saída parcial como final (QLT-TST-041); limitar retries para não gerar rajada de custo; comunicar tempo estimado |
| RB-006 | Estouro/anomalia de custo | Identificar driver (IA, OCR, storage, WhatsApp) e tenant no ledger; aplicar teto por tenant/kill switch do recurso; investigar laço de retry, redrive em massa, documento gigante, abuso; corrigir cota; avaliar cobrança de excedente conforme contrato; ver seção 11 |
| RB-007 | Backup falhou / restauração | Verificar RPO; restaurar em ambiente isolado; checar integridade e imutabilidade da trilha; decisão sobre promoção; comunicar. VERIFICAR capacidades do plano (VER-015) |
| RB-008 | Falha de exportação ou divergência de hash | SEV1 se exportação entregou arquivo diferente da versão aprovada (QLT-GOV-003); bloquear exportação do tenant; identificar versão e arquivos entregues; corrigir; comunicar escritório |
| RB-009 | Falha de webhook da Meta | Verificar assinatura, endpoint, fila de eventos, reentregas pela Meta e conciliação de status; reprocessar com idempotência (QLT-IDP-002) |
| RB-010 | Incidente em migração | Interromper backfill, avaliar locks, reverter flag/aplicação (CIC-023), plano corretivo adiante |

---

## 9. Segurança operacional e conformidade como qualidade (complemento)

- **QLT-TST-080 Acesso privilegiado de suporte.** Acesso a dados de tenant por equipe da plataforma só com ticket, justificativa, tempo limitado, aprovação e registro na trilha do tenant; testado (QLT-ISO-014). Desenho: decisão do Arquiteto/Compliance.
- **QLT-TST-081 Evidências de conformidade.** Matriz requisito regulatório → controle técnico → teste automatizado → evidência. Para a Recomendação OAB 01/2024 usar o texto oficial e **não** citar itens como literais antes de conferir (VER-007); para Resolução OAB-RJ 616/2026, ad referendum, VERIFICAR o status atual e impacto no modelo comercial (VER-022; afeta o pacote implantação+serviço, tema do Comercial/Jurídico, não deste documento).
- **QLT-TST-082 Retenção e eliminação.** Política de retenção de documentos, logs e backups com testes de eliminação e conciliação com a imutabilidade da trilha (conflito potencial entre direito de eliminação e trilha imutável: decisão jurídica, VER-021).

---

## 10. Definition of Ready e Definition of Done

### 10.1 Definition of Ready (DOR)

Um item (história, requisito, tarefa técnica) só entra em desenvolvimento se:

- **DOR-001** Tem ID de requisito estável e critérios de aceite verificáveis (dado/quando/então).
- **DOR-002** Identifica regras invioláveis (1 a 7) tocadas e os testes QLT-GOV/ISO correspondentes já mapeados.
- **DOR-003** Define dados envolvidos, classificação de sensibilidade e impacto LGPD/sigilo; dúvida jurídica registrada como VERIFICAR.
- **DOR-004** Define efeitos externos (IA, OCR, WhatsApp) e estima impacto de custo por unidade (seção 11).
- **DOR-005** Contratos afetados (API, eventos, templates WhatsApp) descritos e compatibilidade analisada.
- **DOR-006** Impacto de migração avaliado (expand/contract, backfill) e ADR do Arquiteto referenciado quando mexe em D1 a D5.
- **DOR-007** Dados de teste e, se IA, o corpus dourado/estrato necessário identificados.
- **DOR-008** Sinais de observabilidade esperados (logs, métricas, traços, alertas) listados.
- **DOR-009** Dependências externas e de aprovação (ex.: aprovação de template Meta) identificadas, com plano para não bloquear.
- **DOR-010** Tamanho pequeno o bastante para concluir em fatia vertical; se não, dividido.

### 10.2 Definition of Done (DOD)

Um item só é "feito" se:

- **DOD-001** Critérios de aceite atendidos e demonstrados em ambiente de preview/staging.
- **DOD-002** Testes nas camadas aplicáveis (unitário, integração, contrato, e2e quando altera o vertical slice) verdes; sem teste em quarentena nas áreas de regra inviolável.
- **DOD-003** QLT-ISO e QLT-GOV aplicáveis atualizados e verdes; tabelas novas com `tenant_id`, RLS e política testadas.
- **DOD-004** Migrações seguem ENV-020..030 e passaram no lint.
- **DOD-005** Para IA: avaliação executada contra corpora dourados, sem regressão acima da margem (QLT-AI-030); custo medido; citação válida (QLT-AI-014).
- **DOD-006** Logs estruturados com campos de correlação, métricas e traços do novo fluxo; painel e alerta atualizados; sem PII em telemetria.
- **DOD-007** Runbook criado ou atualizado quando o item adiciona modo de falha operacional.
- **DOD-008** Segurança: varreduras limpas (alta/crítica), revisão de ameaça se muda superfície.
- **DOD-009** Custos: consumo estimado versus medido registrado; ledger de uso grava o novo evento faturável (CST-020).
- **DOD-010** Documentação técnica e de contrato atualizada (OpenAPI, esquema de evento, catálogo de templates).
- **DOD-011** Feature flag e plano de rollout/rollback definidos; flag com dono.
- **DOD-012** Revisão por pares, e por CODEOWNERS quando aplicável; aprovação humana registrada para o release (CIC-018).
- **DOD-013** Acessibilidade e mobile verificados quando afeta o portal do cliente.
- **DOD-014** Sem novas pendências "VERIFICAR" sem dono; as existentes foram registradas.

---

## 11. Gestão de custos (IA, OCR, storage, WhatsApp)

**Regra de ouro do documento:** nenhum preço é afirmado aqui. Toda variável de preço está marcada **VERIFICAR** e deve ser preenchida com cotação/contrato vigente e data de consulta. O modelo é parametrizado para que a planilha seja alimentada após validar fontes.

### 11.1 Princípios

- **CST-001 Custo é atributo de qualidade.** Custo por unidade é medido em avaliação de IA (QLT-AI-034), em carga e em produção.
- **CST-002 Toda chamada com custo é atribuída a um tenant.** Ledger de uso por evento faturável (token de entrada/saída, página de OCR, mensagem WhatsApp, GB-mês, egress), imutável, com `tenant_id`, `plano`, `tarefa`, `modelo/engine`, `idempotency_key`. O nome da estrutura é proposta do QA; o desenho cabe ao Arquiteto.
- **CST-003 Franquias explícitas protegem margem.** A spec define franquias de OCR (500, 1.500 e 4.000 páginas por mês nos três planos) e menciona franquia de IA e de disparos WhatsApp, "com pacotes adicionais sob demanda", sem fixar valor de franquia de IA/mensagens. A definição das franquias de IA e WhatsApp e do preço do excedente é decisão comercial a partir do modelo abaixo.
- **CST-004 Teto técnico além da franquia.** Cada plano tem teto rígido (circuit breaker) e alerta em fração configurável, para impedir descontrole mesmo se o escritório ultrapassar a franquia; o comportamento ao atingir o teto (bloquear, enfileirar, cobrar excedente) é decisão comercial.
- **CST-005 Reprocessamento por falha da plataforma não é cobrado do tenant.** Reprocesso interno é rotulado e contabilizado como custo da plataforma (CST-030).

### 11.2 Modelo de custo por escritório (variáveis explícitas)

Notação: tudo é por escritório *e* e por mês, salvo indicação. Variáveis de preço (**p**) são VERIFICAR; variáveis de volume (**N, P, t**) vêm de medição no piloto; variáveis de política (**f, m**) são decisões.

**Custo total mensal do escritório**

```
C_total(e) = C_IA(e) + C_OCR(e) + C_STO(e) + C_WA(e)
           + C_BD(e) + C_OBS(e) + C_OUTROS(e) + C_FIXO_alocado(e) + C_SUP(e)
```

**C_IA(e)** (soma sobre tarefas k: classificação, extração, resumo, minuta, revisor, orientação ao cliente, embeddings, reprocessos)

```
C_IA(e) = Σ_k  N_k(e) × (1 + f_retry_k) × [ t_in_k × p_in(modelo_k)
                                         + t_out_k × p_out(modelo_k)
                                         + t_cache_k × p_cache(modelo_k) ]
          + N_emb(e) × t_emb × p_emb(modelo_emb)
```

**C_OCR(e)**

```
C_OCR(e) = P_pag(e) × (1 + f_reproc) × p_ocr(engine)            [se OCR é serviço]
         ou  T_cpu(e) × p_hora_worker                            [se OCR é worker próprio]
```
onde `P_pag(e) = D_novos(e) × pag_por_doc × (1 − s_nativo) + D_novos(e) × pag_por_doc × s_nativo × a`, sendo `s_nativo` a fração de PDFs nativos e `a` um fator (≥0) para custo de leitura de texto nativo (pode ser ~0). Depende da decisão do Arquiteto entre motor próprio e serviço (VER-023).

**C_STO(e)**

```
C_STO(e) = GB_medio(e) × p_gb_mes + GB_egress(e) × p_egress + N_op(e) × p_op
GB_medio(e) cresce com: original + derivados (imagens de página, texto OCR) + versões de minutas
                        × m_retencao (imutabilidade → pouca eliminação)
```
Trilha/versões imutáveis implicam crescimento líquido monotônico; a política de retenção é decisão jurídica (VER-021).

**C_WA(e)**

```
C_WA(e) = Σ_c  N_msg_c(e) × (1 + f_falha) × p_msg(c, Brasil)
          + N_numeros(e) × p_numero (se houver)
```
com `c` = categoria da mensagem conforme a Meta. VERIFICAR: modelo de cobrança vigente (por mensagem ou por conversa), categorias, diferença entre mensagem de template e mensagem de sessão dentro de janela de atendimento, preços para o Brasil e moeda de cobrança (VER-003). Mensagens dentro da janela de resposta ao cliente podem ter tratamento diferente: VERIFICAR.

**C_BD(e)** compute e armazenamento do banco, Realtime, Edge e filas, alocados por regra (ex.: proporcional a linhas, requisições, GB ou a fração do uso): `C_BD(e) = C_BD_total × w_e` onde `w_e` é o peso de alocação; VERIFICAR estrutura de cobrança e tiers do Supabase (VER-015).
**C_OBS(e)** telemetria alocada por volume de eventos: `C_OBS_total × w_e`.
**C_OUTROS(e)** envio de e-mail/SMS de fallback, assinatura/certificação, malware scanning, renderização de PDF, licenças de fontes (VER-009/010/020).
**C_FIXO_alocado(e)** infraestrutura fixa e ferramentas divididas por política (por escritório ativo, ou por peso).
**C_SUP(e)** custo de suporte e de implantação assistida amortizado: `C_impl(e) / n_meses_amortização + horas_suporte(e) × custo_hora`. A spec trata implantação como receita única; o custo real de implantar (horas do time) deve entrar para checar margem do high-touch.

**Receita e margem**

```
R(e) = Mensalidade(plano) + Excedentes(e) + Implantação(e) / n_meses_amortização
Margem(e) = R(e) − C_total(e) − Impostos − CAC_amortizado
Margem_% = Margem(e) / R(e)
```
Mensalidades por plano estão na spec (faixas de R$ 597–797, R$ 1.197–1.497, R$ 2.200–2.990; Enterprise sob consulta). Usar como `Mensalidade(plano)` do cenário; impostos e CAC são variáveis do Financeiro (VERIFICAR regime tributário, VER-024).

**Excedente**

```
Excedente_unidade = (custo_unitário_real × (1 + m_margem_alvo)) arredondado por política comercial
```

### 11.3 Tabela de variáveis (a preencher e validar)

| Variável | Unidade | Fonte | Status |
|---|---|---|---|
| p_in, p_out, p_cache por modelo | preço por unidade de token | Contrato/tabela de preços do provedor de IA | VERIFICAR (VER-008) |
| p_emb | preço por unidade de token de embedding | Provedor de embeddings | VERIFICAR |
| p_ocr | preço por página (se serviço) | Fornecedor de OCR escolhido | VERIFICAR (VER-023) |
| p_hora_worker | R$ por hora de compute | Hospedagem dos workers | VERIFICAR (VER-012) |
| p_gb_mes, p_egress, p_op | R$ por GB-mês, GB, operação | Supabase Storage/plano contratado | VERIFICAR (VER-015) |
| p_msg(c) | R$ por mensagem por categoria | Meta (WhatsApp Business Platform) | VERIFICAR (VER-003) |
| Compute/banco/Edge/Realtime/filas | R$/mês e métricas de cobrança | Plano Supabase | VERIFICAR (VER-015) |
| t_in_k, t_out_k, t_cache_k | tokens por tarefa | Medição em avaliação e piloto | A MEDIR |
| N_k (chamadas), D_novos, pag_por_doc, s_nativo | contagens/mês | Piloto | A MEDIR |
| f_retry_k, f_reproc, f_falha | fração | Telemetria | A MEDIR |
| GB_medio, m_retencao | GB, fator | Piloto e política de retenção | A MEDIR / VERIFICAR (VER-021) |
| m_margem_alvo, n_meses_amortização, custo_hora | política | Comercial/Financeiro | DECISÃO |
| Impostos, CAC | R$/% | Financeiro | VERIFICAR (VER-024) |

### 11.4 Cenários e sensibilidade

- **CST-010 Cenários por plano.** Para Boutique/Solo, Escritório em Expansão e Operação Estruturada, montar planilha com consumo no uso típico, no uso alto (percentil superior) e no abuso (teto). Franquias de OCR da spec (500, 1.500, 4.000 páginas) entram como `P_franquia`; consumo acima gera excedente (CST-003).
- **CST-011 Análise de sensibilidade.** Elasticidade da margem a: páginas por documento; fração de digitalizações ruins (mais reprocesso e mais tokens); número de minutas e iterações do revisor por processo; tamanho de contexto (RAG vs documento inteiro); mensagens de WhatsApp por solicitação; crescimento de storage. Identificar os 3 drivers que mais movem a margem e instrumentá-los primeiro.
- **CST-012 Ponto de equilíbrio por franquia.** Para cada plano: consumo máximo da franquia ao custo unitário real ≤ fração da mensalidade acordada; se estourar, reduzir franquia, subir preço ou reduzir custo unitário (roteamento de modelo, cache).
- **CST-013 Custo por unidade de valor.** Acompanhar custo por processo ativo, por documento triado, por minuta aprovada e por solicitação concluída, não só por tenant.
- **CST-014 Cenário de "aprovação humana" intensa.** Revisor assistivo e múltiplas gerações elevam tokens; medir impacto de cada regeneração solicitada pelo advogado.

### 11.5 Controles e otimização

| ID | Controle | Detalhe |
|---|---|---|
| CST-020 | Ledger e tags | Ledger por evento faturável (CST-002) e tags de custo em infra (IAC-015) para fechar o custo real por tenant mensalmente |
| CST-021 | Orçamentos e alertas | Teto por tenant e global, com alertas em frações configuráveis (OBS-060); revisão mensal custo previsto x real |
| CST-022 | Roteamento de modelo | Usar modelo mais barato em tarefas simples (classificação) e mais capaz onde a avaliação provar necessidade (D4; QLT-AI-031); decisão baseada em custo x qualidade medidos |
| CST-023 | Redução de tokens | Enviar páginas/trechos relevantes e não documentos inteiros, quando a avaliação mostrar que não degrada a citação; cache de resultados idempotentes por hash de documento e versão de prompt (cache sempre com `tenant_id` na chave, QLT-ISO-010). Lembrar que a Lavraria envia documento inteiro na análise, um comportamento a evitar por privacidade e custo |
| CST-024 | Dedup de documentos | Hash de conteúdo por tenant evita OCR/IA repetidos; nunca deduplicar entre tenants |
| CST-025 | OCR condicional | Pular OCR em PDF nativo com texto; pré-processamento barato antes de OCR caro; detectar página em branco/duplicada |
| CST-026 | Compressão e ciclo de vida | Derivados temporários com expiração; originais e versões aprovadas seguem retenção jurídica; arquivamento frio se disponível (VERIFICAR) |
| CST-027 | Mensageria | Agrupar lembretes, respeitar frequência máxima, evitar reenvio duplicado (QLT-IDP-003), medir entrega e custo por mensagem útil |
| CST-028 | Limites por tenant na fila | Limitar concorrência por tenant (também justiça, SLO-018) |
| CST-029 | Disciplina de retry | Backoff, teto de tentativas e DLQ evitam laço caro (QLT-IDP-005) |
| CST-030 | Contabilização de reprocesso | Reprocesso por falha da plataforma é registrado como custo interno e excluído do consumo cobrável; reprocesso a pedido do usuário conta |
| CST-031 | Revisão de custo em mudança | Mudança de prompt/modelo/chunking exige comparação de custo por unidade na avaliação (QLT-AI-034) antes de promover |
| CST-032 | Relatório mensal FinOps | Custo por tenant, por plano, por tarefa; margem por plano; desvio de previsão; recomendações |

---

## 12. Gestão de incidentes

### 12.1 Severidade

| ID | Nível | Critério | Exemplos | Resposta alvo |
|---|---|---|---|---|
| INC-001 | SEV1 | Risco/violação de isolamento ou de regra inviolável, vazamento suspeito, perda de dados, indisponibilidade ampla | Acesso cruzado de tenant; IA aprovou minuta; exportação com hash divergente; trilha alterada; queda total | Resposta imediata; comandante designado; atualização frequente |
| INC-002 | SEV2 | Degradação relevante de função crítica | Fila travada generalizada; OCR em falha; WhatsApp indisponível para vários tenants; provedor de IA fora sem fallback | Resposta rápida em horário estendido; definido pelo SLO-022 |
| INC-003 | SEV3 | Degradação parcial/um tenant/contornável | Template reprovado com fallback; lentidão em um tenant; DLQ crescendo | Horário comercial |
| INC-004 | SEV4 | Impacto mínimo/cosmético | Alerta de vencimento de certificado | Ticket |

Tempos numéricos: definir na calibração (SLO-022); não prometidos externamente antes disso.

**INC-005 Papéis.** Comandante de incidente (decide e coordena), responsável técnico (investiga/corrige), comunicação (status e clientes), escriba (linha do tempo), privacidade/DPO e jurídico (quando envolver dados pessoais ou sigilo), e suporte/sucesso do cliente (contato com o escritório). Em equipe enxuta, uma pessoa pode acumular papéis, mas comandante e responsável técnico devem ser pessoas distintas em SEV1.

**INC-006 Plantão e acessibilidade.** Escala de plantão proporcional ao estágio: no início, cobertura em horário comercial com canal de escalonamento definido, e cobertura estendida conforme planos e SLAs contratados. Regime de plantão realista com o tamanho da equipe é decisão de gestão.

### 12.2 Fluxo

- **INC-010 Detectar** (alerta, cliente, interno) e **classificar** (severidade provisória; na dúvida de vazamento, SEV1).
- **INC-011 Declarar** em canal dedicado, abrir registro com ID, horário, severidade, comandante.
- **INC-012 Mitigar antes de diagnosticar completo** (reverter, desligar flag, isolar tenant, aplicar fallback) conforme runbooks.
- **INC-013 Comunicar** em cadência por severidade: interno, suporte, clientes afetados; mensagens factuais, sem especulação, sem conteúdo sensível.
- **INC-014 Resolver e verificar** com sonda sintética e métricas; fechar só com confirmação.
- **INC-015 Página de status e comunicação ao cliente** com modelo: o que ocorreu, impacto, ações, próximo passo.
- **INC-016 Escalonamento de segurança.** Qualquer suspeita de vazamento aciona RB-004 e privacidade/jurídico no primeiro momento.

### 12.3 Acesso emergencial e mudanças em incidente

- **INC-020 Acesso privilegiado de emergência** a dados de tenant: aprovação do comandante, registro e tempo limitado, trilha na auditoria do tenant, revisão pós-incidente.
- **INC-021 Mudanças manuais em produção (fora do IaC/pipeline)** apenas em emergência, registradas e reconciliadas com o código em prazo curto (por fase de trabalho, sem data), com detecção de drift (IAC-006).

### 12.4 Pós-incidente

- **INC-030 Incidente de qualidade.** Defeito que escapou dos testes de isolamento/governança é incidente mesmo sem impacto observado; a ação inclui novo teste que o teria capturado.
- **INC-040 Análise pós-incidente sem culpados** para SEV1/SEV2 (e SEV3 recorrente): linha do tempo, causa raiz e fatores contribuintes, o que funcionou, o que falhou, impacto em SLO e orçamento de erro, ações corretivas com dono e critério de conclusão. Publicada internamente; versão resumida ao cliente quando aplicável.
- **INC-041 Rastreio de ações** com revisão periódica; ações de SEV1 bloqueiam novos lançamentos de funcionalidade da área até concluir, conforme política de orçamento (SLO-030).
- **INC-042 Aprendizado.** Atualizar runbooks, alertas, testes, corpora de avaliação (INC → caso dourado novo), e este documento.
- **INC-043 Métricas de incidentes.** MTTD, MTTR, recorrência, % detectados por alerta versus por cliente.
- **INC-044 Notificações regulatórias e contratuais** conduzidas por jurídico/DPO; prazos e destinatários: VERIFICAR (VER-021).

---

## 13. Validação das hipóteses (H1 a H7) do ponto de vista de qualidade

| Hipótese | Experimento de qualidade | Métrica de decisão | Onde |
|---|---|---|---|
| H1 Fidelidade DOCX | Corpus de modelos reais dos pilotos (QLT-TST-050..052) | % de modelos preenchidos sem retrabalho; diferença visual | 2.8 |
| H2 OCR+LLM com página | Corpora por estrato, em especial digitalização ruim (QLT-AI-001/012/014) | Fidelidade de citação; taxa de dado sem página | 2.7 |
| H3 Zero retention | Auditoria de configuração e contratos (QLT-AI-033) | Evidência contratual e técnica por provedor | 2.7, VER-008 |
| H4 Cliente sobe docs via WhatsApp | Observação do funil: link enviado → acessado → upload concluído; SLI-PORT-001 | Taxa de conclusão por perfil de cliente | 7 |
| H5 Aprovação de templates Meta | Medir tempo e taxa de aprovação por template/tenant; RB-003 | Tempo até aprovação; reprovações | 8.4, VER-003 |
| H6 Confiança do advogado na triagem citada | SLI-AI-001 (taxa de correção), tempo de revisão, pesquisa com usuários | Taxa de aceitação sem edição; confiança declarada | 7 |
| H7 Disposição a pagar | Fora do escopo de QA; dados de custo (seção 11) alimentam a análise de margem por plano | Margem por plano versus preço testado | 11 |

---

## 14. Checklist de readiness para produção

Marca de aceite: item só é "ok" com evidência anexada (link para relatório, painel, teste ou documento). **RDY-* "Bloqueante"** impede o GA (disponibilidade geral) se não cumprido; "Recomendado" pode ser aceito com risco registrado e dono.

### 14.1 Isolamento, governança e segurança

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-001 | Suíte QLT-ISO completa verde, incluindo storage, Realtime, vetorial, filas, IA e portal, com relatório de matriz | Bloqueante | Relatório de CI |
| RDY-002 | Mutação de política RLS é detectada (QLT-ISO-022) | Bloqueante | Resultado do teste |
| RDY-003 | Canário de produção ativo e alertando (QLT-ISO-016) | Bloqueante | Painel + teste de alerta |
| RDY-004 | QLT-GOV-001..006 verdes (IA não aprova/assina/protocola; citação obrigatória; exportação idêntica à aprovada; prazos processuais manuais; imutabilidade; Índice) | Bloqueante | Relatório de CI |
| RDY-005 | Pentest externo e correção de achados altos/críticos | Bloqueante | Relatório |
| RDY-006 | Segredos em gerenciador, rotação testada, nenhuma credencial de produção fora de produção | Bloqueante | Auditoria IAC |
| RDY-007 | Egress restrito dos workers por allowlist | Bloqueante | Configuração + teste |
| RDY-008 | Acesso privilegiado de suporte com ticket, tempo limitado e trilha no tenant | Bloqueante | Teste QLT-ISO-014 |
| RDY-009 | Upload seguro: validação de tipo/tamanho, isolamento de workers, estratégia de malware definida | Bloqueante | QLT-TST-063; VER-010 |
| RDY-010 | Contrato de IA com não retenção e não treino verificado por provedor; interface impõe a configuração | Bloqueante | Contratos + QLT-AI-033; VER-008 |
| RDY-011 | Texto oficial da Recomendação OAB 01/2024 conferido; matriz requisito→controle→teste preenchida; ciência/consentimento do cliente avaliado | Recomendado (Bloqueante se o produto prometer conformidade) | Matriz; VER-007 |
| RDY-012 | Política de retenção/eliminação e RIPD/documentação LGPD revisadas pelo jurídico/DPO | Bloqueante | Documentos; VER-021 |

### 14.2 Confiabilidade e dados

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-020 | E2E do vertical slice (QLT-TST-031..041) verde em staging em execuções consecutivas | Bloqueante | Relatório |
| RDY-021 | Testes de idempotência/DLQ (2.5) verdes; redrive testado | Bloqueante | Relatório |
| RDY-022 | Carga e tenant barulhento dentro dos SLOs; limites do Supabase conhecidos | Bloqueante | Relatório; VER-001 |
| RDY-023 | Backup automático ativo, restauração testada em ambiente isolado com verificação de integridade da trilha; RPO/RTO definidos e medidos | Bloqueante | Relatório; VER-015 |
| RDY-024 | Migrações com lint no CI, expand/contract adotado, detecção de drift | Bloqueante | Pipeline |
| RDY-025 | IaC cobre todos os ambientes; `plan` limpo; recriação do ambiente exercitada | Bloqueante | Execução |
| RDY-026 | Rollback do último release exercitado em staging | Bloqueante | Registro |
| RDY-027 | Degradação segura de IA, OCR e WhatsApp testada (QLT-TST-041, RB-002/003/005) | Bloqueante | Relatório |

### 14.3 Qualidade de IA

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-030 | Corpora dourados versionados por estrato, com baseline e limiares calibrados no piloto | Bloqueante | Relatório de avaliação |
| RDY-031 | Fidelidade de citação (QLT-AI-014) atinge o limiar acordado; dado sem citação = 0 | Bloqueante | Relatório |
| RDY-032 | Revisor assistivo com revocação/precisão medidas em divergências plantadas | Recomendado | Relatório |
| RDY-033 | Regressão de IA automatizada em mudança de prompt/modelo | Bloqueante | Pipeline |
| RDY-034 | Teste de injeção de prompt e de vazamento entre tenants no contexto | Bloqueante | QLT-ISO-011, QLT-AI-020 |
| RDY-035 | Módulo de pesquisa jurídica (D.4) só habilitado com taxa de referência inexistente = 0 e fonte oficial verificável | Bloqueante para o módulo | QLT-AI-019 |
| RDY-036 | Fidelidade DOCX medida sobre modelos dos pilotos | Bloqueante para GA do módulo de minuta | QLT-TST-050..052 |

### 14.4 Observabilidade e operação

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-040 | Logs estruturados com `tenant_id`/`trace_id` em todos os componentes; sem PII em telemetria (teste) | Bloqueante | QLT-ISO-012 |
| RDY-041 | Traços ponta a ponta upload → triagem → minuta → exportação | Recomendado | Painel |
| RDY-042 | SLIs implementados, SLOs publicados internamente, burn rate configurado | Bloqueante | Painel |
| RDY-043 | Alertas OBS-050..063 ativos com dono e runbook; ruído revisado | Bloqueante | Teste de alerta |
| RDY-044 | Runbooks RB-001..004 (e 005..010) revisados e ensaiados em game day | Bloqueante (001..004) | Registro |
| RDY-045 | Plantão, escalonamento e canal de incidentes definidos; simulação de SEV1 realizada | Bloqueante | Registro |
| RDY-046 | Página de status e modelo de comunicação prontos | Recomendado | |
| RDY-047 | Monitoramento sintético por canário ativo | Bloqueante | |

### 14.5 WhatsApp

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-050 | Catálogo de templates versionado, aprovados e com variante reserva nos fluxos críticos | Bloqueante | Catálogo; VER-003 |
| RDY-051 | Controle de janela de horário, frequência máxima, consentimento LGPD e status de entrega testados | Bloqueante | QLT-TST-023, QLT-IDP-003 |
| RDY-052 | Webhook com verificação de assinatura, idempotência e conciliação de status | Bloqueante | QLT-IDP-002 |
| RDY-053 | Fallback de notificação definido para reprovação/queda do canal | Recomendado | RB-003; VER-020 |

### 14.6 Custos e negócio

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-060 | Ledger de uso por tenant ativo e conciliado com faturas dos provedores | Bloqueante | Relatório |
| RDY-061 | Variáveis de preço do modelo preenchidas com fontes e data de consulta; margem por plano calculada | Bloqueante | Planilha; VER-003/008/015/023 |
| RDY-062 | Tetos e alertas de custo por tenant e global ativos | Bloqueante | Configuração |
| RDY-063 | Franquias e excedentes (IA, OCR, WhatsApp) definidos comercialmente e implementados | Bloqueante | Contrato/plano |
| RDY-064 | Custo de implantação assistida estimado e incluído na margem do plano | Recomendado | Planilha |

### 14.7 Processo de lançamento

| ID | Item | Tipo | Evidência |
|---|---|---|---|
| RDY-070 | CI/CD completo com gates, assinatura de artefatos e SBOM | Bloqueante | Pipeline; VER-011 |
| RDY-071 | Feature flags por tenant, rollout gradual para pilotos primeiro | Bloqueante | Configuração |
| RDY-072 | DOR/DOD adotados e auditados em amostra | Recomendado | Amostra |
| RDY-073 | Acessibilidade e mobile do portal do cliente verificados | Bloqueante para o portal | QLT-TST-064 |
| RDY-074 | Piloto controlado com escritório(s) parceiro(s), dados sob base contratual e métricas H1..H6 coletadas | Bloqueante | Relatório |
| RDY-075 | Revisão final de pendências VERIFICAR: nenhuma sem dono; as bloqueantes resolvidas | Bloqueante | Seção 15 |

---

## 15. Pendências de verificação

Nada abaixo foi confirmado. Cada item deve ter dono, fonte oficial e data de consulta registrada ao resolver.

| ID | O quê verificar | Impacto |
|---|---|---|
| VER-001 | Limites e semântica do Supabase: Queues (visibilidade, entrega, retenção, throughput, DLQ nativa ou construída, D5), Cron (concorrência e atraso), Edge Functions (tempo, memória, versionamento, tracing), Realtime (conexões), conexões de banco | Testes de carga/idempotência, runbooks, SLOs |
| VER-002 | Ferramentas candidatas: geração de tipos a partir de OpenAPI, lint de migração, harness de contrato; escolha de stack de teste | CI |
| VER-003 | Meta WhatsApp Cloud API: formato e segurança de webhooks, estados de aprovação de template, categorias, regras de janela de atendimento, limites de mensagens e qualidade do número, métricas disponíveis, modelo e preços de cobrança no Brasil | Testes, RB-003, SLOs, custo |
| VER-004 | Comportamento de views, funções `SECURITY DEFINER` e `FORCE ROW LEVEL SECURITY` na versão de Postgres do Supabase em uso | QLT-ISO-004 |
| VER-005 | Comportamento de filtros e RLS com pgvector e índices aproximados (risco de filtro após top-k) | QLT-ISO-008 |
| VER-006 | Definição verificável de "trilha imutável" (mecanismo de encadeamento/assinatura, retenção); nenhuma fonte do benchmarking descreve o conceito | QLT-GOV-005, RDY |
| VER-007 | Texto oficial da Recomendação OAB 01/2024 (PDF), numeração e redação dos itens; não citar como literal antes disso | Matriz de conformidade |
| VER-008 | Contratos e políticas de zero retention e de não treino de cada provedor de IA; preços por token; custo/viabilidade de fallback entre provedores; região de processamento | H3, D4, custo, RB-005 |
| VER-009 | Motor de renderização PDF e licenças de fontes | QLT-TST-053, custo |
| VER-010 | Estratégia e ferramenta de varredura de malware em uploads | Segurança |
| VER-011 | Ferramental de assinatura de artefatos e SBOM | CI/CD |
| VER-012 | Hospedagem de NestJS, Next.js e workers (preço, escalabilidade, tracing) | IaC, custo |
| VER-013 | Paridade do Supabase local/CLI, branching de banco (disponibilidade, custo, extensões/filas/cron em branches) e cobertura do Supabase em provedor de IaC | ENV, IaC |
| VER-014 | Base legal e contratual para uso de dados reais de clientes em avaliação, revisão por amostragem e anonimização para testes | QLT-PRN-005, QLT-AI-032 |
| VER-015 | Plano Supabase: backup/PITR e retenção, SLA, tiers e estrutura de cobrança, criptografia, região | RPO/RTO, custo |
| VER-016 | Residência/região de dados e transferência internacional (LGPD) para processamento por provedores de IA fora do Brasil; cartilha OAB-RJ menciona considerar on-premise | Arquitetura, compliance |
| VER-017 | Estratégia de métricas por tenant e limite de cardinalidade da ferramenta de observabilidade escolhida | OBS-002 |
| VER-018 | Política de retenção de logs, coleta temporária de prompts e acesso | OBS-003/012 |
| VER-019 | Suporte a propagação de trace nas Edge Functions e nas filas | OBS-040 |
| VER-020 | Canais de fallback de notificação (e-mail/SMS) e base legal de uso | RB-003 |
| VER-021 | Papéis LGPD da plataforma (operador x controlador), prazos e destinatários de notificação de incidente, conflito entre eliminação e trilha imutável, RIPD | RB-004, INC-044 |
| VER-022 | Status atual da Resolução OAB-RJ 616/2026 (ad referendum) e impacto no modelo comercial | Fora de escopo técnico; sinalizado |
| VER-023 | Escolha do motor de OCR (serviço x worker próprio), preço e desempenho em digitalização ruim | H2, custo |
| VER-024 | Regime tributário e CAC para cálculo de margem | Seção 11 |
