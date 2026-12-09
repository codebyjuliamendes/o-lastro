-- 0004_tenants_jurisdiction_expand.sql
-- Refs: P-DAT-1 / PEND-F-05, CLAUDE.md §2 (jurisdição é atributo do tenant), ENV-021 (expandir/migrar/contrair), doc 04 §12.2(a).
-- FASE EXPANDIR: coluna nula (compatível com código N-1). NOT NULL = fase CONTRAIR, em release posterior, após backfill
-- e decisão da fundadora sobre o mapa de conformidade por UF (PEND-F-05). Esta migração NÃO cria o mapa por UF.
set lock_timeout = '3s';
set statement_timeout = '60s';

alter table app.tenants add column oab_seccional_uf char(2);
comment on column app.tenants.oab_seccional_uf is 'UF da seccional da OAB do escritório. Base das regras por UF (ex.: Res. OAB-RJ 616/2026 só no RJ). Nulo até o contrair.';

-- Constraint nova: not valid + validate (receita doc 04 §12.2). Lista fechada das 27 UFs.
alter table app.tenants add constraint tenants_oab_seccional_uf_ck
  check (oab_seccional_uf is null or oab_seccional_uf in
    ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')) not valid;
alter table app.tenants validate constraint tenants_oab_seccional_uf_ck;
