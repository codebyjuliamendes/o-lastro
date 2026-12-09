-- 0050_phase4_review_fixes_2.sql
-- Achados dos revisores independentes (schema-reviewer sobre 0044-0049; security-reviewer sobre templates/drafts): C1/S2 (veredito de citação forjável pela IA/worker),
-- A1 (corrida variável x homologação), M1 (trilha do veredito), M2 (ENABLE ALWAYS em TODOS os gatilhos de app/audit), M3 (família não aponta versão aposentada),
-- B3 (quatro olhos no banco, por todos os caminhos de autoria; cast seguro da política). Forward-only; 0001-0049 intactas. Sem VALIDATE/índice concorrente aqui.
set lock_timeout = '3s';
set statement_timeout = '60s';

-- ===================== C1/S2: veredito só pelo VERIFICADOR (papel/login próprio), ator system (nunca ai) =====================
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'citation_verifier') then create role citation_verifier nologin nosuperuser nobypassrls; end if;
end $$;
grant usage on schema app to citation_verifier;
grant execute on function app.begin_request(uuid, uuid, text, text, text, uuid, uuid, uuid, inet) to citation_verifier;
grant execute on function app.membership_id(), app.contact_id(), app.ctx_role(), app.ctx_actor_type() to citation_recorder;
grant execute on function app.ctx(text) to citation_recorder;

-- o login do verificador é sessão de servidor (GUCs app.* confiáveis); sem isso o contexto do verificador seria lido de claims JWT
create or replace function app.is_server_session() returns boolean language sql stable as $$
  select pg_has_role(session_user, 'app_backend', 'member') or pg_has_role(session_user, 'app_worker', 'member') or pg_has_role(session_user, 'citation_verifier', 'member')
$$;
alter table app.citation_verdicts add column recorded_actor_type text not null default 'system' check (recorded_actor_type = 'system');
alter table app.citation_verdicts add column request_id uuid;
create or replace function app.record_citation_verdict(p_kind text, p_reference text, p_canonical text, p_source_ref text, p_sha bytea, p_verifier text)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid;
begin
  if app.actor_kind() is distinct from 'system' or app.ctx_actor_type() is distinct from 'system' then
    raise exception 'veredito de citação só é gravado por ator system (RI-2); IA não grava veredito' using errcode = 'P0403';
  end if;
  insert into app.citation_verdicts (tenant_id, legal_kind, reference_text, canonical_citation, source_ref, source_sha256, verifier, recorded_actor_type, request_id)
  values (app.tenant_id(), p_kind, btrim(p_reference), p_canonical, p_source_ref, p_sha, p_verifier, 'system', nullif(app.ctx('request_id'), '')::uuid) returning id into v_id;
  return v_id;
end $$;
revoke execute on function app.record_citation_verdict(text, text, text, text, bytea, text) from public, app_backend, app_worker;
grant execute on function app.record_citation_verdict(text, text, text, text, bytea, text) to citation_verifier;
-- M1 (RI-5): trilha do veredito (gatilho ENABLE ALWAYS)
grant usage on schema audit, extensions to citation_recorder;
grant execute on function audit.capture() to citation_recorder;
grant select, insert on audit.events to citation_recorder;
grant execute on function audit.row_digest(audit.events) to citation_recorder;
create trigger citation_verdicts_audit after insert on app.citation_verdicts for each row execute function audit.capture();

-- ===================== A1: variável x homologação (lock compartilhado na versão) =====================
create or replace function app.template_variables_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v_status app.template_status; v_id uuid;
begin
  v_id := coalesce(new.template_version_id, old.template_version_id);
  select status into v_status from app.template_versions where id = v_id for share;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'variáveis de modelo homologado são imutáveis' using errcode = '55000';
  end if;
  return coalesce(new, old);
end $$;

-- ===================== M3: aposentar versão zera a vigência da família (sem apontar versão aposentada) =====================
create or replace function app.template_version_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.status = old.status then
    if (new.homologated_by, new.homologated_at, new.retired_by, new.retired_at) is distinct from (old.homologated_by, old.homologated_at, old.retired_by, old.retired_at) then
      raise exception 'carimbo de homologação/aposentadoria não muda sem transição de estado' using errcode = '55000';
    end if;
    return new;
  end if;
  perform app.assert_human_staff();
  if old.status = 'draft' and new.status = 'homologated' then
    if not app.has_permission('template.homologate') then raise exception 'sem permissão template.homologate' using errcode = 'P0403'; end if;
    new.homologated_by := app.membership_id();
    new.homologated_at := clock_timestamp();
    new.retired_by := null; new.retired_at := null;
  elsif old.status = 'homologated' and new.status = 'retired' then
    if not app.has_permission('template.manage') then raise exception 'sem permissão template.manage' using errcode = 'P0403'; end if;
    new.retired_by := app.membership_id();
    new.retired_at := clock_timestamp();
    update app.template_families set current_version_id = null where tenant_id = new.tenant_id and id = new.family_id and current_version_id = new.id;
  else
    raise exception 'transição de % para % não permitida (aposentada é terminal; homologada não volta a rascunho)', old.status, new.status using errcode = '55000';
  end if;
  return new;
end $$;

-- ===================== B3: quatro olhos no banco =====================
create or replace function app.approvals_guard() returns trigger language plpgsql set search_path = pg_catalog, extensions, pg_temp as $$
declare v record; v_latest int; v_open int; v_bad int;
begin
  perform app.assert_human_staff();
  if not app.has_permission('draft.approve') then raise exception 'sem permissão draft.approve' using errcode = 'P0403'; end if;
  if new.tenant_id is distinct from app.tenant_id() then raise exception 'tenant divergente do contexto' using errcode = 'P0403'; end if;
  if new.decided_by is distinct from app.membership_id() then raise exception 'decisão só pelo próprio usuário autenticado' using errcode = 'P0403'; end if;
  select * into v from app.draft_versions where tenant_id = new.tenant_id and id = new.draft_version_id for update;   -- serializa decisões concorrentes da versão
  if not found then raise exception 'versão inexistente ou fora do escopo' using errcode = '42501'; end if;
  if v.case_id is distinct from new.case_id then raise exception 'caso divergente da versão' using errcode = '23514'; end if;
  if v.review_state <> 'in_review' then raise exception 'versão não está em revisão (estado %)', v.review_state using errcode = '55000'; end if;
  select max(version_no) into v_latest from app.draft_versions where tenant_id = new.tenant_id and draft_id = v.draft_id;
  if v.version_no <> v_latest then raise exception 'há versão mais recente: esta aprovação não vale (RI-3)' using errcode = '55000'; end if;
  -- RI-5: carimbos vêm do BANCO/contexto, nunca do INSERT (sem retrodatar, sem hash de artefato forjado, IP e request id reais)
  new.decided_at := clock_timestamp();
  new.artifact_hashes := null;                                   -- só a exportação (T4-011) poderá preencher, e pelo servidor
  new.client_ip := nullif(current_setting('app.client_ip', true), '')::inet;
  new.request_id := nullif(current_setting('app.request_id', true), '')::uuid;
  if new.content_sha256 is not null and new.content_sha256 is distinct from v.content_sha256 then
    raise exception 'hash conferido diverge do hash da versão (RI-3)' using errcode = '23514';
  end if;
  if new.decision = 'approved' and coalesce((select t.settings #>> '{approvalPolicy,fourEyes}' from app.tenants t where t.id = new.tenant_id), 'false') = 'true' then
    -- B3 (security-reviewer): quatro olhos NO BANCO e por TODOS os caminhos de autoria (minuta, versões humanas, tratamento de achados)
    if exists (select 1 from app.drafts d where d.tenant_id = new.tenant_id and d.id = v.draft_id and d.created_by = new.decided_by)
       or exists (select 1 from app.draft_versions x where x.tenant_id = new.tenant_id and x.draft_id = v.draft_id and x.created_by = new.decided_by)
       or exists (select 1 from app.review_findings f join app.draft_versions x on x.tenant_id = f.tenant_id and x.id = f.draft_version_id
                   where f.tenant_id = new.tenant_id and x.draft_id = v.draft_id and f.resolved_by = new.decided_by) then
      raise exception 'quatro olhos: quem criou, editou ou tratou achados da minuta não a aprova' using errcode = 'P0403';
    end if;
  end if;
  if new.decision = 'approved' then
    if new.content_sha256 is null then raise exception 'hash conferido obrigatório para aprovar (RI-3)' using errcode = '23514'; end if;
    if v.unfilled_variables > 0 then
      raise exception 'há % variável(is) em aberto: preencha em nova versão antes de aprovar', v.unfilled_variables using errcode = '55000';
    end if;
    select count(*) into v_open from app.review_findings f
     where f.tenant_id = new.tenant_id and f.draft_version_id = v.id and f.severity = 'critical' and f.status = 'open';
    if v_open > 0 then raise exception 'há % achado(s) crítico(s) em aberto: tratar antes de aprovar', v_open using errcode = '55000'; end if;
    select count(*) into v_bad from app.draft_version_references r
     where r.tenant_id = new.tenant_id and r.draft_version_id = v.id and r.ref_kind = 'legal' and r.verification is distinct from 'verified';
    if v_bad > 0 then raise exception 'há citação jurídica sem fonte verificada (RI-2)' using errcode = '55000'; end if;
    select count(*) into v_bad from app.draft_version_references r
      join app.extracted_facts f on f.tenant_id = r.tenant_id and f.id = r.fact_id
     where r.tenant_id = new.tenant_id and r.draft_version_id = v.id and r.ref_kind = 'fact' and f.status not in ('confirmed','corrected');
    if v_bad > 0 then raise exception 'há fato referenciado que deixou de estar conferido (RI-2)' using errcode = '55000'; end if;
  end if;
  select count(*) into v_bad from unnest(new.acknowledged_findings) a
   where not exists (select 1 from app.review_findings f where f.tenant_id = new.tenant_id and f.id = a and f.draft_version_id = v.id);
  if v_bad > 0 then raise exception 'achado reconhecido não pertence à versão' using errcode = '23514'; end if;
  new.findings_report_sha256 := extensions.digest(convert_to(coalesce((select string_agg(f.id::text || ':' || f.severity::text || ':' || f.status::text, ',' order by f.id)
       from app.review_findings f where f.tenant_id = new.tenant_id and f.draft_version_id = v.id), ''), 'UTF8'), 'sha256');
  return new;
end $$;

-- ===================== M2: ENABLE ALWAYS em TODOS os gatilhos de usuário de app e audit (inclui os criados depois de 0045) =====================
do $$
declare r record;
begin
  for r in
    select c.oid::regclass::text as tbl, t.tgname
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('app','audit') and not t.tgisinternal and t.tgenabled <> 'A' and c.relkind in ('r','p')
  loop
    execute format('alter table %s enable always trigger %I', r.tbl, r.tgname);
  end loop;
end $$;
