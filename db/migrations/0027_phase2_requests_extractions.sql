-- 0027_phase2_requests_extractions.sql
-- Fase 2 (T2-xxx), recorte do back SEM portal/consentimento (PEND-V-68): solicitações documentais, páginas/texto (OCR double), execuções de IA,
-- fatos extraídos + citações (RI-2) e conferência humana (RI-1). Forward-only; 0001-0022 intocadas.
-- Desvio registrado: client_contacts MÍNIMO (sem e-mail/telefone/canal/consentimento: base legal pendente, PEND-V-68).
set lock_timeout = '3s';
set statement_timeout = '60s';

create type app.request_status      as enum ('draft','sent','partial','complete','overdue','canceled');
create type app.request_item_status as enum ('pending','received','under_review','approved','rejected','waived');
create type app.ai_purpose          as enum ('classification','extraction','summary','draft_generation','draft_adjustment','review','client_message','quality_check');
create type app.ai_run_status       as enum ('queued','running','succeeded','failed','canceled');
create type app.text_source         as enum ('native_pdf','ocr','manual_correction');
create type app.fact_type           as enum ('date','amount','party_qualification','identifier','address','event','clause','claim','other');
create type app.fact_status         as enum ('proposed','confirmed','corrected','rejected');

insert into app.permissions (code, description, is_sensitive) values
  ('request.write','Criar e gerir solicitações documentais', false),
  ('fact.review','Conferir, corrigir e aprovar fatos extraídos (ato humano)', true);
insert into app.default_role_permissions (role, permission_code) values
  ('owner','request.write'), ('admin','request.write'), ('lawyer','request.write'), ('paralegal','request.write'),
  ('owner','fact.review'), ('lawyer','fact.review')
on conflict do nothing;

-- ===================== Contatos do cliente (mínimo) =====================
create table app.client_contacts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references app.tenants(id) on delete restrict,
  client_id   uuid not null,
  name        text not null check (length(btrim(name)) > 0),
  role_label  text,
  is_primary  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references app.clients (tenant_id, id) on delete restrict
);
create index client_contacts_client_idx on app.client_contacts (tenant_id, client_id);

-- ===================== Execuções de IA (manifesto, nunca o texto; ZDR atestado) =====================
create table app.ai_runs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid,
  purpose          app.ai_purpose not null,
  status           app.ai_run_status not null default 'succeeded',
  provider         text not null,
  model            text not null,
  prompt_template  text not null,
  prompt_version   text not null,
  input_manifest   jsonb not null default '{}'::jsonb check (jsonb_typeof(input_manifest) = 'object'),
  input_sha256     bytea,
  tokens_in        integer check (tokens_in >= 0),
  tokens_out       integer check (tokens_out >= 0),
  retention_policy text not null,
  zdr_attested     boolean not null check (zdr_attested),
  error_code       text,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict
);
create index ai_runs_case_idx on app.ai_runs (tenant_id, case_id, created_at desc);

-- ===================== Páginas e texto (cada revisão é imutável) =====================
create table app.document_pages (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  document_version_id uuid not null,
  case_id             uuid not null,
  page_no             integer not null check (page_no > 0),
  legibility_score    numeric(4,3) check (legibility_score between 0 and 1),
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  unique (document_version_id, page_no),
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete restrict
);
create index document_pages_case_idx on app.document_pages (tenant_id, case_id);

create table app.document_page_texts (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  page_id             uuid not null,
  document_version_id uuid not null,
  case_id             uuid not null,
  page_no             integer not null check (page_no > 0),
  revision            integer not null check (revision > 0),
  source              app.text_source not null,
  engine              text,
  confidence          numeric(4,3) check (confidence between 0 and 1),
  text                text not null,
  text_sha256         bytea not null check (octet_length(text_sha256) = 32),
  ai_run_id           uuid,
  created_at          timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, document_version_id, page_no),
  unique (page_id, revision),
  foreign key (tenant_id, page_id) references app.document_pages (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict
);
create index document_page_texts_page_idx on app.document_page_texts (tenant_id, page_id);
create index document_page_texts_ver_idx on app.document_page_texts (tenant_id, document_version_id, page_no);
create index document_page_texts_case_idx on app.document_page_texts (tenant_id, case_id);
create index document_page_texts_ai_run_idx on app.document_page_texts (tenant_id, ai_run_id);
create trigger document_page_texts_immutable before update or delete on app.document_page_texts for each row execute function app.forbid_mutation();
create trigger document_pages_immutable before update or delete on app.document_pages for each row execute function app.forbid_mutation();
create trigger ai_runs_immutable before update or delete on app.ai_runs for each row execute function app.forbid_mutation();

-- ===================== Solicitações documentais =====================
create table app.document_requests (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  contact_id       uuid not null,
  title            text not null check (length(btrim(title)) > 0),
  status           app.request_status not null default 'draft',
  due_at           timestamptz,
  instruction_text text,
  instruction_source text not null default 'human' check (instruction_source in ('human','ai_draft')),
  instruction_ai_run_id uuid,
  instruction_approved_by uuid,
  instruction_approved_at timestamptz,
  sent_at          timestamptz,
  completed_at     timestamptz,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  -- REQ-DAT-027: texto redigido por IA só vai ao cliente após aprovação de pessoa da equipe
  check (status = 'draft' or instruction_source = 'human' or (instruction_approved_by is not null and instruction_approved_at is not null)),
  check (status in ('draft','canceled') or sent_at is not null),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, contact_id) references app.client_contacts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, instruction_ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict,
  foreign key (tenant_id, instruction_approved_by) references app.memberships (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by) references app.memberships (tenant_id, id) on delete restrict
);
create index doc_requests_case_idx on app.document_requests (tenant_id, case_id, created_at, id);
create index doc_requests_contact_idx on app.document_requests (tenant_id, contact_id);
create index doc_requests_ai_run_idx on app.document_requests (tenant_id, instruction_ai_run_id);
create index doc_requests_approved_by_idx on app.document_requests (tenant_id, instruction_approved_by);
create index doc_requests_created_by_idx on app.document_requests (tenant_id, created_by);

create table app.document_request_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  request_id       uuid not null,
  case_id          uuid not null,
  doc_type         text not null check (length(btrim(doc_type)) > 0),
  name             text not null check (length(btrim(name)) > 0),
  instructions     text,
  is_required      boolean not null default true,
  status           app.request_item_status not null default 'pending',
  due_at           timestamptz,
  last_document_id uuid,
  rejection_reason text,
  decided_by       uuid,
  decided_at       timestamptz,
  position         smallint not null default 1,
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  check (status <> 'rejected' or length(btrim(coalesce(rejection_reason,''))) >= 3),
  -- aprovação/rejeição/dispensa do item é decisão de PESSOA (RI-1): carimbo obrigatório
  check (status not in ('approved','rejected','waived') or (decided_by is not null and decided_at is not null)),
  foreign key (tenant_id, request_id, case_id) references app.document_requests (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, last_document_id) references app.documents (tenant_id, id) on delete restrict,
  foreign key (tenant_id, decided_by) references app.memberships (tenant_id, id) on delete restrict
);
create index doc_req_items_request_idx on app.document_request_items (tenant_id, request_id, position);
create index doc_req_items_case_idx on app.document_request_items (tenant_id, case_id);
create index doc_req_items_doc_idx on app.document_request_items (tenant_id, last_document_id);
create index doc_req_items_decided_idx on app.document_request_items (tenant_id, decided_by);

-- documents.request_item_id + FK: migrações 0028 (coluna/FK NOT VALID), 0029 (VALIDATE), 0030 (índice CONCURRENTLY).

-- ===================== Fatos extraídos + citações (RI-2) =====================
create table app.extracted_facts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references app.tenants(id) on delete restrict,
  case_id          uuid not null,
  fact_type        app.fact_type not null,
  label            text not null check (length(btrim(label)) > 0),
  value_text       text,
  value_numeric    numeric(18,4),
  value_date       date,
  value_json       jsonb,
  unit             text,
  original_value   jsonb,
  confidence       numeric(4,3) check (confidence between 0 and 1),
  status           app.fact_status not null default 'proposed',
  ai_run_id        uuid not null,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  review_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  row_version      integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, id, case_id),
  check (num_nonnulls(value_text, value_numeric, value_date, value_json) >= 1),
  check (status = 'proposed' or (reviewed_by is not null and reviewed_at is not null)),
  check (status <> 'corrected' or original_value is not null),
  foreign key (tenant_id, case_id) references app.cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, ai_run_id) references app.ai_runs (tenant_id, id) on delete restrict,
  foreign key (tenant_id, reviewed_by) references app.memberships (tenant_id, id) on delete restrict
);
create index facts_case_idx on app.extracted_facts (tenant_id, case_id, created_at, id);
create index facts_ai_run_idx on app.extracted_facts (tenant_id, ai_run_id);
create index facts_reviewed_by_idx on app.extracted_facts (tenant_id, reviewed_by);
create index facts_review_queue_idx on app.extracted_facts (tenant_id, case_id) where status = 'proposed';

create table app.citations (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references app.tenants(id) on delete restrict,
  case_id             uuid not null,
  fact_id             uuid not null,
  document_version_id uuid not null,
  page_text_id        uuid not null,
  page_no             integer not null,
  quote               text not null check (length(quote) > 0),
  char_start          integer not null check (char_start >= 0),
  char_end            integer not null,
  created_at          timestamptz not null default now(),
  check (char_end > char_start),
  foreign key (tenant_id, page_text_id, document_version_id, page_no)
    references app.document_page_texts (tenant_id, id, document_version_id, page_no) on delete restrict,
  foreign key (tenant_id, document_version_id, case_id) references app.document_versions (tenant_id, id, case_id) on delete restrict,
  foreign key (tenant_id, fact_id, case_id) references app.extracted_facts (tenant_id, id, case_id) on delete restrict
);
create index citations_fact_idx on app.citations (tenant_id, fact_id);
create index citations_page_text_idx on app.citations (tenant_id, page_text_id, document_version_id, page_no);
create index citations_version_idx on app.citations (tenant_id, document_version_id, case_id);
create index citations_case_idx on app.citations (tenant_id, case_id);
create trigger citations_immutable before update or delete on app.citations for each row execute function app.forbid_mutation();

-- O trecho DEVE existir literalmente na revisão de texto citada, nos offsets informados (REQ-DAT-009).
create function app.citations_validate() returns trigger language plpgsql as $$
declare v_text text;
begin
  select text into v_text from app.document_page_texts where tenant_id = new.tenant_id and id = new.page_text_id;
  -- texto invisível (outro tenant/caso fora do escopo pela RLS) = violação de acesso, não de conteúdo: o gatilho BEFORE roda antes da política WITH CHECK
  if v_text is null then raise exception 'página de texto inexistente ou fora do escopo' using errcode = '42501'; end if;
  if new.char_end > char_length(v_text)
     or substr(v_text, new.char_start + 1, new.char_end - new.char_start) is distinct from new.quote then
    raise exception 'citação inválida: trecho não confere com o texto da página %', new.page_no using errcode = '23514';
  end if;
  return new;
end $$;
create trigger citations_validate before insert on app.citations for each row execute function app.citations_validate();

-- RI-2: fato sem citação não persiste (checado no COMMIT: fato e citações entram na mesma transação).
create function app.assert_fact_has_citation() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from app.citations c where c.tenant_id = new.tenant_id and c.fact_id = new.id) then
    raise exception 'fato % sem citação (documento+página+trecho): RI-2', new.id using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger extracted_facts_need_citation after insert on app.extracted_facts
  deferrable initially deferred for each row execute function app.assert_fact_has_citation();

-- RI-1: a decisão sobre o fato é de PESSOA com fact.review; o valor proposto é preservado ao corrigir.
create function app.extracted_facts_review_guard() returns trigger language plpgsql as $$
begin
  if (new.tenant_id, new.case_id, new.fact_type, new.label, new.ai_run_id, new.created_at)
     is distinct from (old.tenant_id, old.case_id, old.fact_type, old.label, old.ai_run_id, old.created_at) then
    raise exception 'campos de proveniência do fato são imutáveis' using errcode = '55000';
  end if;
  perform app.assert_human_staff();
  if not app.has_permission('fact.review') then
    raise exception 'sem permissão fact.review' using errcode = 'P0403';
  end if;
  if old.status <> 'proposed' then
    raise exception 'fato já decidido por pessoa: nova decisão exige novo fato' using errcode = '55000';
  end if;
  if new.status = 'proposed' then
    raise exception 'fato proposto só muda por decisão (confirmar, corrigir ou rejeitar)' using errcode = '55000';
  end if;
  if new.status = 'corrected' then
    new.original_value := jsonb_build_object('value_text', old.value_text, 'value_numeric', old.value_numeric, 'value_date', old.value_date,
                                             'value_json', old.value_json, 'unit', old.unit);
  elsif (new.value_text, new.value_numeric, new.value_date, new.value_json, new.unit)
        is distinct from (old.value_text, old.value_numeric, old.value_date, old.value_json, old.unit) then
    raise exception 'confirmar/rejeitar não altera o valor; corrija para alterar' using errcode = '55000';
  end if;
  new.reviewed_by := app.membership_id();
  new.reviewed_at := clock_timestamp();
  return new;
end $$;
create trigger extracted_facts_review_guard before update on app.extracted_facts for each row execute function app.extracted_facts_review_guard();
create trigger extracted_facts_human_stamp before update on app.extracted_facts for each row execute function app.require_human_stamp('reviewed_by');

-- Item de solicitação: aprovar/rejeitar/dispensar é ato humano com document.validate; carimbo do próprio ator.
create function app.request_items_decision_guard() returns trigger language plpgsql as $$
begin
  if new.status in ('approved','rejected','waived') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    perform app.assert_human_staff();
    if not app.has_permission('document.validate') then
      raise exception 'decidir item exige document.validate' using errcode = 'P0403';
    end if;
    new.decided_by := app.membership_id();
    new.decided_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger request_items_decision_guard before insert or update on app.document_request_items for each row execute function app.request_items_decision_guard();

-- Texto de IA enviado ao cliente: aprovação por pessoa (carimbo do próprio ator).
create function app.document_requests_guard() returns trigger language plpgsql as $$
begin
  if new.instruction_approved_by is not null and new.instruction_approved_by is distinct from (case when tg_op = 'UPDATE' then old.instruction_approved_by end) then
    perform app.assert_human_staff();
    new.instruction_approved_by := app.membership_id();
    new.instruction_approved_at := clock_timestamp();
  end if;
  return new;
end $$;
create trigger document_requests_guard before insert or update on app.document_requests for each row execute function app.document_requests_guard();

-- ===================== Carimbo técnico e auditoria =====================
create trigger client_contacts_touch before update on app.client_contacts for each row execute function app.touch_row();
create trigger document_requests_touch before update on app.document_requests for each row execute function app.touch_row();
create trigger doc_req_items_touch before update on app.document_request_items for each row execute function app.touch_row();
create trigger extracted_facts_touch before update on app.extracted_facts for each row execute function app.touch_row();
create trigger client_contacts_audit after insert or update or delete on app.client_contacts for each row execute function audit.capture('name');
create trigger document_requests_audit after insert or update or delete on app.document_requests for each row execute function audit.capture('instruction_text');
create trigger doc_req_items_audit after insert or update or delete on app.document_request_items for each row execute function audit.capture();
create trigger extracted_facts_audit after insert or update or delete on app.extracted_facts for each row execute function audit.capture('value_text','value_json','original_value');
create trigger ai_runs_audit after insert on app.ai_runs for each row execute function audit.capture('input_manifest');

-- ===================== RLS =====================
alter table app.client_contacts       enable row level security; alter table app.client_contacts       force row level security;
alter table app.ai_runs               enable row level security; alter table app.ai_runs               force row level security;
alter table app.document_pages        enable row level security; alter table app.document_pages        force row level security;
alter table app.document_page_texts   enable row level security; alter table app.document_page_texts   force row level security;
alter table app.document_requests     enable row level security; alter table app.document_requests     force row level security;
alter table app.document_request_items enable row level security; alter table app.document_request_items force row level security;
alter table app.extracted_facts       enable row level security; alter table app.extracted_facts       force row level security;
alter table app.citations             enable row level security; alter table app.citations             force row level security;

create policy client_contacts_select on app.client_contacts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.read')));
create policy client_contacts_insert on app.client_contacts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));
create policy client_contacts_update on app.client_contacts for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('client.write')));

-- Leitura pela equipe e pelo worker (que lê o próprio rastro); gravação do worker só nas tabelas de proposta.
create policy ai_runs_select on app.ai_runs for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and (case_id is null or app.can_access_case(case_id)));
create policy ai_runs_insert on app.ai_runs for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and status = 'succeeded' and zdr_attested);

create policy document_pages_select on app.document_pages for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy document_pages_insert on app.document_pages for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and app.can_access_case(case_id));
create policy document_page_texts_select on app.document_page_texts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy document_page_texts_insert on app.document_page_texts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and app.can_access_case(case_id));

create policy document_requests_select on app.document_requests for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy document_requests_insert on app.document_requests for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id));
create policy document_requests_update on app.document_requests for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id));
create policy doc_req_items_select on app.document_request_items for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and app.can_access_case(case_id));
create policy doc_req_items_insert on app.document_request_items for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id));
create policy doc_req_items_update on app.document_request_items for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('request.write')) and app.can_access_case(case_id));

create policy extracted_facts_select on app.extracted_facts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
-- RI-1/RI-2: o worker SÓ propõe (status proposed, sem carimbo de revisão); a decisão é UPDATE de staff humano com fact.review.
create policy extracted_facts_insert on app.extracted_facts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and status = 'proposed' and reviewed_by is null and reviewed_at is null
              and original_value is null and app.can_access_case(case_id));
create policy extracted_facts_update on app.extracted_facts for update
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('fact.review')) and app.can_access_case(case_id))
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'staff' and (select app.has_permission('fact.review')) and app.can_access_case(case_id));

create policy citations_select on app.citations for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system') and app.can_access_case(case_id));
create policy citations_insert on app.citations for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system' and app.can_access_case(case_id));

-- ===================== Privilégios mínimos =====================
revoke all on app.client_contacts, app.ai_runs, app.document_pages, app.document_page_texts, app.document_requests, app.document_request_items,
              app.extracted_facts, app.citations from public;
grant select, insert, update on app.client_contacts, app.document_requests, app.document_request_items to app_backend;
grant select on app.ai_runs, app.document_pages, app.document_page_texts, app.citations to app_backend;
grant select on app.extracted_facts to app_backend;
grant update (status, value_text, value_numeric, value_date, value_json, unit, original_value, reviewed_by, reviewed_at, review_reason, updated_at, row_version)
  on app.extracted_facts to app_backend;                              -- decisão humana por campo; nunca proveniência
grant select, insert on app.ai_runs, app.document_pages, app.document_page_texts, app.citations, app.extracted_facts to app_worker;   -- só PROPÕE (RLS exige proposed)
grant select on app.document_requests, app.document_request_items to app_worker;
