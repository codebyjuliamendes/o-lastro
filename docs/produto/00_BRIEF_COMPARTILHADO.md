# Brief compartilhado — Plataforma de Gestão Jurídica com IA (todos os agentes leem)

## Contexto
Fundadora: Júlia (UFMA, São Luís/MA). SaaS multi-tenant para escritórios de advocacia, backend primeiro, front depois. Quer produto COMPLETO e superior aos concorrentes — sem cortar escopo; o que muda é a ORDEM de construção, não o que entra.
Fontes: spec PDF em /mnt/user-data/uploads/ (arquivo "Especifica__o_Completa..."); benchmarking em /home/claude/reports/Benchmarking software jurídico Brasil.md (notas em /home/claude/research_notes/Benchmarking software jurídico Brasil/). LEIA o benchmarking antes de escrever.

## Stack (da spec)
Next.js+TS, Tailwind+shadcn/ui, NestJS, Supabase (Postgres+RLS por tenant_id, Auth/magic link, Storage com URL assinada, Queues, Cron, Edge Functions, Realtime), pgvector, abstração Gemini/Claude com zero data retention, Meta WhatsApp Cloud API, workers Node/Python (OCR, extração, preenchimento DOCX/PDF).

## Regras invioláveis de produto
1. IA nunca aprova, assina ou protocola — trava técnica, não só política.
2. Todo dado extraído cita documento + página (rastreabilidade).
3. Exportação só após aprovação formal e idêntica à última versão aprovada.
4. Prazos internos automatizados; prazos processuais sempre manuais/confirmados por humano.
5. Histórico de auditoria e versões imutável.
6. Índice de Preparação Processual por caso.
7. Isolamento por tenant provado por testes automatizados em CI.

## Diferenciais (ranking do benchmarking)
1 Governança com aprovação humana registrada; 2 Rastreabilidade por página + revisor assistivo; 3 Implantação assistida no Nordeste/São Luís; 4 Índice de Preparação / gestão de equipe; 5 Minuta no .docx do escritório (mais fraco).
Mercado: entrada R$209–229/mês nos concorrentes; nenhum documenta rastreabilidade por página nem trava técnica de aprovação. Evidência é majoritariamente marketing de fornecedor; "não encontrado" ≠ "não existe".

## Regulação
OAB Recomendação 01/2024 (conferir texto no PDF oficial; NÃO citar itens como literais), Resolução OAB-RJ 616/2026 (ad referendum), LGPD. Marque como "verificar" o que não confirmou.

## Decisões em aberto (D1–D5) — o Arquiteto propõe, com ADR
D1 fronteira NestJS x Edge Functions x workers; D2 linguagem única de worker; D3 RLS + autorização na aplicação; D4 provedor de IA único atrás de interface; D5 limites do Supabase Queues.
Hipóteses a validar: H1 fidelidade DOCX; H2 OCR+LLM com página; H3 zero retention; H4 cliente sobe docs via WhatsApp; H5 aprovação de templates Meta; H6 confiança do advogado na triagem citada; H7 disposição a pagar.

## Regras de escrita
- PT-BR formal, técnico, denso. Sem enrolação. Markdown com títulos numerados, tabelas onde comparar, listas de verificação onde aplicável.
- NÃO invente nomes de pacotes, flags, APIs, limites ou preços. Se não tem certeza: "VERIFICAR: <o quê>" e liste em seção "Pendências de verificação" ao final.
- Cada requisito/decisão com ID estável (ex.: REQ-DOC-001, ADR-003) para referência cruzada entre documentos.
- Sem datas de calendário; use fases/ordem.
- Salve na pasta /home/claude/docs_produto/ com o nome indicado. Ao fim, responda só: caminho do arquivo, nº de IDs criados, e as 3 maiores pendências.
