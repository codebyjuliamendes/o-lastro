-- 0041_phase3_summaries_drafts_approvals.sql
-- Fase 3 (PEND-V-84): resumo processual com citação (T3-021), minuta v-N com citação obrigatória, aprovação humana com hash por versão e invalidação por
-- edição (RI-3), achados do revisor por versão (EP-AIX-006..008), divergência entre documentos (T3-012) e concessão de suporte (T3-005: EP-SUP-001..003).
-- RI-1: o worker (IA) só PROPÕE (resumo, versão `ai_draft`, achado `open`); aprovar/rejeitar/resolver é ato humano carimbado pelo banco.
-- RI-2: item de resumo `fact` e afirmação de minuta exigem fonte (citação documento+página; fato com citação) conferida no COMMIT.
-- RI-3: hash da versão calculado pelo banco; aprovação só da versão mais recente em revisão e com o hash conferido; edição posterior = nova versão,
--       e a aprovação anterior deixa de valer (versão mais recente deixa de ser a aprovada; sem coluna mutável de "aprovada atual").
-- Forward-only; 0001-0040 intactas. VALIDATE em 0042; índices das FKs de tabelas existentes em 0043 (CONCURRENTLY).
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== Permissões =====================
insert into app.permissions (code, description, is_sensitive) values
  ('draft.create',    'Criar minuta do caso', false),
  ('draft.edit',      'Editar minuta (gera nova versão) e enviá-la à revisão', false),
  ('draft.approve',   'Aprovar, rejeitar ou devolver minuta (ato humano com hash da versão)', true),
  ('finding.resolve', 'Tratar achado do revisor (resolver ou dispensar com motivo)', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','draft.create'), ('admin','draft.create'), ('lawyer','draft.create'), ('paralegal','draft.create'),
  ('owner','draft.edit'),   ('admin','draft.edit'),   ('lawyer','draft.edit'),   ('paralegal','draft.edit'),
  ('owner','draft.approve'), ('lawyer','draft.approve'),   -- piso técnico: só papéis com habilitação profissional (RI-1)
  ('owner','finding.resolve'), ('lawyer','finding.resolve')
on conflict do nothing;

-- ===================== Tipos =====================
create type app.summary_section   as enum ('facts','parties','claims','inventory','timeline','pending');
create type app.draft_review_state as enum ('ai_draft','sealed','in_review','changes_requested','approved','rejected');
create type app.finding_category  as enum ('contradiction','document_divergence','unfilled_variable','missing_document','unsourced_reference','structural');
create type app.finding_severity  as enum ('info','warning','critical');
create type app.finding_status    as enum ('open','acknowledged','resolved','dismissed');
create type app.approval_decision as enum ('approved','rejected','changes_requested');

-- Operações assíncronas ganham os tipos novos (constraint recriada NOT VALID; VALIDATE em 0042).
alter table app.operations drop constraint operations_type_check;
alter table app.operations add constraint operations_type_check
  check (type in ('extraction','reprocess','summary','draft_generation','review','audit_export')) not valid;

-- ===================== Resumo processual (T3-021) =====================
create table app.case_summaries (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  ai_run_id        uuid not null,
  validated_facts  integer not null check (validated_facts >= 0),
  pending_facts    integer not null check (pending_facts >= 0),
  dropped_unsourced integer not null default 0 check (dropped_unsourced >= 0),
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_id, version_no),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict
);
create index case_summaries_run_idx on app.case_summaries (tenant_id, ai_run_id);
create trigger case_summaries_immutable before update or delete on app.case_summaries for each row execute function app.forbid_mutation();

create table app.case_summary_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  summary_id       uuid not null,
  case_id          uuid not null,
  section          app.summary_section not null,
  position         integer not null check (position >= 0),
  kind             text not null check (kind in ('fact','pending')),
  text             text not null check (length(btrim(text)) > 0),
  fact_id          uuid,
  event_date       date,
  date_ambiguous   boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, summary_id, section, position),
  check ((kind = 'fact') = (fact_id is not null)),
  foreign key (tenant_id, summary_id) references app.case_summaries (tenant_id, id) on delete restrict,
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id) on delete restrict
);
create index summary_items_case_idx on app.case_summary_items (tenant_id, case_id);
create index summary_items_fact_idx on app.case_summary_items (tenant_id, fact_id) where fact_id is not null;
create trigger case_summary_items_immutable before update or delete on app.case_summary_items for each row execute function app.forbid_mutation();

-- ===================== Minutas (container) e versões =====================
create table app.drafts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  title            text not null check (length(btrim(title)) > 0 and length(title) <= 300),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index drafts_case_idx on app.drafts (tenant_id, case_id, created_at, id);
create index drafts_created_by_idx on app.drafts (tenant_id, created_by);
create trigger drafts_touch before update on app.drafts for each row execute function app.touch_row();
create trigger drafts_human_stamp before insert on app.drafts for each row execute function app.require_human_stamp('created_by');

create table app.draft_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  draft_id         uuid not null,
  case_id          uuid not null,
  version_no       integer not null check (version_no > 0),
  parent_version_id uuid,
  content          jsonb not null check (jsonb_typeof(content) = 'object' and jsonb_typeof(content -> 'blocks') = 'array'),
  content_sha256   bytea not null default '\x00'::bytea,        -- recalculado pelo gatilho BEFORE INSERT: o banco é a autoridade (RI-3)
  unfilled_variables integer not null default 0 check (unfilled_variables >= 0),
  change_note      text,
  created_by_actor app.actor_type not null,
  created_by       uuid,
  ai_run_id        uuid,
  review_state     app.draft_review_state not null,
  state_changed_at timestamptz not null default now(),
  created_txid     bigint not null default txid_current(),
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  unique (tenant_id, draft_id, version_no),
  check (created_by_actor <> 'ai' or ai_run_id is not null),
  check (created_by_actor in ('ai','system') or created_by is not null),
  foreign key (tenant_id, draft_id, case_id) references app.drafts (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, parent_version_id) references app.draft_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict
);
create index draft_versions_draft_idx on app.draft_versions (tenant_id, draft_id, version_no desc);
create index draft_versions_case_idx on app.draft_versions (tenant_id, case_id);
create index draft_versions_parent_idx on app.draft_versions (tenant_id, parent_version_id) where parent_version_id is not null;
create index draft_versions_creator_idx on app.draft_versions (tenant_id, created_by) where created_by is not null;
create index draft_versions_ai_run_idx on app.draft_versions (tenant_id, ai_run_id) where ai_run_id is not null;
create index draft_versions_review_queue_idx on app.draft_versions (tenant_id, case_id) where review_state = 'in_review';
-- Conteúdo, hash e proveniência são imutáveis; só o ESTADO muda (gatilho de transição abaixo).
create trigger draft_versions_immutable before update or delete on app.draft_versions
  for each row execute function app.forbid_column_change('tenant_id','draft_id','case_id','version_no','parent_version_id','content','content_sha256',
                                                         'unfilled_variables','change_note','created_by_actor','created_by','ai_run_id','created_txid','created_at');

create function app.draft_versions_before_insert() returns trigger language plpgsql set search_path = public, extensions, pg_temp as $$
declare v_latest record;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.draft_id::text, 41));      -- serializa a numeração por minuta
  select id, version_no into v_latest from app.draft_versions where tenant_id = new.tenant_id and draft_id = new.draft_id order by version_no desc limit 1;
  new.version_no := coalesce(v_latest.version_no, 0) + 1;
  new.parent_version_id := v_latest.id;
  new.content_sha256 := extensions.digest(convert_to(new.content::text, 'UTF8'), 'sha256');
  new.unfilled_variables := (select count(*)::int from jsonb_array_elements(new.content -> 'blocks') b where b ->> 'type' = 'placeholder');
  return new;
end $$;
create trigger draft_versions_before_insert before insert on app.draft_versions for each row execute function app.draft_versions_before_insert();

-- Referências: afirmação do texto -> fato (que tem citação documento+página) ou citação jurídica com resultado do VERIFICADOR (RI-2).
create table app.draft_version_references (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  draft_version_id uuid not null,
  case_id          uuid not null,
  anchor           text not null check (length(anchor) between 1 and 100),
  ref_kind         text not null check (ref_kind in ('fact','legal')),
  fact_id          uuid,
  legal_kind       text check (legal_kind in ('statute','precedent')),
  legal_reference  text check (length(legal_reference) <= 500),
  verification     text check (verification in ('verified','unverified')),
  source_ref       text,
  source_sha256    bytea check (source_sha256 is null or octet_length(source_sha256) = 32),
  verified_at      timestamptz,
  verifier         text,
  created_at       timestamptz not null default now(),
  unique (tenant_id, id),
  check ((ref_kind = 'fact') = (fact_id is not null)),
  check (ref_kind = 'fact' or (legal_kind is not null and legal_reference is not null and verification is not null and verifier is not null)),
  check (verification is distinct from 'verified' or (source_ref is not null and source_sha256 is not null and verified_at is not null)),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id) on delete restrict
);
create index draft_refs_ver_idx on app.draft_version_references (tenant_id, draft_version_id, anchor);
create index draft_refs_fact_idx on app.draft_version_references (tenant_id, fact_id) where fact_id is not null;
create index draft_refs_case_idx on app.draft_version_references (tenant_id, case_id);
create trigger draft_refs_immutable before update or delete on app.draft_version_references for each row execute function app.forbid_mutation();

-- A referência só nasce na MESMA transação que criou a versão (versão aprovada/enviada não ganha fonte depois) e não aponta fato rejeitado.
create function app.draft_refs_guard() returns trigger language plpgsql as $$
declare v_tx bigint; v_status app.fact_status;
begin
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  select created_txid into v_tx from app.draft_versions where tenant_id = new.tenant_id and id = new.draft_version_id;
  if v_tx is distinct from txid_current() then
    raise exception 'referência só pode ser gravada na transação que criou a versão' using errcode = '55000';
  end if;
  if new.fact_id is not null then
    select status into v_status from app.extracted_facts where tenant_id = new.tenant_id and id = new.fact_id;
    if v_status = 'rejected' then raise exception 'fato rejeitado não pode fundamentar a minuta' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
create trigger draft_refs_guard before insert on app.draft_version_references for each row execute function app.draft_refs_guard();

-- RI-2 no COMMIT: bloco `assertion` exige referência a fato; bloco `legal_citation` exige referência jurídica (verificada ou marcada sem fonte).
create function app.assert_draft_sources() returns trigger language plpgsql as $$
declare b jsonb; v_id text; v_type text;
begin
  for b in select * from jsonb_array_elements(new.content -> 'blocks') loop
    v_id := b ->> 'id'; v_type := b ->> 'type';
    if v_id is null or length(v_id) not between 1 and 100 then
      raise exception 'bloco sem id válido' using errcode = '23514';
    end if;
    if v_type not in ('text','assertion','legal_citation','placeholder') then
      raise exception 'tipo de bloco inválido: %', v_type using errcode = '23514';
    end if;
    if v_type = 'assertion' and not exists (select 1 from app.draft_version_references r
        where r.tenant_id = new.tenant_id and r.draft_version_id = new.id and r.anchor = v_id and r.ref_kind = 'fact') then
      raise exception 'afirmação % sem fato com citação (RI-2)', v_id using errcode = '23514';
    end if;
    if v_type = 'legal_citation' and not exists (select 1 from app.draft_version_references r
        where r.tenant_id = new.tenant_id and r.draft_version_id = new.id and r.anchor = v_id and r.ref_kind = 'legal') then
      raise exception 'citação jurídica % sem resultado do verificador (RI-2)', v_id using errcode = '23514';
    end if;
  end loop;
  return null;
end $$;
create constraint trigger draft_versions_need_sources after insert on app.draft_versions
  deferrable initially deferred for each row execute function app.assert_draft_sources();

-- ===================== Achados do revisor (por versão ou do caso) =====================
create table app.review_findings (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  draft_version_id uuid,
  category         app.finding_category not null,
  severity         app.finding_severity not null,
  status           app.finding_status not null default 'open',
  rule_code        text not null check (rule_code ~ '^[a-z][a-z0-9_]{2,60}$'),
  message          text not null check (length(btrim(message)) > 0 and length(message) <= 2000),
  anchor           text,
  ai_run_id        uuid not null,
  resolved_by      uuid,
  resolved_at      timestamptz,
  resolution_note  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  check (draft_version_id is not null or category in ('document_divergence','missing_document')),
  check ((status = 'open') = (resolved_by is null and resolved_at is null)),
  check (status not in ('resolved','dismissed') or length(btrim(coalesce(resolution_note, ''))) >= 3),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict,
  foreign key (tenant_id, resolved_by) references app.memberships (tenant_id, id) on delete restrict
);
create index findings_case_idx on app.review_findings (tenant_id, case_id, created_at, id);
create index findings_ver_idx on app.review_findings (tenant_id, draft_version_id, created_at, id) where draft_version_id is not null;
create unique index findings_dedupe_ver_uq on app.review_findings (tenant_id, draft_version_id, rule_code, coalesce(anchor, '')) where draft_version_id is not null;
create unique index findings_dedupe_case_uq on app.review_findings (tenant_id, case_id, rule_code, coalesce(anchor, '')) where draft_version_id is null;
create index findings_run_idx on app.review_findings (tenant_id, ai_run_id);
create index findings_resolved_by_idx on app.review_findings (tenant_id, resolved_by) where resolved_by is not null;
create index findings_open_critical_idx on app.review_findings (tenant_id, draft_version_id) where status = 'open' and severity = 'critical';

-- RI-1: tratar achado é ato humano com finding.resolve; proveniência imutável; decide-se uma vez; carimbo do próprio ator.
create function app.review_findings_guard() returns trigger language plpgsql as $$
begin
  if (new.tenant_id, new.case_id, new.draft_version_id, new.category, new.severity, new.rule_code, new.message, new.anchor, new.ai_run_id, new.created_at)
     is distinct from (old.tenant_id, old.case_id, old.draft_version_id, old.category, old.severity, old.rule_code, old.message, old.anchor, old.ai_run_id, old.created_at) then
    raise exception 'campos de proveniência do achado são imutáveis' using errcode = '55000';
  end if;
  perform app.assert_human_staff();
  if not app.has_permission('finding.resolve') then raise exception 'sem permissão finding.resolve' using errcode = 'P0403'; end if;
  if old.status <> 'open' then raise exception 'achado já tratado por pessoa' using errcode = '55000'; end if;
  if new.status not in ('resolved','dismissed') then raise exception 'achado só muda por tratamento (resolver ou dispensar)' using errcode = '55000'; end if;
  new.resolved_by := app.membership_id();
  new.resolved_at := clock_timestamp();
  return new;
end $$;
create trigger review_findings_guard before update on app.review_findings for each row execute function app.review_findings_guard();
create trigger review_findings_human_stamp before update on app.review_findings for each row execute function app.require_human_stamp('resolved_by');
create trigger review_findings_touch before update on app.review_findings for each row execute function app.touch_row();

-- ===================== Aprovações (append-only; RI-1/RI-3/RI-5) =====================
create table app.approvals (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references app.tenants(id) on delete restrict,
  case_id               uuid not null,
  draft_version_id      uuid not null,
  decision              app.approval_decision not null,
  decided_by            uuid not null,                           -- SEMPRE membership humana (nunca NULL, nunca IA)
  decided_at            timestamptz not null default clock_timestamp(),
  reason                text,
  content_sha256        bytea check (content_sha256 is null or octet_length(content_sha256) = 32),
  artifact_hashes       jsonb check (artifact_hashes is null or jsonb_typeof(artifact_hashes) = 'object'),   -- docx/pdf: só quando a exportação existir (T4-011 bloqueado)
  acknowledged_findings uuid[] not null default '{}',
  findings_report_sha256 bytea check (findings_report_sha256 is null or octet_length(findings_report_sha256) = 32),
  client_ip             inet,
  request_id            uuid,
  unique (tenant_id, id),
  check (decision = 'approved' or length(btrim(coalesce(reason, ''))) >= 3),
  check (decision <> 'approved' or content_sha256 is not null),
  foreign key (tenant_id, draft_version_id, case_id) references app.draft_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id) on delete restrict
);
create unique index approvals_one_approved_per_version on app.approvals (draft_version_id) where decision = 'approved';
create index approvals_case_idx on app.approvals (tenant_id, case_id, decided_at desc);
create index approvals_ver_idx on app.approvals (tenant_id, draft_version_id, decided_at, id);
create index approvals_decided_by_idx on app.approvals (tenant_id, decided_by, decided_at desc);
create trigger approvals_immutable before update or delete on app.approvals for each row execute function app.forbid_mutation();

create function app.approvals_guard() returns trigger language plpgsql as $$
declare v record; v_latest int; v_open int; v_bad int;
begin
  perform app.assert_human_staff();
  if not app.has_permission('draft.approve') then raise exception 'sem permissão draft.approve' using errcode = 'P0403'; end if;
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if new.decided_by is distinct from app.membership_id() then raise exception 'decisão só pelo próprio usuário autenticado' using errcode = 'P0403'; end if;
  select * into v from app.draft_versions where tenant_id = new.tenant_id and id = new.draft_version_id;
  if not found then raise exception 'versão inexistente ou fora do escopo' using errcode = '42501'; end if;
  if v.case_id is distinct from new.case_id then raise exception 'caso divergente da versão' using errcode = '23514'; end if;
  if v.review_state <> 'in_review' then raise exception 'versão não está em revisão (estado %)', v.review_state using errcode = '55000'; end if;
  select max(version_no) into v_latest from app.draft_versions where tenant_id = new.tenant_id and draft_id = v.draft_id;
  if v.version_no <> v_latest then raise exception 'há versão mais recente: esta aprovação não vale (RI-3)' using errcode = '55000'; end if;
  if new.decision = 'approved' then
    if new.content_sha256 is distinct from v.content_sha256 then
      raise exception 'hash conferido diverge do hash da versão (RI-3)' using errcode = '23514';
    end if;
    select count(*) into v_open from app.review_findings f
     where f.tenant_id = new.tenant_id and f.draft_version_id = v.id and f.severity = 'critical' and f.status = 'open';
    if v_open > 0 then raise exception 'há % achado(s) crítico(s) em aberto: tratar antes de aprovar', v_open using errcode = '55000'; end if;
    select count(*) into v_bad from app.draft_version_references r
     where r.tenant_id = new.tenant_id and r.draft_version_id = v.id and r.ref_kind = 'legal' and r.verification is distinct from 'verified';
    if v_bad > 0 then raise exception 'há citação jurídica sem fonte verificada (RI-2)' using errcode = '55000'; end if;
  end if;
  select count(*) into v_bad from unnest(new.acknowledged_findings) a
   where not exists (select 1 from app.review_findings f where f.tenant_id = new.tenant_id and f.id = a and f.draft_version_id = v.id);
  if v_bad > 0 then raise exception 'achado reconhecido não pertence à versão' using errcode = '23514'; end if;
  new.findings_report_sha256 := extensions.digest(convert_to(coalesce((select string_agg(f.id::text || ':' || f.severity::text || ':' || f.status::text, ',' order by f.id)
       from app.review_findings f where f.tenant_id = new.tenant_id and f.draft_version_id = v.id), ''), 'UTF8'), 'sha256');
  return new;
end $$;
create trigger approvals_guard before insert on app.approvals for each row execute function app.approvals_guard();
create trigger approvals_human_stamp before insert on app.approvals for each row execute function app.require_human_stamp('decided_by');

-- A decisão aplica o estado da versão (a transição só é aceita pelo gatilho se houver aprovação do próprio ator).
create function app.approvals_apply() returns trigger language plpgsql as $$
begin
  update app.draft_versions set review_state = new.decision::text::app.draft_review_state, state_changed_at = clock_timestamp()
   where tenant_id = new.tenant_id and id = new.draft_version_id;
  return null;
end $$;
create trigger approvals_apply after insert on app.approvals for each row execute function app.approvals_apply();

create function app.draft_versions_state_guard() returns trigger language plpgsql as $$
declare v_latest int;
begin
  if new.review_state = old.review_state then return new; end if;
  perform app.assert_human_staff();
  select max(version_no) into v_latest from app.draft_versions where tenant_id = old.tenant_id and draft_id = old.draft_id;
  if old.version_no <> v_latest then raise exception 'há versão mais recente: estado desta versão não muda' using errcode = '55000'; end if;
  if new.review_state = 'in_review' and old.review_state in ('ai_draft','sealed','changes_requested') then
    if not app.has_permission('draft.edit') then raise exception 'sem permissão draft.edit' using errcode = 'P0403'; end if;
  elsif new.review_state in ('approved','rejected','changes_requested') and old.review_state = 'in_review' then
    if not app.has_permission('draft.approve') then raise exception 'sem permissão draft.approve' using errcode = 'P0403'; end if;
    if not exists (select 1 from app.approvals a where a.tenant_id = old.tenant_id and a.draft_version_id = old.id
                      and a.decision::text = new.review_state::text and a.decided_by = app.membership_id()) then
      raise exception 'transição exige decisão registrada do próprio ator (RI-1)' using errcode = '55000';
    end if;
  else
    raise exception 'transição de % para % não permitida', old.review_state, new.review_state using errcode = '55000';
  end if;
  new.state_changed_at := clock_timestamp();
  return new;
end $$;
create trigger draft_versions_state_guard before update on app.draft_versions for each row execute function app.draft_versions_state_guard();

-- ===================== Concessão de suporte (T3-005; EP-SUP-001..003) =====================
create table app.support_access_grants (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references app.tenants(id) on delete restrict,
  reason       text not null check (length(btrim(reason)) between 5 and 1000),
  scope        text[] not null check (cardinality(scope) between 1 and 4 and scope <@ array['diagnostics','case_metadata','case_content','audit_read']),
  granted_by   uuid not null,
  granted_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  revoked_by   uuid,
  unique (tenant_id, id),
  check (expires_at > granted_at and expires_at <= granted_at + interval '7 days'),
  check ((revoked_at is null) = (revoked_by is null)),
  foreign key (tenant_id, granted_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, revoked_by) references app.memberships (tenant_id, id) on delete restrict
);
create index support_grants_tenant_idx on app.support_access_grants (tenant_id, granted_at desc, id);
create index support_grants_granted_by_idx on app.support_access_grants (tenant_id, granted_by);
create index support_grants_revoked_by_idx on app.support_access_grants (tenant_id, revoked_by) where revoked_by is not null;
create trigger support_grants_immutable before update or delete on app.support_access_grants
  for each row execute function app.forbid_column_change('tenant_id','reason','scope','granted_by','granted_at','expires_at');
create function app.support_grants_guard() returns trigger language plpgsql as $$
begin
  perform app.assert_human_staff();
  if old.revoked_at is not null then raise exception 'concessão já revogada' using errcode = '55000'; end if;
  new.revoked_by := app.membership_id();
  new.revoked_at := clock_timestamp();
  return new;
end $$;
create trigger support_grants_guard before update on app.support_access_grants for each row execute function app.support_grants_guard();
create trigger support_grants_human_stamp before insert on app.support_access_grants for each row execute function app.require_human_stamp('granted_by');

-- ===================== Citações: novos donos (item de resumo, achado de divergência) =====================
alter table app.citations alter column fact_id drop not null;   -- lint:allow MIG-REWRITE metadado apenas (DROP NOT NULL não reescreve)
alter table app.citations add column summary_item_id uuid;
alter table app.citations add column finding_id uuid;
alter table app.citations add constraint citations_one_owner_chk check (num_nonnulls(fact_id, summary_item_id, finding_id) = 1) not valid;
alter table app.citations add constraint citations_summary_item_fk
  foreign key (tenant_id, summary_item_id) references app.case_summary_items (tenant_id, id) on delete restrict not valid;
alter table app.citations add constraint citations_finding_fk
  foreign key (tenant_id, finding_id) references app.review_findings (tenant_id, id) on delete restrict not valid;

-- RI-2: item `fact` do resumo nasce com citação (checado no COMMIT); divergência entre documentos cita AMBOS (>= 2 versões de documento distintas).
create function app.assert_summary_item_cited() returns trigger language plpgsql as $$
begin
  if new.kind = 'fact' and not exists (select 1 from app.citations c where c.tenant_id = new.tenant_id and c.summary_item_id = new.id) then
    raise exception 'item de resumo % sem citação documento+página (RI-2)', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger summary_items_need_citation after insert on app.case_summary_items
  deferrable initially deferred for each row execute function app.assert_summary_item_cited();
create function app.assert_divergence_cites_both() returns trigger language plpgsql as $$
begin
  if new.category = 'document_divergence' and (select count(distinct c.document_version_id) from app.citations c where c.tenant_id = new.tenant_id and c.finding_id = new.id) < 2 then
    raise exception 'divergência % deve citar os dois documentos (documento+página)', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger findings_divergence_cites_both after insert on app.review_findings
  deferrable initially deferred for each row execute function app.assert_divergence_cites_both();

-- ===================== Trilha de auditoria (RI-5) =====================
create trigger drafts_audit               after insert or update or delete on app.drafts                 for each row execute function audit.capture();
create trigger draft_versions_audit       after insert or update or delete on app.draft_versions         for each row execute function audit.capture('content');
create trigger review_findings_audit      after insert or update or delete on app.review_findings        for each row execute function audit.capture('message','resolution_note');
create trigger approvals_audit            after insert or update or delete on app.approvals              for each row execute function audit.capture('reason');
create trigger support_grants_audit       after insert or update or delete on app.support_access_grants   for each row execute function audit.capture('reason');
create trigger case_summaries_audit       after insert on app.case_summaries                             for each row execute function audit.capture();

-- ===================== RLS =====================
alter table app.case_summaries           enable row level security; alter table app.case_summaries           force row level security;
alter table app.case_summary_items       enable row level security; alter table app.case_summary_items       force row level security;
alter table app.drafts                   enable row level security; alter table app.drafts                   force row level security;
alter table app.draft_versions           enable row level security; alter table app.draft_versions           force row level security;
alter table app.draft_version_references enable row level security; alter table app.draft_version_references force row level security;
alter table app.review_findings          enable row level security; alter table app.review_findings          force row level security;
alter table app.approvals                enable row level security; alter table app.approvals                force row level security;
alter table app.support_access_grants    enable row level security; alter table app.support_access_grants    force row level security;

create policy case_summaries_select on app.case_summaries for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy case_summaries_insert on app.case_summaries for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and app.can_access_case(case_id));
create policy summary_items_select on app.case_summary_items for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy summary_items_insert on app.case_summary_items for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and app.can_access_case(case_id));

create policy drafts_select on app.drafts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy drafts_insert on app.drafts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('draft.create')) and app.can_access_case(case_id));
create policy drafts_update on app.drafts for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('draft.edit')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('draft.edit')) and app.can_access_case(case_id));

create policy draft_versions_select on app.draft_versions for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
-- RI-1: o worker só cria versão `ai_draft` (ator ai/system, com execução de IA); staff só cria versão humana `sealed` carimbada com o próprio membership.
create policy draft_versions_insert on app.draft_versions for insert
  with check (tenant_id = (select app.tenant_id()) and app.can_access_case(case_id) and (
    ((select app.actor_kind()) = 'system' and created_by_actor in ('ai','system') and review_state = 'ai_draft' and created_by is null)
    or ((select app.actor_kind()) = 'staff' and (select app.has_permission('draft.edit')) and created_by_actor = 'user'
        and created_by = (select app.membership_id()) and review_state = 'sealed')));
create policy draft_versions_update on app.draft_versions for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('draft.edit')) or (select app.has_permission('draft.approve'))) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff'
         and ((select app.has_permission('draft.edit')) or (select app.has_permission('draft.approve'))) and app.can_access_case(case_id));

create policy draft_refs_select on app.draft_version_references for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy draft_refs_insert on app.draft_version_references for insert
  with check (tenant_id = (select app.tenant_id()) and app.can_access_case(case_id)
              and ((select app.actor_kind()) = 'system' or ((select app.actor_kind()) = 'staff' and (select app.has_permission('draft.edit')))));

create policy findings_select on app.review_findings for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy findings_insert on app.review_findings for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and status = 'open' and resolved_by is null and resolved_at is null
              and app.can_access_case(case_id));
create policy findings_update on app.review_findings for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finding.resolve')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('finding.resolve')) and app.can_access_case(case_id));

create policy approvals_select on app.approvals for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy approvals_insert on app.approvals for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('draft.approve')) and app.can_access_case(case_id));

create policy support_grants_select on app.support_access_grants for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('support.grant')));
create policy support_grants_insert on app.support_access_grants for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('support.grant')));
create policy support_grants_update on app.support_access_grants for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('support.grant')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('support.grant')));

-- ===================== Privilégios mínimos =====================
revoke all on app.case_summaries, app.case_summary_items, app.drafts, app.draft_versions, app.draft_version_references, app.review_findings, app.approvals,
              app.support_access_grants from public;
grant select on app.case_summaries, app.case_summary_items to app_backend;
grant select, insert on app.case_summaries, app.case_summary_items to app_worker;             -- só PROPÕE; imutáveis
grant select, insert on app.drafts to app_backend;
grant update (title, updated_at, row_version) on app.drafts to app_backend;
grant select on app.drafts to app_worker;
grant select, insert on app.draft_versions, app.draft_version_references to app_backend, app_worker;   -- worker: só versão ai_draft (RLS)
grant update (review_state, state_changed_at) on app.draft_versions to app_backend;           -- transição validada pelo gatilho; worker sem UPDATE
grant select, insert on app.review_findings to app_backend, app_worker;
grant update (status, resolved_by, resolved_at, resolution_note, updated_at, row_version) on app.review_findings to app_backend;
grant select, insert on app.approvals to app_backend;                                         -- worker: NENHUM privilégio (RI-1/RI-3)
grant select, insert on app.support_access_grants to app_backend;
grant update (revoked_at, revoked_by) on app.support_access_grants to app_backend;

-- ===================== Worker lê o canal do contato para enviar (V-80): SELECT apenas, ator system, mesmo tenant =====================
-- O endereço está CIFRADO (cofre); o worker o abre só para entregar a mensagem. Sem INSERT/UPDATE/DELETE no canal.
create policy contact_channels_system_select on app.contact_channels for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system');
grant select on app.contact_channels to app_worker;
