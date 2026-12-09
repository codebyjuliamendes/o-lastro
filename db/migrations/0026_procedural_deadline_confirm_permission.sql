-- 0026_procedural_deadline_confirm_permission.sql
-- Refs: security-reviewer B2 (PEND-V-74), RI-1, RI-4. O banco carimba o criador como CONFIRMADOR do prazo processual; portanto criar/alterar conteúdo
-- jurídico exige procedural_deadline.confirm (antes bastava .write: admin "confirmava" sem habilitação de advogado).
set lock_timeout = '3s';
set statement_timeout = '60s';
create or replace function app.procedural_deadlines_guard() returns trigger language plpgsql as $$
begin
  perform app.assert_human_staff();
  if tg_op = 'INSERT' then
    if not app.has_permission('procedural_deadline.confirm') then
      raise exception 'criar prazo processual confirma-o: exige procedural_deadline.confirm' using errcode = 'P0403';
    end if;
    new.confirmed_by := app.membership_id();
    new.confirmed_at := clock_timestamp();
  elsif (new.due_date, new.counting_notes, new.is_fatal, new.legal_basis, new.trigger_event_date, new.act_type)
        is distinct from (old.due_date, old.counting_notes, old.is_fatal, old.legal_basis, old.trigger_event_date, old.act_type) then
    if not app.has_permission('procedural_deadline.confirm') then
      raise exception 'alterar conteúdo do prazo processual reconfirma-o: exige procedural_deadline.confirm' using errcode = 'P0403';
    end if;
    new.confirmed_by := app.membership_id();
    new.confirmed_at := clock_timestamp();
  end if;
  return new;
end $$;
