-- 0049_phase4_citation_verdicts.sql
-- schema-reviewer #1 (PEND-V-88): referência jurídica `verified` era forjável por staff (nada provava que o VERIFICADOR a resolveu na fonte).
-- Agora: (1) o resultado do verificador é gravado em `app.citation_verdicts` SÓ por `app.record_citation_verdict` (DEFINER, dono `citation_recorder`) e SÓ com
-- ator `system` (actor_kind); (2) a referência `verified` exige veredito igual (tipo, referência escrita, fonte, hash, verificador) gravado há <= 15 min.
-- Staff (e qualquer papel de login) não tem INSERT direto no veredito. RI-2/RI-5/RI-7: tenant_id + RLS ENABLE/FORCE, imutável. Forward-only; 0001-0048 intactas.
set lock_timeout = '3s';
set statement_timeout = '60s';

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'citation_recorder') then create role citation_recorder nologin nosuperuser nobypassrls; end if;
end $$;
grant usage on schema app to citation_recorder;
grant execute on function app.jwt_claims(), app.is_server_session(), app.ctx(text), app.tenant_id(), app.actor_kind() to citation_recorder;

create table app.citation_verdicts (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references app.tenants(id) on delete restrict,
  legal_kind         text not null check (legal_kind in ('statute','precedent')),
  reference_text     text not null check (length(btrim(reference_text)) between 3 and 500),
  canonical_citation text not null check (length(btrim(canonical_citation)) between 3 and 500),
  source_ref         text not null check (length(source_ref) between 1 and 200),
  source_sha256      bytea not null check (octet_length(source_sha256) = 32),
  verifier           text not null check (verifier in ('citation-verifier@v0')),
  created_at         timestamptz not null default clock_timestamp(),
  unique (tenant_id, id)
);
create index citation_verdicts_lookup_idx on app.citation_verdicts (tenant_id, legal_kind, reference_text, created_at desc);
create trigger citation_verdicts_immutable before update or delete on app.citation_verdicts for each row execute function app.forbid_mutation();
alter table app.citation_verdicts enable row level security; alter table app.citation_verdicts force row level security;
create policy citation_verdicts_select on app.citation_verdicts for select
  using (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) in ('staff','system'));
create policy citation_verdicts_insert on app.citation_verdicts for insert
  with check (tenant_id = (select app.tenant_id()) and (select app.actor_kind()) = 'system');
revoke all on app.citation_verdicts from public;
grant select on app.citation_verdicts to app_backend, app_worker;
grant select, insert on app.citation_verdicts to citation_recorder;

create function app.record_citation_verdict(p_kind text, p_reference text, p_canonical text, p_source_ref text, p_sha bytea, p_verifier text)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid;
begin
  if app.actor_kind() is distinct from 'system' then
    raise exception 'veredito de citação só é gravado por ator system (RI-2)' using errcode = 'P0403';
  end if;
  insert into app.citation_verdicts (tenant_id, legal_kind, reference_text, canonical_citation, source_ref, source_sha256, verifier)
  values (app.tenant_id(), p_kind, btrim(p_reference), p_canonical, p_source_ref, p_sha, p_verifier) returning id into v_id;
  return v_id;
end $$;
grant create on schema app to citation_recorder;
alter function app.record_citation_verdict(text, text, text, text, bytea, text) owner to citation_recorder;
revoke create on schema app from citation_recorder;
revoke execute on function app.record_citation_verdict(text, text, text, text, bytea, text) from public;
grant execute on function app.record_citation_verdict(text, text, text, text, bytea, text) to app_backend, app_worker;

-- A referência `verified` só nasce com veredito do verificador (gravado por system) igual ao que ela afirma.
create function app.draft_refs_verified_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.verification = 'verified' and not exists (
    select 1 from app.citation_verdicts d
     where d.tenant_id = new.tenant_id and d.legal_kind = new.legal_kind and d.reference_text = btrim(new.legal_reference)
       and d.source_ref = new.source_ref and d.source_sha256 = new.source_sha256 and d.verifier = new.verifier
       and d.created_at > clock_timestamp() - interval '15 minutes') then
    raise exception 'referência verified exige veredito do verificador gravado por ator system' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger draft_refs_verified_guard before insert on app.draft_version_references for each row execute function app.draft_refs_verified_guard();
alter table app.draft_version_references enable always trigger draft_refs_verified_guard;
alter table app.citation_verdicts enable always trigger citation_verdicts_immutable;
