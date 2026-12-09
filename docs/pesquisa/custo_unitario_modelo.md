# Custo unitário de infraestrutura – SaaS jurídico com IA (modelo por caso e por escritório)

Coleta: 2026-12-07. Câmbio assumido: **FX = R$ 5,70/US$** (variável). Referência: notícias de 02–03/dez/2026 citam dólar de fechamento em R$ 5,58 e R$ 5,68 ([Brasil61 02/12](https://brasil61.com/n/dolar-fecha-praticamente-estavel-a-r-5-58-apos-queda-do-pib-brasileiro-bras2617557), [Brasil61 03/12](https://brasil61.com/n/dolar-fecha-a-r-5-68-com-payroll-tecnologia-bis-e-euro-bras2617564)); PTAX oficial do BCB não foi lido. Usei 5,70 como arredondamento conservador.

Nota de leitura: nomes de modelos e preços abaixo são exatamente os que as páginas oficiais mostraram na coleta. As páginas da Anthropic e da Supabase não exibem data; a do Google (Gemini) não informou data de recuperação.

---

## 1. Preços atuais por item (OCR, LLM, WhatsApp, Supabase, e-mail)

### Takeaway
OCR gerenciado de texto puro custa ~US$ 1,50/1.000 páginas (Google e AWS), ou seja ~R$ 0,0086/página; LLM é o item dominante e depende do modelo (Haiku 5.5 a US$ 0,10/0,50 por MTok vs Sonnet 5.5 a US$ 2/10). WhatsApp no Brasil é barato por mensagem de utilidade/serviço (~R$ 0,035) e caro só em marketing (~R$ 0,32). Supabase Pro começa em US$ 25/mês e existe região São Paulo (sa-east-1).

### Cited Findings

**OCR / extração**
- Google Document AI, Enterprise Document OCR: 0–1.000 grátis; 1.000–5.000.000 a US$ 1,50; acima de 5M a US$ 0,60 (a página não afirma "por 1.000 páginas" na linha do OCR; só no exemplo do Form Parser — unidade assumida por mim) — [Google Cloud Document AI pricing](https://cloud.google.com/document-ai/pricing)
- Document AI: OCR add-ons US$ 6,00 (só processador OCR v2); Layout Parser US$ 10,00; Form Parser e Custom Extractor US$ 30,00 (até 1M) e US$ 20,00 acima — [Google Cloud Document AI pricing](https://cloud.google.com/document-ai/pricing)
- AWS Textract (US West Oregon, 1º tier de 1M): Detect Document Text US$ 1,50/1.000 págs (US$ 0,0015/pág); Tables US$ 15; Forms US$ 50; Queries US$ 15; Tables+Queries US$ 20; Forms+Tables+Queries US$ 70 — [AWS Textract pricing](https://aws.amazon.com/textract/pricing/)
- Azure Document Intelligence: a página mostrou "$- per 1,000 pages" (placeholders); nenhum preço obtido; a página remete multimodal à página de Content Understanding — [Azure pricing](https://azure.microsoft.com/pricing/details/ai-document-intelligence/)

**LLM direto – Anthropic (US$/MTok; página sem data)** — [Claude pricing](https://platform.claude.com/en/docs/about-claude/pricing)
- Haiku 5.5 (prompts ≤100k): entrada 0,10; saída 0,50; cache hit 0,01; escrita cache 5m 0,125; batch 0,05/0,25. Acima de 100k tokens: 0,50/2,50.
- Sonnet 5.5: entrada 2; saída 10; cache hit 0,10; escrita 5m 2,50; batch 1/5.
- Opus 5.5: 4/20; cache hit 0,20; batch 2/10. Fable 5.2: 8/40.
- Batch API: desconto de 50% em entrada e saída. Inferência só-EUA (`inference_geo`) tem multiplicador 1,1x. (Não consta região Brasil na tabela lida.)

**LLM direto – Google Gemini API (paid tier, US$/MTok)** — [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)
- Gemini 3.1 Flash-Lite: entrada 0,25 (texto/imagem/vídeo), 0,50 (áudio); saída 1,50; cache 0,025 + US$ 1,00/MTok/hora de armazenamento.
- Gemini 3.5 Flash: entrada 1,50; saída 9,00 (inclui thinking); cache 0,15 + US$ 1,00/h.
- Gemini 3.1 Pro Preview: 2,00/12,00 (≤200k); 4,00/18,00 (>200k).
- Batch API: 50% de redução. Paid tier: conteúdo não usado para melhorar produtos; free tier: usado.

**OpenRouter – taxas** — [OpenRouter pricing](https://openrouter.ai/pricing) (stored copy retrieved 2026-12-07)
- Taxa de compra de créditos: 5,5% (Standard), 8% (Business); Enterprise por contrato; sem markup sobre inferência ("Inference is billed at the provider's list price").
- BYOK: Standard/Business incluem US$ 25.000/mês de inferência a preço de lista sem taxa; acima disso 5% do preço de lista.

**WhatsApp Cloud API**
- Cobrança por mensagem entregue desde 1/jul/2025, por categoria e país do destinatário; mensagens do usuário para a empresa são grátis — [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Categorias: templates Marketing, Utility, Authentication; não-template: Service e Meta Business Agent. Janela de atendimento (CSW) de 24h, reiniciada a cada mensagem do usuário; fora dela só templates — [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Desde 1/out/2026: mensagens de serviço passam a ser cobradas após 1.000 grátis/mês por número; utility dentro da CSW também passa a ser cobrada. Janela Free Entry Point (anúncio Click-to-WhatsApp) pode durar até 7 dias, mensagens grátis nela — [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Rate card Brasil vigente em 1/out/2026 (fonte secundária, espelha Meta; CSV oficial BRL não lido): Marketing R$ 0,3217 / US$ 0,0625; Utility R$ 0,0350 / US$ 0,0068; Authentication R$ 0,0350 / US$ 0,0068; Service R$ 0,0350 / US$ 0,0068 — [Whautomate](https://whautomate.com/whatsapp-business-api-pricing-brazil)
- 1/jan/2027: novo rate card (mudanças citadas: USD, INR, IDR e Colômbia; a página não diz o que muda para o Brasil) — [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)

**Supabase** — [Supabase pricing](https://supabase.com/pricing.md) (sem data)
- Free US$ 0 (500 MB DB, 1 GB storage); Pro desde US$ 25/mês (8 GB disco, 100 GB storage, 250 GB egress, 2M invocações de Edge Functions, US$ 10 de crédito de compute = 1 Micro); Team desde US$ 599/mês.
- Compute/mês: Micro 10; Small 15; Medium 60; Large 110; XL 210; 2XL 410.
- Excedentes: disco US$ 0,125/GB; storage US$ 0,0213/GB; egress US$ 0,09/GB; Edge Functions US$ 2/1M invocações.
- Região: existe "South America (São Paulo), sa-east-1" entre as regiões específicas — [Supabase regions](https://supabase.com/docs/guides/platform/regions.md)

### Inferences
- Documentos: US$ 1,50/1.000 págs × 5,70 = **R$ 0,00855/pág**; Layout/Forms/Tables multiplicam por 7–47x — usar só em páginas que exigem.
- Com taxa de 5,5% sobre créditos, OpenRouter só encarece quando o gasto de LLM é alto; em R$ 1/caso a taxa é ~R$ 0,06.
- Marketing no WhatsApp é ~9x mais caro que utility; evitar template de marketing em fluxo operacional.

### Gaps
- Preços Azure Document Intelligence: a página não renderizou valores.
- OCR open source (Tesseract/PaddleOCR/docTR): não pesquisei benchmarks nem custo de compute; deixado como variável `ocr_self_cost_per_page` (o usuário tem servidor Linux próprio; custo marginal pode ser ~0 se ocioso).
- E-mail (Resend/SES/etc.): não pesquisado; variável `email_cost_per_case`.
- Embeddings/RAG, filas (pgmq), Realtime, Cloud Run/workers: não pesquisados.
- Edge Functions: só invocações; limites de tempo de CPU/memória por plano não lidos.
- Tabela BRL oficial da Meta (CSV) não lida; valores BRL do Brasil vêm de fonte secundária.
- PTAX oficial não consultada.
- Preços dos modelos via OpenRouter por modelo não consultados (pela página de pricing, sai a preço de lista do provedor).

---

## 2. Custo por caso (cenário-base 40 páginas, 5 interações WhatsApp, 1 minuta) – baixo/base/alto

### Takeaway
Base: **~R$ 1,35 por caso** (OCR R$ 0,17, LLM R$ 1,05, taxa OpenRouter R$ 0,06, WhatsApp R$ 0,07). Faixa: baixo ~R$ 0,16; alto ~R$ 6,51. A minuta (modelo forte) e a extração são ~75% do custo LLM no base; no alto, o OCR com add-ons domina.

### Cited Findings
(Todos os preços unitários vêm da seção 1; os números abaixo são cálculo do modelo, não dados publicados.)

**Fórmulas** (FX = 5,70; `tok(m, i, o, c)` = [(i−c)·P_in + c·P_cache + o·P_out] / 1.000.000 em US$)
- `tokens_doc = páginas × tokens_por_página`
- `C_ocr = páginas × share_scan × preço_OCR_por_1000 / 1000 × FX`
- `C_triagem = tok(m_triagem, tokens_doc+1000, 500) × FX`
- `C_extração = tok(m_extr, tokens_doc+2000, 3000) × FX`
- `C_wa_llm = 5 × tok(m_wa, 6000, 400, cache=6000×cache_share) × FX`
- `C_minuta = regen × tok(m_min, 16000, 5000) × FX`
- `C_OR = (C_triagem+C_extração+C_wa_llm+C_minuta) × taxa_OR` (0 se direto)
- `C_wa = n_utility × 0,0350 + n_marketing × 0,3217` (service dentro dos 1.000 grátis/mês/número)
- `C_storage_mês = MB_caso/1000 × 0,0213 × FX` (acima da cota de 100 GB)
- `C_caso = C_ocr + C_triagem + C_extração + C_wa_llm + C_minuta + C_OR + C_wa + C_storage`

**Resultados (R$/caso)**

| Componente | Baixo | Base | Alto |
|---|---|---|---|
| Premissas | 25 págs, 400 tok/pág, 30% escaneadas, tudo Haiku 5.5, regen 1,0, 1 utility, sem OR | 40 págs, 600 tok/pág, 50% escaneadas, triagem Haiku 5.5, extração Gemini 3.5 Flash, WA Flash-Lite, minuta Sonnet 5.5, regen 1,3, 2 utility, OR 5,5% | 80 págs, 900 tok/pág, 100% OCR + add-ons (US$ 7,50/1.000), triagem Flash-Lite, extração e WA Sonnet 5.5, regen 2,0, 3 utility + 1 marketing, OR 5,5%, sem cache |
| OCR | 0,064 | 0,171 | 3,420 |
| Triagem | 0,008 | 0,016 | 0,108 |
| Extração | 0,015 | 0,376 | 1,015 |
| WhatsApp LLM (5 interações) | 0,015 | 0,048 | 0,456 |
| Minuta | 0,023 | 0,608 | 0,935 |
| Taxa OpenRouter | 0,000 | 0,058 | 0,138 |
| WhatsApp (Meta) | 0,035 | 0,070 | 0,427 |
| Storage (1 mês) | 0,001 | 0,002 | 0,007 |
| **Total** | **0,16** | **1,35** | **6,51** |

Premissas de cache: 50% (baixo), 30% (base), 0% (alto) do contexto do WhatsApp lido do cache. Tokens por página (400/600/900) e tamanho de minuta (16k in / 5k out) são **premissas minhas**, não dados oficiais.

### Inferences
- No base, OCR é ~13% do custo; LLM ~78%; WhatsApp ~5%.
- O cenário alto é dominado por OCR com extras (53%): escolher Layout/Forms para todas as páginas é o maior risco de custo.
- Em dólar: base ≈ US$ 0,24/caso.

### Gaps
- Tokens/página e razões entrada/saída reais precisam ser medidos com documentos jurídicos brasileiros (peças, PDFs de tribunais).
- Custo de embeddings/RAG e de reprocessamentos não incluído.

---

## 3. Escritório-tipo: custo mensal variável e margem bruta

### Takeaway
No base, o escritório-tipo (5 advogados, 150 casos ativos, 60 novos/mês) custa **~R$ 89/mês variável** (≈ R$ 81 de casos novos + R$ 8 de manutenção dos ativos). Com Supabase fixo alocado integralmente (~R$ 171), margem bruta fica entre 57% (R$ 600) e 90% (R$ 2.500). No cenário alto, o plano de R$ 600 praticamente zera a margem.

### Cited Findings
(Cálculo do modelo; preços da seção 1.)

**Fórmulas**
- `V_mês = novos_casos × C_caso + casos_ativos × (tok(m_wa, 6000, 1000) × FX × (1+taxa_OR) + n_util_ativo × 0,0350)`
- `n_util_ativo` = 1 template/mês por caso ativo; 1 refresh de resumo por caso ativo/mês (6k in, 1k out)
- `Infra_fixa = (25 + 15 − 10) × FX` = US$ 30 (Pro + compute Small − crédito de US$ 10) = **R$ 171/mês**
- `MB% = (preço − V_mês − Infra_fixa) / preço`
- Mensagens de serviço do escritório (≈ 300 novos + ativos) ficam abaixo dos 1.000 grátis/mês/número.

**Resultados (R$/mês)**

| | Baixo | Base | Alto |
|---|---|---|---|
| Casos novos (60 × C_caso) | 9,68 | 80,90 | 390,36 |
| Manutenção de 150 ativos | 6,19 | 7,96 | 25,09 |
| **Variável total** | **15,88** | **88,85** | **415,45** |
| Supabase fixo (padrão, 1 escritório) | 171 | 171 | 171 |

Por componente no base (60 casos): OCR ≈ 10,3; triagem ≈ 1,0; extração ≈ 22,6; WA-LLM ≈ 2,9; minuta ≈ 36,5; taxa OR ≈ 3,5; WhatsApp Meta ≈ 4,2 (+ ativos 5,3 de utility); storage ≈ 0,1 (valores de caso × 60, arredondados).

**Margem bruta (variável apenas / incluindo Supabase fixo de 1 escritório)**

| Plano (R$/mês) | Baixo | Base | Alto |
|---|---|---|---|
| 600 | 97,4% / 68,9% | 85,2% / 56,7% | 30,8% / 2,3% |
| 1.000 | 98,4% / 81,3% | 91,1% / 74,0% | 58,5% / 41,4% |
| 1.500 | 98,9% / 87,5% | 94,1% / 82,7% | 72,3% / 60,9% |
| 2.500 | 99,4% / 92,5% | 96,4% / 89,6% | 83,4% / 76,5% |

Margem não inclui impostos, gateway de pagamento, suporte, CAC, nem e-mail, e-mail transacional, domínio, monitoramento.

### Inferences
- Supabase fixo pesa mais que o variável no cenário base; é diluído com vários escritórios no mesmo projeto (multi-tenant). Com N escritórios compartilhando, Infra_fixa/N.
- Plano de R$ 600 só é seguro se o OCR for condicional e a minuta usar modelo barato ou batch.

### Gaps
- Número real de minutas por caso, interações WhatsApp por caso ativo e mix de documentos não foram dados; variáveis.
- Impostos (Simples/ISS), IOF de cartão internacional (cobrança de provedores em USD) e spread cambial não modelados.

---

## 4. O que mais pesa e como reduzir

### Takeaway
No base: minuta (45% do custo) e extração (28%) dominam; no pior caso, OCR com add-ons. Alavancas: modelo menor para triagem, Batch (−50%), cache (leitura a 10% do preço de entrada), OCR condicional (só páginas sem texto) e evitar Layout/Forms por padrão.

### Cited Findings
- Batch API: 50% de desconto em entrada e saída, na Anthropic e no Google — [Claude pricing](https://platform.claude.com/en/docs/about-claude/pricing), [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
- Cache hit Anthropic: 0,1x o preço de entrada (Haiku 5.5 US$ 0,01 vs 0,10; Sonnet 5.5 US$ 0,10 vs 2) — [Claude pricing](https://platform.claude.com/en/docs/about-claude/pricing)
- Gemini: cache a US$ 0,15 (Flash) mas com armazenamento de US$ 1,00/MTok/h — vale só para contexto reutilizado em curto prazo — [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
- Haiku 5.5 acima de 100k tokens de prompt custa 5x (0,50/2,50) — [Claude pricing](https://platform.claude.com/en/docs/about-claude/pricing)
- Detect Document Text (US$ 1,50) é 10x mais barato que Tables/Queries e 33x que Forms na Textract — [AWS Textract pricing](https://aws.amazon.com/textract/pricing/)

### Inferences
- Triagem/classificação em Haiku 5.5 ou Flash-Lite custa < R$ 0,02/caso; usar modelo forte só na minuta e em extrações complexas.
- PDFs nativos (com camada de texto) não precisam de OCR: `share_scan` é a variável com maior efeito (base 50%).
- Minuta em Batch (assíncrona, se o UX tolerar) reduz ~R$ 0,30/caso no base.
- Manter chunks de documentos abaixo de 100k tokens evita a faixa cara do Haiku 5.5.
- Reduzir `regen` (pré-visualização, edições pontuais em vez de regerar) corta custo da minuta proporcionalmente.

### Gaps
- Efeito real de cache/batch depende da arquitetura; não medido.

---

## 5. OpenRouter e confidencialidade (o que a documentação oficial diz)

### Takeaway
A documentação lida confirma controles de roteamento por política de dados: opt-out de provedores que treinam, flag `provider.zdr: true` por requisição e enforcement de ZDR em configurações de conta/guardrails. **Não confirmei** a política padrão do próprio OpenRouter de logging de prompts (a página privacy-and-logging não carregou), nem se existe cláusula contratual específica (DPA).

### Cited Findings
- ZDR pode ser imposto nas configurações de privacidade da conta (por grupo de modelos), por guardrail, ou por requisição com `provider.zdr: true`; o flag por requisição só adiciona ZDR, não desliga o enforcement da conta/guardrail — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- ZDR significa "No routine storage of prompts or responses after processing"; lista elegível em `https://openrouter.ai/api/v1/endpoints/zdr`; endpoints sem política clara são tratados como retendo e treinando — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- Inclui endpoints com Safety Retention, usados só se você permitir; Vertex (Google) pode usar Safety Retention com retenção de até 90 dias para prompts sinalizados — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- Escopo: ZDR vale só para roteamento de inferência, não para plugins/ferramentas (ex.: web search), que podem ter retenção própria — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- Atualização planejada (27/out/2026) vai triar todas as requisições, inclusive ZDR; conteúdo sinalizado pode ser retido para revisão (a página usa "planned update"; status atual não verificado) — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- Cache implícito em memória não é tratado como retenção, então endpoints com cache podem ser usados sob ZDR — [OpenRouter ZDR](https://openrouter.ai/docs/guides/privacy/zero-data-retention)
- Configurações de privacidade permitem bloquear ou permitir roteamento para provedores que podem treinar, com configurações separadas para modelos pagos e gratuitos; se optar por não treinar, OpenRouter "will not route to providers that train" — [OpenRouter provider logging](https://openrouter.ai/docs/guides/privacy/provider-logging)
- A mesma página diz que OpenRouter trabalha para garantir que prompts não sejam usados em treino, mas "there are exceptions", e que a opção de treino "has no bearing on OpenRouter's own policies" sobre prompts — [OpenRouter provider logging](https://openrouter.ai/docs/guides/privacy/provider-logging)
- Retenção varia por provedor, há tabela por provedor em três níveis: zero retention, safety retention e outros períodos — [OpenRouter provider logging](https://openrouter.ai/docs/guides/privacy/provider-logging)
- Safety Retention: provedores "may retain prompts and responses from any request, only to prevent abuse", não para treino — [OpenRouter provider logging](https://openrouter.ai/docs/guides/privacy/provider-logging)
- Existe um DPA publicado (`openrouter.ai/data-processing-agreement`) e artigo de suporte sobre exclusão de logs de atividade; ambos apareceram só na busca, **não lidos** — [OpenRouter DPA](https://openrouter.ai/data-processing-agreement)
- Direto no Google: paid tier não usa conteúdo para melhorar produtos — [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

### Inferences
- Para dados de clientes de escritórios (sigilo profissional, LGPD), configurar ZDR obrigatório em conta + guardrail e enviar `provider.zdr: true` em cada requisição reduz o conjunto de modelos disponíveis; testar disponibilidade dos modelos escolhidos na lista de endpoints ZDR.
- Mesmo com ZDR, Safety Retention (Vertex até 90 dias) pode ser relevante: decidir se permite.
- Se a exigência contratual for total, acessar Anthropic/Google direto (com termos próprios) elimina o intermediário, ao custo de perder fallback entre provedores. Termos de retenção/ZDR diretos da Anthropic e do Google Cloud não foram lidos nesta pesquisa.
- Nenhum dos controles lidos trata de residência de dados no Brasil; Anthropic oferece `inference_geo` só-EUA (1,1x) segundo a tabela de preços.

### Gaps
- Política padrão de logging de prompts/respostas do próprio OpenRouter (página privacy-and-logging falhou ao carregar; página data-collection bloqueada).
- Nome/semântica do parâmetro `data_collection: "deny"`: não confirmado nas páginas lidas (a resposta da ferramenta indicou que a página não o cita).
- Conteúdo do DPA, retenção de metadados, desconto por opt-in de logging, e certificações (SOC2 etc.): não lidos.
- Políticas diretas de retenção da Anthropic (API) e Google Cloud/Vertex (ZDR contratual): não lidas.
- Adequação à LGPD / transferência internacional / sigilo da OAB: fora do escopo e não pesquisado.

---

## Tabela de variáveis e fórmulas (CSV-friendly)

```
variavel,descricao,baixo,base,alto,unidade,fonte
FX,Cambio,5.70,5.70,5.70,BRL/USD,assumido (noticias 02-03/12/2026)
paginas,Paginas por caso,25,40,80,pags,assumido
tok_pag,Tokens por pagina OCR,400,600,900,tok,assumido
share_scan,Paginas que exigem OCR,0.30,0.50,1.00,fracao,assumido
ocr_usd_1000,Preco OCR,1.50,1.50,7.50,USD/1000 pags,Document AI/Textract (+add-on US$6 no alto)
ocr_self_cost_pag,Custo OCR proprio (Tesseract/PaddleOCR/docTR),a preencher,a preencher,a preencher,BRL/pag,nao pesquisado
m_triagem,Modelo triagem,Haiku5.5,Haiku5.5,Flash-Lite3.1,-,
m_extracao,Modelo extracao,Haiku5.5,Flash3.5,Sonnet5.5,-,
m_wa,Modelo WhatsApp,Haiku5.5,Flash-Lite3.1,Sonnet5.5,-,
m_minuta,Modelo minuta,Haiku5.5,Sonnet5.5,Sonnet5.5,-,
minuta_in_out,Tokens minuta,16000/5000,16000/5000,16000/5000,tok,assumido
regen,Geracoes por minuta,1.0,1.3,2.0,x,assumido
wa_interacoes,Interacoes por caso,5,5,5,n,enunciado
wa_ctx,Tokens contexto por interacao (in/out),6000/400,6000/400,6000/400,tok,assumido
cache_share,Fracao do contexto WA lida do cache,0.5,0.3,0.0,fracao,assumido
n_utility,Templates utility por caso,1,2,3,n,assumido
n_marketing,Templates marketing por caso,0,0,1,n,assumido
wa_utility_brl,Utility/Auth/Service apos 1000 gratis,0.0350,0.0350,0.0350,BRL/msg,Whautomate (secundaria)
wa_marketing_brl,Marketing,0.3217,0.3217,0.3217,BRL/msg,Whautomate (secundaria)
taxa_OR,Taxa credito OpenRouter,0,0.055,0.055,fracao,openrouter.ai/pricing
storage_mb_caso,MB por caso,6,15,60,MB,assumido
supabase_fixo,Pro+Small-credito,30,30,30,USD/mes,supabase.com/pricing
email_caso,E-mail transacional,a preencher,a preencher,a preencher,BRL/caso,nao pesquisado
novos_mes,Casos novos/mes,60,60,60,n,enunciado
ativos,Casos ativos,150,150,150,n,enunciado
C_caso,Soma componentes,0.16,1.35,6.51,BRL/caso,formula secao 2
V_mes,60*C_caso + 150*manutencao,15.88,88.85,415.45,BRL/mes,formula secao 3
```

Valores de referência de preço de tokens (US$/MTok in/out/cache): Haiku 5.5 0,10/0,50/0,01; Sonnet 5.5 2/10/0,10; Gemini 3.5 Flash 1,50/9/0,15; Gemini 3.1 Flash-Lite 0,25/1,50/0,025.
