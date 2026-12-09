# Captura de intimações, publicações e movimentações processuais no Brasil: fontes, custos, concorrentes e viabilidade para um SaaS jurídico (estado em dez/2026)

Nota de método: algumas páginas oficiais retornaram erro de leitura e estão listadas em Gaps. Blogs de fornecedores (Judit, Projuris, ADVBOX) são fontes interessadas e estão marcados como tal. Quotes têm no máximo 15 palavras.

## 1. DataJud (CNJ): termos da API pública, uso comercial, cobertura, atraso, limites

### Takeaway
Os Termos de Uso da API pública do DataJud (V1.2) restringem o uso a fins "legais, não comerciais e autorizados" e proíbem vender ou explorar comercialmente a API ou a informação derivada. Portanto, ela não é base segura para o produto pago de um SaaS. Além disso, só traz metadados e movimentos, sem publicações/intimações com teor, e o CNJ não garante atualidade.

### Cited Findings
- A API dá acesso a metadados processuais de processos públicos do DataJud (cl. 2.1 dos termos). — [Termos de uso API pública V1.2 (CNJ, PDF)](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf) (lido via WebFetch, que resumiu o PDF)
- Uso comercial proibido: a cl. 3.3 limita a API a "fins legais, não comerciais e autorizados"; a cl. 3.8 veda vender ou explorar comercialmente a API ou a informação derivada. — [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)
- Limite de taxa: não fazer mais de 120 requisições por minuto sem autorização escrita do CNJ (cl. 3.13); o CNJ pode limitar por usuário ou chave a qualquer momento, sem aviso (cl. 3.14). — [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)
- Sem garantia: o CNJ "não garante a precisão, integridade ou atualidade dos dados" (cl. 3.6) e pode alterar, suspender ou revogar acesso sem aviso (cl. 3.4, 3.22). — [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)
- LGPD: proíbe coleta de dados pessoais pela API e exige conformidade com a LGPD (cl. 3.11, 4.1–4.2, 4.6); proíbe engenharia reversa e contorno de segurança (cl. 3.17–3.18). Aceite é tácito pelo uso (cl. 1.1–1.2). Foro: Brasília/DF (cl. 5.1). — [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)
- A API exige APIKey; clientes de terceiros apontam o CNJ como definidor de cobertura, disponibilidade e regras, e processos sigilosos ou fora da base pública podem não retornar dados. — [pydatajud (PyPI, terceiro não afiliado)](https://pypi.org/project/pydatajud/0.1.0/)
- Escopo dos dados segundo a Judit (blog de concorrente): número, tribunal, grau, órgão julgador, data de ajuizamento, nível de sigilo, classes, assuntos, movimentos e timestamps de atualização; sem partes, CPF/CNPJ, documentos nem eventos operacionais; sem monitoramento nativo/webhook nas docs consultadas; nenhuma latência oficial especificada. — [Judit: DataJud público x privado](https://judit.io/blog/apis-dados-juridicos-integracoes/datajud-cnj-api-publica-x-privada-comparacao/)
- Na mesma linha (blog Judit, sem evidência): atraso de "dias ou semanas", sem webhooks, sem normalização entre tribunais, rate limit restritivo. Tratar como alegação de fornecedor concorrente. — [Judit: guia de API de processos 2026](https://judit.io/blog/api-judit/api-de-processos-judiciais-no-brasil-guia-para-desenvolvedores-2026/amp/)
- Observação de conflito: a Judit afirma que a página que consultou "não declara" restrição de uso comercial, mas diz que o acesso é regido pelos termos. Os próprios termos V1.2 (acima) contêm a proibição. — [Judit](https://judit.io/blog/apis-dados-juridicos-integracoes/datajud-cnj-api-publica-x-privada-comparacao/) contradito por [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)

### Inferences
- Um SaaS pago que exiba movimentos vindos do DataJud para clientes pagantes se encaixa no risco de "explorar comercialmente a informação derivada" (cl. 3.8). A leitura é minha; cabe parecer jurídico ou consulta formal ao CNJ.
- DataJud serve, no máximo, como enriquecimento de metadados (classe, assunto, tribunal) em uso interno, dependendo de interpretação, e não como fonte de prazos.
- Não encontrei versão/licença comercial da API pública (ver Gaps). A via de uso comercial parece ser a "autorização escrita do CNJ" mencionada na cl. 3.13 (para limite de taxa) ou fornecedores privados.

### Gaps
- A página oficial do CNJ (https://www.cnj.jus.br/sistemas/datajud/api-publica/) e a wiki (datajud-wiki.cnj.jus.br) não puderam ser lidas (erro do site / URL fora da allowlist). Não confirmei chaves, endpoints, versão atual dos termos ou limites atualizados.
- O PDF V1.2 é de nov/2023; não verifiquei se há versão posterior em dez/2026.
- Não achei fonte sobre atraso real de atualização por tribunal, nem sobre versão paga/comercial do DataJud.

## 2. DJEN / Comunica PJe, Domicílio Judicial Eletrônico, Jus.br, PDPJ-Cr: API para terceiros? Requisitos

### Takeaway
O DJEN tem consulta pública gratuita por OAB, nome, número de processo ou parte, sem login, e há fornecedores (LegJur, Projuris, Judit) que o usam como fonte. Não achei documentação oficial de API pública do DJEN nem termos de uso dela. Para o Domicílio Judicial, o manual do CNJ prevê APIs para instituições com sistema próprio de gestão de comunicações, mediante credenciais solicitadas ao CNJ, sem dizer se advogados ou fornecedores de software podem usá-las.

### Cited Findings
- DJEN, escopo: abrange intimações "não pessoais" e editais, substituindo outros meios de publicação (Res. CNJ 455/2022); advogados privados são intimados ali, mas entes públicos (União, Estados, Municípios, autarquias, MP, DP, procuradorias), dativos, auxiliares e cartórios não. — [Protocolo DJEN e Domicílio (TJMG, ago/2025)](https://tjmg.jus.br/data/files/D4/44/4E/4A/FB82B91042A101B99128CCA8/Protocolo%20DJEN%20e%20Domicilio%20Judicial%20Eletronico%20_externos_%20-%20Ago%2025.pdf)
- Domicílio Judicial: cobre apenas citações e intimações "pessoais" eletrônicas (art. 18, Res. 455/2022); cadastro obrigatório para pessoas jurídicas conforme cronograma (Portaria 46/24), opcional para pessoas físicas. — [Protocolo TJMG](https://tjmg.jus.br/data/files/D4/44/4E/4A/FB82B91042A101B99128CCA8/Protocolo%20DJEN%20e%20Domicilio%20Judicial%20Eletronico%20_externos_%20-%20Ago%2025.pdf)
- Efeito jurídico da publicação no DJEN: ciência registrada automaticamente na data da publicação; prazo começa no dia útil seguinte (art. 224 CPC). No Domicílio, ciência em 3 dias úteis; omissão sem justa causa pode gerar multa de até 5% do valor da causa. — [Protocolo TJMG](https://tjmg.jus.br/data/files/D4/44/4E/4A/FB82B91042A101B99128CCA8/Protocolo%20DJEN%20e%20Domicilio%20Judicial%20Eletronico%20_externos_%20-%20Ago%2025.pdf)
- Consulta pública do DJEN (via portal do TJSC): pesquisa por nome do advogado, número do processo, nome da parte ou OAB; a página não lista cadastro ou login, e não menciona API. — [TJSC: consulta DJEN](https://www.tjsc.jus.br/web/processo-eletronico-eproc/-/consulta-de-publicacoes-no-diario-de-justica-eletronico-nacional-djen)
- O protocolo do TJMG também só descreve a consulta web em comunica.pje.jus.br; não menciona API. — [Protocolo TJMG](https://tjmg.jus.br/data/files/D4/44/4E/4A/FB82B91042A101B99128CCA8/Protocolo%20DJEN%20e%20Domicilio%20Judicial%20Eletronico%20_externos_%20-%20Ago%2025.pdf)
- Domicílio, interoperabilidade (manual ed. 3/2025, seção 6.2): oferece APIs para instituição com sistema próprio de gestão de comunicações buscar comunicações e links com o teor; acesso exige credenciais pedidas ao CNJ (sistemasnacionais@cnj.jus.br) com nome, CNPJ, telefone e e-mail da instituição e dados do solicitante; o manual não menciona certificado digital e não diz se advogados ou fornecedores de software podem usar. — [Manual do Domicílio, ed. 3/2025 (CNJ)](https://www.cnj.jus.br/wp-content/uploads/2025/02/manual-domicilio-ed3-2025-1.pdf)
- Existência de credenciais/prazos para empresas no Domicílio: há matérias com prazo de 31/03/2026 para empresas atualizarem acesso (títulos apenas; não consegui ler o texto). — [Rota Jurídica (resultado de busca)](https://www.rotajuridica.com.br/?p=168412)
- LegJur (produto privado) consulta o DJEN 2x/dia (5:30 e 13:30) pelas inscrições OAB do assinante, com e com letra de sufixo, e agrupa duplicatas por parte. Aponta o que o DJEN não cobre: intimações pessoais à Fazenda, MP e Defensoria; Domicílio Judicial; avisos só dentro do sistema do tribunal; publicações do STF e TSE. Se o DJEN cair ou atrasar, o aviso atrasa. Prazo calculado é estimativa sem feriados locais. — [LegJur: intimações do DJEN](https://www.legjur.com/intimacoes)
- Projuris ADV captura o DJEN por nome, OAB e termos monitorados, sem configuração adicional, e mantém em paralelo "captura por painel" (PJe, e-SAJ com credenciais autorizadas); recomenda revisão humana (homônimos). — [Projuris: DJEN](https://www.projuris.com.br/blog/djen/) (blog do próprio fornecedor)
- Judit vende "monitoramento de processo via DJEN" e "monitoramento de entidade via DJEN" (ver Q3), o que indica fornecedores comerciais acessando o DJEN em escala. A página não diz como. — [Judit: planos API](https://judit.io/planos-api/)
- MNI (intercomunicação) no TJMA: endpoints de intercomunicação "mediante convênio" (ofício à Diretoria de Informática, autorização da Presidência), autenticação por usuário e senha; consulta pública (ConsultaPJe) aberta; processos sigilosos só para representante vinculado. A página do TJMA não menciona scraping nem certificado. — [TJMA: acesso automatizado](https://www.tjma.jus.br/midia/tecnologia/pagina/hotsite/509869/acesso-automatizado)

### Inferences
- A captura por OAB via DJEN é o caminho tecnicamente adotado pelo mercado (LegJur, Projuris), mas sem termos oficiais de API a que eu possa me referir. Para o SaaS, é preciso confirmar com o CNJ (PDPJ) se há API documentada e condição de uso por terceiros antes de depender dela.
- O DJEN não cobre intimações pessoais a entes públicos nem o Domicílio. Quem atende advogados de Fazenda/MP/DP precisaria de outra fonte; para advogado privado, DJEN cobre as intimações "não pessoais".
- Integração com o Domicílio via API parece desenhada para instituições/empresas (usuários compulsórios), não para um SaaS que atue por advogados; precisaria de consulta formal ao CNJ.

### Gaps
- Não encontrei documentação oficial (Swagger, termos, limites de taxa) de API do DJEN/Comunica PJe. Páginas CNJ (comunicacoes-processuais, Jus.br, alerta Domicílio) e a Res. CNJ 455/2022 (atos.cnj.jus.br) não puderam ser lidas.
- Nada encontrado sobre PDPJ-Cr (a pergunta cita "PDPJ-Cr") como API para terceiros comerciais. O manual do PortalExterno e docs.pdpj.jus.br apareceram em buscas, mas não os li.
- Não li o conteúdo do Jus.br; o resultado de busca indica só que unifica comunicações processuais e permite resposta direta pela advocacia.
- Requisitos exatos de convênio/certificado para acesso de fornecedores privados ao DJEN: não confirmados.

## 3. Provedores comerciais de monitoramento: o que vendem, preço, termos, confiabilidade, cobertura

### Takeaway
A única tabela de preços lida foi a da Judit (R$ 0,07 a R$ 1,50 por transação de monitoramento, e R$ 0,30 a R$ 1,50 por processo/mês no monitoramento via DJEN). Escavador, Digesto, Jusbrasil e Predictus não puderam ser verificados com preços ou termos; só há indícios.

### Cited Findings
- Judit, preços (pós-pago anual, tabela atualizada em abril/2026, sujeita a alteração), por faixa de consumo mensal de R$1k/3k/5k/10k/20k/35k: monitoramento processual R$1,50 / 1,13 / 1,02 / 0,90 / 0,68 / 0,45 por transação (atualização diária no mês inteiro, consulta inclusa); monitoramento de processo via DJEN R$1,35 / 1,00 / 0,74 / 0,55 / 0,41 / 0,30 por processo/mês; entidade via DJEN na mesma escala por bloco de 100 entregas; consulta processual R$0,25 a R$0,07 por transação; monitoramento de novas ações R$15 a R$10 por transação mais R$0,25 por processo capturado. — [Judit: Planos & Preços API](https://judit.io/planos-api/)
- Judit, pré-pago (pacotes R$5k a R$100k): monitoramento processual R$1,50 a R$0,68; via DJEN R$1,50 a R$0,55 por processo. Download de autos é cobrado à parte. — [Judit: Planos & Preços API](https://judit.io/planos-api/)
- Judit, promessas (alegações do fornecedor): "mais de 90 tribunais", crawlers sobre portais públicos, monitoramento 24x7 com webhooks, sandbox; preços "variam por volume, tribunais e funcionalidades". — [Judit: fornecedores no Brasil](https://judit.io/blog/apis-dados-juridicos-integracoes/api-consulta-processual-monitoramento-processual-fornecedores-brasil/)
- Judit descreve as fontes: DJEN e diários oficiais como camada oficial de publicação e prazos, mas não espelho completo da tramitação; acesso logado ao tribunal com menor latência mas dependente de credencial/perfil; consulta pública com limites de sigilo; fragmentação PJe, eproc, e-SAJ, Projudi, SEEU. — [Judit: fontes de dados](https://judit.io/blog/api-judit/fontes-de-dados-juridicas-tribunais-djen-diarios-oficiais-api-publica-e-privada/amp/) (blog de fornecedor)
- Escavador: resultados de busca mostram páginas de preços, API, webhooks e monitoramentos, mas as páginas retornaram erro e não obtive valores nem termos. — [Escavador: preços (não lido)](https://www.escavador.com/precos)
- Jusbrasil: apareceram páginas "Jusbrasil Pro" e de suporte, mas não li preço de API nem termos. — [Jusbrasil Pro (resultado de busca, não lido)](https://jusbrasil.com.br/pro)
- Outros nomes encontrados em fontes: Sedep (acompanhamento e publicações) e Promad/Publicações Online (publicações) aparecem em resultados de busca; não li conteúdo. — [Sedep](https://sedep.com.br/solucoes/acompanhamento-publicacoes); [Folha Vitória sobre Publicações Online e Promad](https://www.folhavitoria.com.br/geral/publicacoes-online-e-promad-expandem-servicos-para-apoiar-profissionais-juridico/)

### Inferences
- Com os preços da Judit, monitorar 1.000 processos via DJEN custa entre cerca de R$300 e R$1.350 por mês, conforme a faixa (R$0,30 a R$1,35 por processo/mês); o monitoramento processual por transação a R$0,45 a R$1,50 sugere custo comparável por processo-mês, dependendo de como "transação" é contada (a página não esclarece). Faça simulação com o fornecedor.
- Para referência de preço ao cliente final: o Astrea cobra a partir de R$209/mês (Up, 150 processos monitorados) e R$379 (500). Ver Q4. Isso limita a margem de revenda de monitoramento por processo.

### Gaps
- Escavador, Digesto, Jusbrasil API e Predictus: não encontrei fonte legível com preço, termos de revenda/uso comercial, SLA ou cobertura. Não os incluí com números. Predictus só aparece em resultado de busca sobre plataforma de análise judicial (NSC Total), sem conteúdo lido.
- Não verifiquei se os termos desses fornecedores permitem revenda ou incorporação em SaaS.
- Confiabilidade real (taxa de captura, latência medida): nenhuma fonte independente; só alegações dos próprios fornecedores.

## 4. Como Astrea, Projuris ADV, ADVBOX, EasyJur, Jusbrasil e Lavraria capturam publicações; riscos jurídicos

### Takeaway
Os concorrentes combinam leitura de diários oficiais/DJEN por nome e OAB, robôs que acompanham portais de tribunais e, em alguns casos, painel com credenciais do advogado. Os termos do Astrea mostram o modelo de risco: serviço "como está", responsabilidade do cliente por dados e prazos, e seguro garantia limitado. Não encontrei fonte legível sobre Jusbrasil, EasyJur (conteúdo) e Lavraria.

### Cited Findings
- Astrea, planos (anual, equivalente mensal): Light grátis por 1 ano, Up R$209, Smart R$379 (R$439 no mensal), Company R$689, VIP R$1.249. Processos monitorados com push: 40/150/500/1.000/2.000. Nomes para captura de publicações: nenhum/1/3/5/10. Robôs buscam processos por OAB ou número CNJ e atualizam diariamente em todos os planos; tratamento de publicações com IA (gera prazos/tarefas) só em Company e VIP. — [Astrea: planos e preços](https://www.aurum.com.br/astrea/planos-e-precos)
- Astrea, termos: publicações capturadas de diários oficiais que o cliente seleciona (3.1.4); "Captura Automática" de andamentos em sites de tribunais e órgãos como serviço informativo e complementar (3.1.3); indisponibilidade possível por mudanças em sites de tribunais (10.2); serviço "como está", sem garantia de funcionamento ininterrupto (14.3); sem responsabilidade por decisões tomadas com base na plataforma (14.4a); seguro garantia para falhas, erros, omissões e atrasos de publicações dos diários adicionados, com indenização limitada a 20% das mensalidades do ano anterior; cliente responsável por OAB e números corretos (9.4); processos em segredo de justiça exigem login, senha e CPF do cliente (3.2, 9.5). — [Termo de aceite e condições de uso do Astrea](https://lawinsider.com/pt/contracts/bluZcqXcfOV)
- Astrea afirma receber intimações e publicações "de forma automática" e notificar por e-mail e push; a página não explica o método (DJEN, OAB, certificado). — [Astrea: consultar intimação](https://www.aurum.com.br/blog/consultar-intimacao/)
- Projuris ADV: busca publicações por CNJ, OAB, nome ou termos cadastrados (individual ou em lote); Projuris Empresas afirma cobrir "mais de 70 tribunais" com robôs e acompanhamento diário de diários; riscos citados: portais indisponíveis, diários incompletos, cadastros errados, segredo de justiça e instabilidades exigindo conferência manual; revisão humana recomendada. A página admite que o ADV deixou de capturar intimações eletrônicas por um período. — [Projuris: monitoramento de publicações](https://www.projuris.com.br/blog/monitoramento-de-publicacoes/) (blog do fornecedor)
- Projuris ADV: DJEN como fonte de publicações, sem configuração adicional, em paralelo com "captura por painel" (PJe, e-SAJ) com credenciais autorizadas. — [Projuris: DJEN](https://www.projuris.com.br/blog/djen/)
- ADVBOX (descrição genérica, não do produto): captura por leitura de diários oficiais com "robôs de leitura" ou integração com sistemas de tribunais (PJe, e-SAJ, eproc, Projudi); a página não menciona número OAB nem certificado digital, nem diz qual método a ADVBOX usa; busca por CPF/CNPJ funciona só em alguns tribunais. — [ADVBOX: gestão de intimações e prazos](https://advbox.com.br/blog/gestao-de-intimacoes-e-prazos/)
- EasyJur e Lavraria: encontrei apenas listas de resultados de busca (páginas de EasyJur sobre prazos e monitoramento); não li o conteúdo. Nenhum resultado relevante apareceu para Lavraria. — [EasyJur: controle de prazos (não lido)](https://easyjur.com/blog/controle-prazos-processuais/)
- Escopo do que LegJur não cobre no DJEN (lista de limitações aplicável a qualquer capturador baseado só em DJEN): ver Q2. — [LegJur](https://www.legjur.com/intimacoes)

### Inferences
- O padrão de mercado inferido das fontes: (1) DJEN/diários por nome/OAB para intimações não pessoais; (2) robôs sobre portais públicos para andamentos; (3) painel com credenciais do advogado para PJe/e-SAJ onde necessário. O uso de credenciais de advogado (login/senha, e possivelmente certificado) por terceiros gera risco de termos de tribunais e LGPD; as fontes não analisam o ponto.
- Redução de risco contratual: copiar o modelo do Astrea (informativo/complementar, "como está", responsabilidade do cliente por cadastro e prazo, seguro garantia limitado) é viável, mas a cláusula de seguro exige um fornecedor de diários.
- Estimativa de preço de mercado: R$209 a R$1.249/mês no Astrea por faixa de processos monitorados.

### Gaps
- Não encontrei fonte sobre os mecanismos exatos de captura (certificado digital, robôs) de Astrea, ADVBOX, EasyJur, Jusbrasil e Lavraria; só descrições de marketing.
- Riscos jurídicos de scraping (termos de portais de tribunais, jurisprudência, parecer OAB/CNJ) e LGPD: nenhuma fonte jurídica específica lida, além de cláusulas LGPD dos termos do DataJud. Preciso de parecer jurídico.
- Preços e termos de ADVBOX, Projuris ADV, EasyJur e Jusbrasil não verificados (EasyJur tem página de planos nos resultados, não lida).

## 5. Recomendação de arquitetura e viabilidade comercial (com base nos fatos acima)

### Takeaway
É viável vender o SaaS sem capturar nada por conta própria no MVP: entrada manual de processos e publicações com cálculo de candidatos a prazo, avaliando em seguida a integração do DJEN por OAB e/ou um fornecedor privado contratado com termos de revenda. Não use a API pública do DataJud no produto pago sem autorização do CNJ.

### Cited Findings
- DataJud público: uso comercial proibido e sem garantia de atualidade. — [Termos V1.2](https://formularios.cnj.jus.br/wp-content/uploads/2023/11/Termos-de-uso-api-publica-V1.2.pdf)
- DJEN: consulta pública por OAB sem login, mas sem API oficial documentada nas fontes lidas; publicação gera ciência e início de prazo no dia útil seguinte. — [TJSC](https://www.tjsc.jus.br/web/processo-eletronico-eproc/-/consulta-de-publicacoes-no-diario-de-justica-eletronico-nacional-djen); [Protocolo TJMG](https://tjmg.jus.br/data/files/D4/44/4E/4A/FB82B91042A101B99128CCA8/Protocolo%20DJEN%20e%20Domicilio%20Judicial%20Eletronico%20_externos_%20-%20Ago%2025.pdf)
- Concorrentes tratam o prazo calculado como sugestão a conferir (LegJur marca "a conferir"; Projuris recomenda revisão humana). — [LegJur](https://www.legjur.com/intimacoes); [Projuris](https://www.projuris.com.br/blog/monitoramento-de-publicacoes/)
- Custo de revenda de monitoramento via fornecedor privado (exemplo Judit): R$0,30 a R$1,50 por processo/mês no DJEN. — [Judit](https://judit.io/planos-api/)

### Inferences
- Fase 1 (entrar já): cadastro manual de processos, colagem/importação de publicações e intimações (texto/PDF/e-mail), cálculo de candidatos a prazo com status "a conferir" e dia útil/feriados/recesso configuráveis, auditoria e avisos. Zero risco de fonte, e espelha como concorrentes apresentam prazo (sugestão a conferir).
- Fase 2 (antecipar): captura DJEN por OAB do usuário, com agrupamento de duplicatas e tratamento de homônimos e sufixos, ou via fornecedor privado de monitoramento via DJEN. Antes disso, enviar consulta formal ao CNJ sobre uso por terceiros e rate limit da API do DJEN, e checar termos do fornecedor sobre revenda.
- Fase 3: andamentos por fornecedor privado (por processo/mês), com repasse de custo no plano; evitar scraping próprio de portais e uso de login/senha de advogados até haver parecer jurídico.
- Domicílio Judicial e intimações pessoais a entes públicos ficam fora do DJEN; documentar a limitação ao cliente (como o LegJur) e prever entrada manual.
- Cláusulas contratuais: modelo "informativo/complementar", "como está", cliente responsável por cadastro de OAB/CNJ e conferência de prazos, limite de responsabilidade, como no Astrea.

### Gaps
- Não há parecer jurídico nem fonte oficial sobre a legalidade de acesso de terceiros ao DJEN por API ou sobre uso de credenciais de advogados por plataformas.
- Faltam cotações reais (Escavador, Digesto, Jusbrasil, Predictus) e termos de revenda para fechar a margem.
